/**
 * fal.js — fal.ai: Flux (imagen), MiniMax H3 / LTX / Kling / Veo (video),
 * audio. Una sola clave para cientos de modelos.
 *
 * VIDEO: COLA, NO LLAMADA SINCRONA
 * Antes se usaba `fal.run`, que es sincrono: la conexion se queda abierta
 * hasta que el clip esta hecho. Con Kling (dos o tres minutos) se cortaba por
 * el camino y, como fal cobra por peticion, el reintento pagaba dos veces. La
 * cola (`queue.fal.run`) devuelve un `request_id` al instante y se sondea el
 * estado: da igual lo que tarde. Con H3 Max Turbo tarda segundos, pero la
 * cola no cuesta nada mas y aguanta cualquier modelo.
 *
 * CADA FAMILIA HABLA DISTINTO
 * No hay un esquema de entrada comun. Kling quiere `duration: "5"` (texto) y
 * `aspect_ratio`; MiniMax H3 quiere `duration: 5` (numero, de 5 a 15) y
 * `resolution: "768P"`, y NO admite aspect_ratio en imagen a video (sigue el
 * de la imagen); LTX quiere `duration: "6"` de una lista cerrada y
 * `generate_audio`. Lo que sabe cada uno esta en videomodelos.js (familia); lo
 * que se le manda a cada uno, en `entradaVideo()` de aqui.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { postJson, getJson, download, sleep } = require('./http');
const { getKey, getSettings } = require('../config');
const videomodelos = require('../videomodelos');

const COLA = 'https://queue.fal.run';

function key() {
    const k = getKey('fal');
    if (!k) {
        throw new Error('Falta FAL_KEY en el .env (alta en https://fal.ai/dashboard/keys)');
    }
    return k;
}

function headers() {
    return { authorization: 'Key ' + key() };
}

/**
 * Llamada SINCRONA (imagen y musica: tardan segundos). fal.run cobra por
 * peticion: si se reintenta, se paga otra vez la misma generacion. Se manda
 * una sola vez.
 */
async function run(modelId, input, timeoutMs = 900000) {
    return postJson('fal', `https://fal.run/${modelId}`, {
        headers: headers(), body: input, timeoutMs, retries: 0,
    });
}

/**
 * Llamada POR COLA (video). Se encola, se sondea `status_url` y se recoge
 * `response_url`. Un modelo con subruta ("fal-ai/ltx-2.3/image-to-video/fast")
 * devuelve las URLs ya montadas: se usan tal cual, sin recomponerlas.
 */
async function runQueue(modelId, input, { timeoutMs = 1200000, onProgress, etiqueta = 'fal' } = {}) {
    const inicio = await postJson('fal', `${COLA}/${modelId}`, {
        headers: headers(), body: input, timeoutMs: 120000, retries: 0,
    });
    const requestId = inicio.request_id;
    const statusUrl = inicio.status_url || `${COLA}/${modelId}/requests/${requestId}/status`;
    const responseUrl = inicio.response_url || `${COLA}/${modelId}/requests/${requestId}`;
    if (!requestId) {
        throw new Error('[fal] la cola no devolvio request_id: ' + JSON.stringify(inicio).slice(0, 300));
    }

    const limite = Date.now() + timeoutMs;
    let espera = 2000;
    while (Date.now() < limite) {
        await sleep(espera);
        const st = await getJson('fal', statusUrl, { headers: headers(), timeoutMs: 30000 });
        const estado = String(st.status || '').toUpperCase();
        if (onProgress) {
            const pos = st.queue_position !== undefined ? ` (puesto ${st.queue_position} en la cola)` : '';
            onProgress(`${etiqueta}: ${estado.toLowerCase().replace('_', ' ')}${pos}`);
        }
        if (estado === 'COMPLETED') {
            return getJson('fal', responseUrl, { headers: headers(), timeoutMs: 60000 });
        }
        if (estado === 'FAILED' || estado === 'CANCELLED' || estado === 'ERROR') {
            throw new Error(`[fal] la generacion termino en ${estado}: ` + JSON.stringify(st).slice(0, 400));
        }
        /* Al principio se mira a menudo (H3 termina en segundos); despues, cada
           cinco, que es lo que tarda Kling en dar senales de vida. */
        espera = Math.min(5000, espera + 1000);
    }
    throw new Error(`[fal] agotado el tiempo de espera (${Math.round(timeoutMs / 60000)} min)`);
}

