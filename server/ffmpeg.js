/**
 * ffmpeg.js — motor de montaje: Ken Burns, concatenacion, mezcla de audio con
 * ducking de musica, rotulos ASS y subtitulos SRT.
 *
 * Toda la sincronia sale del audio: la duracion de cada plano es la duracion
 * de su locucion mas los silencios de entrada/salida. Nada se estira a mano.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

/**
 * Localiza ffmpeg/ffprobe. En modo empaquetado (.exe) no existe node_modules:
 * los binarios se distribuyen en la carpeta bin/ junto al ejecutable.
 * Orden: variable de entorno -> bin/ junto al .exe -> node_modules -> PATH.
 */
function locateBinary(name, envVar, resolveFromModules) {
    const fromEnv = (process.env[envVar] || '').trim();
    if (fromEnv && fs.existsSync(fromEnv)) {
        return fromEnv;
    }

    const exeName = process.platform === 'win32' ? name + '.exe' : name;
    const candidates = [
        path.join(path.dirname(process.execPath), 'bin', exeName),
        path.join(path.dirname(process.execPath), exeName),
    ];
    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
            return candidate;
        }
    }

    if (!process.pkg) {
        try {
            const fromModules = resolveFromModules();
            if (fromModules && fs.existsSync(fromModules)) {
                return fromModules;
            }
        } catch (err) { /* no instalado: se cae al PATH */ }
    }

    return exeName; // ultima opcion: que lo resuelva el PATH del sistema
}

const FFMPEG = locateBinary('ffmpeg', 'FFMPEG_PATH', () => require('ffmpeg-static'));
const FFPROBE = locateBinary('ffprobe', 'FFPROBE_PATH', () => require('ffprobe-static').path);

/* ------------------------------------------------------------------ base -- */

/* Si ffmpeg no da senales de vida en este tiempo, se le mata.
   Un plano puede tardar minutos de verdad —un still de tres minutos con Ken
   Burns son miles de fotogramas—, asi que el corte NO puede ir por tiempo
   total: va por tiempo SIN AVANZAR. Mientras siga produciendo fotogramas, se
   le deja trabajar el rato que haga falta. */
const SIN_AVANZAR_MS = 4 * 60 * 1000;

/* Por debajo de este ritmo de zoom (% del encuadre por segundo) el movimiento
   de camara no se percibe. Ver el motivo y la medicion en renderShotVideo.
   Con el zoom por defecto (1.16) el umbral cae en planos de mas de ~107 s. */
const MIN_ZOOM_POR_SEGUNDO = 0.15;

/**
 * Lanza un binario y espera.
 *
 * `onProgress(segundos)` recibe por donde va ffmpeg dentro del fichero que esta
 * escribiendo. Sale de `-progress pipe:1`, que escribe pares clave=valor en la
 * salida estandar. NO se saca de `time=` del stderr: esa linea solo aparece con
 * el nivel de log por defecto, y aqui se usa `-loglevel warning`, asi que el
 * progreso no llegaba NUNCA. De ahi que un plano largo pareciera colgado.
 */
function run(bin, args, { cwd, onLog, onProgress, vigilar = false } = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn(bin, args, { cwd, windowsHide: true });
        let stderr = '';
        let ultimaSenal = Date.now();
        let vigilante = null;
        let muerto = false;

        const cerrarVigilante = () => {
            if (vigilante) { clearInterval(vigilante); vigilante = null; }
        };
        if (vigilar) {
            vigilante = setInterval(() => {
                if (Date.now() - ultimaSenal < SIN_AVANZAR_MS) { return; }
                muerto = true;
                cerrarVigilante();
                try { child.kill('SIGKILL'); } catch (err) { /* ya no estaba */ }
            }, 15000);
        }

        child.stderr.on('data', (chunk) => {
            const text = chunk.toString();
            ultimaSenal = Date.now();
            stderr += text;
            if (stderr.length > 40000) {
                stderr = stderr.slice(-20000);
            }
        });

        let stdout = '';
        let resto = '';
        child.stdout.on('data', (c) => {
            const text = c.toString();
            ultimaSenal = Date.now();
            stdout += text;
            if (!onProgress) { return; }
            /* `-progress` escribe bloques de `clave=valor` por linea. Interesa
               `out_time_us` (microsegundos ya escritos). Puede llegar partido
               entre dos trozos, de ahi el `resto`. */
            resto += text;
            const lineas = resto.split(/\r?\n/);
            resto = lineas.pop() || '';
            for (const l of lineas) {
                const m = /^out_time_us=(\d+)$/.exec(l.trim());
                if (m) { onProgress(Number(m[1]) / 1e6); }
            }
        });

        child.on('error', (err) => { cerrarVigilante(); reject(err); });
        child.on('close', (code) => {
            cerrarVigilante();
            if (muerto) {
                reject(new Error(
                    `ffmpeg se ha quedado bloqueado: ${Math.round(SIN_AVANZAR_MS / 60000)} minutos `
                    + 'sin avanzar ni un fotograma, asi que lo he cortado.\n\n'
                    + 'Casi siempre es una imagen corrupta o enorme en ese plano: borrala con la "x" '
                    + 'y vuelve a montar.\n' + stderr.slice(-1500)));
                return;
            }
            if (code === 0) {
                resolve({ stdout, stderr });
            } else {
                reject(new Error(`ffmpeg salio con codigo ${code}\n${stderr.slice(-3000)}`));
            }
        });
    });
}

/** Segundos a "3 min" / "1 h 20 min" / "45 s". Para decir cuanto queda. */
function reloj(segundos) {
    const s = Math.max(0, Math.round(segundos));
    if (s < 90) { return `${s} s`; }
    const min = Math.round(s / 60);
    if (min < 60) { return `${min} min`; }
    return `${Math.floor(min / 60)} h ${min % 60} min`;
}

function ffmpeg(args, opts) {
    const o = opts || {};
    /* `-progress pipe:1` y `-nostats` van SIEMPRE: es lo unico que permite
       saber por donde va y, de paso, distinguir "lento" de "colgado". */
    return run(FFMPEG,
        ['-hide_banner', '-loglevel', 'warning', '-nostats', '-progress', 'pipe:1', '-y'].concat(args),
        Object.assign({ vigilar: true }, o));
}

async function probeDuration(file) {
    if (!file || !fs.existsSync(file)) {
        return 0;
    }
    const { stdout } = await run(FFPROBE, [
        '-v', 'error',
        '-show_entries', 'format=duration',
        '-of', 'default=noprint_wrappers=1:nokey=1',
        file,
    ]);
    const value = parseFloat(String(stdout).trim());
    return Number.isFinite(value) ? value : 0;
}

async function checkTools() {
    const out = { ffmpeg: FFMPEG, ffprobe: FFPROBE, ok: false, version: '' };
    try {
        const { stdout, stderr } = await run(FFMPEG, ['-version']);
        out.version = String(stdout || stderr).split('\n')[0];
        out.ok = true;
    } catch (err) {
        out.error = err.message;
    }
    return out;
}

/* -------------------------------------------------------------- Ken Burns -- */

/**
 * Traduce la indicacion de camara del guion (doc 04) a un movimiento real.
 */
function cameraMove(cameraText, index) {
    const t = String(cameraText || '').toLowerCase();

    /* EL ORDEN DE ESTAS LINEAS ES LO QUE HACE QUE FUNCIONEN.
       Las dos direcciones que se nombran ENTERAS van primero. Antes, el atajo
       `pan.*derecha` estaba en la misma linea que "izquierda a derecha", y
       "paneo DE DERECHA a izquierda" lo cazaba —lleva "pan" y lleva "derecha"—,
       asi que un barrido de derecha a izquierda se montaba justo al reves de lo
       que pedia el guion. Igual pasaba con "dolly-out": no estaba en ninguna
       lista, caia al alternador del final y salia un movimiento al azar,
       teniendo "dolly-in" reconocido desde el principio. */

    // Alejarse. Va antes que acercarse: "dolly-out" no debe caer en el "in".
    if (/pull-?back|pull-?out|dolly[\s-]?out|zoom[\s-]?out|retroceso|aleja/.test(t)) return 'zoomout';
    if (/dolly[\s-]?in|push[\s-]?in|zoom[\s-]?in|acerca|avance/.test(t)) return 'zoomin';

    // Barridos: primero las frases que dicen de donde A donde.
    if (/derecha a izquierda|right to left/.test(t)) return 'panleft';
    if (/izquierda a derecha|left to right/.test(t)) return 'panright';
    if (/pan.*izquierd|pan.*left/.test(t)) return 'panleft';
    if (/pan.*derech|pan.*right/.test(t)) return 'panright';

    if (/tilt ascendente|hacia el cielo|tilt[\s-]?up|asciende|hacia arriba/.test(t)) return 'tiltup';
    if (/tilt descendente|tilt[\s-]?down|desciende|hacia el suelo|hacia abajo/.test(t)) return 'tiltdown';
    if (/orbita|órbita|orbit/.test(t)) return 'zoomin';
    if (/parallax|fija|estatic/.test(t)) return 'zoomin';
    // Sin indicacion: alterna para que no se note repeticion.
    return ['zoomin', 'panright', 'zoomout', 'panleft', 'tiltup', 'zoomin'][index % 6];
}

/**
 * Construye el filtro zoompan. Se evitan comas dentro de las expresiones para
 * no tener que escapar el filtergraph.
 */
