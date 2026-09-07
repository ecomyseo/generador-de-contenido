/**
 * costes.js — cuanto va a costar ANTES de darle al boton.
 *
 * POR QUE HACE FALTA
 * Ya hay control de gasto y tope diario, pero te enteras DESPUES. Generar las
 * imagenes de un episodio de 200 planos con tres variantes son 600 imagenes:
 * conviene saber lo que cuesta antes, no cuando ya se ha gastado.
 *
 * SOBRE LOS PRECIOS — LEER ESTO
 * Los precios de estos servicios CAMBIAN, y ademas dependen del plan que
 * tengas contratado. Los de aqui son ordenes de magnitud publicos en el
 * momento de escribirlos, redondeados hacia ARRIBA a proposito: mas vale que
 * la estimacion asuste de mas y luego salga barato que al reves.
 *
 * NO son una factura. Son para decidir si merece la pena, no para cuadrar
 * cuentas. Lo que de verdad gastas lo dice la consola de cada proveedor, y el
 * tope diario de Ajustes es la unica red de seguridad real.
 *
 * Todos los precios en EUROS por unidad.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const videomodelos = require('./videomodelos');

/* Por IMAGEN generada. */
const IMAGEN = {
    gemini: 0.04,
    grok: 0.03,
    openai: 0.05,
    freepik: 0.02,
    fal: 0.03,
    replicate: 0.04,
    automatic1111: 0,       // en tu ordenador
    comfyui: 0,
};

/* Por SEGUNDO de video generado, si el modelo no esta en videomodelos.js.
   Es lo caro con diferencia; el precio real por modelo esta en ese catalogo. */
const VIDEO = {
    gemini: 0.45,
    grok: 0.10,
    fal: 0.28,
    replicate: 0.30,
    freepik: 0.25,
};

/* Por cada MIL CARACTERES locutados. */
const VOZ = {
    elevenlabs: 0.20,
    openai: 0.02,
    gemini: 0.01,
    piper: 0,               // en tu ordenador
};

/* Por operacion de Magnific. */
const MEJORA = {
    upscale: 0.06,
    relight: 0.06,
    style: 0.06,
};

/* Por cada MIL PALABRAS de texto generado (guiones, prompts, traduccion). */
const TEXTO = {
    claude: 0.02,
    gemini: 0.004,
    openai: 0.015,
    grok: 0.01,
    xai: 0.01,
    groq: 0.001,
    deepseek: 0.001,
    ollama: 0,
    lmstudio: 0,
};

const TABLAS = { imagen: IMAGEN, video: VIDEO, voz: VOZ, mejora: MEJORA, texto: TEXTO };

function precio(tipo, proveedor, porDefecto) {
    const tabla = TABLAS[tipo] || {};
    const p = tabla[String(proveedor || '').toLowerCase()];
    return p === undefined ? (porDefecto === undefined ? 0 : porDefecto) : p;
}

/** "0,00 €" para lo gratis, "~1,20 €" para lo demas. */
function euros(n) {
    if (!(n > 0)) { return 'gratis'; }
    if (n < 0.01) { return 'menos de un centimo'; }
    if (n < 1) { return '~' + (n * 100).toFixed(0) + ' centimos'; }
    return '~' + n.toFixed(2).replace('.', ',') + ' €';
}

/**
 * Cuanto costaria una operacion sobre un episodio.
 *
 * @param {string} operacion  imagenes · video · voz · upscale · traducir
 * @returns {{total:number, texto:string, detalle:string, gratis:boolean, unidades:number}}
 */
