/**
 * openai-compat.js — un solo motor para TODOS los servicios que hablan el
 * dialecto de OpenAI (`/chat/completions`).
 *
 * Eso incluye media docena de servicios en la nube (OpenRouter, Groq, DeepSeek,
 * Mistral, xAI, Together) y CASI TODAS las IAs locales (Ollama, LM Studio, Jan,
 * llama.cpp, vLLM, LocalAI, text-generation-webui). Escribir un fichero por
 * cada uno seria copiar y pegar lo mismo doce veces.
 *
 * Las IAs LOCALES no necesitan clave: se detectan porque su direccion apunta a
 * tu propio ordenador.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { postJson, getJson } = require('./http');
const { getKey, getSettings } = require('../config');

/* ------------------------------------------------------------- catalogo -- */

/**
 * `local: true`  -> corre en tu ordenador, no cuesta dinero y no pide clave.
 * `vision: true` -> puede mirar imagenes (depende del modelo que cargues).
 */
const SERVICIOS = {
    /* ---------------------------------------------------- EN TU ORDENADOR -- */
    ollama: {
        name: 'Ollama (local)',
        baseUrl: 'http://127.0.0.1:11434/v1',
        model: 'llama3.2',
        local: true,
        vision: true,
        listPath: 'http://127.0.0.1:11434/api/tags',
        alta: 'Descarga Ollama de https://ollama.com, instalalo y en una consola escribe: ollama pull llama3.2',
        nota: 'Lo mas facil para empezar. Para que lea capturas de pantalla usa un modelo con vision: ollama pull llama3.2-vision',
    },
    lmstudio: {
        name: 'LM Studio (local)',
        baseUrl: 'http://127.0.0.1:1234/v1',
        model: '',
        local: true,
        vision: true,
        listPath: 'http://127.0.0.1:1234/v1/models',
        alta: 'Descarga LM Studio de https://lmstudio.ai, carga un modelo y activa el servidor local en la pestana Developer.',
        nota: 'Interfaz grafica, comodo para probar modelos. Deja el campo Modelo vacio y usa el que tengas cargado.',
    },
    jan: {
        name: 'Jan (local)',
        baseUrl: 'http://127.0.0.1:1337/v1',
        model: '',
        local: true,
        listPath: 'http://127.0.0.1:1337/v1/models',
        alta: 'Descarga Jan de https://jan.ai y activa el servidor local en Settings > Advanced.',
    },
    llamacpp: {
        name: 'llama.cpp / vLLM (local)',
        baseUrl: 'http://127.0.0.1:8080/v1',
        model: '',
        local: true,
        listPath: 'http://127.0.0.1:8080/v1/models',
        alta: 'Arranca el servidor: llama-server -m modelo.gguf --port 8080   (o vLLM con --port 8080).',
        nota: 'Para quien ya tiene sus modelos GGUF. vLLM es lo habitual si tienes una GPU potente.',
    },
    localai: {
        name: 'LocalAI (local)',
        baseUrl: 'http://127.0.0.1:8080/v1',
        model: '',
        local: true,
        listPath: 'http://127.0.0.1:8080/v1/models',
        alta: 'Sigue https://localai.io — corre en Docker y ademas hace imagenes y voz.',
    },

    /* --------------------------------------------------------- EN LA NUBE -- */
    openrouter: {
        name: 'OpenRouter (cientos de modelos con una sola clave)',
        baseUrl: 'https://openrouter.ai/api/v1',
        model: 'anthropic/claude-sonnet-4.5',
        keyEnv: 'OPENROUTER_API_KEY',
        vision: true,
        listPath: 'https://openrouter.ai/api/v1/models',
        alta: 'https://openrouter.ai/keys',
        nota: 'La opcion mas practica: una clave y acceso a Claude, GPT, Gemini, Llama, DeepSeek... Util cuando un proveedor esta saturado.',
    },
    groq: {
        name: 'Groq (muy rapido y barato)',
        baseUrl: 'https://api.groq.com/openai/v1',
        model: 'llama-3.3-70b-versatile',
        keyEnv: 'GROQ_API_KEY',
        listPath: 'https://api.groq.com/openai/v1/models',
        alta: 'https://console.groq.com/keys',
        nota: 'Escribe a una velocidad que no tiene rival. Ideal para traducir subtitulos o mejorar prompts.',
    },
    deepseek: {
        name: 'DeepSeek (muy barato)',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        keyEnv: 'DEEPSEEK_API_KEY',
        alta: 'https://platform.deepseek.com/api_keys',
        nota: 'De lo mas barato del mercado para textos largos.',
    },
    mistral: {
        name: 'Mistral (europeo)',
        baseUrl: 'https://api.mistral.ai/v1',
        model: 'mistral-large-latest',
        keyEnv: 'MISTRAL_API_KEY',
        listPath: 'https://api.mistral.ai/v1/models',
        alta: 'https://console.mistral.ai/api-keys',
        nota: 'Empresa francesa: los datos se procesan en la UE.',
    },
    xai: {
        name: 'xAI (Grok)',
        baseUrl: 'https://api.x.ai/v1',
        model: 'grok-4',
        keyEnv: 'XAI_API_KEY',
        vision: true,
        alta: 'https://console.x.ai',
    },
    together: {
        name: 'Together AI (modelos abiertos)',
        baseUrl: 'https://api.together.xyz/v1',
        model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
        keyEnv: 'TOGETHER_API_KEY',
        vision: true,
        alta: 'https://api.together.ai/settings/api-keys',
    },
    custom: {
        name: 'Otro servicio (compatible con OpenAI)',
        baseUrl: '',
        model: '',
        keyEnv: 'CUSTOM_API_KEY',
        vision: true,
        alta: 'Pon aqui la direccion de cualquier servicio que hable el dialecto de OpenAI.',
        nota: 'Para lo que salga manana. Solo hace falta que acepte POST /chat/completions.',
    },
};