/**
 * Avance del movimiento, de 0 a 1, con entrada y salida SUAVES.
 *
 * El movimiento era lineal: arrancaba de golpe, iba a velocidad constante y
 * paraba en seco. Una camara de verdad no hace eso — acelera al empezar y
 * frena al acabar—, y la diferencia se nota aunque no se sepa decir por que.
 *
 * La curva es la del coseno: (1 - cos(pi*t)) / 2. Vale 0 en t=0 y 1 en t=1,
 * igual que la lineal, asi que el encuadre inicial y el final NO cambian: solo
 * cambia como se llega de uno a otro. Se escribe con `on/N` porque zoompan no
 * conoce el tiempo, solo el numero de fotograma.
 *
 * OJO: sin comas dentro, que el filtergraph las usa de separador y habria que
 * escaparlas por todas partes.
 */
function avanceSuave(n) {
    return `(1-cos(PI*on/${n}))/2`;
}

function kenBurnsFilter(move, frames, width, height, zoomAmount, suave) {
    const z = Number(zoomAmount) || 1.16;
    const n = Math.max(2, frames - 1);
    /* `t` es cuanto se ha avanzado: lineal o con la curva. */
    const t = suave === false ? `on/${n}` : avanceSuave(n);
    // Solo hace falta ampliar lo que se va a recortar con el zoom, no el doble:
    // asi el zoompan trabaja con la mitad de pixeles y el montaje va al doble.
    const factor = Math.min(2, Math.max(1.25, z * 1.12));
    const bw = Math.round((width * factor) / 2) * 2;
    const bh = Math.round((height * factor) / 2) * 2;
    const big = `scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh}`;
    const cx = "'iw/2-(iw/zoom/2)'";
    const cy = "'ih/2-(ih/zoom/2)'";
    let zExpr = `'1+${(z - 1).toFixed(4)}*${t}'`;
    let xExpr = cx;
    let yExpr = cy;

    switch (move) {
        case 'zoomout':
            zExpr = `'${z.toFixed(4)}-${(z - 1).toFixed(4)}*${t}'`;
            break;
        case 'panright':
            zExpr = `'${z.toFixed(4)}'`;
            xExpr = `'(iw-iw/zoom)*${t}'`;
            break;
        case 'panleft':
            zExpr = `'${z.toFixed(4)}'`;
            xExpr = `'(iw-iw/zoom)*(1-${t})'`;
            break;
        case 'tiltup':
            zExpr = `'${z.toFixed(4)}'`;
            yExpr = `'(ih-ih/zoom)*(1-${t})'`;
            break;
        case 'tiltdown':
            zExpr = `'${z.toFixed(4)}'`;
            yExpr = `'(ih-ih/zoom)*${t}'`;
            break;
        default:
            break;
    }

    return `${big},zoompan=z=${zExpr}:x=${xExpr}:y=${yExpr}:d=1:s=${width}x${height}:fps=${'FPS'}`;
}

/* -------------------------------------------------------- orientaciones -- */

/** Formatos de salida. `both` genera los dos ficheros. */
const FORMATOS = {
    horizontal: { id: 'horizontal', width: 1920, height: 1080, aspect: '16:9', sufijo: '_16x9', nombre: 'YouTube (horizontal)' },
    vertical: { id: 'vertical', width: 1080, height: 1920, aspect: '9:16', sufijo: '_9x16', nombre: 'Shorts / TikTok / Reels (vertical)' },
    cuadrado: { id: 'cuadrado', width: 1080, height: 1080, aspect: '1:1', sufijo: '_1x1', nombre: 'Instagram (cuadrado)' },
};

function formatosDe(orientation) {
    if (orientation === 'both') {
        return [FORMATOS.horizontal, FORMATOS.vertical];
    }
    if (orientation === 'todos') {
        return [FORMATOS.horizontal, FORMATOS.vertical, FORMATOS.cuadrado];
    }
    return [FORMATOS[orientation] || FORMATOS.horizontal];
}

/**
 * Encaja una imagen de una proporcion en un lienzo de otra.
 *
 *   cover  recorta para llenar. Solo vale si las proporciones se parecen.
 *   blur   ajusta entera y rellena con una copia ampliada y desenfocada.
 *          Es el acabado estandar de Shorts/Reels y NO pierde encuadre.
 *   pad    ajusta entera con barras de color solido. Para capturas de
 *          pantalla: recortar una interfaz seria perder informacion.
 */
/* Cuanto se encoge el fondo ANTES de desenfocarlo.
   El fondo va a quedar irreconocible de todas formas, asi que calcular el
   desenfoque a tamano completo es tirar el tiempo: un gaussiano cuesta,
   aproximadamente, area x sigma. A un cuarto de lado son 16 veces menos area,
   y con sigma/4 el resultado es indistinguible a simple vista. */
const BLUR_DIV = 4;
const BLUR_SIGMA = 28;

/** Cadena que fabrica el fondo borroso a partir de una entrada, en pequeno. */
function fondoBorroso(entrada, salida, W, H, extra) {
    const w = Math.round(W / BLUR_DIV / 2) * 2;
    const h = Math.round(H / BLUR_DIV / 2) * 2;
    return `[${entrada}]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},`
        + `gblur=sigma=${(BLUR_SIGMA / BLUR_DIV).toFixed(2)},eq=brightness=-0.18:saturation=0.7,`
        + `scale=${W}:${H}${extra || ''}[${salida}]`;
}

/**
 * Encaja la imagen en el lienzo.
 *
 * `fondoDe` es la etiqueta de una SEGUNDA entrada de la que sacar el fondo
 * borroso. Solo se usa con material fijo, y es la diferencia entre calcular el
 * desenfoque una vez o mil ochocientas: ver el comentario de renderShotVideo.
 */
function fitFilter(entrada, salida, { width, height, mode, fondoDe, fps, sufijo }) {
    const W = width;
    const H = height;
    /* Las etiquetas intermedias llevan sufijo porque un plano puede encadenar
       VARIAS imagenes, y cada una arma su propia cadena dentro del mismo
       filtergraph: sin esto, la segunda redefinia [bg] y [fg] de la primera y
       ffmpeg se plantaba con "filter label already used". */
    const s = sufijo === undefined || sufijo === null ? '' : String(sufijo);
    const BG = 'bg' + s;
    const FG = 'fg' + s;
    const BGSRC = 'bgsrc' + s;
    const FGSRC = 'fgsrc' + s;
    if (mode === 'cover') {
        return `[${entrada}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}[${salida}]`;
    }
    if (mode === 'pad') {
        return `[${entrada}]scale=${W}:${H}:force_original_aspect_ratio=decrease,`
            + `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x0b0e14[${salida}]`;
    }

    /* blur, con el fondo congelado: la imagen no cambia en todo el plano, asi
       que el desenfoque se calcula UNA vez y `loop` reparte ese mismo
       fotograma. El fondo deja de acompanar al Ken Burns, pero esta borroso
       hasta ser una mancha: el movimiento no se ve.
       OJO: `loop=-1` da un flujo INFINITO. Lo cortan el `shortest=1` del
       overlay y el `-t` de la salida; quitar cualquiera de los dos cuelga
       ffmpeg para siempre. */
    if (fondoDe) {
        return fondoBorroso(fondoDe, BG, W, H,
            `,loop=loop=-1:size=1:start=0,fps=${fps || 30},setsar=1`) + ';'
            + `[${entrada}]scale=${W}:${H}:force_original_aspect_ratio=decrease[${FG}];`
            + `[${BG}][${FG}]overlay=(W-w)/2:(H-h)/2:shortest=1[${salida}]`;
    }

    /* blur sobre material que SI cambia (un clip de video): el fondo hay que
       rehacerlo cada fotograma, pero al menos se hace en pequeno. */
    return `[${entrada}]split=2[${BGSRC}][${FGSRC}];`
        + fondoBorroso(BGSRC, BG, W, H) + ';'
        + `[${FGSRC}]scale=${W}:${H}:force_original_aspect_ratio=decrease[${FG}];`
        + `[${BG}][${FG}]overlay=(W-w)/2:(H-h)/2[${salida}]`;
}

/**
 * Decide como encajar segun el material y el lienzo.
 */
function decideFit({ kind, sourceAspect, targetAspect, preferido }) {
    /* Una captura de pantalla NUNCA se recorta, ni aunque se pida a mano: se
       perderia parte de la interfaz, que es justo lo que el video ensena.
       Esta comprobacion va ANTES que la preferencia; si iba despues, poner
       "recortar" en Ajustes cortaba tambien las capturas, en contra de lo que
       la propia pantalla de Ajustes promete. */
    if (kind === 'screenshot') {
        return Math.abs(sourceAspect - targetAspect) < 0.02 ? 'cover' : 'pad';
    }
    if (preferido && preferido !== 'auto') {
        return preferido;
    }

    const diferencia = Math.abs(sourceAspect - targetAspect) / Math.max(sourceAspect, targetAspect);
    if (diferencia < 0.12) {
        return 'cover';           // practicamente la misma proporcion
    }

    // 4:3 en 16:9 y parecidos: recortar quita poco y llena la pantalla.
    const mismaOrientacion = (sourceAspect >= 1) === (targetAspect >= 1);
    if (mismaOrientacion && diferencia < 0.35) {
        return 'cover';
    }

    /* VERTICAL dentro de un lienzo HORIZONTAL: se RECORTA.
       Rellenando, el contenido queda en una franja central que ocupa un tercio
       de la pantalla y los dos lados son fondo borroso: se ve pobre y se
       desperdicia el video entero. Recortando por el centro se pierde alto,
       pero lo que queda llena la pantalla. */
    if (sourceAspect < 1 && targetAspect > 1) {
        return 'cover';
    }

    /* Al reves —horizontal dentro de un lienzo vertical— NO se recorta: de un
       16:9 solo sobrevive un 32% del ancho, y eso parte por la mitad casi
       cualquier encuadre. Ademas, en redes el fondo borroso es el lenguaje
       normal del formato y nadie lo lee como un defecto. */
    return 'blur';
}

