/**
 * freepik.js — Freepik AI API, que es donde vive MAGNIFIC desde que Freepik lo
 * compro. Es el proveedor "todo en uno" del estudio:
 *
 *   - Magnific Upscaler      subir de resolucion y anadir detalle real
 *   - Magnific Relight       reiluminar un plano (hora del dia, dramatismo)
 *   - Magnific Style Transfer   imponer un estilo visual comun a toda la serie
 *   - Mystic / Flux / Imagen    generacion de imagen
 *   - Kling / Minimax           imagen a video
 *
 * TODAS las rutas son configurables en Ajustes > Modelos. Freepik reorganiza sus
 * endpoints con cierta frecuencia; si algo devuelve 404, se corrige ahi sin
 * tocar el codigo.
 *
 * Patron de la API: se envia el trabajo, devuelve un task_id, y se sondea hasta
 * COMPLETED. Aqui esta implementado de forma generica en submitAndPoll().
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { postJson, getJson, download, sleep } = require('./http');
const { getKey, getSettings } = require('../config');

const BASE = 'https://api.freepik.com';

function key() {
    const k = getKey('freepik');
    if (!k) {
        throw new Error('Falta FREEPIK_API_KEY en el .env (alta en https://www.freepik.com/api — es la misma clave para Magnific)');
    }
    return k;
}

function headers() {
    return { 'x-freepik-api-key': key() };
}

function path(name, fallback) {
    const s = getSettings();
    return String((s.freepik && s.freepik[name]) || fallback).trim().replace(/^\/+|\/+$/g, '');
}

/* ------------------------------------------------------- tareas asincronas -- */

/** Recoge todas las URLs http(s) que haya en la respuesta, este donde este. */
function collectUrls(node, out = []) {
    if (!node) {
        return out;
    }
    if (typeof node === 'string') {
        if (/^https?:\/\//.test(node)) {
            out.push(node);
        }
        return out;
    }
    if (Array.isArray(node)) {
        node.forEach((x) => collectUrls(x, out));
        return out;
    }
    if (typeof node === 'object') {
        Object.values(node).forEach((x) => collectUrls(x, out));
    }
    return out;
}

/** Algunas rutas devuelven base64 en vez de URL. */
function collectBase64(node, out = []) {
    if (!node || typeof node !== 'object') {
        return out;
    }
    if (Array.isArray(node)) {
        node.forEach((x) => collectBase64(x, out));
        return out;
    }
    for (const [k, v] of Object.entries(node)) {
        if (typeof v === 'string' && /^(base64|image|content)$/i.test(k) && v.length > 512 && !/^https?:/.test(v)) {
            out.push(v);
        } else if (typeof v === 'object') {
            collectBase64(v, out);
        }
    }
    return out;
}

/**
 * Envia el trabajo y espera al resultado. Si la respuesta ya trae el contenido
 * (algunas rutas son sincronas), no sondea.
 */
async function submitAndPoll(route, body, { timeoutMs = 900000, onProgress, label = 'freepik' } = {}) {
    const first = await postJson('freepik', `${BASE}/${route}`, { headers: headers(), body, timeoutMs: 180000 });

    const immediate = collectUrls(first).concat(collectBase64(first));
    const taskId = first?.data?.task_id || first?.task_id || first?.data?.id;

    if (!taskId && immediate.length) {
        return first;
    }
    if (!taskId) {
        throw new Error(`[freepik] respuesta sin task_id ni contenido: ${JSON.stringify(first).slice(0, 300)}`);
    }

    const started = Date.now();
    let waited = 0;
    while (Date.now() - started < timeoutMs) {
        await sleep(4000);
        waited += 4;
        const poll = await getJson('freepik', `${BASE}/${route}/${taskId}`, { headers: headers() });
        const status = String(poll?.data?.status || poll?.status || '').toUpperCase();

        if (onProgress) {
            onProgress(`${label}: ${status || 'procesando'} (${waited}s)`);
        }
        if (['COMPLETED', 'SUCCESS', 'DONE', 'FINISHED'].includes(status)) {
            return poll;
        }
        if (['FAILED', 'ERROR', 'CANCELLED'].includes(status)) {
            throw new Error(`[freepik] la tarea termino en ${status}: ${JSON.stringify(poll).slice(0, 300)}`);
        }
    }
    throw new Error('[freepik] se agoto el tiempo de espera de la tarea');
}

/** Del resultado de una tarea saca los buffers de imagen/video. */
async function harvest(result, ext) {
    const urls = collectUrls(result);
    const out = [];
    for (const url of urls) {
        out.push(await download(url));
    }
    if (!out.length) {
        for (const b64 of collectBase64(result)) {
            out.push(Buffer.from(b64.replace(/^data:[^,]+,/, ''), 'base64'));
        }
    }
    if (!out.length) {
        throw new Error(`[freepik] la tarea no devolvio ningun ${ext}: ${JSON.stringify(result).slice(0, 300)}`);
    }
    return out;
}

/* ------------------------------------------------ MAGNIFIC — upscale (*) -- */

/**
 * (*) La joya de la corona. Sube la resolucion inventando detalle coherente.
 * Aqui importa mucho: el efecto Ken Burns hace zoom sobre la imagen fija, y sin
 * resolucion de sobra ese zoom se ve blando. Pasar cada plano elegido por el
 * upscaler antes de montar cambia por completo el acabado.
 */
