/**
 * gemini.js — Google AI Studio: Imagen 4 (imagenes), Veo (video),
 * Gemini (texto) y Gemini TTS (voz).
 *
 * Endpoint unico: https://generativelanguage.googleapis.com/v1beta/models
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { postJson, getJson, download, sleep } = require('./http');
const { getKey, getSettings } = require('../config');

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

/* Modelos permitidos por la normativa del proyecto. El campo de la config
   manda si no esta vacio. */
const ALLOWED_TEXT = [
    'gemini-3-flash-preview',
    'gemini-3-pro-preview',
    'gemini-flash-latest',
    'gemini-flash-lite-latest',
];
/* Modelos de imagen. OJO: "imagen-4.0-generate-001" aparece en la lista de la
   API pero responde 404 "no longer available to new users" en cuentas nuevas.
   Los que funcionan hoy son los nativos de Gemini (via :generateContent). */
const ALLOWED_IMAGE = [
    'gemini-3-pro-image',
    'gemini-3-pro-image-preview',
    'gemini-3.1-flash-image',
    'gemini-3.1-flash-image-preview',
    'gemini-3.1-flash-lite-image',
    'gemini-2.5-flash-image',
    'imagen-4.0-generate-001',
    'imagen-4.0-ultra-generate-001',
    'imagen-4.0-fast-generate-001',
];

function key() {
    const k = getKey('gemini');
    if (!k) {
        throw new Error('Falta GEMINI_API_KEY en el .env (alta gratuita en https://aistudio.google.com/apikey)');
    }
    return k;
}

function headers() {
    return { 'x-goog-api-key': key() };
}

function pick(configured, allowed, fallback) {
    const value = (configured || '').trim();
    if (!value) {
        return fallback;
    }
    // Se acepta cualquier modelo de la familia: Google los renombra a menudo y
    // el campo de la configuracion tiene que poder seguirles el ritmo.
    if (allowed && !allowed.includes(value) && !/^(gemini|imagen|veo)-/.test(value)) {
        console.warn(`[gemini] modelo "${value}" fuera de la lista permitida; se usa ${fallback}`);
        return fallback;
    }
    return value;
}

/**
 * Traduce los errores tipicos de Google a algo que se pueda accionar.
 */
function explain(err) {
    const message = String(err && err.message ? err.message : err);
    if (/no longer available to new users/i.test(message)) {
        return new Error('Ese modelo de imagen ya no se sirve a cuentas nuevas. En Ajustes > Modelos pon "gemini-3-pro-image" (o "gemini-3.1-flash-image", mas barato).');
    }
    if (/spending cap|spend cap/i.test(message)) {
        return 'Google ha bloqueado la peticion porque tu proyecto ha llegado al TOPE DE GASTO mensual que tienes configurado.\n\n'
            + 'Entra en https://ai.studio/spend, elige tu proyecto y sube (o quita) el limite.\n\n'
            + 'No es un problema de la clave ni del plan: es un tope que tu mismo pusiste (o que viene por defecto).';
    }
    if (/exceeded your current quota|check your plan and billing/i.test(message)) {
        return new Error('Google ha rechazado la peticion por CUOTA: los modelos de imagen y video necesitan FACTURACION ACTIVADA en tu proyecto de Google Cloud. Entra en https://aistudio.google.com/apikey, pulsa "Set up Billing" y asocia una tarjeta. Mientras tanto puedes generar imagenes con fal.ai, Freepik/Magnific o OpenAI.');
    }
    if (/API key not valid|API_KEY_INVALID/i.test(message)) {
        return new Error('La clave de Google no es valida. Generala de nuevo en https://aistudio.google.com/apikey y pegala en Ajustes.');
    }
    return err;
}

/* ---------------------------------------------------------------- imagen -- */

/**
 * Genera N imagenes con Imagen 4 (o con un modelo Gemini de imagen si se
 * configura uno que empiece por "gemini-").
 */
async function generateImage(args) {
    try {
        return await generateImageInner(args);
    } catch (err) {
        throw explain(err);
    }
}

