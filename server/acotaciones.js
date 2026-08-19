'use strict';

/**
 * ACOTACIONES: lo que el personaje HACE, no lo que dice.
 *
 * En los guiones aparecen constantemente cosas como:
 *
 *     ELENA: (Rie) No, no, dejame que te cuente...
 *     BRUNO: [suspira] Ya... *baja la voz* eso no me lo esperaba.
 *
 * Eso NO es texto para locutar. Si se manda tal cual a ElevenLabs con el modelo
 * por defecto (`eleven_multilingual_v2`), el locutor lo LEE: se oye literalmente
 * "abre parentesis rie cierra parentesis". Es el fallo que reporto el usuario.
 *
 * Aqui se resuelve en dos direcciones segun el modelo:
 *
 *  - Modelos v3 (`eleven_v3`): entienden ETIQUETAS DE AUDIO en ingles entre
 *    corchetes (`[laughs]`, `[sighs]`, `[whispers]`). La acotacion en castellano
 *    se TRADUCE a su etiqueta y se deja en el texto: el locutor se rie de verdad.
 *  - Modelos v2 y anteriores: no las entienden y las leerian. La acotacion se
 *    QUITA del texto hablado, pero no se tira: se usa para mover los ajustes de
 *    voz de esa linea (una linea susurrada baja estabilidad y velocidad, una
 *    linea gritada sube el estilo). Es la unica forma de que se note.
 *
 * En los dos casos la acotacion deja de contar como palabras habladas, que es
 * importante porque el calculo de duracion se hace contando palabras.
 */

/* -------------------------------------------------------------- catalogo -- */

/**
 * Cada senal lleva:
 *  - `re`     como se escribe en castellano (y en ingles, que tambien aparece).
 *  - `tag`    la etiqueta de audio de ElevenLabs v3 equivalente, o null si esa
 *             emocion no tiene etiqueta y solo puede darse con los ajustes.
 *  - `tono`   cuanto mover los ajustes de voz. Son DELTAS sobre lo que ya tenga
 *             el personaje, no valores absolutos: asi un susurro sigue sonando
 *             a ese personaje susurrando, no a una voz generica.
 *  - `pausa`  segundos de silencio que la acotacion implica por si sola (una
 *             risa o un sollozo ocupan tiempo aunque no haya palabras).
 */
const SENALES = [
    {
        clave: 'risa',
        re: /\b(r[ií]e(?:se|ndo|n)?|risas?|carcajada|entre risas|laughs?|laughing|chuckles?)\b/i,
        tag: '[laughs]', tono: { style: +0.25, stability: -0.15 }, pausa: 0.8,
    },
    {
        clave: 'sonrisa',
        re: /\b(sonr[ií]e(?:ndo)?|con una sonrisa|divertid[oa]|smiles?)\b/i,
        tag: '[laughs softly]', tono: { style: +0.12 }, pausa: 0.3,
    },
    {
        clave: 'suspiro',
        re: /\b(suspir[ao](?:ndo)?|suspiros?|sighs?|sighing)\b/i,
        tag: '[sighs]', tono: { speed: -0.05, stability: +0.05 }, pausa: 0.7,
    },
    {
        clave: 'llanto',
        re: /\b(llor(?:a|ando|oso|osa)|entre l[aá]grimas|sollo[zc](?:a|ando|os?)|se le quiebra la voz|cries|crying|sobs?)\b/i,
        tag: '[crying]', tono: { stability: -0.3, style: +0.3, speed: -0.12 }, pausa: 1.0,
    },
    {
        clave: 'susurro',
        re: /\b(susurr(?:a|ando|o)|en voz baja|baja la voz|casi sin voz|whispers?|whispering)\b/i,
        tag: '[whispers]', tono: { stability: -0.1, style: +0.15, speed: -0.08 }, pausa: 0.3,
    },
    {
        clave: 'grito',
        re: /\b(grit(?:a|ando|o)|a voces|alzando la voz|shouts?|yells?|shouting)\b/i,
        tag: '[shouting]', tono: { stability: -0.25, style: +0.35, speed: +0.05 }, pausa: 0.2,
    },
    {
        clave: 'duda',
        re: /\b(duda(?:ndo)?|vacil(?:a|ando)|titube(?:a|ando)|inseguro|hesitates?|hesitant)\b/i,
        tag: '[hesitant]', tono: { stability: -0.15, speed: -0.1 }, pausa: 0.5,
    },
    {
        clave: 'nervios',
        re: /\b(nervios[oa]|con nervios|inquiet[oa]|nervously|nervous)\b/i,
        tag: '[nervously]', tono: { stability: -0.2, style: +0.2, speed: +0.05 }, pausa: 0.2,
    },
    {
        clave: 'emocion',
        re: /\b(emocionad[oa]|entusiasmad[oa]|con energ[ií]a|excited|excitedly)\b/i,
        tag: '[excited]', tono: { style: +0.3, speed: +0.06 }, pausa: 0.1,
    },
    {
        clave: 'tristeza',
        re: /\b(trist(?:e|emente)|apenad[oa]|con pena|abatid[oa]|sadly|sad)\b/i,
        tag: '[sad]', tono: { style: +0.15, speed: -0.1, stability: +0.05 }, pausa: 0.4,
    },
    {
        clave: 'enfado',
        re: /\b(enfadad[oa]|con rabia|furios[oa]|molest[oa]|angrily|angry)\b/i,
        tag: '[angry]', tono: { stability: -0.2, style: +0.3 }, pausa: 0.2,
    },
    {
        clave: 'ironia',
        re: /\b(iron[ií](?:a|co|ca)|sarc[aá]stic[oa]|con retint[ií]n|sarcastic(?:ally)?)\b/i,
        tag: '[sarcastic]', tono: { style: +0.25 }, pausa: 0.2,
    },
    {
        clave: 'curiosidad',
        re: /\b(curios[oa]|intrigad[oa]|con curiosidad|curious(?:ly)?)\b/i,
        tag: '[curious]', tono: { style: +0.15 }, pausa: 0.2,
    },
    {
        clave: 'carraspeo',
        re: /\b(carraspe(?:a|o|ando)|se aclara la garganta|clears throat)\b/i,
        tag: '[clears throat]', tono: {}, pausa: 0.6,
    },
    {
        clave: 'pausa',
        re: /\b(pausa|silencio|se queda call(?:ado|ada)|un momento de silencio|beat|pause)\b/i,
        tag: null, tono: {}, pausa: 1.0,
    },
];

