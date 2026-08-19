/**
 * labios.js — instrucciones de movimiento de labios para los prompts de video.
 *
 * EL PROBLEMA QUE RESUELVE
 * Los modelos de video, cuando ven una cara, la hacen hablar. Siempre. Y en un
 * documental la voz es de un narrador que NO esta en pantalla, asi que lo que
 * salia era un romano moviendo la boca sin decir nada, desincronizado con una
 * voz que no es suya. Da el pego durante medio segundo y luego canta muchisimo.
 *
 * Al reves pasa lo mismo: cuando un personaje SI habla en camara, el modelo
 * mueve la boca a su aire, con una cadencia que no tiene nada que ver con lo
 * que se va a oir encima.
 *
 * LA SOLUCION
 * Decirselo. Cada plano sabe quien habla en cada bloque (`shot.speakers` va en
 * paralelo a `shot.narration`), asi que se puede distinguir:
 *
 *   - hablante NARRADOR o vacio  ->  voz en off: BOCAS QUIETAS
 *   - hablante que es un personaje  ->  habla en camara: labios con ESE texto
 *
 * y meterlo en el prompt junto al texto literal que se va a locutar, que es lo
 * que permite al modelo formar los fonemas que tocan.
 *
 * El bloque se escribe en ingles porque es el idioma en el que entienden los
 * modelos de video, pero el DIALOGO va literal en su idioma: es justo lo que
 * determina la forma de la boca.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const personajes = require('./personajes');

/* Un prompt de video no admite una pagina entera: los proveedores lo truncan
   por detras y lo primero que se pierde es el estilo. Se recorta aqui, que es
   donde se sabe que sobra. */
const MAX_LINEA = 320;
const MAX_TOTAL = 900;

const IDIOMAS = {
    es: 'Spanish',
    en: 'English',
    fr: 'French',
    de: 'German',
    it: 'Italian',
    pt: 'Portuguese',
    ca: 'Catalan',
    gl: 'Galician',
    eu: 'Basque',
};

/** "espanol de Espana" / "es-ES" / "es" -> "Spanish". */
function idiomaEnIngles(codigo) {
    const c = String(codigo || 'es').trim().toLowerCase().slice(0, 2);
    return IDIOMAS[c] || 'the original language of the script';
}