/* ---------------------------------------------------- segmentos de video -- */

/**
 * Genera el clip de un plano con la duracion exacta que pide el audio.
 */
async function renderShotVideo({ shot, duration, index, source, buildDir, settings, formato, intermediate, onLog }) {
    const r = settings.render;
    let F = formato || FORMATOS.horizontal;

    /* En BORRADOR se monta a un tercio de lado: nueve veces menos pixeles que
       mover por toda la cadena de filtros. Se conserva la PROPORCION, que es lo
       que decide como se encaja cada imagen; si se cambiara, el borrador
       ensenaria un encuadre distinto del que va a salir y no serviria de nada. */
    if (r.borrador) {
        const w = Math.round(F.width / 3 / 2) * 2;
        const h = Math.round(F.height / 3 / 2) * 2;
        F = Object.assign({}, F, { width: w, height: h });
    }

    /* A que resolucion trabaja el Ken Burns.
       Se midio (scripts/bench-kb.js): bajarla de 1920 al ancho de salida da un
       31% de velocidad pero cuesta unos 8 puntos de VMAF, porque hacerlo
       grande y reducir despues actua de supermuestreo y sale mas nitido. En el
       montaje BUENO no compensa. En el BORRADOR si: ahi lo que se mira es el
       ritmo, no la nitidez, y sin esto el borrador apenas ganaba tiempo porque
       el zoompan seguia moviendo los mismos pixeles. */
    const escalaKB = r.borrador ? 1 / 3 : 1;

    const W = F.width;
    const H = F.height;

    /* Si al final se van a quemar rotulos/subtitulos, todo el video se vuelve a
       codificar en el mux: los segmentos solo son un paso intermedio y se
       generan rapido y casi sin perdida. Si no, este es el encode definitivo.

       NOTA: se probo `ultrafast` para el intermedio, pensando que se ganaria
       tiempo al ser material que se tira. Medido a 1080p, un plano de 60 s pasa
       de 31,5 s a 29,7 s (un 6 %) pero el fichero temporal pasa de 3,9 MB a
       21,6 MB. En un episodio de media hora eso son 650 MB de temporales para
       ahorrar un minuto. No compensa: se queda en `veryfast`. */
    /* El codificador ya NO va escrito a mano. codecs.js prueba cuales
       funcionan de verdad en esta maquina y devuelve el que toca con sus
       argumentos: la escala de calidad no es la misma en libx264, en Quick
       Sync, en NVENC o en Media Foundation, y ahi se traduce.

       Medido en un portatil Intel m3 (2 nucleos a 1,1 GHz) sobre 6 s de
       documental a 1080p: libx264 -preset medium tarda 20,6 s con VMAF 96,3;
       h264_qsv tarda 2,2 s con VMAF 94,8. Nueve veces mas rapido por punto y
       medio de VMAF, que esta muy por encima del umbral en el que se nota. */
    const codec = require('./codecs').elegir(settings, intermediate);
    const out = path.join(buildDir, `seg_${String(index + 1).padStart(3, '0')}.mp4`);
    const fade = (r.transition === 'fade' || r.transition === 'white')
        ? Number(r.transitionDuration) || 0.45
        : 0;
    const fps = Number(r.fps) || 30;
    const frames = Math.max(2, Math.round(duration * fps));

    const kind = shot && shot.kind === 'screenshot' ? 'screenshot' : 'photo';
    const targetAspect = W / H;

    let args;
    let filtros;

    if (source && source.type === 'video') {
        const sa = source.aspect || (16 / 9);
        const fit = decideFit({ kind, sourceAspect: sa, targetAspect, preferido: (shot && shot.fit) || r.fit });
        args = ['-stream_loop', '-1', '-i', source.file, '-t', duration.toFixed(3)];
        filtros = `[0:v]fps=${fps},setsar=1[src];` + fitFilter('src', 'fitted', { width: W, height: H, mode: fit });
    } else if (source && source.type === 'imagenes' && (source.files || []).length > 1) {
        /* VARIAS IMAGENES EN UN MISMO PLANO, encadenadas con fundido.
           Un bloque de narracion largo sobre una sola foto se hace pesado; con
           tres o cuatro imagenes que se funden entre si, el mismo audio se
           sostiene solo.

           LA CUENTA. Con N imagenes, N-1 fundidos de F segundos y un total de
           D, cada imagen tiene que durar:

               d = (D + (N-1)*F) / N

           porque cada fundido SOLAPA dos imagenes y se come F segundos del
           total. Y el fundido k empieza en k*(d-F). Si esta cuenta se hace mal
           el plano no dura lo que debe y el episodio entero se desincroniza,
           que es lo unico que este programa no se puede permitir. */
        const files = source.files;
        const N = files.length;
        const aspects = source.aspects || files.map(() => source.aspect || (16 / 9));

        let F = Number(r.imageFade);
        if (!Number.isFinite(F) || F <= 0) { F = 0.8; }
        /* El fundido no puede comerse la imagen entera: con planos cortos y
           muchas imagenes, un fundido largo dejaria cada foto en nada. */
        F = Math.max(0.15, Math.min(F, (duration / N) * 0.6));

        const d = (duration + (N - 1) * F) / N;
        const paso = d - F;

        args = [];
        const partes = [];
        let entrada = 0;

        for (let k = 0; k < N; k++) {
            const sa = aspects[k] || (16 / 9);
            const fit = decideFit({ kind, sourceAspect: sa, targetAspect, preferido: (shot && shot.fit) || r.fit });
            const kbW = Math.round((sa >= 1 ? 1920 : 1080 * sa) * escalaKB / 2) * 2;
            const kbH = Math.round(kbW / sa / 2) * 2;

            args.push('-loop', '1', '-framerate', String(fps), '-t', d.toFixed(3), '-i', files[k]);
            const iFoto = entrada;
            entrada += 1;

            let fondoDe = null;
            if (fit === 'blur') {
                args.push('-i', files[k]);      // un solo fotograma, para el fondo
                fondoDe = entrada + ':v';
                entrada += 1;
            }

            /* Cada imagen lleva un movimiento distinto: si todas hacen el mismo
               zoom, el encadenado parece un fallo de reproduccion. */
            const kbFrames = Math.max(2, Math.round(d * fps));
            const conMovimiento = r.kenBurns && kind !== 'screenshot';
            const kb = conMovimiento
                ? kenBurnsFilter(cameraMove(shot && shot.camera, index * 3 + k), kbFrames, kbW, kbH, Number(r.kenBurnsZoom), r.kenBurnsSuave !== false)
                    .replace('fps=FPS', `fps=${fps}`)
                : `scale=${kbW}:${kbH}:force_original_aspect_ratio=decrease,fps=${fps}`;

            partes.push(`[${iFoto}:v]${kb},setsar=1[src${k}];`
                + fitFilter('src' + k, 'p' + k, { width: W, height: H, mode: fit, fondoDe, fps, sufijo: k }));
        }

        /* Encadenado: p0 con p1, el resultado con p2, y asi. */
        let anterior = 'p0';
        for (let k = 1; k < N; k++) {
            const destino = k === N - 1 ? 'fitted' : `x${k}`;
            /* El tipo de transicion es configurable. xfade trae mas de
               cuarenta; aqui se dejan las que quedan bien con material fijo:
               las de barrido rapido marean con fotos que ya llevan Ken Burns.
               Si se pide una que no existe, se usa el fundido de siempre. */
            const TRANSICIONES = new Set(['fade', 'fadeblack', 'fadewhite', 'dissolve',
                'wipeleft', 'wiperight', 'wipeup', 'wipedown',
                'slideleft', 'slideright', 'circleopen', 'circleclose',
                'radial', 'smoothleft', 'smoothright', 'pixelize']);
            const pedida = String(r.imageTransition || 'fade');
            const tipo = TRANSICIONES.has(pedida) ? pedida : 'fade';
            partes.push(`[${anterior}][p${k}]xfade=transition=${tipo}:duration=${F.toFixed(3)}:offset=${(k * paso).toFixed(3)}[${destino}]`);
            anterior = destino;
        }
        filtros = partes.join(';');
    } else if (source && source.type === 'image') {
        const sa = source.aspect || (16 / 9);
        const fit = decideFit({ kind, sourceAspect: sa, targetAspect, preferido: (shot && shot.fit) || r.fit });

        // El Ken Burns se hace SOBRE LA PROPORCION ORIGINAL y despues se encaja
        // en el lienzo. Al reves (recortar primero) se pierde encuadre.
        const kbW = Math.round((sa >= 1 ? 1920 : 1080 * sa) * escalaKB / 2) * 2;
        const kbH = Math.round(kbW / sa / 2) * 2;

        /* Una CAPTURA de pantalla se monta QUIETA. El Ken Burns, por suave que
           sea, recorta: con zoom 1.05 se pierde un 5 % de los bordes, y en una
           interfaz eso significa comerse un boton o media palabra. Ademas, el
           espectador tiene que poder LEERLA. */
        const esCaptura = kind === 'screenshot';

        /* Y se quita cuando el movimiento ES IMPERCEPTIBLE.
           Lo que se nota no es el zoom total sino la VELOCIDAD: un 16 % en 8
           segundos son 2 % por segundo y se ve; el mismo 16 % repartido en tres
           minutos y medio son 0,076 % por segundo, que no lo ve nadie. Por
           debajo del umbral el zoompan no aporta NADA y cuesta caro: medido a
           1920x1080, un plano de 60 s tarda 30,9 s con Ken Burns y 20,6 s sin
           el, un 50 % mas. (A 1280x720 la diferencia se diluye, de ahi que una
           medicion anterior a esa resolucion no la viera.)
           En un documental esto no salta nunca: hace falta un plano de mas de
           dos minutos. Salta en un podcast conversacional montado en video,
           donde cada bloque de dialogo son tres o cuatro minutos sobre una sola
           imagen — que es justo donde el montaje se hacia eterno. */
        const zoom = Number(r.kenBurnsZoom) || 1.16;
        const porSegundo = duration > 0 ? ((zoom - 1) * 100) / duration : 99;
        const imperceptible = porSegundo < MIN_ZOOM_POR_SEGUNDO;

        const conMovimiento = r.kenBurns && !esCaptura && !imperceptible;
        if (r.kenBurns && !esCaptura && imperceptible && onLog) {
            onLog(`plano de ${Math.round(duration)} s: sin Ken Burns. `
                + `El zoom quedaria en ${porSegundo.toFixed(3)} % por segundo, que no se ve, `
                + 'y cuesta un 50 % mas de tiempo de montaje.');
        }
        const kb = conMovimiento
            ? kenBurnsFilter(cameraMove(shot.camera, index), frames, kbW, kbH, Number(r.kenBurnsZoom), r.kenBurnsSuave !== false)
                .replace('fps=FPS', `fps=${fps}`)
            : `scale=${kbW}:${kbH}:force_original_aspect_ratio=decrease,fps=${fps}`;

        args = ['-loop', '1', '-framerate', String(fps), '-t', duration.toFixed(3), '-i', source.file];

        /* El encaje "blur" —una foto horizontal en un lienzo vertical— era, con
           diferencia, lo mas caro del montaje: `gblur` con sigma 28 a 1080x1920
           es un nucleo de 84 px de radio, y se aplicaba a CADA fotograma. En un
           plano de 60 s son 1800 desenfoques... de la misma imagen fija, todos
           identicos.

           Se le pasa la imagen una SEGUNDA vez como entrada suelta (un solo
           fotograma, sin -loop) para desenfocarla una unica vez.
           Medido a 1080x1920 sobre 10 s de video: 28,2 s antes, 17,0 s ahora.
           Que es MENOS de lo que costaba el mismo plano sin fondo borroso
           (19,5 s): el desenfoque ha dejado de costar. */
        let fondoDe = null;
        if (fit === 'blur') {
            args.push('-i', source.file);   // entrada 1: la MISMA imagen, un solo fotograma
            fondoDe = '1:v';
        }
        filtros = `[0:v]${kb},setsar=1[src];`
            + fitFilter('src', 'fitted', { width: W, height: H, mode: fit, fondoDe, fps });
    } else {
        // Sin material: tarjeta negra, para no romper el montaje.
        args = ['-f', 'lavfi', '-i', `color=c=0x0b0e14:s=${W}x${H}:r=${fps}`, '-t', duration.toFixed(3)];
        filtros = `[0:v]setsar=1[fitted]`;
    }

    let cola = '[fitted]';
    let post = 'format=yuv420p';
    if (fade > 0 && duration > fade * 2.2) {
        /* A que color se funde. El blanco funciona en material luminoso y en
           videos cortos; el negro es lo clasico de documental.
           NO es un fundido encadenado entre planos: eso obligaria a solapar
           los segmentos, y aqui la duracion de cada plano la manda la locucion.
           Solaparlos desincronizaria el episodio entero. */
        const color = r.transition === 'white' ? ':c=white' : '';
        post = `fade=t=in:st=0:d=${fade.toFixed(2)}${color},`
            + `fade=t=out:st=${(duration - fade).toFixed(2)}:d=${fade.toFixed(2)}${color},` + post;
    }
    const filterComplex = `${filtros};${cola}${post}[vout]`;

    /* Se avisa POR DONDE VA y CUANTO QUEDA.
       Un plano de tres minutos tarda varios minutos en codificarse, y sin esto
       la pantalla se queda con "Plano 7/9" fija y parece colgada. Es justo lo
       que pasa al montar un podcast conversacional en video: nueve planos de
       tres o cuatro minutos cada uno.
       Solo se informa cada 10 %, para no llenar el log. */
    const empezo = Date.now();
    let ultimoPct = -1;
    const onProgress = onLog && duration > 8
        ? (seg) => {
            const pct = Math.min(100, Math.round((seg / duration) * 100));
            if (pct < ultimoPct + 10 || pct < 5) { return; }
            ultimoPct = pct;
            const transcurrido = (Date.now() - empezo) / 1000;
            const quedan = Math.round((transcurrido / (pct / 100)) - transcurrido);
            onLog(`montando... ${pct}%` + (quedan > 5 ? ` (quedan ~${reloj(quedan)})` : ''));
        }
        : null;

    await ffmpeg(args.concat([
        '-an',
        '-filter_complex', filterComplex,
        '-map', '[vout]',
        '-t', duration.toFixed(3),
        '-r', String(fps),
        ...codec.args,
        '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        out,
    ]), { onLog, onProgress });

    return out;
}

