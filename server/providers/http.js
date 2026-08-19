/**
 * http.js — utilidades comunes de red para los proveedores de IA.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

class ProviderError extends Error {
    constructor(provider, status, body) {
        const short = typeof body === 'string' ? body.slice(0, 600) : JSON.stringify(body).slice(0, 600);
        super(`[${provider}] HTTP ${status}: ${short}`);
        this.provider = provider;
        this.status = status;
        this.body = body;
    }
}

/**
 * Distingue el 429 "vas muy rapido" (reintentable) del 429 "no tienes plan ni
 * saldo" (no lo es: reintentar solo retrasa el error y multiplica la espera).
 */
function isHardQuota(payload) {
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload || '');
    return /check your plan and billing|billing|insufficient|quota exceeded for quota metric|exceeded your current quota/i.test(text);
}

async function readBody(res) {
    const type = res.headers.get('content-type') || '';
    if (type.includes('application/json')) {
        try {
            return await res.json();
        } catch (err) {
            return await res.text().catch(() => '');
        }
    }
    return await res.text();
}

/**
 * 529 (Anthropic) y 503 significan "estoy saturado, vuelve en un momento".
 * No es culpa de la peticion: hay que insistir mas y esperar mas.
 */
function isOverloaded(status, payload) {
    if (status === 529 || status === 503) {
        return true;
    }
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload || '');
    return /overloaded|temporarily unavailable|try again later/i.test(text);
}

/**
 * POST JSON con reintentos ante 429 / 5xx.
 */
async function postJson(provider, url, { headers = {}, body, timeoutMs = 180000, retries = 3 } = {}) {
    let lastErr = null;
    for (let attempt = 0; attempt <= retries + 3; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetch(url, {
                method: 'POST',
                headers: Object.assign({ 'content-type': 'application/json' }, headers),
                body: JSON.stringify(body),
                signal: controller.signal,
            });
            clearTimeout(timer);
            if (res.ok) {
                return await readBody(res);
            }
            const payload = await readBody(res);
            const err = new ProviderError(provider, res.status, payload);
            if (res.status === 429 && isHardQuota(payload)) {
                throw err; // cuota agotada o sin facturacion: reintentar no arregla nada
            }
            if (isOverloaded(res.status, payload)) {
                lastErr = err;
                // Saturacion del proveedor: se insiste mas y con mas calma.
                if (attempt >= retries + 3) {
                    throw err;
                }
                await sleep(Math.min(60000, 5000 * Math.pow(2, attempt)));
                continue;
            }
            if (res.status === 429 || res.status >= 500) {
                lastErr = err;
                await sleep(Math.min(30000, 2000 * Math.pow(2, attempt)));
                continue;
            }
            throw err;
        } catch (err) {
            clearTimeout(timer);
            if (err instanceof ProviderError) {
                throw err;
            }
            lastErr = err;
            if (attempt === retries) {
                break;
            }
            await sleep(Math.min(30000, 2000 * Math.pow(2, attempt)));
        }
    }
    throw lastErr || new Error(`[${provider}] fallo de red`);
}

/**
 * POST que devuelve binario (audio, imagen).
 *
 * OJO con `retries` aqui: estos endpoints son SINCRONOS y facturan por
 * peticion. Si la llamada llega al servidor y lo que falla es la respuesta (un
 * timeout de cliente, un corte de red), el trabajo YA SE HA PAGADO: reintentar
 * lo cobra otra vez. Por eso los que cuestan dinero se llaman con retries: 0.
 */
