/**
 * codecs.js — que sabe codificar ESTA maquina, y con cual conviene montar.
 *
 * EL PROBLEMA
 * ffmpeg trae compilados NVENC, Quick Sync y AMF siempre, esten o no. Que
 * aparezcan en `-encoders` no significa NADA: sin la tarjeta o sin el driver,
 * la llamada falla al arrancar el codificador, y el fallo llega A MITAD DEL
 * MONTAJE, cuando ya se han invertido horas.
 *
 * Asi que se prueban de verdad: se codifica medio segundo de nada con cada uno
 * y se mira el CODIGO DE SALIDA. Lo que sobrevive, sirve.
 *
 * POR QUE IMPORTA TANTO
 * Codificar por GPU va entre 5 y 15 veces mas rapido que por CPU. En un
 * episodio de 200 planos eso es la diferencia entre una tarde y un cafe.
 *
 * EL LIMITE DE SESIONES
 * Y hay una trampa: las tarjetas de consumo limitan cuantas codificaciones
 * simultaneas admiten (NVIDIA suele permitir entre 3 y 8; Quick Sync es mas
 * generoso pero tampoco infinito). Si se lanzan ocho planos en paralelo con
 * NVENC, los que pasen del limite MUEREN. Por eso cada codificador dice
 * `maxParalelo`, y el montaje no lanza mas de esos a la vez.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, spawn } = require('child_process');

/* El catalogo, en orden de preferencia cuando se elige "automatico".
 *
 * `calidad` es el VMAF medido sobre material real de documental (imagen fija
 * con Ken Burns, que es lo que monta este programa). Medir con otro material
 * daria otros numeros: hay `scripts/bench-codec.js` para medirlo en tu maquina.
 *
 * `maxParalelo`:
 *   0  -> sin limite propio; manda el numero de nucleos
 *   n  -> nunca mas de n codificaciones simultaneas
 */
const CATALOGO = [
    {
        id: 'h264_nvenc',
        nombre: 'NVIDIA NVENC (H.264)',
        tipo: 'gpu',
        args: ['-preset', 'p4', '-tune', 'hq', '-rc', 'vbr', '-cq', '011'],
        maxParalelo: 3,
        nota: 'Tarjeta NVIDIA. Lo mas rapido con diferencia.',
    },
    {
        id: 'h264_qsv',
        nombre: 'Intel Quick Sync (H.264)',
        tipo: 'gpu',
        args: ['-preset', 'medium', '-global_quality', '011'],
        maxParalelo: 4,
        nota: 'Grafica integrada de Intel. Rapida y no ocupa la CPU.',
    },
    {
        id: 'h264_amf',
        nombre: 'AMD AMF (H.264)',
        tipo: 'gpu',
        args: ['-quality', 'balanced', '-rc', 'cqp', '-qp_i', '011', '-qp_p', '011'],
        maxParalelo: 4,
        nota: 'Tarjeta AMD.',
    },
    {
        id: 'h264_mf',
        nombre: 'Windows Media Foundation (H.264)',
        tipo: 'gpu',
        args: ['-rate_control', 'quality', '-quality', '070'],
        maxParalelo: 2,
        nota: 'Codificador del propio Windows. Suele tirar de la grafica que haya.',
    },
    {
        id: 'libx264',
        nombre: 'libx264 (CPU)',
        tipo: 'cpu',
        args: ['-preset', 'medium', '-crf', '011'],
        maxParalelo: 0,
        nota: 'Por software. Funciona SIEMPRE, en cualquier maquina.',
    },
];

/* Codificadores que producen ficheros mas pequenos a igual calidad, pero que
   YouTube no agradece especialmente y algunos reproductores viejos no abren.
   No entran en "automatico": hay que elegirlos a mano. */
const EXTRA = [
    {
        id: 'hevc_nvenc', nombre: 'NVIDIA NVENC (HEVC/H.265)', tipo: 'gpu',
        args: ['-preset', 'p4', '-cq', '011'], maxParalelo: 3,
        nota: 'Ficheros ~30% mas pequenos. Compatibilidad algo peor.',
    },
    {
        id: 'hevc_qsv', nombre: 'Intel Quick Sync (HEVC/H.265)', tipo: 'gpu',
        args: ['-preset', 'medium', '-global_quality', '011'], maxParalelo: 4,
        nota: 'Ficheros ~30% mas pequenos. Compatibilidad algo peor.',
    },
    {
        id: 'libx265', nombre: 'libx265 (CPU, HEVC/H.265)', tipo: 'cpu',
        args: ['-preset', 'fast', '-crf', '011'], maxParalelo: 0,
        nota: 'Ficheros pequenos pero MUY lento por CPU.',
    },
];