/**
 * Como viene escrita una acotacion. Se aceptan las tres formas que salen en los
 * guiones reales, porque cada IA que los genera usa la suya:
 *
 *     (Rie)      [suspira]      *baja la voz*
 *
 * El limite de 60 caracteres es deliberado: un parentesis largo casi nunca es
 * una acotacion, es texto entre parentesis que SI hay que locutar ("(y esto es
 * lo importante) el imperio ya estaba roto"). Cortar por longitud evita
 * comerse frases enteras del guion.
 */
const FORMAS = [
    /\(([^()\n]{1,60})\)/g,
    /\[([^[\]\n]{1,60})\]/g,
    /\*([^*\n]{1,60})\*/g,
];

/* --------------------------------------------------------------- lectura -- */

/** Que senal reconoce un texto de acotacion, o null si no es una acotacion. */
function reconocer(texto) {
    const t = String(texto || '').trim();
    if (!t || t.length > 60) { return null; }
    // Ya viene como etiqueta de ElevenLabs: se respeta tal cual.
    if (/^[a-z ]+$/.test(t) && SENALES.some((s) => s.tag === `[${t}]`)) {
        return SENALES.find((s) => s.tag === `[${t}]`);
    }
    return SENALES.find((s) => s.re.test(t)) || null;
}

/**
 * Separa lo que se DICE de lo que se HACE.
 *
 * @returns {{limpio:string, marcas:Array, pausaExtra:number, huboTexto:boolean}}
 *   `limpio`      el texto sin acotaciones, listo para locutar en v2.
 *   `marcas`      las senales encontradas, en orden.
 *   `pausaExtra`  segundos que las acotaciones anaden al plano por si solas.
 *   `huboTexto`   si quedan palabras despues de quitarlas. Una linea que era
 *                 SOLO "(Rie)" se queda sin nada que locutar, y quien llame
 *                 tiene que saberlo para no mandar una cadena vacia a la API.
 */
function separar(texto) {
    let limpio = String(texto || '');
    const marcas = [];

    for (const forma of FORMAS) {
        limpio = limpio.replace(forma, (todo, dentro) => {
            const senal = reconocer(dentro);
            if (!senal) {
                // No es una acotacion: es texto del guion. Se deja intacto.
                return todo;
            }
            marcas.push({ clave: senal.clave, tag: senal.tag, tono: senal.tono, pausa: senal.pausa, crudo: dentro.trim() });
            return ' ';
        });
    }

    limpio = limpio.replace(/[ \t]{2,}/g, ' ')
        // Al quitar una acotacion queda "hola , que tal" o " ." pegados al signo.
        .replace(/\s+([,.;:!?])/g, '$1')
        .replace(/([¡¿])\s+/g, '$1')
        .trim();

    return {
        limpio,
        marcas,
        pausaExtra: marcas.reduce((a, m) => a + (m.pausa || 0), 0),
        huboTexto: /[\p{L}\p{N}]/u.test(limpio),
    };
}