/* ------------------------------------------------------------- utilidades -- */

function ajustes(id) {
    const s = getSettings();
    const guardado = (s.compat && s.compat[id]) || {};
    const base = SERVICIOS[id] || {};
    return {
        baseUrl: (guardado.baseUrl || base.baseUrl || '').trim().replace(/\/+$/, ''),
        model: (guardado.model || base.model || '').trim(),
        listPath: (guardado.listPath || base.listPath || '').trim(),
        local: Boolean(base.local),
        vision: Boolean(base.vision),
        keyEnv: base.keyEnv || null,
    };
}

/** Una direccion que apunta a tu propio ordenador no necesita clave. */
function esLocal(baseUrl) {
    return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\]|0\.0\.0\.0)(:\d+)?/i.test(String(baseUrl));
}

function cabeceras(id, cfg) {
    const h = { 'content-type': 'application/json' };
    const clave = getKey(id);
    if (clave) {
        h.authorization = 'Bearer ' + clave;
    }
    if (id === 'openrouter') {
        // OpenRouter pide identificarse; ademas asi salen las estadisticas.
        h['HTTP-Referer'] = 'https://github.com/ecomexperts/generador-de-contenido';
        h['X-Title'] = 'Generador de Contenido';
    }
    return h;
}

function comprobar(id, cfg) {
    if (!cfg.baseUrl) {
        throw new Error(`Falta la direccion del servicio "${(SERVICIOS[id] || {}).name || id}". Ponla en Ajustes > IA local y otros servicios.`);
    }
    if (!esLocal(cfg.baseUrl) && cfg.keyEnv && !getKey(id)) {
        throw new Error(`Falta la clave de "${(SERVICIOS[id] || {}).name || id}" (${cfg.keyEnv}). Ponla en Ajustes > Claves de API.`);
    }
}

/**
 * Los servicios locales tardan mas en arrancar el modelo la primera vez.
 */
function tiempoLimite(cfg) {
    return cfg.local || esLocal(cfg.baseUrl) ? 900000 : 300000;
}

function explicar(id, cfg, err) {
    const mensaje = String(err && err.message ? err.message : err);
    if (/ECONNREFUSED|fetch failed|ENOTFOUND/i.test(mensaje) && (cfg.local || esLocal(cfg.baseUrl))) {
        const s = SERVICIOS[id] || {};
        return new Error(`No hay nadie escuchando en ${cfg.baseUrl}.\n\n`
            + `Comprueba que ${s.name || id} esta ARRANCADO en tu ordenador.\n\n`
            + (s.alta ? 'Como ponerlo en marcha: ' + s.alta : ''));
    }
    if (/model .*not found|no such model|model_not_found/i.test(mensaje)) {
        return new Error(`Ese servicio no tiene cargado el modelo "${cfg.model}".\n\n`
            + 'Pulsa "Ver modelos disponibles" en Ajustes > IA local y elige uno de la lista.');
    }
    return err;
}

/* ------------------------------------------------------------------ texto -- */

