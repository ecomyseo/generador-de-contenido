/**
 * voices.js — aprendizaje de voz: el usuario graba unos parrafos en el
 * navegador, se guardan aqui, y con ellos se crea una voz clonada en
 * ElevenLabs que despues locuta toda la serie.
 *
 * El multipart/form-data se construye a mano para no arrastrar dependencias.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { DATA_DIR, getKey } = require('./config');
const ff = require('./ffmpeg');

const VOICE_DIR = path.join(DATA_DIR, 'voz');
const META_FILE = path.join(VOICE_DIR, 'muestras.json');

/* Parrafos de lectura. Cubren entonaciones distintas a proposito: enunciado
   largo, pregunta, enumeracion, cifras y cierre dramatico. Una muestra con
   variedad prosodica clona mucho mejor que leer siempre igual. */
const READING_SCRIPT = [
    {
        id: 1,
        title: 'Narracion neutra',
        text: 'Durante siglos, nadie se hizo esta pregunta. Los documentos estaban ahi, en los archivos, esperando a que alguien los leyera con atencion. Y cuando por fin alguien lo hizo, la historia que creiamos conocer se vino abajo en cuestion de meses.',
    },
    {
        id: 2,
        title: 'Preguntas y curiosidad',
        text: 'Pero, que habria pasado si aquella carta nunca hubiera llegado a su destino? Quien tomo la decision? Y por que, despues de tantos anos, seguimos sin tener una respuesta clara? Estas son las preguntas que vamos a intentar responder.',
    },
    {
        id: 3,
        title: 'Datos y enumeracion',
        text: 'Los numeros son contundentes: mil doscientos treinta y siete documentos, catorce anos de investigacion, tres archivos nacionales y una sola conclusion. En mil novecientos cuarenta y dos, el ochenta y siete por ciento de aquellos expedientes ya habia desaparecido.',
    },
    {
        id: 4,
        title: 'Tension y dramatismo',
        text: 'Y entonces, todo cambio. No hubo aviso, no hubo tiempo de reaccionar. En apenas unas horas, lo que habia costado construir durante generaciones se deshizo delante de sus ojos, y nadie, absolutamente nadie, pudo hacer nada por evitarlo.',
    },
    {
        id: 5,
        title: 'Cierre calido',
        text: 'Quiza esa sea, al final, la unica leccion que merece la pena. Que las cosas importantes rara vez ocurren de golpe, y que casi siempre empiezan en un sitio pequeno, con alguien que decidio no mirar hacia otro lado. Nos vemos en el proximo episodio.',
    },
];

/* -------------------------------------------------------------- muestras -- */

function ensureDir() {
    fs.mkdirSync(VOICE_DIR, { recursive: true });
    return VOICE_DIR;
}

function readMeta() {
    ensureDir();
    if (!fs.existsSync(META_FILE)) {
        return { samples: [], clonedVoices: [] };
    }
    try {
        return JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
    } catch (err) {
        return { samples: [], clonedVoices: [] };
    }
}

function writeMeta(meta) {
    ensureDir();
    fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2), 'utf8');
    return meta;
}

/**
 * Guarda una grabacion. Se normaliza a WAV mono 44,1 kHz: el navegador entrega
 * webm/opus y ElevenLabs prefiere audio limpio y sin comprimir.
 */
async function saveSample({ id, buffer, ext = 'webm' }) {
    ensureDir();
    const rawFile = path.join(VOICE_DIR, `muestra_${id}_raw.${ext}`);
    const wavFile = path.join(VOICE_DIR, `muestra_${id}.wav`);
    fs.writeFileSync(rawFile, buffer);

    await ff.ffmpeg([
        '-i', rawFile,
        '-af', 'highpass=f=70,afftdn=nf=-22,dynaudnorm=f=200:g=5',
        '-ar', '44100', '-ac', '1', '-c:a', 'pcm_s16le',
        wavFile,
    ]);
    try {
        fs.unlinkSync(rawFile);
    } catch (err) { /* da igual */ }

    const duration = await ff.probeDuration(wavFile);
    const meta = readMeta();
    meta.samples = meta.samples.filter((s) => s.id !== Number(id));
    meta.samples.push({
        id: Number(id),
        file: path.basename(wavFile),
        duration,
        recordedAt: new Date().toISOString(),
    });
    meta.samples.sort((a, b) => a.id - b.id);
    writeMeta(meta);
    return { id: Number(id), duration, totalDuration: totalDuration(meta) };
}

function totalDuration(meta) {
    return (meta.samples || []).reduce((acc, s) => acc + (s.duration || 0), 0);
}

