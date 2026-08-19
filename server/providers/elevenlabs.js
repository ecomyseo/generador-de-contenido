/**
 * elevenlabs.js — voz en off (la mejor calidad en espanol), musica y efectos.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { postBinary, getJson, postJson } = require('./http');
const { getKey, getSettings } = require('../config');

const BASE = 'https://api.elevenlabs.io/v1';

function key() {
    const k = getKey('elevenlabs');
    if (!k) {
        throw new Error('Falta ELEVENLABS_API_KEY en el .env (alta en https://elevenlabs.io -> perfil -> API Keys)');
    }
    return k;
}

function headers() {
    return { 'xi-api-key': key() };
}

/* Al crear una clave, ElevenLabs deja restringir que puede hacer cada una
   ("Restrict Key"). Si falta un permiso responde con el nombre tecnico del
   scope, que no dice nada; aqui se traduce al interruptor concreto que hay que
   activar en su web. */
const PERMISOS = {
    create_instant_voice_clone: 'Voices → Write   (clonar tu voz)',
    voices_write: 'Voices → Write',
    voices_read: 'Voices → Read   (ver el catalogo de voces)',
    text_to_speech: 'Text to Speech → Access   (locutar)',
    speech_to_speech: 'Speech to Speech → Access',
    music_generation: 'Music Generation → Access   (musica)',
    sound_generation: 'Sound Effects → Access   (efectos de sonido)',
    models_read: 'Models → Access',
    user_read: 'User → Read',
};

/**
 * Traduce el error de ElevenLabs a la accion concreta que hay que hacer.
 */
function explicar(detalle, tarea) {
    const texto = String(detalle || '');
    const falta = texto.match(/missing the permission ([a-z_]+)/i);
    if (falta) {
        const scope = falta[1];
        const donde = PERMISOS[scope] || scope;
        return `Tu clave de ElevenLabs no tiene permiso para ${tarea}.\n\n`
            + `Tu PLAN si lo incluye: lo que falta es un permiso de la clave.\n\n`
            + `Entra en https://elevenlabs.io/app/settings/api-keys, pulsa el lapiz de tu clave `
            + `y en "Restrict Key" activa:\n\n    ${donde}\n\n`
            + `Guarda y vuelve a intentarlo. (Si prefieres no complicarte, crea una clave nueva `
            + `sin restringir ningun endpoint.)\n\nDetalle tecnico: ${scope}`;
    }
    if (/can_not_use_instant_voice_cloning|subscription|upgrade/i.test(texto)) {
        return 'Tu plan de ElevenLabs no incluye clonado de voz. Hace falta al menos el plan Starter (~5 EUR/mes). Detalle: ' + texto;
    }
    if (/quota|credits|limit/i.test(texto)) {
        return 'Te has quedado sin creditos en ElevenLabs este mes. Recarga saldo o espera al siguiente ciclo. Detalle: ' + texto;
    }
    if (/invalid_api_key|unauthorized|401/i.test(texto)) {
        return 'La clave de ElevenLabs no es valida. Copiala de nuevo desde https://elevenlabs.io/app/settings/api-keys';
    }
    return texto;
}

/** Envuelve una llamada para que sus errores salgan explicados. */
async function conAyuda(tarea, fn) {
    try {
        return await fn();
    } catch (err) {
        const mensaje = err && err.message ? err.message : String(err);
        throw new Error(explicar(mensaje, tarea));
    }
}

/* -------------------------------------------------------------------- voz -- */

async function listVoices() {
    const res = await conAyuda('ver el catalogo de voces',
        () => getJson('elevenlabs', `${BASE}/voices`, { headers: headers() }));
    return (res.voices || []).map((v) => ({
        id: v.voice_id,
        name: v.name,
        labels: v.labels || {},
        preview: v.preview_url || '',
        category: v.category || '',
    }));
}

/**
 * Locuta un texto.
 *
 * `ajustes` permite dar a cada PERSONAJE su propio tono sin tocar los ajustes
 * generales: un entrevistado nervioso quiere estabilidad baja y estilo alto; un
 * narrador de documental, lo contrario. Es lo que hace que una conversacion
 * suene a conversacion y no a la misma persona leyendo dos papeles.
 *
 * `previo` y `siguiente` son el texto que va antes y despues en la misma
 * conversacion. ElevenLabs los usa para encadenar la entonacion entre bloques:
 * sin ellos, cada intervencion arranca con el tono "de empezar a leer" y el
 * dialogo suena a frases sueltas pegadas.
 */
