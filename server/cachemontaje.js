/**
 * cachemontaje.js — no rehacer lo que no ha cambiado.
 *
 * EL PROBLEMA
 * Cada montaje borraba la carpeta de trabajo entera y volvia a codificar los
 * 200 planos, aunque solo se hubiera cambiado la imagen de uno. Y si el
 * ordenador se apagaba en el plano 180, se empezaba de cero.
 *
 * LA IDEA
 * Un segmento es DETERMINISTA: sale de una imagen (o varias, o un clip), una
 * duracion, un movimiento de camara, un lienzo y unos ajustes de codificacion.
 * Con las mismas entradas sale el mismo fichero. Asi que se guarda una huella
 * de esas entradas junto al segmento, y si la huella coincide y el fichero
 * sigue ahi, se reutiliza.
 *
 * LO PELIGROSO, Y COMO SE EVITA
 * Una cache mal invalidada es de lo peor que puede pasar aqui: entrega un
 * episodio con un plano viejo y NADIE se entera, porque el video sale entero y
 * sin errores. Por eso la huella incluye TODO lo que puede cambiar el
 * resultado, y ante la duda se prefiere rehacer:
 *
 *   - los ficheros de origen, por ruta, TAMANO y fecha de modificacion
 *   - la duracion, el movimiento de camara y el tipo de plano
 *   - el lienzo (un mismo plano en 16:9 y en 9:16 son dos ficheros distintos)
 *   - los ajustes que tocan la imagen: fps, encaje, Ken Burns, zoom, fundido
 *   - el CODIFICADOR ya resuelto, con sus argumentos: cambiar de libx264 a
 *     Quick Sync cambia el fichero, aunque el plano sea identico
 *   - si es un paso intermedio o la entrega final
 *
 * Y hay una VERSION: al tocar el motor de montaje se sube, y toda la cache
 * anterior queda invalidada de golpe. Es la red de seguridad para cuando se
 * cambie algo y no se caiga en la cuenta de que afectaba a la huella.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * SUBIR ESTO al tocar cualquier cosa que cambie como sale un segmento:
 * kenBurnsFilter, fitFilter, fondoBorroso, el encadenado de varias imagenes,
 * los argumentos del codificador... Si se cambia el motor y no se sube, la
 * cache serviria segmentos hechos con el motor viejo.
 */
const VERSION = 3;

const MANIFIESTO = 'montaje.json';

/** Huella barata de un fichero: no se lee el contenido, que puede pesar mucho. */
function huellaFichero(file) {
    try {
        const st = fs.statSync(file);
        return `${path.basename(file)}:${st.size}:${Math.round(st.mtimeMs)}`;
    } catch (err) {
        return 'no-esta';
    }
}

function sha(texto) {
    return crypto.createHash('sha1').update(texto).digest('hex').slice(0, 16);
}

/** Huella del SEGMENTO DE VIDEO de un plano. */
function huellaVideo({ shot, duration, source, settings, formato, codec, intermediate }) {
    const r = settings.render || {};
    const fuentes = source
        ? (source.type === 'imagenes'
            ? source.files.map(huellaFichero).join('|')
            : huellaFichero(source.file))
        : 'negro';

    return sha(JSON.stringify([
        VERSION,
        source ? source.type : 'negro',
        fuentes,
        Number(duration).toFixed(3),
        shot ? (shot.camera || '') : '',
        shot ? (shot.kind || 'photo') : 'photo',
        formato.width, formato.height,
        r.fps, r.fit, r.kenBurns, r.kenBurnsZoom, r.transition, r.transitionDuration, r.imageFade,
        /* El codificador YA RESUELTO con sus argumentos. Cambiar de libx264 a
           Quick Sync produce un fichero distinto aunque el plano sea el mismo. */
        codec ? codec.args.join(' ') : '',
        Boolean(intermediate),
    ]));
}

