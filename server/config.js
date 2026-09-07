/**
 * config.js — carga de .env, ajustes persistentes y rutas base del estudio.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');

/* Modo empaquetado (.exe): el codigo vive dentro del ejecutable, pero los datos
   (.env, data/, output/) y los binarios de ffmpeg tienen que estar en disco,
   junto al .exe. En modo desarrollo todo cuelga de la carpeta del proyecto. */
// GENERADOR_ROOT lo fija la aplicacion de Windows (Electron); process.pkg indica
// el .exe de consola; si no hay ninguno, estamos en modo desarrollo.
const IS_PACKAGED = Boolean(process.pkg) || Boolean(process.env.GENERADOR_ROOT);
const ROOT = process.env.GENERADOR_ROOT
    ? process.env.GENERADOR_ROOT
    : (process.pkg ? path.dirname(process.execPath) : path.resolve(__dirname, '..'));

/* Los ficheros de solo lectura (public/, docs/) viven dentro del ejecutable. */
const BUNDLE_ROOT = path.resolve(__dirname, '..');

const DATA_DIR = path.join(ROOT, 'data');
const OUTPUT_DIR = path.join(ROOT, 'output');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const ENV_FILE = path.join(ROOT, '.env');

/**
 * Busca la carpeta del kit (la que contiene 01_GUION_YOUTUBE.md) subiendo desde
 * donde este el programa. Asi da igual donde lo dejes: si esta dentro o al lado
 * de la carpeta del documental, lo encuentra solo.
 */
function findSourceDir() {
    let dir = ROOT;
    for (let i = 0; i < 6; i++) {
        if (fs.existsSync(path.join(dir, '01_GUION_YOUTUBE.md'))) {
            return dir;
        }
        const parent = path.dirname(dir);
        if (parent === dir) {
            break;
        }
        dir = parent;
    }
    // No hay ningun kit cerca: mejor vacio que apuntar a la raiz del disco.
    return '';
}

/* ------------------------------------------------------------------ .env -- */

/**
 * Parser .env minimo (sin dependencias). Soporta comentarios, comillas y
 * valores vacios. No sobreescribe variables ya presentes en el entorno.
 */
function loadEnv() {
    if (!fs.existsSync(ENV_FILE)) {
        return;
    }
    const raw = fs.readFileSync(ENV_FILE, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) {
            continue;
        }
        const eq = trimmed.indexOf('=');
        if (eq < 1) {
            continue;
        }
        const key = trimmed.slice(0, eq).trim();
        let value = trimmed.slice(eq + 1).trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1);
        }
        if (process.env[key] === undefined && value !== '') {
            process.env[key] = value;
        }
    }
}

loadEnv();

/* -------------------------------------------------------------- ajustes -- */

