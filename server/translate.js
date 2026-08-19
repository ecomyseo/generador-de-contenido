/**
 * translate.js — traduce la narracion para doblar el audio o sacar subtitulos
 * en varios idiomas.
 *
 * Todo lo traducido se guarda en cache dentro del proyecto: traducir es barato,
 * pero hacerlo en cada montaje seria tirar dinero y tiempo sin motivo.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const crypto = require('crypto');
const providers = require('./providers');
const project = require('./project');

/* Idiomas ofrecidos. El codigo es el que se pone en el nombre del .srt, que es
   lo que YouTube usa para asignar la pista. */
const IDIOMAS = [
    { code: 'es', name: 'Espanol (Espana)', prompt: 'espanol de Espana' },
    { code: 'es-419', name: 'Espanol (Latinoamerica)', prompt: 'espanol neutro de Latinoamerica' },
    { code: 'en', name: 'Ingles', prompt: 'ingles' },
    { code: 'pt', name: 'Portugues (Brasil)', prompt: 'portugues de Brasil' },
    { code: 'fr', name: 'Frances', prompt: 'frances' },
    { code: 'de', name: 'Aleman', prompt: 'aleman' },
    { code: 'it', name: 'Italiano', prompt: 'italiano' },
    { code: 'ca', name: 'Catalan', prompt: 'catalan' },
    { code: 'ja', name: 'Japones', prompt: 'japones' },
    { code: 'zh', name: 'Chino (simplificado)', prompt: 'chino simplificado' },
    { code: 'ar', name: 'Arabe', prompt: 'arabe' },
    { code: 'hi', name: 'Hindi', prompt: 'hindi' },
];

function idioma(code) {
    return IDIOMAS.find((l) => l.code === code) || IDIOMAS[0];
}

function hash(text) {
    return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 16);
}

/* ------------------------------------------------------------------ cache -- */

function getCache(episode) {
    if (!episode.translations) {
        episode.translations = {};
    }
    return episode.translations;
}

/* ------------------------------------------------------------ por tandas -- */

/* Cuantas palabras como mucho van en una llamada.
   Antes se mandaban 12 bloques FIJOS, contando bloques y no contenido. En un
   documental un bloque son 30 palabras y no pasa nada; en un podcast
   conversacional un bloque son 500, asi que doce bloques eran 6000 palabras de
   entrada y otras tantas de salida. El modelo cortaba la respuesta a medias, el
   JSON llegaba empezado pero sin cerrar, y el error era el que reporto el
   usuario: "no devolvio un JSON valido. Empieza por: {". */
const PALABRAS_POR_TANDA = 900;
const BLOQUES_POR_TANDA = 12;

function contarPalabras(t) {
    return String(t || '').split(/\s+/).filter(Boolean).length;
}

/**
 * Agrupa los pendientes respetando DOS limites: numero de bloques y palabras.
 * Manda el que se alcance antes. Un bloque que por si solo pase del limite va
 * en su propia tanda: partirlo descuadraria la correspondencia uno a uno.
 */
function repartirEnTandas(pendientes) {
    const tandas = [];
    let actual = [];
    let palabras = 0;
    for (const p of pendientes) {
        const n = contarPalabras(p.text);
        if (actual.length && (actual.length >= BLOQUES_POR_TANDA || palabras + n > PALABRAS_POR_TANDA)) {
            tandas.push(actual);
            actual = [];
            palabras = 0;
        }
        actual.push(p);
        palabras += n;
    }
    if (actual.length) {
        tandas.push(actual);
    }
    return tandas;
}

/**
 * Saca el JSON de la respuesta aunque venga sucio o CORTADO.
 *
 * El caso importante es el truncado: el modelo se queda sin tokens a mitad y
 * devuelve `{"0":"...","1":"...","2":"a med` — JSON.parse lo rechaza entero y
 * se perdian tambien las dos traducciones que SI estaban completas. Aqui se
 * rescatan los pares cerrados uno a uno, y quien llama ve que faltan claves y
 * pide solo esas.
 */