async function upscale({ imageBuffer, imageUrl, prompt, onProgress }) {
    const s = getSettings();
    const f = s.freepik || {};
    const body = {
        scale_factor: String(f.upscaleScale || '2x'),
        optimized_for: f.upscaleOptimizedFor || 'standard',
        creativity: Number(f.upscaleCreativity ?? 0),
        hdr: Number(f.upscaleHdr ?? 0),
        resemblance: Number(f.upscaleResemblance ?? 0),
        fractality: Number(f.upscaleFractality ?? 0),
        engine: f.upscaleEngine || 'automatic',
    };
    if (prompt) {
        body.prompt = prompt;
    }
    if (imageBuffer) {
        body.image = imageBuffer.toString('base64');
    } else if (imageUrl) {
        body.image = imageUrl;
    } else {
        throw new Error('[freepik] upscale sin imagen de entrada');
    }

    const route = path('upscalePath', 'v1/ai/image-upscaler');
    const result = await submitAndPoll(route, body, { onProgress, label: 'Magnific Upscaler' });
    const buffers = await harvest(result, 'imagen');
    return { buffer: buffers[0], ext: 'png', model: 'magnific-upscaler', provider: 'freepik' };
}

/* ------------------------------------------------- MAGNIFIC — reiluminar -- */

async function relight({ imageBuffer, prompt, onProgress }) {
    const s = getSettings();
    const f = s.freepik || {};
    const body = {
        image: imageBuffer.toString('base64'),
        prompt: prompt || 'dramatic cinematic lighting, warm golden hour, deep shadows',
        transfer_light_from_reference_image: undefined,
        light_transfer_strength: Number(f.relightStrength ?? 50),
        interpolate_from_original: true,
        change_background: 'auto',
        style: f.relightStyle || 'standard',
    };
    Object.keys(body).forEach((k) => body[k] === undefined && delete body[k]);

    const route = path('relightPath', 'v1/ai/image-relight');
    const result = await submitAndPoll(route, body, { onProgress, label: 'Magnific Relight' });
    const buffers = await harvest(result, 'imagen');
    return { buffer: buffers[0], ext: 'png', model: 'magnific-relight', provider: 'freepik' };
}

/* --------------------------------------------- MAGNIFIC — estilo comun -- */

/**
 * Impone el estilo de una imagen de referencia sobre otra. Es la forma mas
 * fiable de que los 72 planos de la temporada parezcan de la misma serie.
 */
async function styleTransfer({ imageBuffer, referenceBuffer, prompt, onProgress }) {
    const s = getSettings();
    const f = s.freepik || {};
    const body = {
        image: imageBuffer.toString('base64'),
        reference_image: referenceBuffer ? referenceBuffer.toString('base64') : undefined,
        prompt: prompt || undefined,
        style_strength: Number(f.styleStrength ?? 100),
        structure_strength: Number(f.structureStrength ?? 50),
        is_portrait: false,
    };
    Object.keys(body).forEach((k) => body[k] === undefined && delete body[k]);

    const route = path('stylePath', 'v1/ai/image-style-transfer');
    const result = await submitAndPoll(route, body, { onProgress, label: 'Magnific Style' });
    const buffers = await harvest(result, 'imagen');
    return { buffer: buffers[0], ext: 'png', model: 'magnific-style-transfer', provider: 'freepik' };
}

/* --------------------------------------------------- generacion de imagen -- */

async function generateImage({ prompt, aspect = '16:9', count = 1, model, onProgress }) {
    const s = getSettings();
    const route = path('imagePath', (model || s.models.freepikImage || 'v1/ai/mystic'));
    const f = s.freepik || {};

    const ASPECT = {
        '16:9': 'widescreen_16_9',
        '9:16': 'social_story_9_16',
        '1:1': 'square_1_1',
        '4:3': 'classic_4_3',
    };

    const out = [];
    for (let i = 0; i < Math.max(1, Math.min(4, count)); i++) {
        const body = {
            prompt,
            aspect_ratio: ASPECT[aspect] || 'widescreen_16_9',
            resolution: f.imageResolution || '2k',
            model: f.mysticModel || 'realism',
            creative_detailing: Number(f.creativeDetailing ?? 33),
            engine: f.mysticEngine || 'automatic',
            filter_nsfw: false,
            num_images: 1,
        };
        const result = await submitAndPoll(route, body, { onProgress, label: 'Freepik imagen' });
        const buffers = await harvest(result, 'imagen');
        for (const buffer of buffers) {
            out.push({ buffer, ext: 'png', model: route, provider: 'freepik' });
        }
    }
    return out;
}

/* ---------------------------------------------------------------- video -- */

async function generateVideo({ prompt, imageBuffer, durationSec = 5, model, onProgress }) {
    const s = getSettings();
    const route = path('videoPath', (model || s.models.freepikVideo || 'v1/ai/image-to-video/kling-v2-1-master'));
    const body = {
        prompt,
        duration: String(Math.min(10, Math.max(5, Math.round(durationSec)))),
    };
    if (imageBuffer) {
        body.image = imageBuffer.toString('base64');
    }
    const result = await submitAndPoll(route, body, { onProgress, label: 'Freepik video', timeoutMs: 1200000 });
    const buffers = await harvest(result, 'video');
    return { buffer: buffers[0], ext: 'mp4', model: route, provider: 'freepik' };
}

module.exports = {
    id: 'freepik',
    name: 'Freepik / Magnific (todo en uno)',
    caps: ['image', 'video', 'upscale', 'relight', 'style'],
    generateImage,
    generateVideo,
    upscale,
    relight,
    styleTransfer,
};