/** Huella del SEGMENTO DE AUDIO de un plano. */
function huellaAudio({ voiceFile, duration, padStart, soundFile, soundVolume }) {
    return sha(JSON.stringify([
        VERSION,
        voiceFile ? huellaFichero(voiceFile) : 'sin-voz',
        Number(duration).toFixed(3),
        Number(padStart || 0).toFixed(3),
        soundFile ? huellaFichero(soundFile) : 'sin-efecto',
        Number(soundVolume || 0).toFixed(3),
    ]));
}

/* ------------------------------------------------------------ manifiesto -- */

function leer(buildDir) {
    const f = path.join(buildDir, MANIFIESTO);
    if (!fs.existsSync(f)) {
        return { version: VERSION, video: {}, audio: {} };
    }
    try {
        const m = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (m.version !== VERSION) {
            /* El motor ha cambiado desde la ultima vez: todo lo guardado se
               hizo con otro codigo y no vale. */
            return { version: VERSION, video: {}, audio: {} };
        }
        m.video = m.video || {};
        m.audio = m.audio || {};
        return m;
    } catch (err) {
        return { version: VERSION, video: {}, audio: {} };
    }
}

function guardar(buildDir, m) {
    try {
        fs.writeFileSync(path.join(buildDir, MANIFIESTO), JSON.stringify(m, null, 2));
    } catch (err) { /* sin manifiesto se rehace todo la proxima vez: no es grave */ }
}

/**
 * Se puede reutilizar lo que hay guardado para este indice?
 *
 * Se comprueba la huella Y que el fichero siga existiendo y no este vacio: un
 * fichero de cero bytes es lo que deja un montaje que se corto a media
 * codificacion, y reutilizarlo tumbaria el concatenado mucho mas adelante con
 * un error que no dice nada.
 */
function sirve(buildDir, m, tipo, index, huella) {
    const guardado = (m[tipo] || {})[String(index)];
    if (!guardado || guardado.huella !== huella) {
        return null;
    }
    const file = path.join(buildDir, guardado.file);
    try {
        if (fs.statSync(file).size > 1024) {
            return file;
        }
    } catch (err) { /* no esta */ }
    return null;
}

function anotar(m, tipo, index, huella, file) {
    m[tipo] = m[tipo] || {};
    m[tipo][String(index)] = { huella, file: path.basename(file) };
}

/**
 * Borra de la carpeta de trabajo lo que ya no sirve, y SOLO eso.
 *
 * Antes se vaciaba entera al empezar cada montaje. Se conservan los segmentos
 * que el manifiesto dice que siguen valiendo, y se tira el resto: los
 * intermedios grandes (video.mp4, las pistas de audio, el MP4 final) se
 * rehacen siempre y ocupan cientos de megas.
 */
function limpiar(buildDir, conservar) {
    const salvados = new Set(conservar.map((f) => path.basename(f)));
    salvados.add(MANIFIESTO);
    let borrados = 0;
    let liberado = 0;
    for (const nombre of fs.readdirSync(buildDir)) {
        if (salvados.has(nombre)) { continue; }
        const f = path.join(buildDir, nombre);
        try {
            const st = fs.statSync(f);
            if (st.isDirectory()) { continue; }
            liberado += st.size;
            fs.unlinkSync(f);
            borrados += 1;
        } catch (err) { /* fichero en uso: se sobreescribira luego */ }
    }
    return { borrados, liberado };
}

/** Ficheros que el manifiesto dice que siguen valiendo. */
function vigentes(buildDir, m) {
    const out = [];
    for (const tipo of ['video', 'audio']) {
        for (const k of Object.keys(m[tipo] || {})) {
            const f = path.join(buildDir, m[tipo][k].file);
            if (fs.existsSync(f)) { out.push(f); }
        }
    }
    return out;
}

module.exports = {
    VERSION,
    huellaVideo,
    huellaAudio,
    leer,
    guardar,
    sirve,
    anotar,
    limpiar,
    vigentes,
};
