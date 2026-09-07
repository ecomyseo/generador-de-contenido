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
 * NO TODOS LOS MODELOS ENTIENDEN LO MISMO
 * Y esto es lo que decide que se le manda a cada uno:
 *
 *   Veo y Grok Imagine GENERAN AUDIO. Entienden dialogo literal: si les dices
 *   que el personaje dice "tal cosa", lo dicen y mueven los labios de verdad,
 *   fonema a fonema. A estos se les manda la frase entera entrecomillada.
 *
 *   Kling y compania (fal, Replicate, Freepik) son MUDOS. No pueden cuadrar
 *   los labios con un texto que no van a pronunciar, asi que pedirles
 *   precision de fonemas es gastar prompt —y el suyo es corto, y truncan—.
 *   A estos se les dice lo unico que si saben hacer y lo que de verdad
 *   importa: esta hablando, o tiene la boca cerrada.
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

/**
 * Perfiles por familia de modelo.
 *
 * `presupuesto` es lo que puede ocupar el bloque entero. En los mudos es corto
 * a proposito: su prompt lo es, y lo que se pasa lo truncan por detras.
 */
const PERFILES = {
    /* Generan audio y entienden dialogo literal. */
    dialogo: {
        proveedores: ['gemini', 'grok'],
        presupuesto: 900,
        maxLinea: 320,
    },
    /* Mudos: familia Kling y similares. */
    mudo: {
        proveedores: ['fal', 'replicate', 'freepik'],
        presupuesto: 300,
        maxLinea: 0,          // no se les manda el texto hablado: no lo pronuncian
    },
};

/** Perfil que le toca a un proveedor. Lo que no este en la lista va a `dialogo`,
    que es el bloque completo: mas vale pasarse que quedarse corto con uno nuevo.

    Si se conoce el MODELO, manda el catalogo (videomodelos.js): fal sirve a la
    vez a los Kling, que son mudos, y a MiniMax H3 y LTX, que generan audio y
    entienden dialogo. Con el proveedor solo no se puede saber. */
function perfilDe(proveedor, modelo) {
    const id = String(proveedor || '').trim().toLowerCase();
    if (modelo) {
        const ficha = require('./videomodelos').ficha(modelo);
        if (ficha) {
            return ficha.audio ? PERFILES.dialogo : PERFILES.mudo;
        }
    }
    for (const perfil of Object.values(PERFILES)) {
        if (perfil.proveedores.includes(id)) {
            return perfil;
        }
    }
    return PERFILES.dialogo;
}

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

/** Hay alguien a quien se le pueda mover la boca en este plano? */
function hayCarasEn(shot, lista) {
    if (personajes.enPlano(shot, lista).length) {
        return true;
    }
    return /\b(man|woman|men|women|person|people|crowd|soldier|scholar|child|children|face|portrait|priest|king|queen|worker|speaker|host|guest)\b/i
        .test(String(shot.videoPrompt || shot.imagePrompt || ''));
}

/* ------------------------------------------------------- voz en off ------ */

function bloqueVozEnOff(perfil) {
    if (perfil === PERFILES.mudo) {
        // Corto y sin ambiguedad: es lo unico que hay margen de decirles.
        return 'Nobody in the shot is speaking: every mouth stays closed and still, no talking. '
            + 'Only eyes, blinking and breathing move.';
    }
    return 'SPEECH: none. The narration is off-camera voice-over, so NOBODY in frame is speaking. '
        + 'Keep every mouth closed and still — no lip movement, no jaw movement, no talking, '
        + 'and no spoken audio. Faces stay alive through eyes, blinking, breathing and small '
        + 'head motion only.';
}

/* --------------------------------------------------- habla en camara ----- */

function bloqueMudo(partes, fichas, lista) {
    /* A un modelo que no pronuncia no se le manda el texto: no puede cuadrarlo.
       Se le dice QUIEN habla y quien calla, que es lo que si sabe representar. */
    const nombres = [];
    for (const b of partes) {
        if (!b.speaker) { continue; }
        const p = fichas.get(b.speaker) || personajes.buscar(b.speaker, lista);
        const nombre = (p && p.nombre) || b.speaker;
        if (!nombres.includes(nombre)) { nombres.push(nombre); }
    }
    const quien = nombres.length > 1
        ? `${nombres.slice(0, -1).join(', ')} and ${nombres[nombres.length - 1]} take turns talking`
        : `${nombres[0]} is talking to camera`;

    const hayCallados = partes.some((b) => !b.speaker);

    return `${quien}: mouth opening and closing continuously, lips and jaw moving as in real speech, `
        + 'natural head and eyebrow movement while talking. '
        + (nombres.length > 1 ? 'Whoever is not talking listens with their mouth closed. ' : '')
        + (hayCallados ? 'Between turns everyone is silent with mouths closed. ' : '')
        + 'No exaggerated grimaces.';
}

