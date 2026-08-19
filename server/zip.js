/**
 * zip.js — escritor de ZIP sin dependencias.
 *
 * Se escribe a mano por dos razones: no arrastrar una libreria por una sola
 * cosa, y controlar el formato (separadores "/", y ALMACENADO en vez de
 * comprimido para PNG/JPG/MP4, que ya vienen comprimidos y volver a
 * comprimirlos solo quema CPU sin ahorrar nada).
 *
 * Los ficheros grandes se copian por trozos: un proyecto puede tener cientos de
 * megas de video y no caben en memoria de golpe.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

/* ------------------------------------------------------------------ CRC32 -- */

const TABLA_CRC = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        }
        t[n] = c;
    }
    return t;
})();

function crc32(buffer, previo = 0) {
    let c = ~previo;
    for (let i = 0; i < buffer.length; i++) {
        c = TABLA_CRC[(c ^ buffer[i]) & 0xFF] ^ (c >>> 8);
    }
    return ~c >>> 0;
}

/** CRC de un fichero grande, leyendolo por trozos. */
function crc32File(file) {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(1024 * 512);
    let crc = 0;
    try {
        for (;;) {
            const leidos = fs.readSync(fd, buf, 0, buf.length, null);
            if (leidos <= 0) {
                break;
            }
            crc = crc32(buf.subarray(0, leidos), crc);
        }
    } finally {
        fs.closeSync(fd);
    }
    return crc;
}

/* ------------------------------------------------------------------ fecha -- */

function fechaDos(d) {
    const fecha = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
    return { fecha: fecha & 0xFFFF, hora: hora & 0xFFFF };
}

/* Formatos que ya vienen comprimidos: volver a comprimirlos no ahorra. */
const YA_COMPRIMIDO = /\.(png|jpe?g|webp|gif|mp4|mov|mkv|webm|mp3|m4a|ogg|aac|flac|zip|gz|7z|rar|woff2?)$/i;

const LIMITE_ZIP32 = 4 * 1024 * 1024 * 1024 - 64 * 1024 * 1024; // margen de seguridad

/**
 * Crea un ZIP.
 * @param {Array<{name:string, file?:string, data?:Buffer}>} entradas
 */
