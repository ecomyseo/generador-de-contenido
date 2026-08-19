/**
 * grok.js — Grok Imagine, de xAI: imagenes y video.
 *
 * OJO con la diferencia entre este fichero y la entrada "xai" de
 * openai-compat.js. Son el MISMO servicio y la MISMA clave (XAI_API_KEY), pero
 * endpoints distintos:
 *
 *   xai   ->  /v1/chat/completions   texto y vision   (openai-compat.js)
 *   grok  ->  /v1/images/generations imagenes         (este fichero)
 *             /v1/videos/generations video            (este fichero)
 *
 * Por eso hay dos identificadores. El de texto ya existia; lo que se anade aqui
 * es la parte visual, que NO habla el dialecto de /chat/completions.
 *
 * El video es ASINCRONO: la peticion devuelve un `request_id` y hay que sondear
 * hasta que el estado pasa a "done". Y ademas genera su propio audio (dialogo,
 * ambiente y musica), cosa que ningun otro proveedor del programa hace.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { postJson, getJson, download, sleep } = require('./http');
const { getKey, getSettings } = require('../config');

const BASE = 'https://api.x.ai/v1';

/* Modelos por defecto. Son campo libre en Ajustes: cuando xAI saque el
   siguiente, se cambia ahi sin tocar este fichero. */
const MODELO_IMAGEN = 'grok-imagine-image-2.0';
const MODELO_VIDEO = 'grok-imagine-video-1.5';

/* Proporciones que acepta cada endpoint. La de imagen admite formatos de movil
   muy alargados que la de video no. Si se pide una que no esta en la lista se
   manda la mas parecida en vez de dejar que la API responda 400. */
const ASPECTOS_IMAGEN = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '2:1', '1:2', '19.5:9', '9:19.5', '20:9', '9:20'];
const ASPECTOS_VIDEO = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'];

/* ------------------------------------------------------------- utiles -- */

function key() {
    const k = getKey('grok');
    if (!k) {
        throw new Error('Falta la clave de xAI. Ponla en Ajustes > Claves de API (XAI_API_KEY) o sacala de https://console.x.ai');
    }
    return k;
}

function headers() {
    return { authorization: 'Bearer ' + key() };
}

/**
 * Proporcion mas parecida de entre las que admite el endpoint.
 *
 * Se compara el numero, no la cadena: "1.78" pedido contra "1.78" disponible.
 * Asi un 21:9 acaba en 2:1 y no en 1:1, que es lo que pasaria buscando la
 * cadena exacta y cayendo al valor por defecto.
 */
function aspectoValido(pedido, permitidos) {
    const limpio = String(pedido || '').trim();
    if (permitidos.includes(limpio)) {
        return limpio;
    }
    const ratio = (txt) => {
        const p = String(txt).split(':');
        const a = Number(p[0]);
        const b = Number(p[1]);
        return (a > 0 && b > 0) ? a / b : NaN;
    };
    const objetivo = ratio(limpio);
    if (!Number.isFinite(objetivo)) {
        return permitidos[1] || permitidos[0];   // 16:9
    }
    let mejor = permitidos[0];
    let dist = Infinity;
    for (const cand of permitidos) {
        const d = Math.abs(ratio(cand) - objetivo);
        if (d < dist) {
            dist = d;
            mejor = cand;
        }
    }
    return mejor;
}

/**
 * Nombre del campo que la API dice que sobra, sacado del mensaje de error.
 *
 * xAI retoca los parametros de Imagine cada pocas semanas y responde 400
 * nombrando el que ya no vale. En vez de dejar el lote muerto se quita ese
 * campo y se reintenta, igual que se hace con Imagen de Google en gemini.js.
 */
function campoSobrante(err, candidatos) {
    const texto = typeof err?.body === 'string' ? err.body : JSON.stringify(err?.body || err?.message || '');
    for (const campo of candidatos) {
        // "unknown field aspect_ratio", "aspect_ratio is not supported", ...
        const re = new RegExp(`\\b${campo}\\b[^\\n]{0,60}(not supported|no longer|unknown|unexpected|invalid|unrecognized)|` +
                              `(unknown|unexpected|unrecognized|invalid)[^\\n]{0,40}\\b${campo}\\b`, 'i');
        if (re.test(texto)) {
            return campo;
        }
    }
    return null;
}

