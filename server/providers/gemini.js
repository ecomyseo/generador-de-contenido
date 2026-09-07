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

/* Orden de preferencia cuando el modelo de video es "auto": del mas barato al
   mas caro. Lite cuesta 0,05 €/s; el estandar, 0,40 €/s, por el mismo plano. */
const VEO_PREFERENCIA = [
    'veo-3.1-lite-generate-preview',
    'veo-3.1-fast-generate-preview',
    'veo-3.1-generate-preview',
];
const VEO_POR_DEFECTO = VEO_PREFERENCIA[0];

/* La lista de modelos de la API se pide una vez por hora como mucho: es gratis,
   pero no hace falta preguntarla en cada clip. */
let cacheModelos = { cuando: 0, lista: [] };

/**
 * Que modelos Veo puede usar ESTA clave, segun la propia API de Google.
 *
 * Esto es lo que permite que el programa se ponga al dia solo: cuando Google
 * saque un Veo nuevo aparecera aqui sin tocar codigo, y con el modelo en
 * "auto" se elegira el mas barato que exista de la lista de preferencia.
 */
async function listVideoModels() {
    if (Date.now() - cacheModelos.cuando < 3600000 && cacheModelos.lista.length) {
        return cacheModelos.lista;
    }
    const res = await getJson('gemini', `${BASE}?pageSize=200`, { headers: headers(), timeoutMs: 20000 });
    const lista = (res.models || [])
        .map((m) => String(m.name || '').replace(/^models\//, ''))
        .filter((n) => /^veo-/i.test(n))
        .sort();
    cacheModelos = { cuando: Date.now(), lista };
    return lista;
}

/**
 * Resuelve "auto" (o vacio) al Veo mas barato que la clave pueda usar. Si la
 * lista no se puede consultar, se va al Lite: es el barato y el que hay.
 */
async function resolverVeo(configurado) {
    const v = String(configurado || '').trim();
    if (v && v.toLowerCase() !== 'auto') {
        return v;
    }
    try {
        const disponibles = await listVideoModels();
        const elegido = VEO_PREFERENCIA.find((m) => disponibles.includes(m));
        if (elegido) {
            return elegido;
        }
        /* Ninguno de los conocidos: el primero que huela a lite, o el primero. */
        const lite = disponibles.find((m) => /lite/i.test(m));
        if (lite || disponibles.length) {
            return lite || disponibles[0];
        }
    } catch (err) {
        console.warn('[gemini] no se pudo listar los modelos Veo:', err.message);
    }
    return VEO_POR_DEFECTO;
}

/* Parametros de Veo que se pueden sacrificar. `prompt` y la imagen jamas. */
const VEO_OPCIONALES = ['negativePrompt', 'generateAudio', 'resolution', 'personGeneration', 'durationSeconds', 'aspectRatio'];

/**
 * Traduce el rechazo del filtro de contenido de Veo a una frase accionable.
 *
 * Veo devuelve `done: true` y, en vez del video, un `raiMediaFilteredCount`
 * con el motivo. Sin esto el usuario ve "termino sin video utilizable" con
 * 400 caracteres de JSON detras y no sabe si el fallo es suyo, del prompt o
 * del programa. Y ojo: esta llamada YA se ha cobrado.
 */
function motivoFiltrado(op) {
    const r = op?.response?.generateVideoResponse || op?.response || {};
    if (!r.raiMediaFilteredCount) {
        return null;
    }
    const razones = (r.raiMediaFilteredReasons || []).join(' ');
    if (/audio/i.test(razones)) {
        return 'Veo ha bloqueado el clip por el AUDIO que iba a generar. Este programa descarta el audio de los clips '
            + '(la locucion es la que manda), asi que la solucion es pedirlo sin audio: en Ajustes > Modelos deja '
            + '"Gemini - audio en los clips" en "no". Si ya esta en "no", quita del prompt las frases sobre hablar, '
            + 'gritar o cantar.';
    }
    if (/person|people|child|face/i.test(razones)) {
        return 'Veo ha bloqueado el clip por las PERSONAS que aparecen. Suele pasar con menores o con primeros planos '
            + 'muy reconocibles. Prueba con un plano mas abierto o describe a la gente de forma generica.';
    }
    return 'Veo ha bloqueado el clip con su filtro de contenido: ' + (razones || 'sin motivo detallado')
        + '. Reescribe el prompt evitando lo que pueda haberlo disparado.';
}

/**
 * Que parametro rechaza la API, leido del mensaje de error.
 *
 * Veo cambia de version cada pocos meses y cada una admite unos parametros
 * distintos: `negativePrompt` existia en Veo 2 y en Veo 3.1 responde 400
 * "`negativePrompt` isn't supported by this model". Sin esto, un parametro
 * retirado deja el boton de animar muerto hasta que alguien toque el codigo.
 */
function campoSobrante(err, campos) {
    const texto = JSON.stringify(err?.payload || err?.message || '');
    for (const campo of campos) {
        const re = new RegExp(`\`?${campo}\`?[^\\n]{0,60}(isn't supported|is not supported|not supported|no longer|unknown|unexpected|invalid|unrecognized)|`
            + `(unknown|unexpected|unrecognized|invalid)[^\\n]{0,40}\`?${campo}\`?`, 'i');
        if (re.test(texto)) {
            return campo;
        }
    }
    return null;
}

/**
 * Lanza la operacion de Veo y, si la rechaza por un parametro que ese modelo
 * no admite, lo quita y repite. Un 400 se contesta ANTES de generar nada, asi
 * que reintentar aqui no cuesta un centimo.
 *
 * Devuelve tambien QUE se quito, porque no es un detalle interno: la API de
 * Gemini no admite `generateAudio` (solo Vertex AI), asi que al quitarlo el
 * clip llega CON banda sonora aunque se hubiera pedido mudo. Si no se dijera,
 * el programa anotaria "sin audio" en un fichero que lo lleva.
 */
async function postTolerante(url, instance, parameters, onProgress) {
    let actual = Object.assign({}, parameters);
    const quitados = [];

    for (let intento = 0; intento <= VEO_OPCIONALES.length; intento++) {
        try {
            const op = await postJson('gemini', url, {
                headers: headers(), body: { instances: [instance], parameters: actual }, timeoutMs: 120000,
            });
            return { op, quitados };
        } catch (err) {
            if (err?.status !== 400) {
                throw err;
            }
            const sobra = campoSobrante(err, VEO_OPCIONALES.filter((c) => !quitados.includes(c) && c in actual));
            if (!sobra) {
                throw err;
            }
            delete actual[sobra];
            quitados.push(sobra);
            if (onProgress) {
                onProgress(`  este modelo no admite "${sobra}": se quita y se repite`);
            }
        }
    }
    throw new Error('[gemini] Veo rechaza la peticion incluso sin parametros opcionales');
}

/**
 * Veo: operacion de larga duracion. Se lanza y se sondea hasta que termina.
 * Si se pasa una imagen, se usa como primer fotograma (image-to-video).
 *
 * Duracion: Veo solo acepta 4, 6 u 8 segundos; se redondea hacia arriba a la
 * siguiente permitida. Resolucion: 720p por defecto (la barata); 1080p y 4k se
 * eligen en Ajustes > Modelos. El audio va SIEMPRE incluido en el precio.
 */
async function generateVideo({ prompt, imageBuffer, imageMime = 'image/png', durationSec = 8, aspect = '16:9', model, resolution, negative, generateAudio, onProgress }) {
    const s = getSettings();
    const videomodelos = require('../videomodelos');
    const chosen = await resolverVeo(model || s.models.geminiVideo);
    const res = String(resolution || s.models.geminiVideoResolution || '720p').trim().toLowerCase();
    const segundos = videomodelos.duracion(chosen, durationSec, 8);
    /* Por defecto, SIN audio. El montaje descarta el audio del clip (el plano
       dura lo que dura la locucion y el clip se repite en bucle, asi que su
       banda sonora sonaria cortada), y ademas es el audio lo que mas veces
       dispara el filtro de contenido de Google. Se puede activar en Ajustes. */
    const conAudio = generateAudio !== undefined
        ? Boolean(generateAudio)
        : String(s.models.geminiVideoAudio || 'no').toLowerCase() === 'si';

    const instance = { prompt };
    if (imageBuffer) {
        instance.image = { bytesBase64Encoded: imageBuffer.toString('base64'), mimeType: imageMime };
    }

    const parameters = {
        aspectRatio: aspect === '9:16' ? '9:16' : '16:9',
        durationSeconds: segundos,
        resolution: res,
        personGeneration: 'allow_adult',
        generateAudio: conAudio,
    };
    /* `negative` solo se manda si lo pide quien llama. NO se hereda el negativo
       de las imagenes: Veo 3.1 no admite `negativePrompt` y responde 400
       "isn't supported by this model". Se deja el parametro por si un Veo
       futuro lo acepta, y de eso ya se encarga postTolerante. */
    const neg = String(negative || '').trim();
    if (neg) {
        parameters.negativePrompt = neg;
    }

    if (onProgress) {
        onProgress(`Veo (${chosen}, ${res}, ${segundos}s, ~${(videomodelos.precioSegundo('gemini', chosen, res) * segundos).toFixed(2)} €)...`);
    }

    const { op: start, quitados } = await postTolerante(`${BASE}/${chosen}:predictLongRunning`, instance, parameters, onProgress);

    /* Si la API no acepto `generateAudio`, el clip viene con la banda sonora
       que Veo genera de serie: pedirlo mudo no sirvio de nada. Se dice la
       verdad, porque el montaje decide con esto y el usuario lo lee en pantalla. */
    const audioReal = quitados.includes('generateAudio') ? true : conAudio;
    if (!conAudio && audioReal && onProgress) {
        onProgress('  aviso: esta API no deja pedir el clip mudo, asi que llega con audio. '
            + 'El montaje lo descarta igualmente.');
    }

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
            const filtrado = motivoFiltrado(op);
            if (filtrado) {
                throw new Error('[gemini] ' + filtrado);
            }
            const resp = op.response || {};
            const samples = resp.generatedSamples || resp.generateVideoResponse?.generatedSamples || resp.predictions || [];
            for (const sample of samples) {
                const uri = sample.video?.uri || sample.uri || sample.videoUri;
                if (uri) {
                    /* La clave va en CABECERA, nunca en la URL. Si va en la
                       query, cualquier error de descarga la escupe entera en el
                       mensaje que se ve en pantalla y en el log. */
                    const buffer = await download(uri, { headers: headers() });
                    return { buffer, ext: 'mp4', model: chosen, provider: 'gemini', resolucion: res, segundos, tieneAudio: audioReal };
                }
                const b64 = sample.video?.bytesBase64Encoded || sample.bytesBase64Encoded;
                if (b64) {
                    return { buffer: Buffer.from(b64, 'base64'), ext: 'mp4', model: chosen, provider: 'gemini', resolucion: res, segundos, tieneAudio: audioReal };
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
    listVideoModels,
    resolverVeo,
    motivoFiltrado,
    campoSobrante,
    VEO_PREFERENCIA,
    VEO_OPCIONALES,
    text,
    tts,
    analyzeImage,
};