function createZip(entradas, destino, { onProgress } = {}) {
    const salida = fs.openSync(destino, 'w');
    const central = [];
    let offset = 0;
    let escritos = 0;

    const escribir = (buf) => {
        fs.writeSync(salida, buf, 0, buf.length);
        offset += buf.length;
        if (offset > LIMITE_ZIP32) {
            fs.closeSync(salida);
            try { fs.unlinkSync(destino); } catch (e) { /* nada */ }
            throw new Error('El proyecto pasa de 4 GB y el formato ZIP normal no da para tanto. '
                + 'Exporta con la opcion "Solo lo necesario" (sin los videos ya montados ni las '
                + 'variantes de imagen descartadas).');
        }
    };

    try {
        for (const entrada of entradas) {
            const nombre = entrada.name.split(path.sep).join('/');
            const nombreBuf = Buffer.from(nombre, 'utf8');
            const stat = entrada.file ? fs.statSync(entrada.file) : null;
            const { fecha, hora } = fechaDos(stat ? stat.mtime : new Date());

            let metodo = 0;
            let datos = null;
            let crc = 0;
            let tamOriginal = 0;
            let tamComprimido = 0;
            const grande = stat && stat.size > 8 * 1024 * 1024;

            if (entrada.data) {
                tamOriginal = entrada.data.length;
                crc = crc32(entrada.data);
                const comprimir = !YA_COMPRIMIDO.test(nombre) && tamOriginal > 256;
                datos = comprimir ? zlib.deflateRawSync(entrada.data, { level: 6 }) : entrada.data;
                metodo = comprimir && datos.length < tamOriginal ? 8 : 0;
                if (metodo === 0) {
                    datos = entrada.data;
                }
                tamComprimido = datos.length;
            } else if (grande || YA_COMPRIMIDO.test(nombre)) {
                // Se almacena tal cual y se copia por trozos.
                tamOriginal = stat.size;
                crc = crc32File(entrada.file);
                metodo = 0;
                tamComprimido = tamOriginal;
            } else {
                const contenido = fs.readFileSync(entrada.file);
                tamOriginal = contenido.length;
                crc = crc32(contenido);
                datos = zlib.deflateRawSync(contenido, { level: 6 });
                metodo = datos.length < tamOriginal ? 8 : 0;
                if (metodo === 0) {
                    datos = contenido;
                }
                tamComprimido = datos.length;
            }

            const offsetLocal = offset;

            const local = Buffer.alloc(30);
            local.writeUInt32LE(0x04034b50, 0);
            local.writeUInt16LE(20, 4);              // version necesaria
            local.writeUInt16LE(0x0800, 6);          // nombres en UTF-8
            local.writeUInt16LE(metodo, 8);
            local.writeUInt16LE(hora, 10);
            local.writeUInt16LE(fecha, 12);
            local.writeUInt32LE(crc, 14);
            local.writeUInt32LE(tamComprimido, 18);
            local.writeUInt32LE(tamOriginal, 22);
            local.writeUInt16LE(nombreBuf.length, 26);
            local.writeUInt16LE(0, 28);
            escribir(local);
            escribir(nombreBuf);

            if (datos) {
                escribir(datos);
            } else {
                // Copia por trozos: no cabe en memoria.
                const fd = fs.openSync(entrada.file, 'r');
                const buf = Buffer.alloc(1024 * 512);
                try {
                    for (;;) {
                        const leidos = fs.readSync(fd, buf, 0, buf.length, null);
                        if (leidos <= 0) {
                            break;
                        }
                        escribir(buf.subarray(0, leidos));
                    }
                } finally {
                    fs.closeSync(fd);
                }
            }

            central.push({ nombreBuf, metodo, hora, fecha, crc, tamComprimido, tamOriginal, offsetLocal });
            escritos += 1;
            if (onProgress && escritos % 15 === 0) {
                onProgress(escritos, entradas.length, offset);
            }
        }

        /* Directorio central */
        const inicioCentral = offset;
        for (const e of central) {
            const cab = Buffer.alloc(46);
            cab.writeUInt32LE(0x02014b50, 0);
            cab.writeUInt16LE(20, 4);
            cab.writeUInt16LE(20, 6);
            cab.writeUInt16LE(0x0800, 8);
            cab.writeUInt16LE(e.metodo, 10);
            cab.writeUInt16LE(e.hora, 12);
            cab.writeUInt16LE(e.fecha, 14);
            cab.writeUInt32LE(e.crc, 16);
            cab.writeUInt32LE(e.tamComprimido, 20);
            cab.writeUInt32LE(e.tamOriginal, 24);
            cab.writeUInt16LE(e.nombreBuf.length, 28);
            cab.writeUInt16LE(0, 30);
            cab.writeUInt16LE(0, 32);
            cab.writeUInt16LE(0, 34);
            cab.writeUInt16LE(0, 36);
            cab.writeUInt32LE(0, 38);
            cab.writeUInt32LE(e.offsetLocal, 42);
            escribir(cab);
            escribir(e.nombreBuf);
        }
        const tamCentral = offset - inicioCentral;

        const fin = Buffer.alloc(22);
        fin.writeUInt32LE(0x06054b50, 0);
        fin.writeUInt16LE(0, 4);
        fin.writeUInt16LE(0, 6);
        fin.writeUInt16LE(central.length, 8);
        fin.writeUInt16LE(central.length, 10);
        fin.writeUInt32LE(tamCentral, 12);
        fin.writeUInt32LE(inicioCentral, 16);
        fin.writeUInt16LE(0, 20);
        escribir(fin);
    } finally {
        try { fs.closeSync(salida); } catch (e) { /* ya cerrado */ }
    }

    return { file: destino, entries: central.length, size: offset };
}

/* ---------------------------------------------------------------- lectura -- */

/**
 * Extrae un ZIP a una carpeta. Se apoya en el lector que ya existe.
 */
function extractZip(zipFile, destino, { onProgress } = {}) {
    const { readZip } = require('./extract');
    const entradas = readZip(fs.readFileSync(zipFile));
    fs.mkdirSync(destino, { recursive: true });

    const raiz = path.resolve(destino);
    let hechos = 0;
    const saltados = [];

    for (const [nombre, leer] of entradas) {
        /* ZIP-SLIP: un .gcproj puede venir de cualquier sitio (de un correo, de
           un USB) y llevar rutas como "../../.." para escribir fuera. Se filtra
           por texto Y ADEMAS se comprueba la ruta ya resuelta, que es lo unico
           que no se puede burlar con codificaciones raras. */
        const limpio = nombre.replace(/\\/g, '/').replace(/^\/+/, '');
        if (!limpio || limpio.includes('..') || /^[a-zA-Z]:/.test(limpio)) {
            saltados.push(nombre);
            continue;
        }
        const salida = path.resolve(raiz, limpio.split('/').join(path.sep));
        if (salida !== raiz && !salida.startsWith(raiz + path.sep)) {
            saltados.push(nombre);
            continue;
        }
        if (limpio.endsWith('/')) {
            fs.mkdirSync(salida, { recursive: true });
            continue;
        }
        fs.mkdirSync(path.dirname(salida), { recursive: true });
        fs.writeFileSync(salida, leer());
        hechos += 1;
        if (onProgress && hechos % 15 === 0) {
            onProgress(hechos, entradas.size);
        }
    }
    return { entries: hechos, saltados };
}

module.exports = { createZip, extractZip, crc32 };