async function text(id, { system, prompt, model, maxTokens = 4000, documents }) {
    const cfg = ajustes(id);
    comprobar(id, cfg);

    if (documents && documents.length) {
        throw new Error('Este servicio no lee PDFs directamente. Elige Gemini o Claude para leer documentos, '
            + 'o convierte el PDF a DOCX o TXT.');
    }

    const messages = [];
    if (system) {
        messages.push({ role: 'system', content: system });
    }
    messages.push({ role: 'user', content: prompt });

    try {
        const res = await postJson(id, `${cfg.baseUrl}/chat/completions`, {
            headers: cabeceras(id, cfg),
            body: {
                model: (model || cfg.model || '').trim() || undefined,
                messages,
                max_tokens: maxTokens,
                temperature: 0.8,
            },
            timeoutMs: tiempoLimite(cfg),
        });
        const eleccion = res.choices?.[0] || {};
        const mensaje = eleccion.message || {};
        const salida = mensaje.content;

        /* Los modelos de RAZONAMIENTO (gpt-oss, DeepSeek-R1, QwQ, gemma con
           thinking...) gastan tokens pensando antes de escribir nada, y ese
           pensamiento va en `reasoning`, no en `content`. Si el limite de tokens
           se agota durante la reflexion, `content` llega VACIO y parece que el
           modelo no ha respondido. */
        if ((!salida || !String(salida).trim()) && mensaje.reasoning) {
            if (eleccion.finish_reason === 'length') {
                throw new Error(`El modelo "${model || cfg.model}" es de RAZONAMIENTO y se ha quedado sin tokens mientras pensaba, `
                    + 'antes de escribir la respuesta.\n\n'
                    + 'Soluciones:\n'
                    + '  - Usa un modelo normal, sin razonamiento (por ejemplo llama3.2 o mistral en Ollama).\n'
                    + '  - O sube el limite de tokens, aunque para guiones largos sale caro en tiempo.');
            }
            throw new Error(`El modelo "${model || cfg.model}" ha pensado pero no ha escrito respuesta. `
                + 'Prueba con otro modelo.');
        }
        if (typeof salida !== 'string' || !salida.trim()) {
            throw new Error('Respuesta vacia o inesperada del modelo. '
                + (eleccion.finish_reason ? 'Motivo: ' + eleccion.finish_reason + '. ' : '')
                + JSON.stringify(res).slice(0, 200));
        }
        return salida.trim();
    } catch (err) {
        throw explicar(id, cfg, err);
    }
}

/* ----------------------------------------------------------------- vision -- */

async function analyzeImage(id, { imageBuffer, mime = 'image/png', system, prompt, model, maxTokens = 1500 }) {
    const cfg = ajustes(id);
    comprobar(id, cfg);

    const messages = [];
    if (system) {
        messages.push({ role: 'system', content: system });
    }
    messages.push({
        role: 'user',
        content: [
            { type: 'image_url', image_url: { url: `data:${mime};base64,${imageBuffer.toString('base64')}` } },
            { type: 'text', text: prompt },
        ],
    });

    try {
        const res = await postJson(id, `${cfg.baseUrl}/chat/completions`, {
            headers: cabeceras(id, cfg),
            body: {
                model: (model || cfg.model || '').trim() || undefined,
                messages,
                max_tokens: maxTokens,
                temperature: 0.3,
            },
            timeoutMs: tiempoLimite(cfg),
        });
        return String(res.choices?.[0]?.message?.content || '').trim();
    } catch (err) {
        throw explicar(id, cfg, err);
    }
}

/* ---------------------------------------------------------------- modelos -- */

/** Lista los modelos que ese servicio tiene disponibles ahora mismo. */
async function listModels(id) {
    const cfg = ajustes(id);
    if (!cfg.listPath) {
        return [];
    }
    try {
        const res = await getJson(id, cfg.listPath, { headers: cabeceras(id, cfg), timeoutMs: 20000 });
        // Ollama responde {models:[{name}]}; el resto, {data:[{id}]}.
        if (Array.isArray(res.models)) {
            return res.models.map((m) => String(m.name || m.model)).filter(Boolean);
        }
        if (Array.isArray(res.data)) {
            return res.data.map((m) => String(m.id)).filter(Boolean);
        }
        return [];
    } catch (err) {
        throw explicar(id, cfg, err);
    }
}

/** ¿Esta ese servicio funcionando ahora mismo? */
async function probe(id) {
    const cfg = ajustes(id);
    if (!cfg.baseUrl) {
        return { id, ok: false, motivo: 'sin direccion configurada' };
    }
    try {
        const modelos = await listModels(id);
        return { id, ok: true, baseUrl: cfg.baseUrl, modelos: modelos.slice(0, 60), total: modelos.length };
    } catch (err) {
        return { id, ok: false, baseUrl: cfg.baseUrl, motivo: String(err.message).split('\n')[0] };
    }
}

/* ------------------------------------------------------------- fabricacion -- */

/** Crea el proveedor con la forma que espera el registro. */
function crear(id) {
    const base = SERVICIOS[id];
    const caps = ['text'];
    if (base.vision) {
        caps.push('vision');
    }
    return {
        id,
        name: base.name,
        caps,
        local: Boolean(base.local),
        compat: true,
        text: (args) => text(id, args),
        analyzeImage: (args) => analyzeImage(id, args),
        listModels: () => listModels(id),
        probe: () => probe(id),
    };
}

module.exports = { SERVICIOS, crear, listModels, probe, esLocal, ajustes };