async function generateImageInner({ prompt, negative, aspect = '16:9', count = 1, model, baseImage, baseMime, refImages }) {
    const s = getSettings();
    const chosen = pick(model || s.models.geminiImage, ALLOWED_IMAGE, 'gemini-3-pro-image');

    /* Con imagen de partida solo valen los modelos "gemini-*": son los que
       aceptan una imagen dentro de la conversacion y devuelven otra. Los de la
       familia Imagen son de texto a imagen y no la mirarian siquiera. */
    if (baseImage || (refImages && refImages.length)) {
        const conVision = chosen.startsWith('gemini-') ? chosen : 'gemini-3-pro-image';
        return generateImageWithGemini({
            prompt, aspect, count, model: conVision, baseImage, baseMime, refImages,
        });
    }

    if (chosen.startsWith('gemini-')) {
        return generateImageWithGemini({ prompt, aspect, count, model: chosen });
    }

    // OJO: Imagen 4 YA NO acepta "negativePrompt" (la API responde 400
    // "Setting negativePrompt is no longer supported"). El prompt negativo solo
    // se aplica en los proveedores que lo soportan (Flux via fal/Replicate).
    const body = {
        instances: [{ prompt }],
        parameters: {
            sampleCount: Math.min(4, Math.max(1, count)),
            aspectRatio: aspect,
            personGeneration: 'allow_adult',
        },
    };

    const res = await callPredictTolerant(chosen, body);
    const preds = res.predictions || [];
    if (!preds.length) {
        throw new Error('[gemini] Imagen no devolvio ninguna prediccion. Respuesta: ' + JSON.stringify(res).slice(0, 300));
    }
    return preds.map((p) => ({
        buffer: Buffer.from(p.bytesBase64Encoded || p.image?.bytesBase64Encoded || '', 'base64'),
        ext: (p.mimeType || 'image/png').includes('jpeg') ? 'jpg' : 'png',
        model: chosen,
        provider: 'gemini',
    }));
}

/**
 * Google retira parametros de Imagen de vez en cuando y responde 400 diciendo
 * cual sobra. En vez de dejar el lote muerto, se quita ese parametro y se
 * reintenta: solo "sampleCount" y "aspectRatio" son imprescindibles.
 */
async function callPredictTolerant(model, body) {
    const OPTIONAL = ['personGeneration', 'negativePrompt', 'safetySetting', 'addWatermark', 'outputOptions'];
    let attempt = JSON.parse(JSON.stringify(body));

    for (let i = 0; i <= OPTIONAL.length; i++) {
        try {
            return await postJson('gemini', `${BASE}/${model}:predict`, { headers: headers(), body: attempt, timeoutMs: 240000 });
        } catch (err) {
            const message = String(err && err.message ? err.message : err);
            const unsupported = /no longer supported|not supported|Unknown name|Invalid JSON payload|Cannot find field/i.test(message);
            if (!unsupported) {
                throw err;
            }
            // Averigua que parametro molesta; si no lo dice, quita el siguiente opcional.
            const named = OPTIONAL.find((key) => message.includes(key) && attempt.parameters[key] !== undefined);
            const victim = named || OPTIONAL.find((key) => attempt.parameters[key] !== undefined);
            if (!victim) {
                throw err;
            }
            console.warn(`[gemini] la API rechaza "${victim}"; se quita y se reintenta.`);
            delete attempt.parameters[victim];
        }
    }
    throw new Error('[gemini] Imagen rechaza todos los parametros probados.');
}

/**
 * Alternativa: generacion de imagen con los modelos multimodales Gemini 3.
 */