/** Quita marcas de guion que no se pronuncian y aprieta los espacios. */
function limpiar(texto) {
    return String(texto || '')
        .replace(/\[[^\]]*\]/g, ' ')        // marcadores: [VOZ], [ROTULO]...
        .replace(/[*_`#>]/g, '')            // markdown
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Empareja cada bloque de narracion con su hablante.
 *
 * OJO: `speakers` puede ser mas corto que `narration` (guiones importados de
 * fuera donde solo algunos bloques llevan nombre). Un hueco NO es un error: se
 * entiende como narrador, que es lo que era antes de existir los personajes.
 */
function bloques(shot) {
    const textos = Array.isArray(shot.narration) ? shot.narration : [];
    const voces = Array.isArray(shot.speakers) ? shot.speakers : [];
    const salida = [];
    for (let i = 0; i < textos.length; i++) {
        const texto = limpiar(textos[i]);
        if (!texto) { continue; }
        const bruto = (voces[i] || '').trim();
        const esNarrador = !bruto || bruto.toUpperCase() === personajes.NARRADOR;
        salida.push({ texto, speaker: esNarrador ? null : bruto });
    }
    return salida;
}

/** Recorta respetando la ultima frase entera que cabe. */
function recortar(texto, max) {
    if (texto.length <= max) { return texto; }
    const corte = texto.slice(0, max);
    const fin = Math.max(corte.lastIndexOf('. '), corte.lastIndexOf('? '), corte.lastIndexOf('! '));
    return (fin > max * 0.5 ? corte.slice(0, fin + 1) : corte).trim() + '...';
}

/**
 * Bloque de sincronia labial para un plano.
 *
 * @param {object} shot      plano, con narration/speakers
 * @param {object} settings  ajustes (idioma de audio y modo de sincronia)
 * @param {Array}  reparto   personajes, opcional; si falta se leen del proyecto
 * @param {number} segundos  duracion del clip, para decirle que aguante hablando
 * @returns {string} texto para pegar al prompt, o '' si no hay nada que decir
 */
function paraPrompt(shot, settings, reparto, segundos) {
    const modo = String(settings?.style?.lipSync || 'auto').toLowerCase();
    if (modo === 'nunca' || modo === 'never' || modo === 'off') {
        return '';
    }

    const partes = bloques(shot);
    if (!partes.length) {
        return '';
    }

    const idioma = idiomaEnIngles(settings?.languages?.audio || settings?.languages?.source);
    const lista = reparto || personajes.del();
    const hablantes = partes.filter((b) => b.speaker);

    /* --- Nadie habla en camara: es voz en off ------------------------------
       Se avisa SOLO si hay alguien en el plano a quien se le pueda mover la
       boca. En un plano de un paisaje la instruccion sobra y gasta prompt. */
    if (!hablantes.length) {
        const gente = personajes.enPlano(shot, lista);
        const hayCaras = gente.length > 0 || /\b(man|woman|person|people|crowd|soldier|scholar|child|face|portrait)\b/i
            .test(String(shot.videoPrompt || shot.imagePrompt || ''));
        if (modo !== 'siempre' && modo !== 'always' && !hayCaras) {
            return '';
        }
        return 'SPEECH: none. The narration is off-camera voice-over, so NOBODY in frame is speaking. '
            + 'Keep every mouth closed and still — no lip movement, no jaw movement, no talking. '
            + 'Faces stay alive through eyes, blinking, breathing and small head motion only.';
    }

    /* --- Alguien habla en camara ------------------------------------------ */
    const fichas = new Map();
    for (const p of personajes.enPlano(shot, lista)) {
        fichas.set(p.id, p);
    }

    const lineas = [];
    let gastado = 0;
    let orden = 0;

    for (const b of partes) {
        if (!b.speaker) {
            /* Un bloque de narrador ENTRE dialogos: ahi tampoco se mueve la
               boca, y decirlo evita que el modelo encadene todo como si lo
               dijera el personaje. */
            lineas.push('- Then a stretch of off-camera narration: all mouths closed and still.');
            continue;
        }
        orden++;
        const p = fichas.get(b.speaker) || personajes.buscar(b.speaker, lista);
        const nombre = (p && p.nombre) || b.speaker;
        const rasgos = p ? [p.genero, p.edad].filter(Boolean).join(', ') : '';
        const queda = Math.max(120, MAX_TOTAL - gastado);
        const dicho = recortar(b.texto, Math.min(MAX_LINEA, queda));
        gastado += dicho.length;

        lineas.push(
            `- ${nombre}${rasgos ? ` (${rasgos})` : ''} speaks on camera, in ${idioma}. `
            + `Lips, jaw and tongue move in sync with these exact words: "${dicho}"`
        );

        if (gastado >= MAX_TOTAL) {
            lineas.push('- (the speech continues past this point: keep them talking to the end of the shot)');
            break;
        }
    }

    const dur = Number(segundos) > 0 ? Math.round(Number(segundos)) : 0;

    return 'SPEECH & LIP SYNC — this is the part that must be right:\n'
        + lineas.join('\n') + '\n'
        + `Accurate lip sync to the words above${dur ? `, sustained across the whole ${dur}-second shot` : ''}. `
        + 'Natural mouth shapes for each syllable, jaw opening on vowels, lips closing on m/b/p. '
        + (orden > 1
            ? 'Only the person whose turn it is moves their mouth; everyone else listens with their mouth closed. '
            : 'Anyone else in frame listens with their mouth closed. ')
        + 'Do NOT invent extra dialogue, and do NOT keep the mouth moving after the words end.';
}

module.exports = { paraPrompt, bloques, idiomaEnIngles, limpiar, recortar };
