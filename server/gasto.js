/**
 * gasto.js — contador y TOPE de gasto.
 *
 * El presupuesto de `extras.js` es una estimacion informativa: te dice lo que
 * va a costar, pero no impide nada. Esto es lo contrario: cuenta lo que se va
 * gastando de verdad y CORTA cuando se llega al tope.
 *
 * Por que hace falta: pulsar "rehacer todo el episodio" con 40 planos y tres
 * variantes son 120 llamadas de imagen sin que nada te frene. Con video
 * generativo eso son decenas de euros en un clic, y cuando te das cuenta ya
 * esta gastado.
 *
 * El contador es LOCAL y aproximado: cuenta las llamadas que hace el programa
 * y las multiplica por un precio de referencia. No sustituye al panel de
 * facturacion del proveedor, pero avisa a tiempo, que es lo que importa.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { DATA_DIR, getSettings } = require('./config');

const FICHERO = path.join(DATA_DIR, 'gasto.json');

/* Precio de referencia por llamada, en euros. Deliberadamente por el lado
   ALTO: un contador que se queda corto no protege de nada. */
const COSTE = {
    image: 0.06,
    video: 1.20,
    voice: 0.02,
    music: 0.12,
    sfx: 0.02,
    text: 0.03,
    vision: 0.01,
    upscale: 0.06,
    relight: 0.06,
    style: 0.06,
};

let cache = null;

function hoy() {
    return new Date().toISOString().slice(0, 10);
}

function cargar() {
    if (cache) {
        return cache;
    }
    try {
        cache = JSON.parse(fs.readFileSync(FICHERO, 'utf8'));
    } catch (err) {
        cache = { dias: {}, total: 0, llamadas: 0 };
    }
    return cache;
}

function guardar() {
    try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(FICHERO, JSON.stringify(cache, null, 2), 'utf8');
    } catch (err) {
        console.error('[gasto] no he podido guardar el contador: ' + err.message);
    }
}

/** Gasto estimado de hoy, en euros. */
function deHoy() {
    const d = cargar();
    return (d.dias[hoy()] || { euros: 0 }).euros || 0;
}

function resumen() {
    const d = cargar();
    const s = getSettings();
    const tope = Number((s.gasto || {}).topeDiario) || 0;
    const gastado = deHoy();
    return {
        hoy: +gastado.toFixed(3),
        tope,
        restante: tope ? Math.max(0, +(tope - gastado).toFixed(3)) : null,
        activo: tope > 0,
        total: +(d.total || 0).toFixed(2),
        llamadas: d.llamadas || 0,
        porDia: d.dias,
        coste: COSTE,
        nota: 'Cifras ESTIMADAS: se cuentan las llamadas y se multiplican por un precio de '
            + 'referencia por el lado alto. Para el gasto exacto, mira el panel de tu proveedor.',
    };
}

/**
 * Comprueba ANTES de gastar. Lanza si la llamada se pasaria del tope.
 *
 * Se comprueba antes y no despues a proposito: cortar cuando ya se ha gastado
 * no sirve de nada.
 */
function comprobar(capacidad, veces = 1) {
    const s = getSettings();
    const tope = Number((s.gasto || {}).topeDiario) || 0;
    if (!tope) {
        return;   // sin tope configurado: no se corta nada
    }
    const coste = (COSTE[capacidad] || 0.02) * Math.max(1, veces);
    const gastado = deHoy();
    if (gastado + coste > tope) {
        throw new Error(
            `TOPE DE GASTO ALCANZADO.\n\n`
            + `Llevas unos ${gastado.toFixed(2)} € estimados hoy y el tope esta en ${tope.toFixed(2)} €.\n`
            + `Esta operacion costaria ${coste.toFixed(2)} € mas.\n\n`
            + `Sube el tope en Ajustes > Gasto, o espera a manana (el contador se reinicia cada dia).\n\n`
            + `Es una estimacion del programa, no el cargo real de tu proveedor.`);
    }
}

/** Apunta lo gastado por una llamada ya hecha. */
function apuntar(capacidad, veces = 1) {
    const d = cargar();
    const coste = (COSTE[capacidad] || 0.02) * Math.max(1, veces);
    const dia = hoy();
    if (!d.dias[dia]) {
        d.dias[dia] = { euros: 0, llamadas: 0, por: {} };
    }
    d.dias[dia].euros = +(d.dias[dia].euros + coste).toFixed(4);
    d.dias[dia].llamadas += Math.max(1, veces);
    d.dias[dia].por[capacidad] = (d.dias[dia].por[capacidad] || 0) + Math.max(1, veces);
    d.total = +((d.total || 0) + coste).toFixed(4);
    d.llamadas = (d.llamadas || 0) + Math.max(1, veces);

    /* Solo se guardan los ultimos 90 dias: el fichero no tiene por que crecer
       para siempre y nadie mira el gasto de hace tres meses. */
    const claves = Object.keys(d.dias).sort();
    while (claves.length > 90) {
        delete d.dias[claves.shift()];
    }

    guardar();
    return d.dias[dia].euros;
}

/** Pone el contador de hoy a cero (por si se ha desmadrado la estimacion). */
function reiniciarHoy() {
    const d = cargar();
    delete d.dias[hoy()];
    guardar();
    return resumen();
}

module.exports = { COSTE, comprobar, apuntar, deHoy, resumen, reiniciarHoy };
