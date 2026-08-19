/**
 * providers/index.js — registro de proveedores y enrutado por capacidad.
 *
 * Capacidades: image | video | voice | music | text | sfx
 * El proveedor de cada capacidad se elige en Ajustes; cualquier llamada puede
 * forzar uno concreto pasando { provider: 'fal' }.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { getSettings, getKey } = require('../config');

const compat = require('./openai-compat');
const localMedia = require('./local-media');

const REGISTRY = {
    gemini: require('./gemini'),
    openai: require('./openai'),
    elevenlabs: require('./elevenlabs'),
    claude: require('./claude'),
    replicate: require('./replicate'),
    fal: require('./fal'),
    freepik: require('./freepik'),
    grok: require('./grok'),

    /* Imagenes y voz en tu propio ordenador. */
    automatic1111: localMedia.automatic1111,
    comfyui: localMedia.comfyui,
    piper: localMedia.piper,
};

/* Todo lo que habla el dialecto de OpenAI se fabrica desde una sola
   implementacion: media docena de servicios en la nube y casi todas las IAs
   locales. Ver providers/openai-compat.js. */
for (const id of Object.keys(compat.SERVICIOS)) {
    REGISTRY[id] = compat.crear(id);
}

const CAP_METHOD = {
    image: 'generateImage',
    video: 'generateVideo',
    voice: 'tts',
    music: 'music',
    text: 'text',
    sfx: 'soundEffect',
    upscale: 'upscale',
    relight: 'relight',
    style: 'styleTransfer',
    vision: 'analyzeImage',
};

function list() {
    return Object.values(REGISTRY).map((p) => ({
        id: p.id,
        name: p.name,
        caps: p.caps,
        local: Boolean(p.local),
        // Lo que corre en tu ordenador no necesita clave: esta listo si lo esta.
        ready: p.local ? true : Boolean(getKey(p.id)),
    }));
}

function byCapability(cap) {
    return Object.values(REGISTRY).filter((p) => p.caps.includes(cap)).map((p) => ({
        id: p.id,
        name: p.name,
        local: Boolean(p.local),
        ready: p.local ? true : Boolean(getKey(p.id)),
    }));
}

function resolve(cap, forced) {
    const s = getSettings();
    const id = (forced || s.providers[cap] || '').trim();
    const provider = REGISTRY[id];
    if (!provider) {
        throw new Error(`No hay proveedor configurado para "${cap}". Revisa Ajustes > Proveedores.`);
    }
    const method = CAP_METHOD[cap];
    if (typeof provider[method] !== 'function') {
        throw new Error(`El proveedor "${id}" no sabe hacer "${cap}".`);
    }
    // Los proveedores locales no llevan clave; los compatibles se validan solos.
    if (!provider.local && !provider.compat && !getKey(id)) {
        throw new Error(`Falta la clave de "${id}". Ponla en Ajustes > Claves de API o en el fichero .env.`);
    }
    return { provider, method };
}

/**
 * Llamada generica: call('image', {prompt, ...}, 'fal')
 */
async function call(cap, args, forced) {
    const { provider, method } = resolve(cap, forced);
    if (cap === 'voice') {
        return locutar(provider, method, args, forced);
    }
    return provider[method](args);
}

/**
 * La voz pasa por dos filtros antes de llegar al proveedor. Los dos van AQUI y
 * no en cada ruta, porque hay ocho sitios distintos que locutan y siempre se
 * quedaba alguno fuera.
 *
 * 1. ACOTACIONES. En el guion aparece "(rie)" o "[suspira]". El modelo por
 *    defecto de ElevenLabs no entiende eso y lo LEE en voz alta: se oye
 *    "parentesis rie". Se quitan del texto y, segun el modelo, o se convierten
 *    en etiquetas de audio que el locutor actua, o se traducen a un cambio de
 *    tono para esa linea.
 *
 * 2. CACHE. La misma frase con la misma voz no se paga dos veces. Locutar el
 *    video y luego el podcast era pagar dos veces exactamente lo mismo.
 */