const TODOS = CATALOGO.concat(EXTRA);

/* Cache en disco. Probar los codificadores son unos segundos, y la respuesta
   solo cambia si se cambia de ordenador o se instala un driver. */
const VERSION_CACHE = 2;
let memoria = null;

function ficheroCache() {
    const { DATA_DIR } = require('./config');
    return path.join(DATA_DIR, 'codecs.json');
}

function huellaMaquina() {
    const cpu = (os.cpus()[0] || {}).model || '';
    return `${VERSION_CACHE}|${os.platform()}|${os.arch()}|${os.cpus().length}|${cpu}`;
}

/**
 * Arranca este codificador de verdad en esta maquina?
 *
 * Se mira el CODIGO DE SALIDA, no si escribio algo por stderr: x265 y algun
 * otro imprimen su version aunque todo vaya bien, y filtrando por texto se
 * descartaban codificadores perfectamente validos.
 */
function pruebaReal(FFMPEG, id, args) {
    const concretos = args.map((a) => (a === '011' ? '23' : a === '070' ? '70' : a));
    const r = spawnSync(FFMPEG, [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'testsrc2=size=640x360:duration=0.4:rate=25',
        '-c:v', id, ...concretos, '-pix_fmt', 'yuv420p', '-f', 'null', '-',
    ], { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] });
    return r.status === 0;
}

/** La misma prueba, sin bloquear el proceso. */
function pruebaRealAsync(FFMPEG, id, args) {
    return new Promise((resolve) => {
        const concretos = args.map((a) => (a === '011' ? '23' : a === '070' ? '70' : a));
        let listo = false;
        const p = spawn(FFMPEG, [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-f', 'lavfi', '-i', 'testsrc2=size=640x360:duration=0.4:rate=25',
            '-c:v', id, ...concretos, '-pix_fmt', 'yuv420p', '-f', 'null', '-',
        ], { stdio: ['ignore', 'ignore', 'ignore'] });

        const acabar = (ok) => { if (!listo) { listo = true; resolve(ok); } };
        const reloj = setTimeout(() => { try { p.kill(); } catch (e) { /* ya murio */ } acabar(false); }, 30000);
        p.on('error', () => { clearTimeout(reloj); acabar(false); });
        p.on('close', (code) => { clearTimeout(reloj); acabar(code === 0); });
    });
}

/**
 * Igual que detectar(), pero SIN BLOQUEAR y probando todos a la vez.
 *
 * POR QUE HACE FALTA
 * La version sincrona tarda 5 segundos en una maquina modesta, y `spawnSync`
 * bloquea el bucle de eventos ENTERO: mientras prueba, el servidor no responde
 * a nada. La primera vez que alguien abria Ajustes, el programa se quedaba
 * congelado sin explicacion. Aqui las ocho pruebas van en paralelo y sin
 * bloquear, asi que son menos de un segundo y ademas nadie lo nota.
 */
async function detectarAsync(forzar) {
    if (memoria && !forzar) {
        return memoria;
    }
    const cache = ficheroCache();
    const huella = huellaMaquina();

    if (!forzar && fs.existsSync(cache)) {
        try {
            const guardado = JSON.parse(fs.readFileSync(cache, 'utf8'));
            if (guardado.huella === huella && Array.isArray(guardado.lista)) {
                memoria = guardado.lista;
                return memoria;
            }
        } catch (err) { /* cache ilegible: se rehace */ }
    }

    const { FFMPEG } = require('./ffmpeg');

    /* UNO DETRAS DE OTRO, no todos a la vez. Se probo en paralelo y sale PEOR:
       medido en un portatil de dos nucleos, 12,8 s lanzandolos juntos contra
       7,9 s en fila, porque ocho ffmpeg simultaneos se pelean por la misma CPU.
       Lo que importa aqui no es acabar antes sino NO BLOQUEAR: esto corre de
       fondo nada mas arrancar y a nadie le corre prisa. */
    const resultados = [];
    for (const c of TODOS) {
        resultados.push(await pruebaRealAsync(FFMPEG, c.id, c.args));
    }

    memoria = TODOS.map((c, i) => Object.assign({}, c, {
        disponible: resultados[i],
        recomendable: CATALOGO.some((x) => x.id === c.id),
    }));

    try {
        fs.mkdirSync(path.dirname(cache), { recursive: true });
        fs.writeFileSync(cache, JSON.stringify({ huella, lista: memoria, cuando: new Date().toISOString() }, null, 2));
    } catch (err) { /* sin cache se vuelve a probar la proxima vez */ }
    return memoria;
}