/* ------------------------------------------------------------------- voz -- */

/**
 * Los modelos v3 de ElevenLabs entienden etiquetas de audio; los anteriores no.
 * Mandarselas a un v2 es peor que no mandar nada, porque las lee.
 */
function soportaEtiquetas(modelId) {
    return /_v3|^eleven_v3/i.test(String(modelId || ''));
}

/**
 * Prepara una linea para mandarla a la API de voz.
 *
 * @param {string} texto        la linea tal cual esta en el guion.
 * @param {string} modelId      modelo de voz que se va a usar.
 * @param {object} ajustesBase  tono del personaje (stability/style/speed...).
 */
function paraVoz(texto, modelId, ajustesBase) {
    const { limpio, marcas, pausaExtra, huboTexto } = separar(texto);

    if (!marcas.length) {
        return { texto: limpio, ajustes: ajustesBase || null, marcas: [], pausaExtra: 0, huboTexto };
    }

    if (soportaEtiquetas(modelId)) {
        /* El modelo las actua. Se reponen al principio de la linea: es donde
           ElevenLabs recomienda ponerlas para que afecten a toda la frase. */
        const tags = [...new Set(marcas.map((m) => m.tag).filter(Boolean))].join(' ');
        return {
            texto: (tags ? tags + ' ' : '') + limpio,
            ajustes: ajustesBase || null,
            marcas,
            // Las actua el propio modelo: no hay que anadir silencio por fuera.
            pausaExtra: 0,
            huboTexto: huboTexto || Boolean(tags),
        };
    }

    return { texto: limpio, ajustes: conTono(ajustesBase, marcas), marcas, pausaExtra, huboTexto };
}

/**
 * Aplica los deltas de las acotaciones sobre el tono del personaje.
 * Se acumulan pero se recortan al rango valido: dos acotaciones seguidas no
 * pueden sacar la estabilidad de madre.
 */
function conTono(base, marcas) {
    const b = base || {};
    const num = (v, pd) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : pd;
    };
    const salida = {
        stability: num(b.stability, 0.5),
        similarity: num(b.similarity, 0.75),
        style: num(b.style, 0.1),
        speed: num(b.speed, 0.95),
    };
    for (const m of marcas) {
        for (const [k, delta] of Object.entries(m.tono || {})) {
            if (salida[k] === undefined) { continue; }
            salida[k] += delta;
        }
    }
    const cortar = (v, min, max) => Math.min(max, Math.max(min, v));
    salida.stability = cortar(salida.stability, 0, 1);
    salida.similarity = cortar(salida.similarity, 0, 1);
    salida.style = cortar(salida.style, 0, 1);
    // Fuera de 0.7-1.2 ElevenLabs devuelve error de validacion.
    salida.speed = cortar(salida.speed, 0.7, 1.2);
    return salida;
}

/* ------------------------------------------------------------ para la IA -- */

/**
 * Reglas que se meten en el prompt para que la IA escriba las acotaciones de
 * una sola forma. Sin esto cada guion las escribe a su manera y hay que
 * adivinarlas.
 */
function paraPrompt() {
    return `ACOTACIONES (lo que el personaje HACE mientras habla):
- Van SIEMPRE entre parentesis y en minusculas, justo antes de lo que dice:
  ELENA: (rie) No, no, dejame que te cuente.
- Solo estas: ${SENALES.map((s) => s.clave).join(', ')}.
- Una acotacion es UNA palabra o dos, nunca una frase. Si necesitas explicar
  algo mas largo, no es una acotacion: reescribe el dialogo para que se note.
- No las uses de adorno. Una risa cada tres lineas suena a risa enlatada.
- NO metas acotaciones dentro de la narracion del narrador: solo en dialogo.`;
}

/** Cuenta palabras habladas de verdad: sin acotaciones. Para la duracion. */
function palabras(texto) {
    return separar(texto).limpio.split(/\s+/).filter(Boolean).length;
}

module.exports = {
    SENALES,
    separar,
    reconocer,
    soportaEtiquetas,
    paraVoz,
    conTono,
    paraPrompt,
    palabras,
};