/** Proporcion de un fichero de imagen o video. */
async function probeAspect(file) {
    try {
        const { stdout } = await run(FFPROBE, [
            '-v', 'error', '-select_streams', 'v:0',
            '-show_entries', 'stream=width,height',
            '-of', 'csv=p=0:s=x', file,
        ]);
        const [w, h] = String(stdout).trim().split('x').map(Number);
        if (w > 0 && h > 0) {
            return w / h;
        }
    } catch (err) { /* se usa el valor por defecto */ }
    return 16 / 9;
}

/* ---------------------------------------------------- segmentos de audio -- */

/**
 * Pista de audio de un plano: la voz, y debajo el efecto de sonido si lo hay.
 *
 * El efecto va MUY por debajo (18% por defecto) y en bucle si es mas corto que
 * el plano: es ambiente, no un golpe. Si sonara al mismo nivel que la voz, se
 * comeria la narracion, que es justo lo que no puede pasar.
 */
/**
 * Cuanto silencio hay al principio de un audio, en segundos.
 *
 * POR QUE HACE FALTA
 * Los proveedores de voz a veces devuelven medio segundo de nada antes de la
 * primera palabra. Como aqui la duracion del plano sale de la duracion del
 * audio, ese silencio se suma al que ya pone el programa: el plano arranca
 * mudo mas rato del previsto y, plano tras plano, el episodio se va haciendo
 * mas lento sin que se sepa por que.
 *
 * Se usa `silencedetect`, que es la herramienta de ffmpeg para esto. Si no se
 * puede medir se devuelve 0: no recortar nada es SIEMPRE seguro, recortar de
 * mas se come el principio de la frase.
 */
async function silencioInicial(file) {
    if (!file || !fs.existsSync(file)) {
        return 0;
    }
    try {
        /* Se usa spawn DIRECTO y no el ayudante `ffmpeg()`: ese lleva un
           vigilante de cuatro minutos pensado para codificaciones largas, y
           para una sonda de medio segundo se queda esperando a que avance
           algo que ya ha terminado. Aqui basta con leer el stderr y cortar
           a los 20 segundos. */
        const { spawn } = require('child_process');
        const salida = await new Promise((resolve) => {
            let texto = '';
            const p = spawn(FFMPEG, ['-hide_banner', '-i', file,
                '-af', 'silencedetect=noise=-45dB:d=0.15', '-f', 'null', '-'],
                { stdio: ['ignore', 'ignore', 'pipe'] });
            const corte = setTimeout(() => { try { p.kill(); } catch (e) { /* ya murio */ } resolve(texto); }, 20000);
            p.stderr.on('data', (d) => { texto += String(d); });
            p.on('error', () => { clearTimeout(corte); resolve(''); });
            p.on('close', () => { clearTimeout(corte); resolve(texto); });
        });

        /* Solo interesa un silencio que empiece EN EL CERO: uno a mitad de
           frase es una pausa del locutor y hay que respetarla. */
        const inicio = /silence_start:\s*(-?[\d.]+)/.exec(salida);
        const fin = /silence_end:\s*([\d.]+)/.exec(salida);
        if (!inicio || !fin) { return 0; }
        if (Math.abs(Number(inicio[1])) > 0.05) { return 0; }
        const cuanto = Number(fin[1]);
        if (!Number.isFinite(cuanto) || cuanto <= 0.05) { return 0; }
        /* Nunca mas de dos segundos: por encima de eso lo raro es el audio, y
           recortar a ciegas se comeria contenido. */
        return Math.min(2, cuanto);
    } catch (err) {
        return 0;
    }
}