const DEFAULT_SETTINGS = {
    /* Rutas */
    sourceDir: findSourceDir(), // carpeta con los 0X_*.md
    /* Proveedor elegido para cada capacidad */
    providers: {
        image: 'gemini',
        video: 'gemini',
        voice: 'elevenlabs',
        music: 'elevenlabs',
        text: 'claude',
        upscale: 'freepik',
        relight: 'freepik',
        style: 'freepik',
        vision: 'gemini',
    },
    /* Freepik / Magnific. Las RUTAS son configurables porque Freepik reorganiza
       sus endpoints; si algo da 404 se corrige aqui sin tocar codigo. */
    freepik: {
        upscalePath: 'v1/ai/image-upscaler',
        relightPath: 'v1/ai/image-relight',
        stylePath: 'v1/ai/image-style-transfer',
        imagePath: 'v1/ai/mystic',
        videoPath: 'v1/ai/image-to-video/kling-v2-1-master',
        /* Magnific Upscaler */
        upscaleScale: '2x',            // 2x · 4x · 8x · 16x
        upscaleOptimizedFor: 'standard',
        upscaleCreativity: 0,          // -10 a 10. Alto = se inventa mas detalle
        upscaleHdr: 0,
        upscaleResemblance: 0,
        upscaleFractality: 0,
        upscaleEngine: 'automatic',
        /* Relight y estilo */
        relightStrength: 50,
        relightStyle: 'standard',
        styleStrength: 100,
        structureStrength: 50,
        /* Generacion de imagen (Mystic) */
        imageResolution: '2k',
        mysticModel: 'realism',
        creativeDetailing: 33,
        mysticEngine: 'automatic',
        /* Escalado automatico al elegir una imagen */
        autoUpscaleOnSelect: false,
    },
    /* Modelos: campo libre. Si esta vacio se usa el valor por defecto del proveedor. */
    models: {
        geminiImage: 'gemini-3-pro-image',
        /* Video: el modelo BARATO por defecto. "auto" pregunta a la API de
           Google que Veo hay y coge el mas barato (Lite > Fast > estandar).
           Ver videomodelos.js para precios y por que importa tanto. */
        geminiVideo: 'auto',
        geminiVideoResolution: '720p',  // 720p (barato), 1080p, 4k (solo Fast y estandar)
        /* "no" = el clip se genera MUDO. El montaje descarta el audio de los
           clips de todas formas, y es lo que mas veces dispara el filtro de
           contenido de Google ("issue with the audio for your prompt"). */
        geminiVideoAudio: 'no',
        geminiText: 'gemini-flash-latest',
        geminiTts: 'gemini-2.5-flash-preview-tts',
        openaiImage: 'gpt-image-1',
        openaiTts: 'gpt-4o-mini-tts',
        openaiText: 'gpt-4o-mini',
        claudeText: 'claude-sonnet-5',
        grokImage: 'grok-imagine-image-2.0',
        grokVideo: 'grok-imagine-video-1.5',
        grokImageResolution: '2k',      // 1k o 2k
        grokVideoResolution: '720p',    // 480p, 720p o 1080p
        elevenVoiceModel: 'eleven_multilingual_v2',
        elevenMusicModel: 'music_v1',
        replicateImage: 'black-forest-labs/flux-1.1-pro',
        replicateVideo: 'kwaivgi/kling-v2.1',
        replicateMusic: 'meta/musicgen',
        falImage: 'fal-ai/flux-pro/v1.1-ultra',
        /* MiniMax H3 Max Turbo: 0,04 €/s a 768P, clips de 5 a 15 s y listos en
           segundos. Kling 2 Master, el anterior, costaba siete veces mas. */
        falVideo: 'minimax/h3-max-turbo/image-to-video',
        falVideoResolution: '768P',      // 480P / 768P (H3) · 1080p / 1440p / 2160p (LTX)
        falMusic: 'fal-ai/stable-audio',
        freepikImage: 'v1/ai/mystic',
        freepikVideo: 'v1/ai/image-to-video/kling-v2-1-master',
    },
    /* Estilo visual (biblia de produccion §3) */
    style: {
        imageSuffix: 'cinematic, photorealistic, ultra-detailed, dramatic cinematic lighting, film grain, 16:9',
        imageNegative: 'text, watermark, logo, modern cars, modern clothing, deformed, blurry, extra limbs',
        videoSuffix: 'subtle natural motion (dust, drifting smoke, flowing water, flickering light, breathing crowd), no camera shake, cinematic, photorealistic, 16:9',
        aspect: '16:9',
        variantsPerShot: 3,
        /* Sincronia labial en los prompts de video:
           auto    = solo cuando hay personajes o caras en el plano (recomendado)
           siempre = tambien en planos sin gente, para blindar la voz en off
           nunca   = como antes, sin ninguna nota de labios */
        lipSync: 'auto',
    },
    /* Direccion y modelo de cada servicio compatible con OpenAI (locales y en
       la nube). Vacio = se usa el valor de fabrica del catalogo. */
    compat: {},
    /* Imagen y voz generadas en tu ordenador. */
    localMedia: {
        a1111Url: 'http://127.0.0.1:7860',
        a1111Steps: 28,
        a1111Sampler: 'DPM++ 2M Karras',
        a1111Cfg: 6,
        a1111Negative: 'text, watermark, logo, deformed, blurry, extra limbs, lowres',
        comfyUrl: 'http://127.0.0.1:8188',
        comfyWorkflow: '',
        piperExe: '',
        piperVoice: '',
    },
    /* Idiomas.
       source     : en que idioma esta escrito el guion
       audio      : en que idioma se LOCUTA (si difiere, se traduce antes)
       subtitles  : lista de idiomas de subtitulos que se entregan */
    languages: {
        source: 'es',
        audio: 'es',
        subtitles: ['es'],
    },
    /* Tope de gasto diario, en euros. 0 = sin tope.
       Es una ESTIMACION local: se cuentan las llamadas y se multiplican por un
       precio de referencia. No sustituye al panel del proveedor, pero corta a
       tiempo, que es lo que hace falta cuando se pulsa "rehacer todo". */
    gasto: {
        topeDiario: 0,
        avisarAl: 0.8,          // avisar al llegar a este porcentaje del tope
    },
    /* Voz */
    voice: {
        elevenVoiceId: '',            // se elige en la UI desde la lista de voces
        openaiVoice: 'onyx',
        geminiVoice: 'Charon',
        stability: 0.5,
        similarity: 0.75,
        style: 0.1,
        speed: 0.95,
    },
    /* Montaje */
    render: {
        /* horizontal (YouTube) · vertical (Shorts/TikTok/Reels) · cuadrado
           (Instagram) · both (horizontal+vertical) · todos (los tres) */
        orientation: 'horizontal',
        fit: 'auto',              // auto · cover (recorta) · blur · pad
        width: 1920,
        height: 1080,
        fps: 30,
        crf: 19,
        /* Codificador de video. "auto" elige el mas rapido de los que
           funcionan en esta maquina manteniendo la calidad: si hay GPU la usa.
           Ver server/codecs.js y scripts/bench-codec.js. */
        encoder: 'auto',
        /* Planos que se montan A LA VEZ. 0 = automatico segun nucleos y, si se
           codifica por GPU, segun cuantas sesiones admite la tarjeta. */
        paralelo: 0,
        /* Segundos de fundido entre las imagenes de un MISMO plano, cuando el
           plano lleva varias. Se recorta solo si el plano es corto: nunca
           puede comerse mas del 60% de cada imagen. */
        imageFade: 0.8,
        /* Ritmo: multiplica los silencios que rodean la voz en TODOS los
           planos. Es lo que mas cambia la sensacion de un documental.
           agil (0,55) · normal (1) · pausado (1,7) · solemne (2,4)
           Un plano concreto puede llevar los suyos con pausaAntes y
           pausaDespues, que mandan sobre esto. */
        ritmo: 'normal',
        /* Sonoridad. YouTube normaliza todo a unos -14 LUFS: si el episodio
           sale mas bajo, la plataforma lo sube y con el sube el ruido de
           fondo. Dejarlo ya en su sitio suena mejor que dejar que lo hagan
           ellos. false lo desactiva. */
        loudnorm: true,
        loudnormI: -14,
        /* Ken Burns con entrada y salida suaves en vez de a velocidad
           constante. Una camara de verdad acelera y frena. */
        kenBurnsSuave: true,
        /* Los proveedores de voz a veces dejan medio segundo de nada antes de
           la primera palabra. Como la duracion del plano sale de la del audio,
           ese silencio se acumula y el episodio se hace mas lento sin que se
           sepa por que. Se quita al generar la voz, no al montar. */
        recortarSilencio: true,
        /* BORRADOR: monta a un tercio de lado y con el codificador a toda
           pastilla. Para VER el episodio, no para publicarlo. Conserva la
           proporcion, o el encuadre no seria el que va a salir. */
        borrador: false,
        preset: 'medium',
        padStart: 0.35,               // silencio antes de la voz de cada plano
        padEnd: 0.65,                 // silencio despues
        minShotDuration: 3.5,
        transition: 'fade',           // 'fade' | 'cut'
        transitionDuration: 0.45,
        kenBurns: true,
        kenBurnsZoom: 1.16,
        musicVolume: 0.14,
        soundVolume: 0.18,            // volumen de los efectos [SONIDO] bajo la voz
        musicDuck: true,
        burnTitles: true,             // quemar [ROTULO] en el video
        burnSubtitles: false,         // quemar subtitulos de la narracion
        titleFont: 'Georgia',
        subtitleFont: 'Arial',
        /* Diseno del rotulo. Ver server/rotulos.js:
           documental · noticias · minimal · impacto · manuscrito · tecnico */
        rotuloDiseno: 'documental',
        /* Subtitulos con la palabra que se dice RESALTADA, en .ass. Es lo que
           funciona en vertical. El .srt sigue saliendo aparte para YouTube. */
        subResalte: true,
        subColor: 'FFFFFF',
        subColorActivo: 'FFD84D',
        subPalabras: 0,          // 0 = automatico segun orientacion
        /* Zona segura: las plataformas tapan parte del video con su interfaz.
           Los rotulos y los subtitulos se apartan de ahi. false lo desactiva. */
        zonaSegura: true,
        /* Caretas OPCIONALES: rutas relativas al proyecto. Se pegan al final
           del todo, cuando el episodio ya esta montado, para no tener que
           desplazar los tiempos de rotulos y subtitulos. Vacio = sin careta. */
        careta: '',
        cierre: '',
        /* Transicion entre las imagenes de un MISMO plano. xfade trae mas de
           cuarenta; en rotulos.js estan las que quedan bien con material fijo. */
        imageTransition: 'fade',
    },
};