/**
 * Traduce los errores tipicos de fal a algo que se pueda accionar.
 *
 * Lo que llegaba antes a la pantalla era el JSON crudo del servicio:
 * `[fal] HTTP 403: {"detail":"User is locked. Reason: Exhausted balance..."}`.
 * Se entiende si sabes ingles y sabes que fal va con saldo prepago; si no, no
 * dice ni que el problema es la cuenta y no el programa. Es el mismo criterio
 * que `gemini.js`: el mensaje tiene que decir QUE pasa y QUE hacer.
 */
function explain(err) {
    const texto = JSON.stringify(err && (err.body || err.message) || err);
    if (/exhausted balance|user is locked|insufficient/i.test(texto)) {
        return new Error('Tu cuenta de fal.ai se ha quedado SIN SALDO. fal funciona con saldo prepago, no con '
            + 'factura a mes vencido. Recargala en https://fal.ai/dashboard/billing y vuelve a intentarlo. '
            + 'La clave es correcta: el problema es solo el saldo.');
    }
    if (err && err.status === 401) {
        return new Error('fal.ai no reconoce la clave. Generala de nuevo en https://fal.ai/dashboard/keys y '
            + 'pegala en Ajustes > Claves de API. El formato es "id:secreto", con los dos puntos.');
    }
    if (err && err.status === 404) {
        return new Error('Ese modelo no existe en fal.ai, o ha cambiado de nombre. Mira el identificador exacto en '
            + 'https://fal.ai/models y corrigelo en Ajustes > Modelos. En la lista desplegable del campo tienes '
            + 'los que el programa conoce, con su precio.');
    }
    if (err && err.status === 422) {
        return new Error('fal.ai ha rechazado los parametros de la peticion: ' + String(texto).slice(0, 300)
            + '\n\nSuele ser una duracion o una resolucion que ese modelo no admite. Cada familia acepta las suyas; '
            + 'las que el programa conoce estan en Ajustes, en la lista del campo del modelo.');
    }
    return err;
}

function collectUrls(res) {
    const urls = [];
    const visit = (node) => {
        if (!node) {
            return;
        }
        if (typeof node === 'string' && /^https?:\/\//.test(node)) {
            urls.push(node);
            return;
        }
        if (Array.isArray(node)) {
            node.forEach(visit);
            return;
        }
        if (typeof node === 'object') {
            if (typeof node.url === 'string') {
                urls.push(node.url);
                return;
            }
            Object.values(node).forEach(visit);
        }
    };
    visit(res);
    return urls;
}

async function generateImage(args) {
    try {
        return await generateImageInner(args);
    } catch (err) {
        throw explain(err);
    }
}

async function generateImageInner({ prompt, aspect = '16:9', count = 1, model }) {
    const s = getSettings();
    const chosen = (model || s.models.falImage || 'fal-ai/flux-pro/v1.1-ultra').trim();
    const res = await run(chosen, {
        prompt,
        num_images: Math.min(4, Math.max(1, count)),
        aspect_ratio: aspect,
        output_format: 'png',
        enable_safety_checker: false,
    });
    const urls = collectUrls(res.images || res);
    if (!urls.length) {
        throw new Error('[fal] sin imagenes: ' + JSON.stringify(res).slice(0, 300));
    }
    const out = [];
    for (const url of urls.slice(0, count)) {
        out.push({ buffer: await download(url), ext: 'png', model: chosen, provider: 'fal' });
    }
    return out;
}

/* ---------------------------------------------------------------- video -- */

/** A que familia pertenece un modelo que NO este en el catalogo, por su nombre. */
function familiaDe(modelId) {
    const f = videomodelos.ficha(modelId);
    if (f) {
        return f.familia;
    }
    const id = String(modelId).toLowerCase();
    if (/minimax|hailuo|\/h3/.test(id)) { return 'h3'; }
    if (/ltx/.test(id)) { return 'ltx'; }
    if (/kling/.test(id)) { return 'kling'; }
    if (/veo/.test(id)) { return 'veofal'; }
    return 'generico';
}

/**
 * El cuerpo de la peticion para cada familia. Se exporta para poder probarlo
 * sin red: el fallo tipico aqui es mandar `duration: 5` a quien quiere "5",
 * y eso es un 422 que solo se ve pagando.
 */
