/**
 * openai.js — imagenes (gpt-image-1), voz (gpt-4o-mini-tts) y texto.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { postJson, postBinary } = require('./http');
const { getKey, getSettings } = require('../config');

const BASE = 'https://api.openai.com/v1';

function key() {
    const k = getKey('openai');
    if (!k) {
        throw new Error('Falta OPENAI_API_KEY en el .env (alta en https://platform.openai.com/api-keys)');
    }
    return k;
}

function headers() {
    return { authorization: 'Bearer ' + key() };
}

const SIZE_BY_ASPECT = {
    '16:9': '1536x1024',
    '9:16': '1024x1536',
    '1:1': '1024x1024',
};

async function generateImage({ prompt, aspect = '16:9', count = 1, model }) {
    const s = getSettings();
    const chosen = (model || s.models.openaiImage || 'gpt-image-1').trim();
    const res = await postJson('openai', `${BASE}/images/generations`, {
        headers: headers(),
        body: {
            model: chosen,
            prompt,
            n: Math.min(4, Math.max(1, count)),
            size: SIZE_BY_ASPECT[aspect] || '1536x1024',
            quality: 'high',
        },
        timeoutMs: 300000,
    });
    const data = res.data || [];
    if (!data.length) {
        throw new Error('[openai] sin imagenes en la respuesta');
    }
    return data.map((d) => ({
        buffer: Buffer.from(d.b64_json, 'base64'),
        ext: 'png',
        model: chosen,
        provider: 'openai',
    }));
}

async function tts({ text, voice, model }) {
    const s = getSettings();
    const chosen = (model || s.models.openaiTts || 'gpt-4o-mini-tts').trim();
    const { buffer } = await postBinary('openai', `${BASE}/audio/speech`, {
        headers: headers(),
        body: {
            model: chosen,
            voice: voice || s.voice.openaiVoice || 'onyx',
            input: text,
            response_format: 'mp3',
            speed: Math.min(1.2, Math.max(0.8, Number(s.voice.speed) || 1)),
        },
        timeoutMs: 300000,
    });
    return { buffer, ext: 'mp3', model: chosen, provider: 'openai' };
}

async function text({ system, prompt, model, maxTokens = 4000, documents }) {
    const s = getSettings();
    const chosen = (model || s.models.openaiText || 'gpt-4o-mini').trim();
    if (documents && documents.length) {
        throw new Error('Para leer un PDF directamente elige Gemini o Claude como proveedor de texto (Ajustes > Que IA hace cada cosa). OpenAI aqui no lo admite; tambien puedes convertir el PDF a DOCX o TXT.');
    }
    const messages = [];
    if (system) {
        messages.push({ role: 'system', content: system });
    }
    messages.push({ role: 'user', content: prompt });
    const res = await postJson('openai', `${BASE}/chat/completions`, {
        headers: headers(),
        body: { model: chosen, messages, max_tokens: maxTokens, temperature: 0.8 },
    });
    return (res.choices?.[0]?.message?.content || '').trim();
}

module.exports = {
    id: 'openai',
    name: 'OpenAI (gpt-image-1 / TTS / GPT)',
    caps: ['image', 'voice', 'text'],
    generateImage,
    tts,
    text,
};