let settings = null;

function deepMerge(base, extra) {
    const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    for (const [key, value] of Object.entries(extra || {})) {
        if (value && typeof value === 'object' && !Array.isArray(value) && base && typeof base[key] === 'object' && !Array.isArray(base[key])) {
            out[key] = deepMerge(base[key], value);
        } else if (value !== undefined) {
            out[key] = value;
        }
    }
    return out;
}

function ensureDirs() {
    for (const dir of [DATA_DIR, OUTPUT_DIR]) {
        try {
            fs.mkdirSync(dir, { recursive: true });
        } catch (err) {
            // No se puede crear (carpeta protegida por Windows). No se tumba el
            // arranque: el error se explicara cuando el usuario intente algo que
            // de verdad necesite escribir.
            console.error('[config] no puedo crear ' + dir + ': ' + err.message);
        }
    }
}

function getSettings() {
    if (settings) {
        return settings;
    }
    ensureDirs();
    let stored = {};
    if (fs.existsSync(SETTINGS_FILE)) {
        try {
            stored = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
        } catch (err) {
            console.warn('[config] settings.json ilegible, se usan los valores por defecto:', err.message);
        }
    }
    settings = migrate(deepMerge(DEFAULT_SETTINGS, stored));
    return settings;
}

/* Modelos que los proveedores han retirado. Si el usuario tiene uno guardado de
   una version anterior, se cambia por el vigente en vez de dejarlo fallar. */
