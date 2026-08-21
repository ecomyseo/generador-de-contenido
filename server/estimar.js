/**
 * estimar.js — cuanto va a tardar este montaje.
 *
 * POR QUE NO SE PUEDE CALCULAR "BIEN"
 * Depende de la CPU, de si hay GPU, de la resolucion, de si los planos llevan
 * fondo desenfocado, de si hay que quemar rotulos... Cualquier formula fija
 * seria mentira en la mitad de las maquinas.
 *
 * ASI QUE SE MIDE
 * Cada montaje anota cuanto ha tardado de verdad por segundo de video, y eso
 * alimenta la estimacion del siguiente. La primera vez el numero sale de una
 * tabla aproximada y se avisa de que es un calculo a ojo; a partir del segundo
 * montaje en la misma maquina, con el mismo codificador y la misma resolucion,
 * el numero es tuyo y acierta.
 *
 * Se guardan como mucho las ultimas 20 medidas de cada combinacion y se usa la
 * MEDIANA, no la media: un montaje que se quedo esperando porque el usuario
 * abrio otra cosa no debe estropear la estimacion.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');

const FICHERO = 'rendimiento.json';
const MAX_MUESTRAS = 20;

/* Punto de partida cuando todavia no hay medidas propias: segundos de trabajo
   por segundo de video terminado, a 1080p. Salen de medir en un portatil Intel
   m3 de dos nucleos, que es de lo mas lento que se va a encontrar, asi que la
   primera estimacion peca de pesimista. Mejor eso que prometer diez minutos y
   tardar una hora. */
const BASE = {
    gpu: 0.55,
    cpu: 2.20,
};

function fichero() {
    const { DATA_DIR } = require('./config');
    return path.join(DATA_DIR, FICHERO);
}

function leer() {
    try {
        return JSON.parse(fs.readFileSync(fichero(), 'utf8'));
    } catch (err) {
        return {};
    }
}

function escribir(datos) {
    try {
        fs.mkdirSync(path.dirname(fichero()), { recursive: true });
        fs.writeFileSync(fichero(), JSON.stringify(datos, null, 2));
    } catch (err) { /* sin historico se estima con la tabla base */ }
}

/** Una clave por combinacion que cambia el rendimiento de verdad. */
function clave(codecId, formato, conQuemado) {
    return `${codecId}|${formato.width}x${formato.height}|${conQuemado ? 'quemado' : 'directo'}`;
}

function mediana(nums) {
    const orden = nums.slice().sort((a, b) => a - b);
    const m = Math.floor(orden.length / 2);
    return orden.length % 2 ? orden[m] : (orden[m - 1] + orden[m]) / 2;
}

/**
 * Apunta lo que ha tardado un montaje que YA ha terminado.
 *
 * @param {number} segundosVideo  duracion del episodio
 * @param {number} segundosReales lo que ha costado montarlo
 */
function apuntar({ codecId, formato, conQuemado, segundosVideo, segundosReales }) {
    if (!(segundosVideo > 0) || !(segundosReales > 0)) {
        return;
    }
    const datos = leer();
    const k = clave(codecId, formato, conQuemado);
    datos[k] = datos[k] || [];
    datos[k].push(Number((segundosReales / segundosVideo).toFixed(4)));
    if (datos[k].length > MAX_MUESTRAS) {
        datos[k] = datos[k].slice(-MAX_MUESTRAS);
    }
    escribir(datos);
}

/** Texto legible: "unos 25 minutos", "algo mas de 2 horas". */
function reloj(segundos) {
    const s = Math.round(segundos);
    if (s < 90) { return 'menos de dos minutos'; }
    if (s < 3600) { return `unos ${Math.round(s / 60)} minutos`; }
    const h = s / 3600;
    if (h < 1.25) { return 'alrededor de una hora'; }
    if (h < 10) { return `unas ${h.toFixed(1).replace('.', ',')} horas`; }
    return `mas de ${Math.floor(h)} horas`;
}

/**
 * Cuanto va a tardar.
 *
 * @param {number} segundosVideo   duracion total del episodio
 * @param {number} yaHechos        segundos de video ya montados y reutilizables
 * @returns {{segundos:number, texto:string, medido:boolean, porSegundo:number}}
 */
function estimar({ codec, formato, conQuemado, segundosVideo, paralelo, yaHechos = 0 }) {
    const datos = leer();
    const k = clave(codec.id, formato, conQuemado);
    const muestras = datos[k] || [];

    let porSegundo;
    let medido = false;
    if (muestras.length >= 2) {
        porSegundo = mediana(muestras);
        medido = true;
    } else {
        /* Sin historico: tabla base, corregida por resolucion. El coste sube
           con los pixeles, no con la duracion. */
        const pix = (formato.width * formato.height) / (1920 * 1080);
        porSegundo = BASE[codec.tipo === 'gpu' ? 'gpu' : 'cpu'] * pix;
        /* Quemar rotulos o subtitulos obliga a recodificar el episodio ENTERO
           una segunda vez. */
        if (conQuemado) { porSegundo *= 1.6; }
        /* Y lo de arriba es con un solo plano a la vez. */
        porSegundo /= Math.max(1, paralelo || 1);
    }

    const pendiente = Math.max(0, segundosVideo - yaHechos);
    const segundos = pendiente * porSegundo;

    return {
        segundos,
        texto: reloj(segundos),
        medido,
        porSegundo,
        muestras: muestras.length,
    };
}

module.exports = { estimar, apuntar, reloj, clave, BASE };