/**
 * Quita el silencio del principio de una locucion, EN EL SITIO.
 *
 * DONDE SE LLAMA Y POR QUE AHI
 * Justo despues de generar la voz, ANTES de medir su duracion. Es lo unico
 * que cuadra: la duracion del plano sale de la duracion del audio, asi que si
 * se recortara en el montaje, la duracion guardada ya no valdria y el plano
 * quedaria con el silencio movido al final en vez de eliminado.
 *
 * Devuelve cuanto ha recortado, o 0 si no habia nada que recortar.
 */
async function recortarSilencioInicial(file, onLog) {
    const cuanto = await silencioInicial(file);
    if (cuanto < 0.12) {
        return 0;    // menos de eso no se nota y no compensa recodificar
    }
    const temporal = file + '.recortado' + path.extname(file);
    try {
        await ffmpeg(['-y', '-ss', cuanto.toFixed(3), '-i', file, '-c', 'copy', temporal], { onLog });
        /* -c copy corta por el fotograma clave mas cercano y en audio puede
           quedarse corto. Se comprueba que lo que sale tenga sentido antes de
           reemplazar el original: mejor no recortar que entregar un audio roto. */
        const nueva = await probeDuration(temporal);
        if (!(nueva > 0.2)) {
            fs.unlinkSync(temporal);
            return 0;
        }
        fs.unlinkSync(file);
        fs.renameSync(temporal, file);
        return cuanto;
    } catch (err) {
        try { fs.unlinkSync(temporal); } catch (e) { /* ni existia */ }
        return 0;
    }
}

async function renderShotAudio({ voiceFile, duration, padStart, index, buildDir, soundFile, soundVolume = 0.18, onLog, recortarSilencio }) {
    const out = path.join(buildDir, `aud_${String(index + 1).padStart(3, '0')}.wav`);
    const conEfecto = soundFile && fs.existsSync(soundFile);

    if (conEfecto) {
        const delayMs = Math.max(0, Math.round(padStart * 1000));
        const vol = Math.min(1, Math.max(0, Number(soundVolume) || 0.18));
        const args = ['-i', soundFile];
        const filtros = [];
        if (voiceFile && fs.existsSync(voiceFile)) {
            args.unshift('-i', voiceFile);
            filtros.push(`[0:a]aresample=48000,adelay=${delayMs}:all=1,apad[voz]`);
            filtros.push(`[1:a]aresample=48000,aloop=loop=-1:size=2e9,volume=${vol}[sfx]`);
            filtros.push('[voz][sfx]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[mix]');
        } else {
            filtros.push(`[0:a]aresample=48000,aloop=loop=-1:size=2e9,volume=${vol},apad[mix]`);
        }
        try {
            await ffmpeg(args.concat([
                '-filter_complex', filtros.join(';'),
                '-map', '[mix]',
                '-t', duration.toFixed(3),
                '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
                out,
            ]), { onLog });
            return out;
        } catch (err) {
            // Si el efecto da problemas se entrega la voz limpia: mejor eso que
            // perder el plano entero por un sonido de ambiente.
            if (onLog) { onLog('AVISO: fallo al mezclar el efecto de sonido, se usa solo la voz.'); }
        }
    }

    if (voiceFile && fs.existsSync(voiceFile)) {
        const delayMs = Math.max(0, Math.round(padStart * 1000));
        await ffmpeg([
            '-i', voiceFile,
            '-af', `aresample=48000,adelay=${delayMs}:all=1,apad`,
            '-t', duration.toFixed(3),
            '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
            out,
        ], { onLog });
    } else {
        await ffmpeg([
            '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
            '-t', duration.toFixed(3),
            '-c:a', 'pcm_s16le',
            out,
        ], { onLog });
    }
    return out;
}

/* ------------------------------------------------------------- concatenar -- */

/**
 * Adapta un clip de careta al lienzo del episodio.
 *
 * POR QUE NO SE PUEDE CONCATENAR TAL CUAL
 * La careta la trae el usuario: puede venir a otra resolucion, a otros fps,
 * con audio estereo o mono, o sin audio. `concat` exige que TODO coincida
 * exactamente; si no, o falla o —peor— saca un video con la imagen partida a
 * mitad. Asi que se normaliza a lo mismo que los segmentos del episodio.
 *
 * Si no tiene audio se le pone silencio: un tramo sin pista de audio en medio
 * de un concat desincroniza todo lo que viene detras.
 */
async function normalizarCareta({ file, salida, formato, settings, onLog }) {
    const r = settings.render;
    const F = formato;
    const fps = Number(r.fps) || 30;
    const codec = require('./codecs').elegir(settings, true);

    const dur = await probeDuration(file);
    if (!(dur > 0.2)) {
        throw new Error('La careta "' + path.basename(file) + '" no parece un video valido.');
    }

    /* La careta se encaja SIN recortar: es material acabado del usuario y
       comerse los bordes le estropearia el diseno. Barras si hacen falta. */
    const args = [
        '-i', file,
        /* Segunda entrada: silencio, por si el clip no trae audio. `-shortest`
           mas abajo lo corta a la duracion del video. */
        '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
        '-filter_complex',
        `[0:v]scale=${F.width}:${F.height}:force_original_aspect_ratio=decrease,`
        + `pad=${F.width}:${F.height}:(ow-iw)/2:(oh-ih)/2:color=black,`
        + `fps=${fps},setsar=1,format=yuv420p[v]`,
        '-map', '[v]',
        /* Si el clip trae audio se usa el suyo; si no, el silencio. El '?' hace
           que no falle cuando 0:a no existe. */
        '-map', '0:a?',
        '-map', '1:a',
        '-filter_complex', '[0:a?][1:a]amerge=inputs=2,aformat=sample_fmts=s16:sample_rates=48000:channel_layouts=stereo[a]',
    ];

    /* La mezcla de arriba solo vale si HAY audio en el clip. Se prueba primero
       lo simple y se cae a lo otro: mas facil de seguir que detectar pistas. */
    const simple = [
        '-i', file,
        '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
        '-filter_complex',
        `[0:v]scale=${F.width}:${F.height}:force_original_aspect_ratio=decrease,`
        + `pad=${F.width}:${F.height}:(ow-iw)/2:(oh-ih)/2:color=black,`
        + `fps=${fps},setsar=1,format=yuv420p[v]`,
        '-map', '[v]', '-map', '0:a:0',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
        ...codec.args, '-pix_fmt', 'yuv420p', '-shortest', salida,
    ];
    const mudo = [
        '-i', file,
        '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
        '-filter_complex',
        `[0:v]scale=${F.width}:${F.height}:force_original_aspect_ratio=decrease,`
        + `pad=${F.width}:${F.height}:(ow-iw)/2:(oh-ih)/2:color=black,`
        + `fps=${fps},setsar=1,format=yuv420p[v]`,
        '-map', '[v]', '-map', '1:a',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
        ...codec.args, '-pix_fmt', 'yuv420p', '-t', dur.toFixed(3), salida,
    ];
    void args;

    try {
        await ffmpeg(['-y'].concat(simple), { onLog });
    } catch (err) {
        if (onLog) { onLog('la careta no trae audio: se le pone silencio'); }
        await ffmpeg(['-y'].concat(mudo), { onLog });
    }
    return { file: salida, duracion: await probeDuration(salida) };
}

async function concatFiles(files, outFile, buildDir, { audio = false, onLog } = {}) {
    const listName = audio ? 'concat_audio.txt' : 'concat_video.txt';
    const listPath = path.join(buildDir, listName);

    /* Se comprueba que TODOS estan antes de escribir la lista.
       La lista va por nombre de fichero con `cwd` en la carpeta de montaje, asi
       que si falta uno ffmpeg responde `Impossible to open 'pod_001.wav'` y sale
       con 4294967294, que no le dice nada a nadie. Mejor decir cual falta y
       donde tendria que estar. */
    const faltan = files.filter((f) => !fs.existsSync(f));
    if (faltan.length) {
        throw new Error(
            `Faltan ${faltan.length} de ${files.length} segmentos de montaje en ${buildDir}.\n`
            + `El primero es "${path.basename(faltan[0])}".\n\n`
            + 'Suele ser que el antivirus ha borrado o bloqueado ficheros de la carpeta de '
            + 'material mientras se montaba. Vuelve a darle a montar: lo que falte se rehace.');
    }
    if (!files.length) {
        throw new Error('No hay ningun segmento que unir.');
    }

    const body = files.map((f) => `file '${path.basename(f).replace(/'/g, "'\\''")}'`).join('\n');
    fs.writeFileSync(listPath, body + '\n', 'utf8');

    const codec = audio ? ['-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2'] : ['-c', 'copy'];
    await ffmpeg([
        '-f', 'concat', '-safe', '0', '-i', listName,
    ].concat(codec).concat([path.basename(outFile)]), { cwd: buildDir, onLog });
    return outFile;
}

/**
 * Pega varios audios en uno solo (MP3).
 *
 * Se usa para los planos con VARIAS VOCES: cada personaje se locuta por su lado
 * y aqui se unen en el orden del guion. Los ficheros pueden venir de rutas
 * distintas, asi que se listan por ruta absoluta con `-safe 0` en vez de por
 * nombre, que es lo que hace `concatFiles`.
 *
 * Se RECODIFICA a mp3 en vez de copiar: los trozos pueden venir de proveedores
 * distintos, con frecuencias de muestreo distintas, y `-c copy` produciria un
 * fichero con la duracion mal calculada.
 */