async function postBinary(provider, url, { headers = {}, body, timeoutMs = 180000, retries = 0 } = {}) {
    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetch(url, {
                method: 'POST',
                headers: Object.assign({ 'content-type': 'application/json' }, headers),
                body: JSON.stringify(body),
                signal: controller.signal,
            });
            clearTimeout(timer);
            if (res.ok) {
                const buf = Buffer.from(await res.arrayBuffer());
                return { buffer: buf, contentType: res.headers.get('content-type') || '' };
            }
            const payload = await readBody(res);
            const err = new ProviderError(provider, res.status, payload);
            if (res.status === 429 && isHardQuota(payload)) {
                throw err; // cuota agotada o sin facturacion: reintentar no arregla nada
            }
            if (isOverloaded(res.status, payload)) {
                lastErr = err;
                // Saturacion del proveedor: se insiste mas y con mas calma.
                if (attempt >= retries + 3) {
                    throw err;
                }
                await sleep(Math.min(60000, 5000 * Math.pow(2, attempt)));
                continue;
            }
            if (res.status === 429 || res.status >= 500) {
                lastErr = err;
                await sleep(Math.min(30000, 2000 * Math.pow(2, attempt)));
                continue;
            }
            throw err;
        } catch (err) {
            clearTimeout(timer);
            if (err instanceof ProviderError) {
                throw err;
            }
            /* Se cortó antes de recibir la respuesta. NO se reintenta: la
               generacion puede haberse hecho igual y estar ya cobrada. */
            if (err && (err.name === 'AbortError' || /aborted|timeout/i.test(String(err.message)))) {
                throw new Error(`[${provider}] la peticion se ha cortado por tiempo. `
                    + 'No la repito automaticamente porque este servicio cobra por llamada '
                    + 'y puede que ya se haya generado. Pulsa Reintentar si quieres pagarla otra vez.');
            }
            lastErr = err;
            if (attempt === retries) {
                break;
            }
            await sleep(2000 * Math.pow(2, attempt));
        }
    }
    throw lastErr || new Error(`[${provider}] fallo de red`);
}

async function getJson(provider, url, { headers = {}, timeoutMs = 60000 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, { headers, signal: controller.signal });
        const payload = await readBody(res);
        if (!res.ok) {
            throw new ProviderError(provider, res.status, payload);
        }
        return payload;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Descarga una URL a Buffer (los proveedores de video devuelven enlaces).
 */
/* Tope de descarga. Un clip de video de 10 s ronda los 20 MB; 512 MB es un
   margen enorme y a la vez impide que una respuesta rara llene el disco. */
const MAX_DESCARGA = 512 * 1024 * 1024;

/**
 * Solo se descargan URLs publicas por https/http. Las respuestas de las APIs de
 * IA traen enlaces, y no tiene ningun sentido que apunten a la red local: si lo
 * hicieran, seria el programa haciendo de puente hacia dentro de tu red.
 */
/** Deja la URL sin la query: ahi es donde viajan las credenciales. */
function sinSecretos(url) {
    try {
        const u = new URL(url);
        return u.origin + u.pathname;
    } catch (err) {
        return String(url).split('?')[0].slice(0, 120);
    }
}

function urlDescargable(url) {
    let u;
    try {
        u = new URL(url);
    } catch (err) {
        return false;
    }
    if (!/^https?:$/.test(u.protocol)) {
        return false;
    }
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
        return false;
    }
    if (/^(127\.|0\.|10\.|169\.254\.|192\.168\.)/.test(host)) {
        return false;
    }
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) {
        return false;
    }
    if (host === '::1' || /^f[cd][0-9a-f]{2}:/i.test(host)) {
        return false;
    }
    return true;
}

async function download(url, { headers = {}, timeoutMs = 600000, maxBytes = MAX_DESCARGA } = {}) {
    if (!urlDescargable(url)) {
        throw new Error('El proveedor ha devuelto un enlace que no se puede descargar (no es una direccion publica): ' + String(url).slice(0, 120));
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, { headers, signal: controller.signal, redirect: 'follow' });
        if (!res.ok) {
            // NUNCA la URL entera: puede llevar credenciales en la query y este
            // mensaje acaba en pantalla, en el log y en capturas que se comparten.
            throw new Error(`Descarga fallida (${res.status}) de ${sinSecretos(url)}`);
        }
        const anunciado = Number(res.headers.get('content-length') || 0);
        if (anunciado > maxBytes) {
            throw new Error(`La descarga son ${(anunciado / 1048576).toFixed(0)} MB, mas de lo permitido.`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > maxBytes) {
            throw new Error(`La descarga son ${(buf.length / 1048576).toFixed(0)} MB, mas de lo permitido.`);
        }
        return buf;
    } finally {
        clearTimeout(timer);
    }
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Extension de fichero a partir del content-type.
 */
function extFromType(contentType, fallback) {
    const map = {
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/webp': 'webp',
        'audio/mpeg': 'mp3',
        'audio/mp3': 'mp3',
        'audio/wav': 'wav',
        'audio/x-wav': 'wav',
        'audio/wave': 'wav',
        'video/mp4': 'mp4',
        'video/webm': 'webm',
    };
    const clean = String(contentType || '').split(';')[0].trim().toLowerCase();
    return map[clean] || fallback;
}

module.exports = { ProviderError, postJson, postBinary, getJson, download, urlDescargable, sleep, extFromType };