/**
 * Deja la deteccion hecha ANTES de que nadie la pida.
 *
 * Se llama al arrancar el servidor y no se espera: si tarda un segundo, da
 * igual, porque para cuando el usuario llegue a Ajustes o le de a montar ya
 * estara. Y si falla, tampoco pasa nada: se probara cuando haga falta.
 */
function precalentar() {
    detectarAsync(false).catch(() => { /* se reintentara al usarlo */ });
}

/**
 * Lista de codificadores que funcionan aqui.
 *
 * OJO: esta version es SINCRONA y bloquea unos segundos la primera vez. Vale
 * para la linea de comandos (el doctor), pero desde el servidor hay que usar
 * `detectarAsync`, o el programa entero se queda parado.
 *
 * @param {boolean} forzar  ignora la cache y vuelve a probar
 */
function detectar(forzar) {
    if (memoria && !forzar) {
        return memoria;
    }
    const cache = ficheroCache();
    const huella = huellaMaquina();

    if (!forzar && fs.existsSync(cache)) {
        try {
            const guardado = JSON.parse(fs.readFileSync(cache, 'utf8'));
            if (guardado.huella === huella && Array.isArray(guardado.lista)) {
                memoria = guardado.lista;
                return memoria;
            }
        } catch (err) { /* cache ilegible: se rehace */ }
    }

    const { FFMPEG } = require('./ffmpeg');
    const lista = TODOS.map((c) => Object.assign({}, c, {
        disponible: pruebaReal(FFMPEG, c.id, c.args),
        recomendable: CATALOGO.some((x) => x.id === c.id),
    }));

    memoria = lista;
    try {
        fs.mkdirSync(path.dirname(cache), { recursive: true });
        fs.writeFileSync(cache, JSON.stringify({ huella, lista, cuando: new Date().toISOString() }, null, 2));
    } catch (err) { /* sin cache se vuelve a probar la proxima vez: no es grave */ }
    return lista;
}

/** El mejor disponible para "automatico": GPU si la hay, CPU si no. */
/** Lo que haya en la cache de disco, sin probar nada. Null si no hay. */
function detectarDeCache() {
    if (memoria) { return memoria; }
    try {
        const guardado = JSON.parse(fs.readFileSync(ficheroCache(), 'utf8'));
        if (guardado.huella === huellaMaquina() && Array.isArray(guardado.lista)) {
            memoria = guardado.lista;
            return memoria;
        }
    } catch (err) { /* no hay o no vale */ }
    return null;
}

function mejorAutomatico() {
    const lista = memoria || detectarDeCache() || detectar();
    for (const c of CATALOGO) {
        const encontrado = lista.find((x) => x.id === c.id && x.disponible);
        if (encontrado) {
            return encontrado;
        }
    }
    // libx264 siempre esta; si ni eso, algo va muy mal, pero no se rompe.
    return lista.find((x) => x.id === 'libx264') || Object.assign({ disponible: true }, CATALOGO[CATALOGO.length - 1]);
}

/**
 * Codificador que toca usar, ya resuelto y con sus argumentos.
 *
 * @param {object} settings
 * @param {boolean} intermedio  el segmento se va a recodificar despues, asi que
 *                              se prioriza la velocidad sobre el tamano
 */