function leerJson(texto) {
    let limpio = String(texto || '').trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/, '')
        .trim();

    try {
        return JSON.parse(limpio);
    } catch (err) { /* se sigue intentando */ }

    const ini = limpio.indexOf('{');
    const fin = limpio.lastIndexOf('}');
    if (ini >= 0 && fin > ini) {
        try {
            return JSON.parse(limpio.slice(ini, fin + 1));
        } catch (err) { /* se sigue intentando */ }
    }

    /* Rescate del truncado: pares "clave": "valor" completos. El valor puede
       llevar comillas escapadas y saltos de linea, de ahi el (?:\\.|[^"\\])*. */
    const salida = {};
    const par = /"(\d+)"\s*:\s*"((?:\\.|[^"\\])*)"/g;
    let m = par.exec(limpio);
    while (m) {
        try {
            salida[m[1]] = JSON.parse('"' + m[2] + '"');
        } catch (err) {
            salida[m[1]] = m[2];
        }
        m = par.exec(limpio);
    }
    return Object.keys(salida).length ? salida : null;
}

/**
 * Traduce UNA tanda, con red debajo.
 *
 * Si la respuesta viene cortada y faltan bloques, la tanda se parte en dos y se
 * reintenta cada mitad. Repitiendo, cualquier bloque acaba yendo solo en su
 * llamada, que es el caso en el que es imposible que no quepa. Antes esto
 * lanzaba un error y se quedaba sin traducir el episodio entero por un bloque
 * largo.
 */
async function traducirTanda({ tanda, origen, destino, providerId, ctx, profundidad = 0 }) {
    const entrada = {};
    tanda.forEach((p, n) => { entrada[String(n)] = p.text; });

    /* El techo de salida se calcula sobre la entrada. Traducir ocupa mas que el
       original en casi todos los idiomas, de ahi el x3 (mas el ~1.4 de tokens
       por palabra). El 8000 fijo de antes era el techo real del truncado. */
    const palabras = tanda.reduce((a, p) => a + contarPalabras(p.text), 0);
    const maxTokens = Math.min(32000, Math.max(2000, Math.round(palabras * 4.5) + 800));

    const salida = await providers.call('text', {
        system: `Eres traductor audiovisual profesional. Traduces de ${origen.prompt} a ${destino.prompt}.

REGLAS:
- Es narracion para LOCUTAR: tiene que sonar natural dicho en voz alta, no leido.
- Manten el registro, el ritmo y la longitud aproximada del original.
- Los nombres propios, topinimos historicos y cifras se respetan.
- Las acotaciones entre parentesis —(rie), (susurra)— se traducen tambien y se
  dejan entre parentesis en el mismo sitio: marcan como se dice la frase.
- No anadas ni quites informacion. No expliques nada.
- Devuelves EXCLUSIVAMENTE un JSON con las mismas claves que recibes y el texto
  traducido como valor. Nada de markdown ni texto alrededor.
- Devuelve las ${tanda.length} claves. Si un texto es largo, traducelo entero:
  no lo resumas ni lo cortes.`,
        prompt: JSON.stringify(entrada, null, 1),
        maxTokens,
    }, providerId);

    const traducido = leerJson(salida) || {};
    const faltan = tanda.map((_, n) => String(n)).filter((k) => !traducido[k]);

    if (!faltan.length) {
        return traducido;
    }

    if (tanda.length === 1 || profundidad >= 4) {
        /* Un solo bloque que sigue sin poder traducirse. Se avisa y se deja el
           original: un subtitulo en el idioma de origen es feo, pero mucho
           mejor que perder el episodio entero por un bloque. */
        if (ctx) {
            ctx.log(`  No he podido traducir ${faltan.length} bloque(s); se quedan en el idioma original.`);
        }
        return traducido;
    }

    if (ctx) {
        ctx.log(`  La respuesta vino cortada (${faltan.length} de ${tanda.length} sin traducir): parto la tanda.`);
    }
    const mitad = Math.ceil(tanda.length / 2);
    const [a, b] = [tanda.slice(0, mitad), tanda.slice(mitad)];
    const ra = await traducirTanda({ tanda: a, origen, destino, providerId, ctx, profundidad: profundidad + 1 });
    const rb = await traducirTanda({ tanda: b, origen, destino, providerId, ctx, profundidad: profundidad + 1 });

    // Se reindexa: la segunda mitad vuelve con claves 0..n y hay que correrlas.
    const unido = {};
    Object.entries(ra).forEach(([k, v]) => { unido[k] = v; });
    Object.entries(rb).forEach(([k, v]) => { unido[String(Number(k) + mitad)] = v; });
    return unido;
}