/**
 * POST que, ante un 400 por un parametro que ya no existe, lo quita y repite.
 * Solo se tocan los campos OPCIONALES: `model` y `prompt` no se quitan nunca.
 */
async function postTolerante(url, body, opcionales, timeoutMs) {
    let actual = Object.assign({}, body);
    const quitados = [];

    for (let intento = 0; intento <= opcionales.length; intento++) {
        try {
            return await postJson('grok', url, { headers: headers(), body: actual, timeoutMs });
        } catch (err) {
            if (err?.status !== 400) {
                throw err;
            }
            const sobra = campoSobrante(err, opcionales.filter((c) => !quitados.includes(c) && c in actual));
            if (!sobra) {
                throw err;
            }
            delete actual[sobra];
            quitados.push(sobra);
        }
    }
    throw new Error('[grok] la API rechaza la peticion incluso sin parametros opcionales');
}

/* ----------------------------------------------------------- imagenes -- */

/**
 * Texto a imagen con Grok Imagine.
 *
 * Se pide `b64_json` a proposito. La API tambien puede devolver una URL, pero
 * la propia documentacion avisa de que es TEMPORAL; con lotes largos, para
 * cuando se llega a descargar la ultima, la primera ya ha caducado.
 *
 * `negative` se acepta en la firma por simetria con los demas proveedores, pero
 * Grok no tiene prompt negativo: se pega al final del prompt como indicacion de
 * lo que hay que evitar, que es lo unico que se puede hacer.
 */
async function generateImage({ prompt, negative, aspect = '16:9', count = 1, model }) {
    const s = getSettings();
    const chosen = (model || s.models.grokImage || MODELO_IMAGEN).trim();
    const n = Math.min(10, Math.max(1, Math.round(Number(count) || 1)));

    let texto = String(prompt || '').trim();
    if (negative && String(negative).trim()) {
        texto += `\n\nAvoid: ${String(negative).trim()}`;
    }

    const res = await postTolerante(`${BASE}/images/generations`, {
        model: chosen,
        prompt: texto,
        n,
        response_format: 'b64_json',
        aspect_ratio: aspectoValido(aspect, ASPECTOS_IMAGEN),
        resolution: (s.models.grokImageResolution || '2k'),
    }, ['resolution', 'aspect_ratio', 'n', 'response_format'], 180000);

    const datos = Array.isArray(res?.data) ? res.data : [];
    if (!datos.length) {
        throw new Error('[grok] Imagine no devolvio ninguna imagen. Respuesta: ' + JSON.stringify(res).slice(0, 300));
    }

    /* Si se ha caido `response_format` en el reintento tolerante, lo que llega
       son URLs y hay que bajarlas. Se contemplan las dos formas. */
    const salida = [];
    for (const d of datos) {
        let buffer = null;
        if (d.b64_json) {
            buffer = Buffer.from(d.b64_json, 'base64');
        } else if (d.url) {
            buffer = await download(d.url, { timeoutMs: 120000 });
        }
        if (!buffer || !buffer.length) {
            continue;
        }
        salida.push({
            buffer,
            ext: 'jpg',                 // Grok Imagine entrega JPEG
            model: chosen,
            provider: 'grok',
            revisedPrompt: d.revised_prompt || '',
        });
    }
    if (!salida.length) {
        throw new Error('[grok] Imagine respondio, pero sin imagen utilizable: ' + JSON.stringify(res).slice(0, 300));
    }
    return salida;
}

/* -------------------------------------------------------------- video -- */

/**
 * Texto a video, o imagen a video si se le pasa una imagen de partida.
 *
 * El endpoint es asincrono: devuelve `request_id` y se sondea cada 5 s.
 * Estados: pending (sigue) · done (listo) · failed y expired (se acabo).
 *
 * La duracion se limita a 15 s, que es el techo del modelo. Si el plano pide
 * mas, se genera lo maximo y el montaje ya lo estira o lo corta: es mejor eso
 * que un 400 que deja el plano sin clip.
 */