async function generateImageWithGemini({ prompt, aspect, count, model, baseImage, baseMime, refImages }) {
    const out = [];
    /* Si hay imagen de partida va PRIMERO en las partes: el modelo la trata
       como el material sobre el que trabajar, y el texto como la instruccion de
       que hacer con ella (cambiar el estilo, anadir elementos, recomponer). */
    const partes = [];
    if (baseImage) {
        partes.push({ inline_data: { mime_type: baseMime || 'image/png', data: baseImage.toString('base64') } });
    }
    /* REFERENCIAS DE PERSONAJE. Van cada una precedida de una linea que dice
       de quien es: sin ese rotulo, con dos o tres caras el modelo no sabe cual
       corresponde a cada nombre del prompt y las mezcla. */
    for (const ref of (refImages || [])) {
        if (ref.texto) { partes.push({ text: ref.texto }); }
        partes.push({ inline_data: { mime_type: ref.mime || 'image/png', data: ref.buffer.toString('base64') } });
    }
    partes.push({ text: prompt });

    for (let i = 0; i < count; i++) {
        const res = await postJson('gemini', `${BASE}/${model}:generateContent`, {
            headers: headers(),
            body: {
                contents: [{ role: 'user', parts: partes }],
                generationConfig: {
                    responseModalities: ['IMAGE'],
                    imageConfig: { aspectRatio: aspect },
                },
            },
            timeoutMs: 240000,
        });
        const parts = res.candidates?.[0]?.content?.parts || [];
        for (const part of parts) {
            if (part.inlineData?.data) {
                out.push({
                    buffer: Buffer.from(part.inlineData.data, 'base64'),
                    ext: (part.inlineData.mimeType || 'image/png').includes('jpeg') ? 'jpg' : 'png',
                    model,
                    provider: 'gemini',
                });
            }
        }
    }
    if (!out.length) {
        throw new Error('[gemini] el modelo no devolvio imagen (revisa que el modelo soporte salida IMAGE)');
    }
    return out;
}

/* ----------------------------------------------------------------- video -- */

/**
 * Veo: operacion de larga duracion. Se lanza y se sondea hasta que termina.
 * Si se pasa una imagen, se usa como primer fotograma (image-to-video).
 */
async function generateVideo({ prompt, imageBuffer, imageMime = 'image/png', durationSec = 8, aspect = '16:9', model, onProgress }) {
    const s = getSettings();
    const chosen = (model || s.models.geminiVideo || 'veo-3.1-generate-preview').trim();

    const instance = { prompt };
    if (imageBuffer) {
        instance.image = { bytesBase64Encoded: imageBuffer.toString('base64'), mimeType: imageMime };
    }

    const start = await postJson('gemini', `${BASE}/${chosen}:predictLongRunning`, {
        headers: headers(),
        body: {
            instances: [instance],
            parameters: {
                aspectRatio: aspect,
                durationSeconds: Math.round(durationSec),
                personGeneration: 'allow_adult',
            },
        },
        timeoutMs: 120000,
    });

    const opName = start.name;
    if (!opName) {
        throw new Error('[gemini] Veo no devolvio operacion: ' + JSON.stringify(start).slice(0, 300));
    }

    // Sondeo: hasta 15 minutos.
    for (let i = 0; i < 180; i++) {
        await sleep(5000);
        const op = await getJson('gemini', `https://generativelanguage.googleapis.com/v1beta/${opName}`, { headers: headers() });
        if (onProgress) {
            onProgress(`Veo generando... ${Math.round((i * 5) / 60 * 10) / 10} min`);
        }
        if (op.error) {
            throw new Error('[gemini] Veo error: ' + JSON.stringify(op.error).slice(0, 400));
        }
        if (op.done) {
            const resp = op.response || {};
            const samples = resp.generatedSamples || resp.generateVideoResponse?.generatedSamples || resp.predictions || [];
            for (const sample of samples) {
                const uri = sample.video?.uri || sample.uri || sample.videoUri;
                if (uri) {
                    /* La clave va en CABECERA, nunca en la URL. Si va en la
                       query, cualquier error de descarga la escupe entera en el
                       mensaje que se ve en pantalla y en el log. */
                    const buffer = await download(uri, { headers: headers() });
                    return { buffer, ext: 'mp4', model: chosen, provider: 'gemini' };
                }
                const b64 = sample.video?.bytesBase64Encoded || sample.bytesBase64Encoded;
                if (b64) {
                    return { buffer: Buffer.from(b64, 'base64'), ext: 'mp4', model: chosen, provider: 'gemini' };
                }
            }
            throw new Error('[gemini] Veo termino sin video utilizable: ' + JSON.stringify(op).slice(0, 400));
        }
    }
    throw new Error('[gemini] Veo agoto el tiempo de espera (15 min)');
}