async function tts({ text, voice, model, ajustes, previo, siguiente, idioma }) {
    const s = getSettings();
    const voiceId = (voice || s.voice.elevenVoiceId || '').trim();
    if (!voiceId) {
        throw new Error('No hay voz de ElevenLabs elegida. Ve a Ajustes > Voz y selecciona una de la lista.');
    }
    const modelId = (model || s.models.elevenVoiceModel || 'eleven_multilingual_v2').trim();

    const num = (v, porDefecto) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : porDefecto;
    };
    const a = ajustes || {};

    const body = {
        text,
        model_id: modelId,
        voice_settings: {
            stability: num(a.stability, num(s.voice.stability, 0.5)),
            similarity_boost: num(a.similarity, num(s.voice.similarity, 0.75)),
            style: num(a.style, num(s.voice.style, 0.1)),
            use_speaker_boost: true,
            speed: num(a.speed, num(s.voice.speed, 0.95)),
        },
    };
    if (previo) { body.previous_text = String(previo).slice(-600); }
    if (siguiente) { body.next_text = String(siguiente).slice(0, 600); }
    if (idioma && /_v2_5|_v3|turbo/.test(modelId)) { body.language_code = idioma; }

    const { buffer } = await conAyuda('locutar (texto a voz)', () => postBinary('elevenlabs', `${BASE}/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
        headers: Object.assign({ accept: 'audio/mpeg' }, headers()),
        body,
        timeoutMs: 300000,
    }));
    return { buffer, ext: 'mp3', model: modelId, provider: 'elevenlabs' };
}

/**
 * Voces de la BIBLIOTECA COMPARTIDA de ElevenLabs.
 *
 * Son voces que otros usuarios han publicado con licencia para usarse. Es de
 * donde salen la mayoria de voces con acento y personalidad concretos, que es
 * justo lo que hace falta para un reparto: con las voces por defecto, todos los
 * personajes suenan a locutor de documental.
 *
 * OJO: aqui NO hay voces de personas famosas identificables. ElevenLabs las
 * retira porque clonar la voz de alguien real sin su permiso es suplantacion.
 * Lo que si hay son voces PROFESIONALES con licencia (actores que han cedido la
 * suya), que es lo correcto y lo que se usa aqui.
 */
async function listSharedVoices({ idioma, genero, edad, busqueda, pagina = 0 } = {}) {
    const params = new URLSearchParams();
    params.set('page_size', '60');
    if (pagina) { params.set('page', String(pagina)); }
    if (idioma) { params.set('language', String(idioma).split('-')[0]); }
    if (genero) { params.set('gender', genero === 'mujer' ? 'female' : (genero === 'hombre' ? 'male' : genero)); }
    if (edad) { params.set('age', edad); }
    if (busqueda) { params.set('search', String(busqueda).slice(0, 60)); }

    const res = await conAyuda('leer la biblioteca de voces', () => getJson('elevenlabs', `${BASE}/shared-voices?${params}`, { headers: headers() }));
    return (res.voices || []).map((v) => ({
        id: v.voice_id,
        name: v.name,
        publicOwnerId: v.public_owner_id,
        genero: v.gender,
        edad: v.age,
        acento: v.accent,
        idioma: v.language,
        descripcion: v.descriptive || v.description || '',
        usoRecomendado: v.use_case || '',
        preview: v.preview_url,
        compartida: true,
    }));
}

/**
 * Anade a tu cuenta una voz de la biblioteca compartida.
 * Hasta que no se anade, no se puede usar para locutar.
 */
async function addSharedVoice({ publicOwnerId, voiceId, nombre }) {
    const limpio = String(nombre || 'Voz importada').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 40);
    const res = await conAyuda('anadir la voz a tu cuenta', () => postJson('elevenlabs',
        `${BASE}/voices/add/${encodeURIComponent(publicOwnerId)}/${encodeURIComponent(voiceId)}`, {
            headers: headers(),
            body: { new_name: limpio },
            timeoutMs: 60000,
        }));
    return { voiceId: res.voice_id || voiceId, name: limpio };
}

/* ----------------------------------------------------------------- musica -- */

async function music({ prompt, durationSec = 120 }) {
    const s = getSettings();
    const ms = Math.min(300000, Math.max(10000, Math.round(durationSec * 1000)));
    const { buffer } = await conAyuda('generar musica', () => postBinary('elevenlabs', `${BASE}/music?output_format=mp3_44100_128`, {
        headers: Object.assign({ accept: 'audio/mpeg' }, headers()),
        body: {
            prompt,
            music_length_ms: ms,
            model_id: (s.models.elevenMusicModel || 'music_v1').trim(),
        },
        timeoutMs: 600000,
    }));
    return { buffer, ext: 'mp3', model: 'eleven-music', provider: 'elevenlabs' };
}

/* ---------------------------------------------------------------- efectos -- */

async function soundEffect({ prompt, durationSec = 6 }) {
    const { buffer } = await conAyuda('generar efectos de sonido', () => postBinary('elevenlabs', `${BASE}/sound-generation`, {
        headers: Object.assign({ accept: 'audio/mpeg' }, headers()),
        body: { text: prompt, duration_seconds: Math.min(22, Math.max(0.5, durationSec)) },
        timeoutMs: 240000,
    }));
    return { buffer, ext: 'mp3', model: 'sound-generation', provider: 'elevenlabs' };
}

module.exports = {
    listSharedVoices,
    addSharedVoice,
    explicar,
    PERMISOS,
    id: 'elevenlabs',
    name: 'ElevenLabs (voz / musica / efectos)',
    caps: ['voice', 'music', 'sfx'],
    tts,
    music,
    soundEffect,
    listVoices,
};
