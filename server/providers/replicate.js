/**
 * replicate.js — catalogo abierto: Flux (imagen), Kling/Luma (video),
 * MusicGen (musica). Modelo configurable como "owner/nombre".
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { postJson, getJson, download, sleep } = require('./http');
const { getKey, getSettings } = require('../config');

const BASE = 'https://api.replicate.com/v1';

function key() {
    const k = getKey('replicate');
    if (!k) {
        throw new Error('Falta REPLICATE_API_TOKEN en el .env (alta en https://replicate.com/account/api-tokens)');
    }
    return k;
}

function headers() {
    return { authorization: 'Bearer ' + key() };
}

/**
 * Lanza una prediccion y espera al resultado. Acepta "owner/model" o
 * "owner/model:version".
 */
async function run(modelRef, input, { timeoutMs = 900000, onProgress } = {}) {
    let url;
    let body;
    if (modelRef.includes(':')) {
        url = `${BASE}/predictions`;
        body = { version: modelRef.split(':')[1], input };
    } else {
        url = `${BASE}/models/${modelRef}/predictions`;
        body = { input };
    }

    let pred = await postJson('replicate', url, { headers: headers(), body, timeoutMs: 120000 });
    const started = Date.now();

    while (pred.status && !['succeeded', 'failed', 'canceled'].includes(pred.status)) {
        if (Date.now() - started > timeoutMs) {
            throw new Error('[replicate] tiempo de espera agotado');
        }
        await sleep(3000);
        pred = await getJson('replicate', `${BASE}/predictions/${pred.id}`, { headers: headers() });
        if (onProgress) {
            onProgress(`replicate: ${pred.status}`);
        }
    }
    if (pred.status !== 'succeeded') {
        throw new Error('[replicate] ' + pred.status + ': ' + JSON.stringify(pred.error || '').slice(0, 400));
    }
    const output = pred.output;
    const urls = Array.isArray(output) ? output.filter((x) => typeof x === 'string') : (typeof output === 'string' ? [output] : []);
    if (!urls.length && output && typeof output === 'object') {
        for (const value of Object.values(output)) {
            if (typeof value === 'string' && value.startsWith('http')) {
                urls.push(value);
            }
        }
    }
    if (!urls.length) {
        throw new Error('[replicate] la salida no contiene ninguna URL: ' + JSON.stringify(output).slice(0, 300));
    }
    return urls;
}

async function generateImage({ prompt, aspect = '16:9', count = 1, model }) {
    const s = getSettings();
    const chosen = (model || s.models.replicateImage || 'black-forest-labs/flux-1.1-pro').trim();
    const out = [];
    for (let i = 0; i < count; i++) {
        const urls = await run(chosen, {
            prompt,
            aspect_ratio: aspect,
            output_format: 'png',
            safety_tolerance: 5,
        });
        for (const url of urls) {
            out.push({ buffer: await download(url), ext: 'png', model: chosen, provider: 'replicate' });
        }
    }
    return out;
}

async function generateVideo({ prompt, imageUrl, imageDataUri, durationSec = 5, aspect = '16:9', model, onProgress }) {
    const s = getSettings();
    const chosen = (model || s.models.replicateVideo || 'kwaivgi/kling-v2.1').trim();
    const input = {
        prompt,
        duration: Math.min(10, Math.max(5, Math.round(durationSec))),
        aspect_ratio: aspect,
    };
    if (imageDataUri) {
        input.start_image = imageDataUri;
        input.image = imageDataUri;
    } else if (imageUrl) {
        input.start_image = imageUrl;
        input.image = imageUrl;
    }
    const urls = await run(chosen, input, { onProgress });
    return { buffer: await download(urls[0]), ext: 'mp4', model: chosen, provider: 'replicate' };
}

async function music({ prompt, durationSec = 120, model, onProgress }) {
    const s = getSettings();
    const chosen = (model || s.models.replicateMusic || 'meta/musicgen').trim();
    const urls = await run(chosen, {
        prompt,
        duration: Math.min(300, Math.max(8, Math.round(durationSec))),
        output_format: 'mp3',
        model_version: 'stereo-large',
        normalization_strategy: 'peak',
    }, { onProgress });
    return { buffer: await download(urls[0]), ext: 'mp3', model: chosen, provider: 'replicate' };
}

module.exports = {
    id: 'replicate',
    name: 'Replicate (Flux / Kling / MusicGen)',
    caps: ['image', 'video', 'music'],
    generateImage,
    generateVideo,
    music,
    run,
};