const DEAD_MODELS = {
    'imagen-4.0-generate-001': 'gemini-3-pro-image',
    'imagen-4.0-ultra-generate-001': 'gemini-3-pro-image',
    'imagen-4.0-fast-generate-001': 'gemini-3.1-flash-image',
    'imagen-3.0-generate-002': 'gemini-3-pro-image',
};

/* Modelos de video que venian DE FABRICA en versiones anteriores y que son
   los caros. Solo se cambian si el usuario tiene exactamente ese valor, es
   decir, si nunca lo toco: lo que haya elegido a mano se respeta. */
const VIDEO_CARO_DE_FABRICA = {
    geminiVideo: { de: 'veo-3.1-generate-preview', a: 'auto' },
    falVideo: { de: 'fal-ai/kling-video/v2/master/image-to-video', a: 'minimax/h3-max-turbo/image-to-video' },
};

function migrate(current) {
    let changed = false;
    const replacement = DEAD_MODELS[current.models.geminiImage];
    if (replacement) {
        console.warn(`[config] "${current.models.geminiImage}" ya no se sirve; se cambia a "${replacement}".`);
        current.models.geminiImage = replacement;
        changed = true;
    }
    for (const [campo, cambio] of Object.entries(VIDEO_CARO_DE_FABRICA)) {
        if (current.models[campo] === cambio.de) {
            console.warn(`[config] video: "${cambio.de}" era el modelo de fabrica y es de los caros; se cambia a "${cambio.a}". Puedes volver a ponerlo en Ajustes > Modelos.`);
            current.models[campo] = cambio.a;
            changed = true;
        }
    }
    if (changed) {
        try {
            fs.writeFileSync(SETTINGS_FILE, JSON.stringify(current, null, 2), 'utf8');
        } catch (err) { /* solo lectura: se aplica en memoria */ }
    }
    return current;
}