function bloqueDialogo(partes, fichas, lista, idioma, perfil, segundos) {
    const lineas = [];
    let gastado = 0;
    let turnos = 0;

    for (const b of partes) {
        if (!b.speaker) {
            /* Un bloque de narrador ENTRE dialogos: ahi tampoco se mueve la
               boca, y decirlo evita que el modelo encadene todo como si lo
               dijera el personaje. */
            lineas.push('- Then a stretch of off-camera narration: all mouths closed and still.');
            continue;
        }
        turnos++;
        const p = fichas.get(b.speaker) || personajes.buscar(b.speaker, lista);
        const nombre = (p && p.nombre) || b.speaker;
        const rasgos = p ? [p.genero, p.edad].filter(Boolean).join(', ') : '';
        const queda = Math.max(120, perfil.presupuesto - gastado);
        const dicho = recortar(b.texto, Math.min(perfil.maxLinea, queda));
        gastado += dicho.length;

        lineas.push(
            `- ${nombre}${rasgos ? ` (${rasgos})` : ''} speaks on camera, in ${idioma}. `
            + `Lips, jaw and tongue move in sync with these exact words: "${dicho}"`
        );

        if (gastado >= perfil.presupuesto) {
            lineas.push('- (the speech continues past this point: keep them talking to the end of the shot)');
            break;
        }
    }

    const dur = Number(segundos) > 0 ? Math.round(Number(segundos)) : 0;

    return 'SPEECH & LIP SYNC — this is the part that must be right:\n'
        + lineas.join('\n') + '\n'
        + `Accurate lip sync to the words above${dur ? `, sustained across the whole ${dur}-second shot` : ''}. `
        + 'Natural mouth shapes for each syllable, jaw opening on vowels, lips closing on m/b/p. '
        + (turnos > 1
            ? 'Only the person whose turn it is moves their mouth; everyone else listens with their mouth closed. '
            : 'Anyone else in frame listens with their mouth closed. ')
        + 'Do NOT invent extra dialogue, and do NOT keep the mouth moving after the words end.';
}

/* --------------------------------------------------------------- API ---- */

/**
 * Bloque de sincronia labial para un plano.
 *
 * @param {object} shot   plano, con narration/speakers
 * @param {object} ajustes  ajustes (idioma de audio y modo de sincronia)
 * @param {object} [opciones]
 * @param {Array}  [opciones.reparto]    personajes; si falta se leen del proyecto
 * @param {number} [opciones.segundos]   duracion del clip
 * @param {string} [opciones.proveedor]  id del proveedor de video, para elegir perfil
 * @param {string} [opciones.modelo]     modelo de video; si esta en el catalogo, decide el perfil
 * @returns {string} texto para pegar al prompt, o '' si no hay nada que decir
 */
function paraPrompt(shot, ajustes, opciones) {
    const o = opciones || {};
    const modo = String(ajustes?.style?.lipSync || 'auto').toLowerCase();
    if (modo === 'nunca' || modo === 'never' || modo === 'off') {
        return '';
    }

    const partes = bloques(shot);
    if (!partes.length) {
        return '';
    }

    const perfil = perfilDe(o.proveedor, o.modelo);
    const lista = o.reparto || personajes.del();
    const hablantes = partes.filter((b) => b.speaker);

    /* --- Nadie habla en camara: es voz en off ------------------------------
       Se avisa SOLO si hay alguien en el plano a quien se le pueda mover la
       boca. En un plano de un paisaje la instruccion sobra y gasta prompt. */
    if (!hablantes.length) {
        const siempre = modo === 'siempre' || modo === 'always';
        if (!siempre && !hayCarasEn(shot, lista)) {
            return '';
        }
        return bloqueVozEnOff(perfil);
    }

    /* --- Alguien habla en camara ------------------------------------------ */
    const fichas = new Map();
    for (const p of personajes.enPlano(shot, lista)) {
        fichas.set(p.id, p);
    }

    if (perfil === PERFILES.mudo) {
        return bloqueMudo(partes, fichas, lista);
    }

    const idioma = idiomaEnIngles(ajustes?.languages?.audio || ajustes?.languages?.source);
    return bloqueDialogo(partes, fichas, lista, idioma, perfil, o.segundos);
}

module.exports = {
    paraPrompt,
    bloques,
    idiomaEnIngles,
    limpiar,
    recortar,
    perfilDe,
    hayCarasEn,
    PERFILES,
};