async function generateVideo({ prompt, imageBuffer, imageMime = 'image/png', imageDataUri, durationSec = 6, aspect = '16:9', model, onProgress }) {
    const s = getSettings();
    const chosen = (model || s.models.grokVideo || MODELO_VIDEO).trim();
    const segundos = Math.min(15, Math.max(1, Math.round(Number(durationSec) || 6)));

    const body = {
        model: chosen,
        prompt: String(prompt || '').trim(),
        duration: segundos,
        aspect_ratio: aspectoValido(aspect, ASPECTOS_VIDEO),
        resolution: (s.models.grokVideoResolution || '720p'),
    };

    /* Imagen a video. La API admite URL o base64; se manda data-uri, que es lo
       que ya tiene preparado studio.js, y si lo rechaza se prueba con el base64
       pelado antes de rendirse. */
    const dataUri = imageDataUri || (imageBuffer ? `data:${imageMime};base64,${imageBuffer.toString('base64')}` : null);
    if (dataUri) {
        body.image = dataUri;
    }

    let inicio;
    try {
        inicio = await postTolerante(`${BASE}/videos/generations`, body, ['resolution', 'aspect_ratio', 'duration'], 120000);
    } catch (err) {
        if (dataUri && err?.status === 400 && imageBuffer) {
            body.image = imageBuffer.toString('base64');
            inicio = await postTolerante(`${BASE}/videos/generations`, body, ['resolution', 'aspect_ratio', 'duration'], 120000);
        } else {
            throw err;
        }
    }

    const requestId = inicio?.request_id || inicio?.id;
    if (!requestId) {
        throw new Error('[grok] Imagine Video no devolvio request_id: ' + JSON.stringify(inicio).slice(0, 300));
    }

    /* Sondeo: hasta 10 minutos. La media son ~30 s, pero con la cola llena
       tarda mucho mas y cortar antes de tiempo tira un video ya pagado. */
    for (let i = 0; i < 120; i++) {
        await sleep(5000);
        const op = await getJson('grok', `${BASE}/videos/${encodeURIComponent(requestId)}`, { headers: headers() });
        const estado = String(op?.status || '').toLowerCase();

        if (onProgress) {
            onProgress(`Grok Imagine generando... ${Math.round((i * 5) / 6) / 10} min`);
        }

        if (estado === 'done') {
            const url = op?.video?.url || op?.url;
            if (!url) {
                throw new Error('[grok] Imagine dice "done" pero no trae video: ' + JSON.stringify(op).slice(0, 300));
            }
            /* El enlace de vidgen.x.ai ya viene firmado. Se pide SIN cabecera de
               autorizacion: los almacenes firmados suelen rechazar la peticion
               si ademas lleva Authorization. Si aun asi fallara, se reintenta
               con la clave, que es lo que hace falta si algun dia lo sirven
               desde la propia API. */
            let buffer;
            try {
                buffer = await download(url, { timeoutMs: 600000 });
            } catch (err) {
                buffer = await download(url, { headers: headers(), timeoutMs: 600000 });
            }
            return {
                buffer,
                ext: 'mp4',
                model: chosen,
                provider: 'grok',
                /* Grok genera audio propio. El montaje tiene que saberlo para no
                   pisarlo con la locucion ni con la musica de cama. */
                /* Grok genera audio propio (dialogo, ambiente y musica). El
                   montaje NO lo usa, y no es un descuido: la duracion de cada
                   plano la fija la locucion, y el clip se estira con
                   -stream_loop para llegar, asi que su audio se repetiria
                   entrecortado. Se anota para poder avisar por pantalla y para
                   que quien quiera el clip suelto sepa que lo lleva. */
                tieneAudio: true,
                duration: Number(op?.video?.duration) || segundos,
            };
        }

        if (estado === 'failed') {
            const msg = op?.error?.message || op?.error?.code || JSON.stringify(op?.error || op);
            throw new Error('[grok] Imagine fallo: ' + String(msg).slice(0, 400));
        }
        if (estado === 'expired') {
            throw new Error('[grok] la peticion de video ha caducado antes de poder recogerla');
        }
    }
    throw new Error('[grok] Imagine Video agoto el tiempo de espera (10 min)');
}

module.exports = {
    id: 'grok',
    name: 'Grok Imagine (xAI) — imagen y video con audio',
    caps: ['image', 'video'],
    generateImage,
    generateVideo,
    /* Se exportan para las pruebas y para que la interfaz sepa que ofrecer. */
    ASPECTOS_IMAGEN,
    ASPECTOS_VIDEO,
    MODELO_IMAGEN,
    MODELO_VIDEO,
};