function saveSettings(patch) {
    const merged = deepMerge(getSettings(), patch || {});
    settings = merged;
    ensureDirs();
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(merged, null, 2), 'utf8');
    return merged;
}

/* ------------------------------------------------------------------ keys -- */

const KEY_ENV = {
    gemini: 'GEMINI_API_KEY',
    claude: 'ANTHROPIC_API_KEY',
    openai: 'OPENAI_API_KEY',
    elevenlabs: 'ELEVENLABS_API_KEY',
    replicate: 'REPLICATE_API_TOKEN',
    fal: 'FAL_KEY',
    freepik: 'FREEPIK_API_KEY',
    /* Alternativas compatibles con OpenAI. Las LOCALES (ollama, lmstudio, jan,
       llamacpp, localai) no aparecen aqui: no llevan clave. */
    openrouter: 'OPENROUTER_API_KEY',
    groq: 'GROQ_API_KEY',
    deepseek: 'DEEPSEEK_API_KEY',
    mistral: 'MISTRAL_API_KEY',
    xai: 'XAI_API_KEY',
    /* Grok Imagine (imagen y video) usa la MISMA clave que el Grok de texto.
       Son dos entradas porque son endpoints distintos, no dos servicios. */
    grok: 'XAI_API_KEY',
    together: 'TOGETHER_API_KEY',
    custom: 'CUSTOM_API_KEY',
};

function getKey(provider) {
    const envName = KEY_ENV[provider];
    return envName ? (process.env[envName] || '').trim() : '';
}

function keyStatus() {
    const out = {};
    for (const [provider, envName] of Object.entries(KEY_ENV)) {
        out[provider] = { env: envName, present: Boolean(getKey(provider)) };
    }
    return out;
}

/**
 * Escribe/actualiza una clave en el .env desde la interfaz de ajustes.
 */
function setKey(provider, value) {
    const envName = KEY_ENV[provider];
    if (!envName) {
        throw new Error('Proveedor desconocido: ' + provider);
    }
    /* Un salto de linea pegado por accidente partiria el .env en dos y
       "inventaria" otra variable. Se limpia antes de escribir. */
    value = String(value === undefined || value === null ? '' : value)
        .replace(/[\r\n]+/g, ' ')
        .trim();

    let lines = [];
    if (fs.existsSync(ENV_FILE)) {
        lines = fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/);
    }
    let found = false;
    lines = lines.map((line) => {
        if (line.trim().startsWith(envName + '=')) {
            found = true;
            return envName + '=' + value;
        }
        return line;
    });
    if (!found) {
        lines.push(envName + '=' + value);
    }
    fs.writeFileSync(ENV_FILE, lines.join('\n'), 'utf8');
    process.env[envName] = value;
    return true;
}

module.exports = {
    ROOT,
    BUNDLE_ROOT,
    IS_PACKAGED,
    DATA_DIR,
    OUTPUT_DIR,
    ENV_FILE,
    findSourceDir,
    DEFAULT_SETTINGS,
    getSettings,
    saveSettings,
    getKey,
    setKey,
    keyStatus,
    KEY_ENV,
};