async function concatAudio(files, outFile, { onLog } = {}) {
    if (!files.length) {
        throw new Error('No hay audios que unir.');
    }
    if (files.length === 1) {
        fs.copyFileSync(files[0], outFile);
        return outFile;
    }
    const dir = path.dirname(outFile);
    fs.mkdirSync(dir, { recursive: true });
    const listPath = path.join(dir, `concat_voces_${Date.now()}.txt`);
    const body = files.map((f) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n');
    fs.writeFileSync(listPath, body + '\n', 'utf8');
    try {
        await ffmpeg([
            '-f', 'concat', '-safe', '0', '-i', listPath,
            '-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '44100', '-ac', '1',
            outFile,
        ], { onLog });
    } finally {
        try { fs.unlinkSync(listPath); } catch (err) { /* da igual */ }
    }
    return outFile;
}

/* ------------------------------------------------------------ mezcla audio -- */

/**
 * Cadena de normalizacion de SONORIDAD.
 *
 * POR QUE IMPORTA MAS DE LO QUE PARECE
 * YouTube, Spotify y compania normalizan TODO lo que subes a un objetivo fijo
 * —YouTube a unos -14 LUFS—. Si tu episodio sale mas bajo, la plataforma lo
 * sube, y con el sube tambien el ruido de fondo y la respiracion. Si sale mas
 * alto, lo baja y pierde pegada. En los dos casos el resultado es peor que si
 * hubiera salido ya en su sitio.
 *
 * Es de las cosas que mas separan un canal que suena profesional de uno que
 * no, y cuesta un filtro.
 *
 *   I    sonoridad integrada objetivo, en LUFS
 *   TP   pico real maximo (-1.5 dBTP deja aire para el recodificado a AAC,
 *        que puede pasarse de 0 y distorsionar aunque el WAV no lo hiciera)
 *   LRA  rango dinamico permitido
 */
function cadenaSonoridad(r) {
    if (r && r.loudnorm === false) {
        return null;
    }
    const I = Number(r && r.loudnormI);
    const objetivo = Number.isFinite(I) && I < 0 ? I : -14;
    return `loudnorm=I=${objetivo}:TP=-1.5:LRA=11`;
}

async function mixAudio({ voiceTrack, musicFile, total, outFile, settings, onLog }) {
    const r = settings.render;
    const sonoridad = cadenaSonoridad(r);

    if (!musicFile || !fs.existsSync(musicFile)) {
        /* Sin musica no habia nada que mezclar y se copiaba la voz tal cual.
           Ahora igual, pero pasando por la normalizacion: un episodio sin
           musica tambien tiene que salir al nivel que espera la plataforma. */
        if (!sonoridad) {
            fs.copyFileSync(voiceTrack, outFile);
            return outFile;
        }
        await ffmpeg([
            '-i', voiceTrack,
            '-af', `aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,${sonoridad}`,
            '-t', total.toFixed(3),
            '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
            outFile,
        ], { onLog });
        return outFile;
    }
    const vol = Number(r.musicVolume) || 0.14;
    const fadeOut = Math.max(0, total - 3);

    const musicChain = [
        'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo',
        `volume=${vol}`,
        `atrim=0:${total.toFixed(3)}`,
        'asetpts=N/SR/TB',
        'afade=t=in:st=0:d=2',
        `afade=t=out:st=${fadeOut.toFixed(2)}:d=3`,
    ].join(',');

    /* La normalizacion va AL FINAL, despues de mezclar y limitar: lo que hay
       que dejar en su sitio es el resultado, no cada pieza por separado. */
    const cola = sonoridad ? ',' + sonoridad : '';

    let filter;
    if (r.musicDuck) {
        filter =
            `[1:a]${musicChain}[m];` +
            `[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,asplit=2[v1][v2];` +
            `[m][v1]sidechaincompress=threshold=0.035:ratio=7:attack=15:release=400[md];` +
            `[md][v2]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95${cola}[a]`;
    } else {
        filter =
            `[1:a]${musicChain}[m];` +
            `[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[v];` +
            `[v][m]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95${cola}[a]`;
    }

    await ffmpeg([
        '-i', voiceTrack,
        '-stream_loop', '-1', '-i', musicFile,
        '-filter_complex', filter,
        '-map', '[a]',
        '-t', total.toFixed(3),
        '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
        outFile,
    ], { onLog });

    return outFile;
}

/* ------------------------------------------------------- rotulos y subs -- */

function tc(seconds) {
    const s = Math.max(0, seconds);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return { h, m, sec };
}

function assTime(seconds) {
    const { h, m, sec } = tc(seconds);
    return `${h}:${String(m).padStart(2, '0')}:${sec.toFixed(2).padStart(5, '0')}`;
}

function srtTime(seconds) {
    const { h, m, sec } = tc(seconds);
    const whole = Math.floor(sec);
    const ms = Math.round((sec - whole) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

/**
 * Rotulos en ASS: serif dorada abajo a la izquierda, con desvanecido,
 * segun la biblia de produccion (§3).
 */
function buildTitlesAss(timeline, settings, formato) {
    const r = settings.render;
    const F = formato || FORMATOS.horizontal;
    const rot = require('./rotulos');

    /* DISENO DEL ROTULO. Antes solo habia uno —dorado, con remate, abajo—
       escrito a fuego: vale para un documental y desentona en todo lo demas.
       Si el que se pide no existe se usa el de siempre, que es lo que habia. */
    const d = rot.DISENOS[r.rotuloDiseno] || rot.DISENOS.documental;
    const fuente = fuenteRotulo(d.fuente(r), d.conRemate);
    const cabeza = rot.cabecera(F, [rot.estiloRotulo('Rotulo', d, F, r, fuente)]);

    const lineas = [];
    for (const item of timeline) {
        if (!item.titles || !item.titles.length) {
            continue;
        }
        const hueco = Math.max(1.5, item.duration - 0.6);
        const trozo = Math.min(5.5, hueco / item.titles.length);
        item.titles.forEach((title, i) => {
            const desde = item.start + 0.4 + i * trozo;
            const hasta = Math.min(item.start + item.duration - 0.1, desde + trozo);
            if (hasta <= desde) { return; }
            lineas.push(`Dialogue: 0,${assTime(desde)},${assTime(hasta)},Rotulo,,0,0,0,,`
                + `{\\${d.entrada}}${rot.limpio(title)}`);
        });
    }
    return cabeza.concat(lineas).join('\n') + '\n';
}

/**
 * SUBTITULOS CON RESALTE, en .ass.
 *
 * Un .srt no sabe resaltar: pinta la linea entera igual. En vertical —TikTok,
 * Reels, Shorts— lo que funciona hoy es ver la palabra que se esta diciendo
 * marcada, y eso da bastante mas retencion que un bloque de texto quieto.
 *
 * OJO CON LA SINCRONIA: aqui no hay alineamiento forzado, nadie ha escuchado
 * el audio. El tiempo de cada palabra se ESTIMA por su longitud, con un extra
 * en las que llevan puntuacion pegada porque ahi se respira. Cuadra bien en
 * frases normales y se desvia con cifras y siglas, que se leen mas despacio de
 * lo que su longitud sugiere. Para seguir la frase con la vista sobra; para
 * doblaje no valdria.
 */
function buildSubtitulosAss(timeline, settings, formato) {
    const r = settings.render;
    const F = formato || FORMATOS.horizontal;
    const rot = require('./rotulos');
    const vertical = F.width < F.height;

    const cuerpo = Math.max(16, Math.round(F.height * (vertical ? 0.036 : 0.030)));
    const seguro = rot.margenSeguro(F, r);
    const margenH = Math.round(F.width * 0.07);

    const normal = rot.ass(r.subColor || 'FFFFFF');
    const activo = rot.ass(r.subColorActivo || 'FFD84D');
    const borde = rot.ass('000000');

    const fuente = fuenteRotulo(r.subtitleFont, false);
    const estilo = `Style: Sub,${fuente},${cuerpo},${normal},${normal},${borde},&H96000000,`
        + `-1,0,0,0,100,100,0,0,1,${vertical ? 4 : 3},0,2,${margenH},${margenH},${seguro.abajo},1`;

    /* Cuantas palabras caben a la vez. En vertical la linea es estrecha y el
       cuerpo grande, asi que entran muchas menos. */
    const porGrupo = Math.max(2, Number(r.subPalabras) || (vertical ? 4 : 8));

    const lineas = [];
    for (const item of timeline) {
        const texto = rot.limpio((item.narration || []).join(' '));
        if (!texto) { continue; }

        /* El texto ocupa el audio del plano, no el plano entero: al principio
           hay un silencio antes de que empiece a hablar. */
        const desde = item.start + (Number(item.padStart) || 0);
        const dura = Math.max(0.5, (Number(item.voiceDuration) || item.duration) - 0.05);

        const palabras = rot.repartirPalabras(texto, desde, dura);
        for (const grupo of rot.agrupar(palabras, porGrupo)) {
            if (!grupo.length) { continue; }
            const gDesde = grupo[0].inicio;
            const gHasta = grupo[grupo.length - 1].fin;

            /* Una linea de dialogo POR PALABRA ACTIVA: se repite el grupo
               entero y solo cambia de color la que toca. Se probo con \k
               (karaoke de libass) y el relleno progresivo queda mas vistoso
               pero se lee peor: el ojo persigue el borde en movimiento en vez
               de la palabra. */
            grupo.forEach((p, i) => {
                const trozos = grupo.map((q, j) => (j === i
                    ? `{\\c${activo}}${q.palabra}{\\c${normal}}`
                    : q.palabra));
                lineas.push(`Dialogue: 0,${assTime(p.inicio)},${assTime(p.fin)},Sub,,0,0,0,,`
                    + trozos.join(' '));
            });
            void gDesde; void gHasta;
        }
    }

    return rot.cabecera(F, [estilo]).concat(lineas).join('\n') + '\n';
}

/**
 * Subtitulos SRT de la narracion. Reparte el tiempo del audio del plano entre
 * sus frases, proporcionalmente a la longitud de cada una.
 */
function buildNarrationSrt(timeline, { maxChars = 84 } = {}) {
    const entries = [];
    for (const item of timeline) {
        const text = (item.narration || []).join(' ').replace(/\s+/g, ' ').trim();
        if (!text || !item.voiceDuration) {
            continue;
        }
        const chunks = splitForSubtitles(text, maxChars);
        const totalChars = chunks.reduce((a, c) => a + c.length, 0) || 1;
        let cursor = item.start + item.padStart;
        for (const chunk of chunks) {
            const dur = Math.max(0.9, (chunk.length / totalChars) * item.voiceDuration);
            entries.push({ start: cursor, end: cursor + dur, text: chunk });
            cursor += dur;
        }
    }
    return entries
        .map((e, i) => `${i + 1}\n${srtTime(e.start)} --> ${srtTime(e.end)}\n${wrapTwoLines(e.text)}\n`)
        .join('\n');
}

function splitForSubtitles(text, maxChars) {
    const sentences = text.split(/(?<=[.!?…:;])\s+/).filter(Boolean);
    const out = [];
    for (const sentence of sentences) {
        if (sentence.length <= maxChars) {
            out.push(sentence);
            continue;
        }
        const words = sentence.split(/\s+/);
        let buf = '';
        for (const word of words) {
            if ((buf + ' ' + word).trim().length > maxChars) {
                if (buf) {
                    out.push(buf.trim());
                }
                buf = word;
            } else {
                buf = (buf + ' ' + word).trim();
            }
        }
        if (buf) {
            out.push(buf.trim());
        }
    }
    return out.length ? out : [text];
}

function wrapTwoLines(text) {
    if (text.length <= 46) {
        return text;
    }
    const words = text.split(' ');
    const half = Math.ceil(text.length / 2);
    let line = '';
    let i = 0;
    while (i < words.length && (line + ' ' + words[i]).trim().length <= half) {
        line = (line + ' ' + words[i]).trim();
        i += 1;
    }
    return line + '\n' + words.slice(i).join(' ');
}

/* ---------------------------------------------------------------- mux final -- */

/**
 * Posiciones de la marca de agua, en coordenadas de filtro de ffmpeg.
 * `M` es el margen; `W/H` el video y `w/h` el logo, que es como los nombra
 * el filtro `overlay`.
 */
const POSICIONES_LOGO = {
    'arriba-izquierda': 'M:M',
    'arriba-derecha': 'W-w-M:M',
    'abajo-izquierda': 'M:H-h-M',
    'abajo-derecha': 'W-w-M:H-h-M',
    centro: '(W-w)/2:(H-h)/2',
};

async function muxFinal({ videoFile, audioFile, outFile, buildDir, settings, formato, burnAss, burnSrt, logo, onLog, duracion }) {
    const r = settings.render;
    const F = formato || FORMATOS.horizontal;
    const vertical = F.width < F.height;
    const filters = [];
    if (burnAss) {
        filters.push(`ass=${path.basename(burnAss)}`);
    }
    if (burnSrt) {
        // En vertical los subtitulos suben (abajo estan los controles de la app
        // y el texto del creador) y crecen para poder leerse en el movil.
        const cuerpo = vertical ? 30 : 22;
        const margen = vertical ? 220 : 42;
        const style = `FontName=${fuenteRotulo(r.subtitleFont, false)},FontSize=${cuerpo},PrimaryColour=&H00FFFFFF,`
            + `OutlineColour=&HC8000000,BorderStyle=1,Outline=3,Shadow=0,MarginV=${margen},`
            + `MarginL=60,MarginR=60`;
        /* Un .ass trae su propio estilo dentro: pisarlo con force_style
           borraria el resalte, los colores y los margenes de zona segura, que
           es justo lo que se ha calculado al generarlo. */
        filters.push(/\.ass$/i.test(burnSrt)
            ? `subtitles=${path.basename(burnSrt)}`
            : `subtitles=${path.basename(burnSrt)}:force_style='${style}'`);
    }

    const base = [
        '-i', path.basename(videoFile),
        '-i', path.basename(audioFile),
    ];

    /* Marca de agua / logotipo. Entra como tercera entrada y se compone con
       `filter_complex`, no con `-vf`: hay que mezclar DOS flujos de video y
       `-vf` solo sabe filtrar uno. El logo se escala a un porcentaje del ancho
       del video, asi que el mismo fichero vale para 16:9 y para 9:16. */
    let complejo = null;
    if (logo && logo.file) {
        base.push('-i', path.basename(logo.file));
        const anchoLogo = Math.max(24, Math.round(F.width * (Number(logo.escala) || 0.12)));
        const margen = Math.round(F.width * 0.03);
        const pos = (POSICIONES_LOGO[logo.posicion] || POSICIONES_LOGO['abajo-derecha'])
            .replace(/M/g, String(margen));
        const opacidad = Math.min(1, Math.max(0.05, Number(logo.opacidad) || 0.85));
        const previos = filters.length ? `[0:v]${filters.join(',')}[base];` : '';
        const entradaBase = filters.length ? '[base]' : '[0:v]';
        complejo = `${previos}`
            + `[2:v]scale=${anchoLogo}:-1,format=rgba,colorchannelmixer=aa=${opacidad}[wm];`
            + `${entradaBase}[wm]overlay=${pos}:format=auto[v]`;
    }

    base.push('-map', complejo ? '[v]' : '0:v:0', '-map', '1:a:0');

    /* Este paso recodifica el episodio ENTERO, asi que es donde mas se nota
       el codificador. Ver el comentario de renderShotVideo. */
    const codecFinal = require('./codecs').elegir(settings, false);
    const recodificar = codecFinal.args.concat(['-pix_fmt', 'yuv420p']);

    let tail;
    if (complejo) {
        tail = ['-filter_complex', complejo].concat(recodificar);
    } else if (filters.length) {
        tail = ['-vf', filters.join(',')].concat(recodificar);
    } else {
        tail = ['-c:v', 'copy'];
    }

    const args = base.concat(tail).concat([
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
        '-movflags', '+faststart',
        '-shortest',
        path.basename(outFile),
    ]);

    /* Este es el paso MAS LARGO de todo el montaje cuando hay que recodificar:
       pasa entero por libx264 otra vez, y en un episodio de media hora son
       decenas de minutos. Sin decir por donde va, parece que se ha colgado. */
    const total = Number(duracion) || 0;
    const empezo = Date.now();
    let ultimoPct = -1;
    const onProgress = onLog && total > 20
        ? (seg) => {
            const pct = Math.min(100, Math.round((seg / total) * 100));
            if (pct < ultimoPct + 5 || pct < 2) { return; }
            ultimoPct = pct;
            const va = (Date.now() - empezo) / 1000;
            const quedan = Math.round((va / (pct / 100)) - va);
            onLog(`codificando... ${pct}%` + (quedan > 5 ? ` (quedan ~${reloj(quedan)})` : ''));
        }
        : null;
    if (onLog && total > 20 && (filters.length || complejo)) {
        onLog(`Se recodifica el episodio entero (${reloj(total)}) porque lleva `
            + [burnAss && 'rotulos', burnSrt && 'subtitulos', logo && 'marca de agua']
                .filter(Boolean).join(' / ')
            + `. Preset "${r.preset || 'medium'}", CRF ${r.crf || 19}.`);
    }

    try {
        await ffmpeg(args, { cwd: buildDir, onLog, onProgress });
    } catch (err) {
        if (!filters.length && !complejo) {
            throw err;
        }
        // Si libass no encuentra la fuente, o el logo da problemas, se entrega
        // el video limpio en vez de perder todo el render. El rescate parte de
        // cero: `base` puede llevar el "-map [v]" del filtro que ha fallado.
        if (onLog) {
            onLog('AVISO: fallo al quemar rotulos/subtitulos o el logo, se monta sin ellos. ' + err.message.slice(0, 200));
        }
        await ffmpeg([
            '-i', path.basename(videoFile),
            '-i', path.basename(audioFile),
            '-map', '0:v:0', '-map', '1:a:0',
            '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
            '-movflags', '+faststart', '-shortest', path.basename(outFile),
        ], { cwd: buildDir, onLog });
    }
    return outFile;
}

/* ------------------------------------------------- miniatura de YouTube -- */

/**
 * Quema un texto grande sobre una imagen y la deja lista para subir.
 *
 * Sale a 1280x720 y comprimida por debajo de 2 MB, que es el limite de YouTube.
 * El texto lleva contorno grueso y una sombra suave: sin eso, sobre un fondo
 * claro no se lee, y una miniatura que no se lee no sirve para nada.
 *
 * El texto NO lo escribe el modelo de imagen a proposito: sigue cometiendo
 * faltas, y una falta de ortografia en la miniatura hunde el video.
 */
/**
 * Busca una fuente NEGRITA en el sistema para los rotulos de miniatura.
 *
 * `drawtext` sin `fontfile` usa la fuente por defecto de fontconfig, que en
 * Windows a menudo no existe y tumba el filtro. Buscarla aqui evita que la
 * miniatura salga sin texto por un detalle de instalacion.
 */
function fuenteGruesa() {
    const candidatas = {
        win32: ['C:/Windows/Fonts/impact.ttf', 'C:/Windows/Fonts/arialbd.ttf',
            'C:/Windows/Fonts/seguibl.ttf', 'C:/Windows/Fonts/calibrib.ttf',
            'C:/Windows/Fonts/arial.ttf'],
        darwin: ['/System/Library/Fonts/Supplemental/Impact.ttf',
            '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
            '/System/Library/Fonts/Helvetica.ttc',
            '/Library/Fonts/Arial Bold.ttf'],
        linux: ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
            '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
            '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
            '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
            '/usr/share/fonts/truetype/freefont/FreeSansBold.ttf'],
    };
    const lista = candidatas[process.platform] || candidatas.linux;
    return lista.find((f) => fs.existsSync(f)) || null;
}

/**
 * Nombre de familia para los rotulos (.ass) y los subtitulos quemados.
 *
 * Georgia y Arial vienen de serie en Windows y en macOS, pero NO en la mayoria
 * de Linux. Cuando libass no encuentra la familia que le pides no avisa: usa lo
 * primero que pilla fontconfig, que puede ser cualquier cosa. Aqui se sustituye
 * solo en Linux y solo las familias que se sabe que no estan; si el usuario ha
 * escrito una suya en Ajustes, se respeta tal cual.
 */
const SOLO_WINDOWS_Y_MAC = /^(georgia|arial|helvetica|times new roman|calibri|verdana|tahoma|impact)$/i;

function fuenteRotulo(pedida, conRemate) {
    const f = String(pedida || '').trim();
    if (process.platform !== 'linux') {
        return f || (conRemate ? 'Georgia' : 'Arial');
    }
    if (!f || SOLO_WINDOWS_Y_MAC.test(f)) {
        // DejaVu esta en practicamente cualquier distribucion.
        return conRemate ? 'DejaVu Serif' : 'DejaVu Sans';
    }
    return f;
}

async function miniaturaConTexto({ entrada, salida, texto, posicion = 'izquierda', fuente, onLog }) {
    const W = 1280;
    const H = 720;
    fuente = fuente || fuenteGruesa();

    if (!texto) {
        // Sin texto: solo se ajusta el tamano y el peso.
        await ffmpeg(['-i', entrada, '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`,
            '-q:v', '3', salida], { onLog });
        return salida;
    }

    /* Se parte en lineas de 2-3 palabras: una linea larga sale diminuta al
       reducir la miniatura al tamano al que se ve de verdad. */
    const palabras = String(texto).trim().split(/\s+/);
    const lineas = [];
    for (let i = 0; i < palabras.length; i += (palabras.length > 4 ? 3 : 2)) {
        lineas.push(palabras.slice(i, i + (palabras.length > 4 ? 3 : 2)).join(' '));
    }

    const tam = lineas.length > 2 ? 92 : 118;
    const alturaBloque = lineas.length * tam * 1.15;
    const yInicio = Math.round((H - alturaBloque) / 2);
    const xExpr = posicion === 'derecha' ? `${Math.round(W * 0.52)}` : `${Math.round(W * 0.05)}`;

    /* `drawtext` interpreta la barra invertida, los dos puntos y el porcentaje.
       Las comillas simples se cambian por la tipografica: escaparlas dentro de
       un valor ya entrecomillado es una pelea que no merece la pena, y en un
       rotulo la comilla curva se ve mejor de todos modos. */
    const escapar = (t) => String(t)
        .replace(/\\/g, '\\\\')
        .replace(/:/g, '\\:')
        .replace(/%/g, '\\%')
        .replace(/'/g, '’');

    const filtros = [`scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`];

    /* Velo oscuro DEGRADADO bajo el texto: garantiza contraste pase lo que pase
       en la foto. Con `geq` sale un degradado continuo de verdad; a base de
       cajas apiladas se ven las bandas, y una caja sola deja un corte vertical
       duro en mitad de la imagen que canta al instante.

       Las comas van dentro de comillas simples: ahi ffmpeg no las trata como
       separador de filtros. */
    const ANCHO = 0.62;          // hasta donde llega el velo
    const FUERZA = 0.62;         // cuanto oscurece en el borde
    const dist = posicion === 'derecha'
        ? `max(0,1-(W-X)/(W*${ANCHO}))`
        : `max(0,1-X/(W*${ANCHO}))`;
    const factor = `(1-${FUERZA}*pow(${dist},2))`;
    const velo = `geq=r='r(X,Y)*${factor}':g='g(X,Y)*${factor}':b='b(X,Y)*${factor}'`;

    /* Respaldo por si `geq` no esta disponible en la compilacion de ffmpeg:
       franjas finas, que se notan menos que una caja pero mas que el degradado. */
    const veloFranjas = [];
    const PASOS = 48;
    const anchoTotal = Math.round(W * ANCHO);
    const paso = Math.ceil(anchoTotal / PASOS);
    for (let i = 0; i < PASOS; i++) {
        const alfa = (FUERZA * Math.pow(1 - i / PASOS, 2)).toFixed(3);
        const x = posicion === 'derecha' ? W - anchoTotal + (PASOS - 1 - i) * paso : i * paso;
        veloFranjas.push(`drawbox=x=${x}:y=0:w=${paso + 1}:h=${H}:color=black@${alfa}:t=fill`);
    }

    filtros.push(velo);

    lineas.forEach((linea, i) => {
        const y = yInicio + Math.round(i * tam * 1.15);
        const opciones = [
            `text='${escapar(linea)}'`,
            `x=${xExpr}`,
            `y=${y}`,
            `fontsize=${tam}`,
            'fontcolor=white',
            'borderw=8',
            'bordercolor=black@0.9',
            'shadowx=3', 'shadowy=3', 'shadowcolor=black@0.6',
        ];
        if (fuente) {
            // La ruta de la fuente va con barras normales y los dos puntos de
            // la unidad escapados: "C\:/Windows/Fonts/arialbd.ttf".
            opciones.push(`fontfile='${String(fuente).replace(/\\/g, '/').replace(/:/g, '\\:')}'`);
        }
        filtros.push('drawtext=' + opciones.join(':'));
    });

    /* Tres intentos, de mejor a peor, para que la miniatura salga SIEMPRE:
       degradado continuo -> franjas -> imagen limpia sin texto. */
    const conFranjas = filtros.map((f) => (f === velo ? veloFranjas : [f])).flat();
    const soloEscala = [`scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`];

    const intentos = [
        { nombre: 'degradado', vf: filtros },
        { nombre: 'franjas', vf: conFranjas },
        { nombre: 'sin texto', vf: soloEscala },
    ];
    let hecho = false;
    for (const intento of intentos) {
        try {
            await ffmpeg(['-i', entrada, '-vf', intento.vf.join(','), '-q:v', '3', salida], { onLog });
            hecho = true;
            break;
        } catch (err) {
            if (onLog) {
                onLog(`AVISO: la miniatura con ${intento.nombre} ha fallado (${err.message.slice(0, 90)}).`);
            }
        }
    }
    if (!hecho) {
        throw new Error('No he podido generar la miniatura con ffmpeg.');
    }

    /* YouTube rechaza miniaturas de mas de 2 MB: si se pasa, se recomprime. */
    let calidad = 4;
    while (fs.existsSync(salida) && fs.statSync(salida).size > 2 * 1024 * 1024 && calidad <= 12) {
        await ffmpeg(['-i', salida, '-q:v', String(calidad), '-y', salida + '.tmp.jpg'], { onLog });
        fs.renameSync(salida + '.tmp.jpg', salida);
        calidad += 3;
    }
    return salida;
}

/* --------------------------------------------------------- audio a mp3 -- */

async function toMp3(inFile, outFile, { bitrate = '192k', onLog } = {}) {
    await ffmpeg(['-i', inFile, '-c:a', 'libmp3lame', '-b:a', bitrate, '-ar', '44100', '-ac', '2', outFile], { onLog });
    return outFile;
}

module.exports = {
    FFMPEG,
    FFPROBE,
    FORMATOS,
    formatosDe,
    fitFilter,
    decideFit,
    fuenteRotulo,
    fuenteGruesa,
    kenBurnsFilter,
    avanceSuave,
    silencioInicial,
    recortarSilencioInicial,
    cadenaSonoridad,
    probeAspect,
    ffmpeg,
    probeDuration,
    checkTools,
    cameraMove,
    renderShotVideo,
    renderShotAudio,
    concatFiles,
    normalizarCareta,
    concatAudio,
    miniaturaConTexto,
    mixAudio,
    buildTitlesAss,
    buildSubtitulosAss,
    buildNarrationSrt,
    muxFinal,
    toMp3,
};