async function locutar(provider, method, args, forced) {
    const acotaciones = require('../acotaciones');
    const cachevoz = require('../cachevoz');
    const { getSettings: ajustes } = require('../config');

    const modelo = args.model
        || (provider.id === 'elevenlabs' ? ajustes().models.elevenVoiceModel : '');
    const preparado = acotaciones.paraVoz(args.text, modelo, args.ajustes);

    if (!preparado.huboTexto) {
        /* La linea era SOLO una acotacion ("(rie)") y el modelo no las actua.
           No queda nada que decir; mandar una cadena vacia a la API es un error
           400. Se devuelve silencio del largo que ocupa el gesto. */
        const mudo = silencio(preparado.pausaExtra || 0.6);
        return Object.assign({ silencio: true, provider: provider.id }, mudo);
    }

    const peticion = Object.assign({}, args, {
        text: preparado.texto,
        ajustes: preparado.ajustes,
    });

    /* `sinCache` es para los reintentos: si el audio guardado resulto ser
       inservible, servirlo otra vez daria exactamente el mismo fallo. */
    if (!args.sinCache) {
        const guardado = cachevoz.buscar(peticion, forced || provider.id);
        if (guardado) {
            return Object.assign({ provider: provider.id, model: modelo }, guardado);
        }
    }

    delete peticion.sinCache;   // no es asunto del proveedor
    const res = await provider[method](peticion);
    cachevoz.guardar(peticion, forced || provider.id, res);
    return res;
}

/**
 * Audio mudo del largo pedido.
 *
 * Se fabrica en memoria en vez de tener un fichero suelto en el repositorio,
 * que se pierde al empaquetar el .exe.
 *
 * OJO con el binario: NO vale `require('ffmpeg-static')`. Dentro del .exe
 * empaquetado esa ruta apunta a un fichero que no existe, la llamada falla, y
 * lo que salia era un buffer VACIO. Ese fichero de cero bytes tumbaba el
 * montaje del podcast mas adelante con un ENOENT al renombrar el segmento.
 * Hay que usar el binario que ya resuelve `ffmpeg.js`, que sabe mirar en
 * `bin/`, en la variable de entorno y en el PATH.
 *
 * Y si aun asi no hubiera ffmpeg, se entrega un WAV construido a mano. Un WAV
 * mudo son 44 bytes de cabecera y ceros: no necesita nada y siempre es valido.
 * Devolver un buffer vacio no es una opcion: es mentir sobre el resultado.
 */
function silencio(segundos) {
    const dur = Math.max(0.2, Math.min(5, Number(segundos) || 0.6));
    try {
        const { execFileSync } = require('child_process');
        const { FFMPEG } = require('../ffmpeg');
        return {
            buffer: execFileSync(FFMPEG, [
                '-hide_banner', '-loglevel', 'error',
                '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono',
                '-t', String(dur), '-c:a', 'libmp3lame', '-b:a', '64k',
                '-f', 'mp3', 'pipe:1',
            ], { maxBuffer: 8 * 1024 * 1024 }),
            ext: 'mp3',
        };
    } catch (err) {
        return { buffer: wavMudo(dur), ext: 'wav' };
    }
}

/** WAV mudo de 44100 Hz, mono, 16 bits. Cabecera RIFF a mano y silencio detras. */
function wavMudo(segundos) {
    const hz = 44100;
    const muestras = Math.round(hz * segundos);
    const datos = muestras * 2;
    const buf = Buffer.alloc(44 + datos);
    buf.write('RIFF', 0);
    buf.writeUInt32LE(36 + datos, 4);
    buf.write('WAVE', 8);
    buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16);          // tamano del bloque fmt
    buf.writeUInt16LE(1, 20);           // PCM sin comprimir
    buf.writeUInt16LE(1, 22);           // mono
    buf.writeUInt32LE(hz, 24);
    buf.writeUInt32LE(hz * 2, 28);      // bytes por segundo
    buf.writeUInt16LE(2, 32);           // bytes por muestra
    buf.writeUInt16LE(16, 34);          // bits por muestra
    buf.write('data', 36);
    buf.writeUInt32LE(datos, 40);
    return buf;                          // el resto ya son ceros: silencio
}

function get(id) {
    return REGISTRY[id];
}

/**
 * Hay ahora mismo con que hacer esto? (proveedor elegido, y con clave si la pide)
 * Sirve para las funciones que MEJORAN el resultado pero no son imprescindibles:
 * preguntan antes en vez de reventar la generacion entera.
 */
function disponible(cap) {
    try {
        resolve(cap);
        return true;
    } catch (err) {
        return false;
    }
}

/** Comprueba cuales de los servicios locales estan funcionando ahora mismo. */
async function probeLocal() {
    const salida = [];
    for (const p of Object.values(REGISTRY)) {
        if (p.local && typeof p.probe === 'function') {
            salida.push(Object.assign({ name: p.name, caps: p.caps }, await p.probe()));
        }
    }
    return salida;
}

module.exports = { REGISTRY, list, byCapability, resolve, call, get, disponible, probeLocal, SERVICIOS_COMPAT: compat.SERVICIOS };