function estimar({ operacion, episode, settings, soloFaltantes = true }) {
    const shots = (episode && episode.shots) || [];
    const prov = (settings && settings.providers) || {};

    const cuenta = (filtro) => shots.filter(filtro).length;

    if (operacion === 'imagenes') {
        const variantes = Math.max(1, Number(settings.style.variantsPerShot) || 3);
        const planos = soloFaltantes
            ? cuenta((s) => !(s.images || []).length)
            : shots.length;
        const unidades = planos * variantes;
        const total = unidades * precio('imagen', prov.image, 0.04);
        return {
            operacion, unidades, total, gratis: total === 0,
            texto: euros(total),
            detalle: `${planos} planos x ${variantes} variantes = ${unidades} imagenes con ${prov.image}`,
        };
    }

    if (operacion === 'video') {
        const planos = soloFaltantes
            ? cuenta((s) => !(s.videos || []).length && s.selectedImage)
            : shots.filter((s) => s.selectedImage).length;
        /* El precio sale del MODELO elegido, no del proveedor: entre el Veo
           estandar y el Lite hay ocho veces, con la misma clave. */
        const clip = videomodelos.coste(settings, 8, prov.video);
        const segundos = planos * clip.segundos;
        const total = segundos * clip.eurSegundo;
        const barato = videomodelos.masBarato(prov.video);
        let consejo = '. Es con diferencia lo mas caro: monta primero con Ken Burns y anima solo lo que lo pida.';
        if (barato && clip.conocido && barato.id !== clip.modelo && videomodelos.precioMinimo(barato) < clip.eurSegundo) {
            consejo += ` Con ${barato.nombre} (${barato.id}) saldria a ${euros(segundos * videomodelos.precioMinimo(barato))}.`;
        }
        return {
            operacion, unidades: planos, total, gratis: total === 0,
            texto: euros(total),
            detalle: `${planos} clips de ~${clip.segundos} s = ${segundos} s con ${clip.nombre || prov.video}`
                + (clip.resolucion ? ` a ${clip.resolucion}` : '')
                + ` (${clip.eurSegundo.toFixed(3).replace('.', ',')} €/s)` + consejo,
            modelo: clip.modelo,
            eurSegundo: clip.eurSegundo,
        };
    }

    if (operacion === 'voz') {
        const pendientes = shots.filter((s) => (soloFaltantes ? !s.voiceFile : true));
        const caracteres = pendientes.reduce(
            (a, s) => a + (s.narration || []).join(' ').replace(/\[[^\]]*\]/g, '').length, 0);
        const total = (caracteres / 1000) * precio('voz', prov.voice, 0.20);
        return {
            operacion, unidades: caracteres, total, gratis: total === 0,
            texto: euros(total),
            detalle: `${pendientes.length} planos, ${caracteres.toLocaleString('es')} caracteres con ${prov.voice}`,
        };
    }

    if (operacion === 'upscale') {
        const planos = shots.filter((s) => s.selectedImage).length;
        const total = planos * precio('mejora', 'upscale', 0.06);
        return {
            operacion, unidades: planos, total, gratis: total === 0,
            texto: euros(total),
            detalle: `${planos} imagenes elegidas, ampliadas con ${prov.upscale}`,
        };
    }

    if (operacion === 'traducir') {
        const palabras = shots.reduce(
            (a, s) => a + (s.narration || []).join(' ').split(/\s+/).filter(Boolean).length, 0);
        const idiomas = Math.max(1, ((settings.languages || {}).subtitles || []).length - 1);
        const total = (palabras / 1000) * idiomas * precio('texto', prov.text, 0.02) * 2;
        return {
            operacion, unidades: palabras, total, gratis: total === 0,
            texto: euros(total),
            detalle: `${palabras.toLocaleString('es')} palabras a ${idiomas} idioma${idiomas > 1 ? 's' : ''} con ${prov.text}`,
        };
    }

    return { operacion, unidades: 0, total: 0, gratis: true, texto: 'gratis', detalle: 'Sin coste.' };
}

/** Todas las operaciones de golpe, para la pantalla del episodio. */
function estimarTodo({ episode, settings, soloFaltantes = true }) {
    const ops = ['imagenes', 'voz', 'upscale', 'video'];
    const partes = ops.map((operacion) => estimar({ operacion, episode, settings, soloFaltantes }));
    const total = partes.reduce((a, p) => a + p.total, 0);
    return { partes, total, texto: euros(total) };
}

module.exports = { estimar, estimarTodo, euros, precio, TABLAS };