/**
 * Traduce un bloque de textos manteniendo la correspondencia uno a uno.
 * Se manda todo junto (una llamada por plano seria absurdo) y se devuelve un
 * JSON indexado, que es la unica forma fiable de no descuadrar el orden.
 */
async function translateMany({ texts, from, to, episode, providerId, ctx }) {
    const destino = idioma(to);
    const origen = idioma(from);
    if (to === from) {
        return texts.slice();
    }

    const cache = getCache(episode);
    const clave = (t) => `${to}:${hash(t)}`;

    const pendientes = [];
    texts.forEach((t, i) => {
        if (t && t.trim() && !cache[clave(t)]) {
            pendientes.push({ i, text: t });
        }
    });

    if (pendientes.length) {
        if (ctx) {
            ctx.log(`Traduciendo ${pendientes.length} bloques a ${destino.name}...`);
        }
        /* Las tandas van EN PARALELO, de tres en tres.
           Cada una es una llamada independiente —no comparten contexto— asi que
           encadenarlas solo servia para esperar. Al medir los lotes en palabras
           en vez de en bloques salen mas tandas que antes, y un episodio largo
           se hacia eterno esperando una detras de otra.
           Tres a la vez y no mas: por encima de eso los proveedores empiezan a
           devolver 429 y se tarda mas por los reintentos. */
        const tandas = repartirEnTandas(pendientes);
        if (ctx && tandas.length > 1) {
            ctx.log(`  ${tandas.length} tandas, de tres en tres.`);
        }
        const A_LA_VEZ = 3;
        let hechas = 0;
        for (let inicio = 0; inicio < tandas.length; inicio += A_LA_VEZ) {
            const grupo = tandas.slice(inicio, inicio + A_LA_VEZ);
            const resultados = await Promise.all(grupo.map(
                (tanda) => traducirTanda({ tanda, origen, destino, providerId, ctx })
                    /* Una tanda que falle del todo no puede tumbar al resto:
                       esos bloques se quedan en el idioma original y se avisa. */
                    .catch((err) => {
                        if (ctx) { ctx.log(`  Una tanda ha fallado (${err.message}).`); }
                        return {};
                    })));
            grupo.forEach((tanda, g) => {
                tanda.forEach((p, n) => {
                    const t = resultados[g][String(n)];
                    if (t) {
                        cache[clave(p.text)] = String(t).trim();
                    }
                });
            });
            hechas += grupo.length;
            if (ctx && tandas.length > 1) {
                ctx.log(`  traducidas ${Math.min(hechas, tandas.length)}/${tandas.length} tandas`);
            }
        }
        project.save();
    }

    return texts.map((t) => (t && t.trim() ? (cache[clave(t)] || t) : t));
}

/** Traduce un texto suelto. */
async function translateOne({ text, from, to, episode, providerId, ctx }) {
    const [r] = await translateMany({ texts: [text], from, to, episode, providerId, ctx });
    return r;
}

module.exports = { IDIOMAS, idioma, translateMany, translateOne, leerJson, repartirEnTandas };
