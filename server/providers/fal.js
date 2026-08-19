/**
 * fal.js — fal.ai: Flux, Kling, Veo, audio. Endpoint sincrono muy rapido.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { postJson, download } = require('./http');
const { getKey, getSettings } = require('../config');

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

async function run(modelId, input, timeoutMs = 900000) {
    /* fal.run es SINCRONO y cobra por peticion: si se reintenta, se paga otra
       vez la misma generacion. Se manda una sola vez. */
    return postJson('fal', `https://fal.run/${modelId}`, {
        headers: headers(), body: input, timeoutMs, retries: 0,
    });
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

async function generateImage({ prompt, aspect = '16:9', count = 1, model }) {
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

async function generateVideo({ prompt, imageUrl, imageDataUri, durationSec = 5, aspect = '16:9', model }) {
    const s = getSettings();
    const chosen = (model || s.models.falVideo || 'fal-ai/kling-video/v2/master/image-to-video').trim();
    const input = {
        prompt,
        duration: String(Math.min(10, Math.max(5, Math.round(durationSec)))),
        aspect_ratio: aspect,
    };
    const img = imageDataUri || imageUrl;
    if (img) {
        input.image_url = img;
    }
    const res = await run(chosen, input);
    const urls = collectUrls(res.video || res);
    if (!urls.length) {
        throw new Error('[fal] sin video: ' + JSON.stringify(res).slice(0, 300));
    }
    return { buffer: await download(urls[0]), ext: 'mp4', model: chosen, provider: 'fal' };
}

async function music({ prompt, durationSec = 120, model }) {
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
    name: 'fal.ai (Flux / Kling / Veo / audio)',
    caps: ['image', 'video', 'music'],
    generateImage,
    generateVideo,
    music,
    run,
};
