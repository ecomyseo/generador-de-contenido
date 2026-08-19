/**
 * claude.js — Anthropic Claude: el cerebro de texto del estudio.
 * Reescribe narracion, mejora prompts visuales y redacta metadatos de YouTube.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { postJson } = require('./http');
const { getKey, getSettings } = require('../config');

const BASE = 'https://api.anthropic.com/v1';

function key() {
    const k = getKey('claude');
    if (!k) {
        throw new Error('Falta ANTHROPIC_API_KEY en el .env (alta en https://console.anthropic.com)');
    }
    return k;
}

async function text({ system, prompt, model, maxTokens = 4000, documents }) {
    const s = getSettings();
    const chosen = (model || s.models.claudeText || 'claude-sonnet-5').trim();

    // Claude lee PDFs nativamente: mucho mejor que cualquier extractor casero.
    const content = [];
    for (const doc of documents || []) {
        content.push({
            type: 'document',
            source: { type: 'base64', media_type: doc.mime || 'application/pdf', data: doc.buffer.toString('base64') },
        });
    }
    content.push({ type: 'text', text: prompt });

    const body = {
        model: chosen,
        max_tokens: maxTokens,
        messages: [{ role: 'user', content: content.length === 1 ? prompt : content }],
    };
    if (system) {
        body.system = system;
    }
    const res = await postJson('claude', `${BASE}/messages`, {
        headers: {
            'x-api-key': key(),
            'anthropic-version': '2023-06-01',
        },
        body,
        timeoutMs: 240000,
    });
    return (res.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
}

/**
 * Mira una imagen y responde en texto.
 */
async function analyzeImage({ imageBuffer, mime = 'image/png', system, prompt, model, maxTokens = 1500 }) {
    const s = getSettings();
    const chosen = (model || s.models.claudeText || 'claude-sonnet-5').trim();
    const body = {
        model: chosen,
        max_tokens: maxTokens,
        messages: [{
            role: 'user',
            content: [
                { type: 'image', source: { type: 'base64', media_type: mime, data: imageBuffer.toString('base64') } },
                { type: 'text', text: prompt },
            ],
        }],
    };
    if (system) {
        body.system = system;
    }
    const res = await postJson('claude', `${BASE}/messages`, {
        headers: { 'x-api-key': key(), 'anthropic-version': '2023-06-01' },
        body,
        timeoutMs: 180000,
    });
    return (res.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('').trim();
}

module.exports = {
    id: 'claude',
    name: 'Anthropic Claude (texto y vision)',
    caps: ['text', 'vision'],
    text,
    analyzeImage,
};