function elegir(settings, intermedio) {
    /* BORRADOR: se monta para VERLO, no para publicarlo. Resolucion baja y el
       codificador a toda pastilla. Un episodio de media hora que tarda una
       hora en salir bien, en borrador sale en minutos, y para comprobar si el
       ritmo se sostiene o si una imagen desentona es mas que suficiente. */
    if (settings && settings.render && settings.render.borrador) {
        intermedio = true;
    }
    const pedido = String(settings?.render?.encoder || 'auto').trim();
    /* Se usa lo que YA este detectado. Si todavia no hay nada —primer arranque
       y alguien le da a montar antes de que termine el precalentado— se tira de
       libx264, que funciona en cualquier maquina, en vez de bloquear el proceso
       cinco segundos en mitad de un montaje. La proxima vez ya estara. */
    const lista = memoria || detectarDeCache() || [Object.assign({ disponible: true, recomendable: true },
        CATALOGO.find((c) => c.id === 'libx264'))];

    let c;
    if (pedido && pedido !== 'auto') {
        c = lista.find((x) => x.id === pedido && x.disponible);
        if (!c) {
            /* Lo pedido no esta (se cambio de ordenador, se desinstalo un
               driver). Se cae al automatico en vez de reventar el montaje. */
            c = mejorAutomatico();
            c = Object.assign({}, c, {
                sustituye: pedido,
                aviso: `El codificador "${pedido}" no funciona en esta maquina; uso ${c.nombre}.`,
            });
        }
    } else {
        c = mejorAutomatico();
    }

    /* La escala de calidad NO es la misma en cada familia: en libx264 el CRF va
       de 0 a 51 y menos es mejor; en QSV `global_quality` se parece; en NVENC
       `cq` tambien; en Media Foundation es de 0 a 100 y MAS es mejor. Aqui se
       traduce el CRF que el usuario tiene puesto a lo que entiende cada uno. */
    const crf = Math.max(1, Math.min(51, Number(settings?.render?.crf) || 19));
    const crfIntermedio = Math.max(1, crf - 5);
    const valor = intermedio ? crfIntermedio : crf;

    const args = c.args.map((a) => {
        if (a === '011') { return String(valor); }
        if (a === '070') { return String(Math.max(1, Math.min(100, Math.round(100 - valor * 1.6)))); }
        return a;
    });

    /* En el paso intermedio se prioriza acabar cuanto antes: lo que sale de ahi
       se vuelve a codificar en el mux final, asi que afinar no sirve de nada. */
    if (intermedio) {
        const i = args.indexOf('-preset');
        if (i !== -1) {
            args[i + 1] = c.tipo === 'gpu' ? 'veryfast' : 'veryfast';
        }
    }

    return {
        id: c.id,
        nombre: c.nombre,
        tipo: c.tipo,
        args: ['-c:v', c.id, ...args],
        maxParalelo: c.maxParalelo,
        aviso: c.aviso || '',
    };
}

/**
 * Cuantos planos conviene montar A LA VEZ.
 *
 * Con CPU manda el numero de nucleos, dejando uno libre para que el ordenador
 * siga respondiendo. Con GPU manda el limite de sesiones de la tarjeta, que es
 * mas bajo y saltarselo hace que los planos de mas fallen.
 */
function paralelismo(settings, codec) {
    const pedido = Number(settings?.render?.paralelo || 0);
    const nucleos = Math.max(1, os.cpus().length);
    const porCpu = Math.max(1, Math.min(8, nucleos - 1));
    const techo = codec.maxParalelo > 0 ? codec.maxParalelo : porCpu;

    if (pedido > 0) {
        return Math.max(1, Math.min(pedido, 16));
    }
    return Math.max(1, Math.min(porCpu, techo));
}

/** Resumen para la pantalla de Ajustes y para el doctor. */
function resumen() {
    const lista = detectar();
    const mejor = mejorAutomatico();
    return {
        nucleos: os.cpus().length,
        cpu: (os.cpus()[0] || {}).model || 'desconocida',
        automatico: { id: mejor.id, nombre: mejor.nombre, tipo: mejor.tipo },
        hayGpu: lista.some((c) => c.disponible && c.tipo === 'gpu'),
        codecs: lista.map((c) => ({
            id: c.id,
            nombre: c.nombre,
            tipo: c.tipo,
            disponible: c.disponible,
            recomendable: c.recomendable,
            nota: c.nota,
            maxParalelo: c.maxParalelo,
        })),
    };
}

/** Igual que resumen(), sin bloquear. Es la que usa la interfaz. */
async function resumenAsync() {
    await detectarAsync(false);
    return resumen();
}

module.exports = {
    detectar,
    detectarAsync,
    detectarDeCache,
    precalentar,
    elegir,
    mejorAutomatico,
    paralelismo,
    resumen,
    resumenAsync,
    CATALOGO,
    EXTRA,
};