function deleteSample(id) {
    const meta = readMeta();
    const sample = meta.samples.find((s) => s.id === Number(id));
    if (sample) {
        try {
            fs.unlinkSync(path.join(VOICE_DIR, sample.file));
        } catch (err) { /* ya no esta */ }
    }
    meta.samples = meta.samples.filter((s) => s.id !== Number(id));
    writeMeta(meta);
    return status();
}

function status() {
    const meta = readMeta();
    return {
        script: READING_SCRIPT,
        samples: meta.samples || [],
        clonedVoices: meta.clonedVoices || [],
        totalDuration: totalDuration(meta),
        // ElevenLabs clona con poco, pero por debajo de ~60 s la calidad cae.
        ready: totalDuration(meta) >= 60,
        recommended: 150,
    };
}

/* ----------------------------------------------------------- multipart -- */

/**
 * Construye un cuerpo multipart/form-data sin dependencias.
 * fields: {clave: valor}   files: [{field, filename, contentType, buffer}]
 */
function buildMultipart(fields, files) {
    const boundary = '----GeneradorContenido' + Date.now().toString(16) + Math.random().toString(16).slice(2);
    const parts = [];

    for (const [name, value] of Object.entries(fields || {})) {
        if (value === undefined || value === null) {
            continue;
        }
        parts.push(Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`, 'utf8'));
    }
    for (const file of files || []) {
        parts.push(Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\n` +
            `Content-Type: ${file.contentType || 'application/octet-stream'}\r\n\r\n`, 'utf8'));
        parts.push(file.buffer);
        parts.push(Buffer.from('\r\n', 'utf8'));
    }
    parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));

    return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

/* -------------------------------------------------------------- clonado -- */

/**
 * Crea la voz clonada en ElevenLabs con todas las muestras guardadas.
 */
async function cloneVoice({ name, description, labels, ctx }) {
    const key = getKey('elevenlabs');
    if (!key) {
        throw new Error('El clonado de voz necesita ELEVENLABS_API_KEY. Alta en https://elevenlabs.io (el clonado requiere plan de pago, desde unos 5 EUR/mes).');
    }
    const meta = readMeta();
    if (!meta.samples || !meta.samples.length) {
        throw new Error('No hay ninguna grabacion. Graba primero los parrafos de la pantalla de Voz.');
    }
    const seconds = totalDuration(meta);
    if (seconds < 30) {
        throw new Error(`Solo hay ${Math.round(seconds)} segundos grabados. Graba al menos 60 segundos (lo ideal son 2-3 minutos).`);
    }

    if (ctx) {
        ctx.log(`Subiendo ${meta.samples.length} muestras (${Math.round(seconds)} s) a ElevenLabs...`);
    }

    const files = meta.samples.map((sample, i) => ({
        field: 'files',
        filename: `muestra_${i + 1}.wav`,
        contentType: 'audio/wav',
        buffer: fs.readFileSync(path.join(VOICE_DIR, sample.file)),
    }));

    const { body, contentType } = buildMultipart({
        name: name || 'Mi voz',
        description: description || 'Voz creada con Generador de Contenido',
        labels: JSON.stringify(labels || { use: 'narration' }),
        remove_background_noise: 'true',
    }, files);

    const res = await fetch('https://api.elevenlabs.io/v1/voices/add', {
        method: 'POST',
        headers: { 'xi-api-key': key, 'content-type': contentType },
        body,
    });

    const text = await res.text();
    if (!res.ok) {
        let detail = text.slice(0, 400);
        try {
            const parsed = JSON.parse(text);
            detail = parsed?.detail?.message || parsed?.detail?.status || detail;
        } catch (err) { /* se deja el texto crudo */ }
        const { explicar } = require('./providers/elevenlabs');
        throw new Error(explicar(detail, 'clonar tu voz'));
    }

    const data = JSON.parse(text);
    const voiceId = data.voice_id || data.voiceId;
    if (!voiceId) {
        throw new Error('ElevenLabs no ha devuelto el identificador de la voz: ' + text.slice(0, 200));
    }

    meta.clonedVoices = meta.clonedVoices || [];
    meta.clonedVoices.unshift({
        voiceId,
        name: name || 'Mi voz',
        createdAt: new Date().toISOString(),
        seconds: Math.round(seconds),
        samples: meta.samples.length,
    });
    writeMeta(meta);

    if (ctx) {
        ctx.log('Voz creada: ' + voiceId);
    }
    return { voiceId, name: name || 'Mi voz' };
}

module.exports = {
    VOICE_DIR,
    READING_SCRIPT,
    saveSample,
    deleteSample,
    status,
    cloneVoice,
    buildMultipart,
};