/* ------------------------------------------------------------------ texto -- */

async function text(args) {
    try {
        return await textInner(args);
    } catch (err) {
        throw explain(err);
    }
}

async function textInner({ system, prompt, model, maxTokens = 4000, documents }) {
    const s = getSettings();
    const chosen = pick(model || s.models.geminiText, ALLOWED_TEXT, 'gemini-flash-latest');

    // Gemini lee PDFs nativamente como parte inline.
    const parts = [];
    for (const doc of documents || []) {
        parts.push({ inline_data: { mime_type: doc.mime || 'application/pdf', data: doc.buffer.toString('base64') } });
    }
    parts.push({ text: prompt });

    const body = {
        contents: [{ role: 'user', parts }],
        generationConfig: { maxOutputTokens: maxTokens, temperature: 0.8 },
    };
    if (system) {
        body.systemInstruction = { parts: [{ text: system }] };
    }
    const res = await postJson('gemini', `${BASE}/${chosen}:generateContent`, { headers: headers(), body, timeoutMs: 300000 });
    const replyParts = res.candidates?.[0]?.content?.parts || [];
    return replyParts.map((p) => p.text || '').join('').trim();
}

/* ------------------------------------------------------------------ vision -- */

/**
 * Mira una imagen y responde en texto. Es lo que permite comprobar que una
 * captura de pantalla es de verdad la que se habia pedido.
 */
async function analyzeImage({ imageBuffer, mime = 'image/png', system, prompt, model, maxTokens = 1500 }) {
    try {
        const s = getSettings();
        const chosen = pick(model || s.models.geminiText, ALLOWED_TEXT, 'gemini-flash-latest');
        const body = {
            contents: [{
                role: 'user',
                parts: [
                    { inline_data: { mime_type: mime, data: imageBuffer.toString('base64') } },
                    { text: prompt },
                ],
            }],
            generationConfig: { maxOutputTokens: maxTokens, temperature: 0.3 },
        };
        if (system) {
            body.systemInstruction = { parts: [{ text: system }] };
        }
        const res = await postJson('gemini', `${BASE}/${chosen}:generateContent`, { headers: headers(), body, timeoutMs: 180000 });
        return (res.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
    } catch (err) {
        throw explain(err);
    }
}

/* -------------------------------------------------------------------- voz -- */

/**
 * Gemini TTS: devuelve PCM crudo (24 kHz, 16 bit, mono). Se envuelve en WAV.
 */
async function tts({ text: input, voice, model, styleInstruction }) {
    const s = getSettings();
    const chosen = (model || s.models.geminiTts || 'gemini-2.5-flash-preview-tts').trim();
    const voiceName = voice || s.voice.geminiVoice || 'Charon';
    const prompt = styleInstruction ? `${styleInstruction}\n\n${input}` : input;

    const res = await postJson('gemini', `${BASE}/${chosen}:generateContent`, {
        headers: headers(),
        body: {
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
            },
        },
        timeoutMs: 240000,
    });

    const part = (res.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData?.data);
    if (!part) {
        throw new Error('[gemini] TTS no devolvio audio: ' + JSON.stringify(res).slice(0, 300));
    }
    const pcm = Buffer.from(part.inlineData.data, 'base64');
    const mime = part.inlineData.mimeType || 'audio/L16;rate=24000';
    const rate = parseInt((mime.match(/rate=(\d+)/) || [, '24000'])[1], 10);
    return { buffer: pcmToWav(pcm, rate, 1, 16), ext: 'wav', model: chosen, provider: 'gemini' };
}

function pcmToWav(pcm, sampleRate, channels, bits) {
    const byteRate = (sampleRate * channels * bits) / 8;
    const blockAlign = (channels * bits) / 8;
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + pcm.length, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(channels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bits, 34);
    header.write('data', 36);
    header.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([header, pcm]);
}

module.exports = {
    id: 'gemini',
    name: 'Google Gemini / Imagen / Veo',
    caps: ['image', 'video', 'text', 'voice', 'vision'],
    generateImage,
    generateVideo,
    text,
    tts,
    analyzeImage,
};