function entradaVideo({ modelId, prompt, img, durationSec, aspect, resolution, generateAudio }) {
    const familia = familiaDe(modelId);
    const segundos = videomodelos.duracion(modelId, durationSec, 5);
    const input = { prompt };
    if (img) {
        input.image_url = img;
    }

    if (familia === 'h3') {
        input.duration = Math.min(15, Math.max(5, segundos));
        input.resolution = /^480/i.test(resolution || '') ? '480P' : '768P';
        input.prompt_expansion_mode = 'balanced';
        input.enable_safety_checker = false;
        /* Sin imagen, el H3 si necesita saber el formato. */
        if (!img) {
            input.aspect_ratio = aspect;
        }
        return input;
    }

    if (familia === 'ltx') {
        const lista = [6, 8, 10, 12, 14, 16, 18, 20];
        const res = /^(1440|2160)/.test(resolution || '') ? String(resolution).toLowerCase() : '1080p';
        /* Por encima de 1080p solo hay hasta 10 s. */
        const tope = res === '1080p' ? 20 : 10;
        const d = lista.find((x) => x >= Math.min(segundos, tope)) || tope;
        input.duration = String(d);
        input.resolution = res;
        input.fps = '25';
        input.generate_audio = generateAudio !== false;
        return input;
    }

    if (familia === 'veofal') {
        input.duration = `${[4, 6, 8].find((x) => x >= segundos) || 8}s`;
        input.aspect_ratio = aspect;
        input.resolution = /1080/.test(resolution || '') ? '1080p' : '720p';
        input.generate_audio = generateAudio === true;   // sin audio es la mitad de precio
        return input;
    }

    /* Kling y lo que no conocemos: el esquema clasico. */
    input.duration = String(segundos >= 8 ? 10 : 5);
    input.aspect_ratio = aspect;
    if (familia === 'kling' && /\/v3\//.test(String(modelId))) {
        input.generate_audio = generateAudio === true;    // los Kling 3 cobran un 50 % mas con audio
    }
    return input;
}

async function generateVideo(args) {
    try {
        return await generateVideoInner(args);
    } catch (err) {
        throw explain(err);
    }
}

async function generateVideoInner({ prompt, imageUrl, imageDataUri, durationSec = 5, aspect = '16:9', model, resolution, generateAudio, onProgress }) {
    const s = getSettings();
    const chosen = (model || s.models.falVideo || 'minimax/h3-max-turbo/image-to-video').trim();
    const res = String(resolution || s.models.falVideoResolution || '').trim();
    const input = entradaVideo({
        modelId: chosen, prompt, img: imageDataUri || imageUrl, durationSec, aspect, resolution: res, generateAudio,
    });

    const ficha = videomodelos.ficha(chosen);
    if (onProgress) {
        const eur = videomodelos.precioSegundo('fal', chosen, input.resolution || res);
        onProgress(`fal (${ficha ? ficha.nombre : chosen}${input.resolution ? ', ' + input.resolution : ''}, ${input.duration}s, ~${(eur * Number(input.duration)).toFixed(2)} €)...`);
    }

    const out = await runQueue(chosen, input, { onProgress, etiqueta: ficha ? ficha.nombre : 'fal' });
    const urls = collectUrls(out.video || out);
    if (!urls.length) {
        throw new Error('[fal] sin video: ' + JSON.stringify(out).slice(0, 300));
    }
    return {
        buffer: await download(urls[0]),
        ext: 'mp4',
        model: chosen,
        provider: 'fal',
        resolucion: input.resolution || res,
        segundos: Number(input.duration) || undefined,
        tieneAudio: ficha ? ficha.audio && input.generate_audio !== false : Boolean(input.generate_audio),
    };
}

async function music(args) {
    try {
        return await musicInner(args);
    } catch (err) {
        throw explain(err);
    }
}

async function musicInner({ prompt, durationSec = 120, model }) {
    const s = getSettings();
    const chosen = (model || s.models.falMusic || 'fal-ai/stable-audio').trim();
    const res = await run(chosen, {
        prompt,
        seconds_total: Math.min(300, Math.max(10, Math.round(durationSec))),
    });
    const urls = collectUrls(res.audio_file || res.audio || res);
    if (!urls.length) {
        throw new Error('[fal] sin audio: ' + JSON.stringify(res).slice(0, 300));
    }
    return { buffer: await download(urls[0]), ext: 'mp3', model: chosen, provider: 'fal' };
}

module.exports = {
    id: 'fal',
    name: 'fal.ai (Flux / MiniMax H3 / LTX / Kling / audio)',
    caps: ['image', 'video', 'music'],
    generateImage,
    generateVideo,
    music,
    run,
    runQueue,
    entradaVideo,
    familiaDe,
    explain,
};
