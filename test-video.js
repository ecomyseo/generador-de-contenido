/**
 * test-video.js — catalogo de modelos de video, coste por modelo y esquemas
 * de entrada de cada familia. Sin red y sin claves.
 *
 * POR QUE
 * El fallo tipico del video generativo no da error: se paga. Un `duration: 5`
 * mandado a quien quiere `"5"` es un 422 que solo se ve con la tarjeta puesta;
 * un modelo de fabrica caro no falla nunca, solo cuesta ocho veces mas. Esto
 * comprueba, sin gastar un centimo, que:
 *
 *   - cada modelo del catalogo tiene precio, proveedor registrado y familia;
 *   - el modelo de fabrica de cada proveedor es el mas barato de su catalogo;
 *   - las duraciones se redondean a lo que acepta cada modelo;
 *   - cada familia de fal recibe el cuerpo que espera;
 *   - la estimacion de coste usa el precio del MODELO, no el del proveedor;
 *   - la migracion cambia los modelos caros de fabrica y respeta los elegidos;
 *   - la sincronia labial distingue un modelo con audio de uno mudo aunque
 *     los sirva el mismo proveedor.
 *
 *   node test-video.js
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const vm = require('./server/videomodelos');
const fal = require('./server/providers/fal');
const gemini = require('./server/providers/gemini');
const costes = require('./server/costes');
const labios = require('./server/labios');
const { REGISTRY } = require('./server/providers');
const actualizaciones = require('./server/actualizaciones');

let pasan = 0;
let fallan = 0;

function comprobar(titulo, condicion, detalle) {
    if (condicion) {
        pasan++;
        console.log('  OK  ' + titulo);
    } else {
        fallan++;
        console.log('  !!  ' + titulo + (detalle !== undefined ? '\n      ' + String(detalle).slice(0, 300) : ''));
    }
}

console.log('\n=== CATALOGO DE MODELOS DE VIDEO ===\n');

/* 1. Integridad del catalogo. ------------------------------------------------ */
{
    const ids = new Set();
    for (const m of vm.CATALOGO) {
        comprobar(`${m.id}: id unico`, !ids.has(m.id));
        ids.add(m.id);
        comprobar(`${m.id}: proveedor "${m.proveedor}" registrado y sabe hacer video`,
            REGISTRY[m.proveedor] && REGISTRY[m.proveedor].caps.includes('video'));
        comprobar(`${m.id}: tiene precio > 0`, Object.values(m.precio).every((p) => p > 0));
        comprobar(`${m.id}: precio en cada resolucion declarada`,
            m.precio['*'] !== undefined || m.resoluciones.every((r) => m.precio[r] !== undefined), JSON.stringify(m.precio));
        comprobar(`${m.id}: familia conocida`, ['veo', 'h3', 'ltx', 'kling', 'veofal', 'grok', 'generico'].includes(m.familia));
        comprobar(`${m.id}: duraciones declaradas`, Array.isArray(m.duraciones) ? m.duraciones.length > 0 : (m.duraciones.min > 0 && m.duraciones.max >= m.duraciones.min));
    }
}

/* 2. Los modelos de fabrica son los baratos. ------------------------------- */
{
    const { DEFAULT_SETTINGS } = require('./server/config');
    const d = DEFAULT_SETTINGS.models;
    comprobar('Gemini de fabrica es "auto" (el mas barato que tenga la clave)', d.geminiVideo === 'auto', d.geminiVideo);
    comprobar('Gemini de fabrica a 720p (la resolucion barata)', d.geminiVideoResolution === '720p', d.geminiVideoResolution);
    comprobar('fal de fabrica es el mas barato de su catalogo', vm.masBarato('fal').id === d.falVideo, `${d.falVideo} vs ${vm.masBarato('fal').id}`);
    comprobar('el orden de preferencia de Veo empieza por Lite', gemini.VEO_PREFERENCIA[0] === 'veo-3.1-lite-generate-preview');
    comprobar('Lite es el Veo mas barato del catalogo', vm.masBarato('gemini').id === 'veo-3.1-lite-generate-preview');
    comprobar('Veo Lite 720p cuesta 8 veces menos que Veo estandar',
        vm.precioSegundo('gemini', 'veo-3.1-generate-preview', '720p') / vm.precioSegundo('gemini', 'veo-3.1-lite-generate-preview', '720p') >= 8);

    /* Todo lo que sale hacia la pantalla lleva el precio ya calculado. La
       primera version devolvia la entrada cruda y Ajustes escribia
       "El mas barato es H3 Max Turbo (fal, undefined/s)". */
    for (const [etiqueta, m] of [['masBaratoDeTodos', vm.masBaratoDeTodos()], ['masBarato(gemini)', vm.masBarato('gemini')], ['masBarato(fal)', vm.masBarato('fal')]]) {
        comprobar(`${etiqueta} trae precioMinimo calculado`, typeof m.precioMinimo === 'number' && m.precioMinimo > 0, JSON.stringify(m && m.precioMinimo));
        comprobar(`${etiqueta} trae resolucionBarata`, typeof m.resolucionBarata === 'string' && m.resolucionBarata.length > 0);
        comprobar(`${etiqueta} trae nombre e id`, Boolean(m.id && m.nombre));
    }
    comprobar('listar() devuelve el catalogo entero enriquecido',
        vm.listar().length === vm.CATALOGO.length && vm.listar().every((m) => typeof m.precioMinimo === 'number'));
    comprobar('masBarato de un proveedor que no sirve video es null', vm.masBarato('elevenlabs') === null);
    comprobar('masBaratoDeTodos acotado a un proveedor respeta el filtro',
        vm.masBaratoDeTodos(['gemini']).proveedor === 'gemini');
}

/* 3. Precios. ---------------------------------------------------------------- */
{
    comprobar('precio por resolucion exacta', vm.precioSegundo('gemini', 'veo-3.1-lite-generate-preview', '1080p') === 0.08);
    comprobar('resolucion desconocida -> la mas cara del modelo', vm.precioSegundo('gemini', 'veo-3.1-fast-generate-preview', '9999p') === 0.30);
    comprobar('resolucion sin importar mayusculas', vm.precioSegundo('fal', 'minimax/h3-max-turbo/image-to-video', '768p') === 0.04);
    comprobar('modelo fuera del catalogo -> precio alto del proveedor', vm.precioSegundo('fal', 'fal-ai/algo-nuevo', '') === vm.PRECIO_DESCONOCIDO.fal);
    comprobar('proveedor desconocido -> 0,30 por defecto', vm.precioSegundo('nadie', 'x', '') === 0.30);
    const c = vm.coste({ providers: { video: 'gemini' }, models: { geminiVideo: 'veo-3.1-lite-generate-preview', geminiVideoResolution: '720p' } }, 8);
    comprobar('coste de un clip Lite de 8 s = 0,40 €', c.eurClip === 0.4, JSON.stringify(c));
    const cAuto = vm.coste({ providers: { video: 'gemini' }, models: { geminiVideo: 'auto', geminiVideoResolution: '720p' } }, 8);
    comprobar('"auto" sin red se estima por el lado alto (no como Lite)', cAuto.conocido === false && cAuto.eurClip > c.eurClip, JSON.stringify(cAuto));
}

/* 4. Duraciones. ------------------------------------------------------------- */
{
    comprobar('Veo: 7 s -> 8 s (lista cerrada, hacia arriba)', vm.duracion('veo-3.1-lite-generate-preview', 7) === 8);
    comprobar('Veo: 3 s -> 4 s', vm.duracion('veo-3.1-lite-generate-preview', 3) === 4);
    comprobar('Veo: 30 s -> 8 s (tope)', vm.duracion('veo-3.1-lite-generate-preview', 30) === 8);
    comprobar('H3: 3 s -> 5 s (minimo)', vm.duracion('minimax/h3-max-turbo/image-to-video', 3) === 5);
    comprobar('H3: 12 s -> 12 s (libre entre 5 y 15)', vm.duracion('minimax/h3-max-turbo/image-to-video', 12) === 12);
    comprobar('H3: 40 s -> 15 s (tope)', vm.duracion('minimax/h3-max/image-to-video', 40) === 15);
    comprobar('LTX: 9 s -> 10 s', vm.duracion('fal-ai/ltx-2.3/image-to-video/fast', 9) === 10);
    comprobar('desconocido: se respeta lo pedido', vm.duracion('modelo/inventado', 7) === 7);
}

/* 5. Esquema de entrada por familia (fal). ----------------------------------- */
{
    const h3 = fal.entradaVideo({ modelId: 'minimax/h3-max-turbo/image-to-video', prompt: 'p', img: 'data:image/png;base64,AA==', durationSec: 8, aspect: '16:9', resolution: '768P' });
    comprobar('H3: duration es NUMERO', typeof h3.duration === 'number' && h3.duration === 8, JSON.stringify(h3));
    comprobar('H3: resolution "768P"', h3.resolution === '768P');
    comprobar('H3: imagen a video NO manda aspect_ratio (sigue el de la imagen)', h3.aspect_ratio === undefined);
    comprobar('H3: lleva prompt_expansion_mode', h3.prompt_expansion_mode === 'balanced');
    comprobar('H3: image_url con la imagen', h3.image_url === 'data:image/png;base64,AA==');
    const h3t = fal.entradaVideo({ modelId: 'minimax/h3-max/text-to-video', prompt: 'p', durationSec: 6, aspect: '9:16', resolution: '480P' });
    comprobar('H3 texto a video: SI manda aspect_ratio', h3t.aspect_ratio === '9:16');
    comprobar('H3: 480P se respeta', h3t.resolution === '480P');

    const ltx = fal.entradaVideo({ modelId: 'fal-ai/ltx-2.3/image-to-video/fast', prompt: 'p', img: 'x', durationSec: 7, aspect: '16:9', resolution: '1080p' });
    comprobar('LTX: duration es TEXTO de la lista', ltx.duration === '8', JSON.stringify(ltx));
    comprobar('LTX: generate_audio activado por defecto', ltx.generate_audio === true);
    comprobar('LTX: fps "25"', ltx.fps === '25');
    const ltx2k = fal.entradaVideo({ modelId: 'fal-ai/ltx-2.3/image-to-video/fast', prompt: 'p', img: 'x', durationSec: 18, aspect: '16:9', resolution: '2160p' });
    comprobar('LTX 2160p: mas de 10 s no existe -> "10"', ltx2k.duration === '10' && ltx2k.resolution === '2160p', JSON.stringify(ltx2k));

    const kling = fal.entradaVideo({ modelId: 'fal-ai/kling-video/v3/standard/image-to-video', prompt: 'p', img: 'x', durationSec: 8, aspect: '16:9' });
    comprobar('Kling: duration "10" en texto para 8 s', kling.duration === '10', JSON.stringify(kling));
    comprobar('Kling: aspect_ratio si', kling.aspect_ratio === '16:9');
    comprobar('Kling 3: generate_audio APAGADO (cuesta un 50 % mas)', kling.generate_audio === false);
    const kling2 = fal.entradaVideo({ modelId: 'fal-ai/kling-video/v2/master/image-to-video', prompt: 'p', img: 'x', durationSec: 5, aspect: '16:9' });
    comprobar('Kling 2: sin generate_audio (no existe el parametro)', kling2.generate_audio === undefined && kling2.duration === '5');

    const veo = fal.entradaVideo({ modelId: 'fal-ai/veo3.1/image-to-video', prompt: 'p', img: 'x', durationSec: 5, aspect: '16:9', resolution: '720p' });
    comprobar('Veo via fal: duration "6s"', veo.duration === '6s', JSON.stringify(veo));
    comprobar('Veo via fal: sin audio por defecto (mitad de precio)', veo.generate_audio === false);

    comprobar('familia por nombre cuando no esta en el catalogo: hailuo -> h3', fal.familiaDe('fal-ai/minimax/hailuo-2.3-fast/pro/image-to-video') === 'h3');
    comprobar('familia por nombre: ltx-2.5 -> ltx', fal.familiaDe('lightricks/ltx-2.5/image-to-video/fast') === 'ltx');
}

/* 6. La estimacion usa el precio del MODELO. --------------------------------- */
{
    const episode = { shots: [{ selectedImage: 'a.png', videos: [] }, { selectedImage: 'b.png', videos: [] }] };
    const base = { style: { variantsPerShot: 3 }, languages: { subtitles: ['es'] } };
    const lite = costes.estimar({ operacion: 'video', episode, settings: Object.assign({}, base, {
        providers: { video: 'gemini' }, models: { geminiVideo: 'veo-3.1-lite-generate-preview', geminiVideoResolution: '720p' },
    }) });
    const std = costes.estimar({ operacion: 'video', episode, settings: Object.assign({}, base, {
        providers: { video: 'gemini' }, models: { geminiVideo: 'veo-3.1-generate-preview', geminiVideoResolution: '1080p' },
    }) });
    comprobar('2 clips Lite de 8 s = 0,80 €', Math.abs(lite.total - 0.8) < 1e-9, lite.total);
    comprobar('2 clips Veo estandar = 6,40 €', Math.abs(std.total - 6.4) < 1e-9, std.total);
    comprobar('con el caro, el detalle aconseja el barato', /Veo 3.1 Lite/.test(std.detalle), std.detalle);
    comprobar('con el barato, no se aconseja nada', !/saldria a/.test(lite.detalle), lite.detalle);
    const h3 = costes.estimar({ operacion: 'video', episode, settings: Object.assign({}, base, {
        providers: { video: 'fal' }, models: { falVideo: 'minimax/h3-max-turbo/image-to-video', falVideoResolution: '768P' },
    }) });
    comprobar('2 clips H3 Max Turbo 768P = 0,64 €', Math.abs(h3.total - 0.64) < 1e-9, h3.total);
}

/* 7. Migracion de los modelos caros de fabrica. ----------------------------- */
{
    /* Se prueba la tabla y la regla, no el fichero: migrate() escribe en disco. */
    const src = require('fs').readFileSync(require('path').join(__dirname, 'server', 'config.js'), 'utf8');
    comprobar('config migra veo-3.1-generate-preview -> auto', /geminiVideo: \{ de: 'veo-3\.1-generate-preview', a: 'auto' \}/.test(src));
    comprobar('config migra kling v2 master -> h3-max-turbo', /falVideo: \{ de: 'fal-ai\/kling-video\/v2\/master\/image-to-video', a: 'minimax\/h3-max-turbo\/image-to-video' \}/.test(src));
    comprobar('la migracion compara con === (solo el valor exacto de fabrica)', /current\.models\[campo\] === cambio\.de/.test(src));
}

/* 8. Sincronia labial por modelo, no solo por proveedor. -------------------- */
{
    const AJUSTES = { style: { lipSync: 'auto' }, languages: { audio: 'es', source: 'es' } };
    const REPARTO = [
        { id: 'NARRADOR', nombre: 'Narrador', rol: 'narrador' },
        { id: 'BRUNO', nombre: 'Bruno', rol: 'invitado', genero: 'hombre', edad: '50 anos' },
    ];
    const shot = {
        videoPrompt: 'Bruno hablando a camara',
        narration: ['Esta frase la dice Bruno delante de la camara.'],
        speakers: ['BRUNO'],
        personajesEnPlano: ['BRUNO'],
    };
    const mudo = labios.paraPrompt(shot, AJUSTES, { reparto: REPARTO, segundos: 6, proveedor: 'fal', modelo: 'fal-ai/kling-video/v3/standard/image-to-video' });
    const habla = labios.paraPrompt(shot, AJUSTES, { reparto: REPARTO, segundos: 6, proveedor: 'fal', modelo: 'minimax/h3-max-turbo/image-to-video' });
    comprobar('fal + Kling (mudo): NO recibe la frase literal', !mudo.includes('Esta frase la dice'), mudo);
    comprobar('fal + MiniMax H3 (con audio): SI recibe la frase literal', habla.includes('Esta frase la dice'), habla);
    const sinModelo = labios.paraPrompt(shot, AJUSTES, { reparto: REPARTO, segundos: 6, proveedor: 'fal' });
    comprobar('fal sin modelo conocido: se comporta como antes (mudo)', !sinModelo.includes('Esta frase la dice'), sinModelo);
}

/* 9. Parametros que Veo retira, y filtro de contenido. ---------------------- */
{
    /* Los tres los devolvio la API de verdad el 7/9/2026 con una clave nueva. */
    const err400 = { status: 400, payload: { error: { code: 400, message: "`negativePrompt` isn't supported by this model. Please remove it or refer to the Gemini API documentation for supported usage." } } };
    comprobar('detecta que sobra negativePrompt', gemini.campoSobrante(err400, gemini.VEO_OPCIONALES) === 'negativePrompt');
    comprobar('no acusa a un parametro que no menciona el error',
        gemini.campoSobrante(err400, ['resolution', 'aspectRatio']) === null);
    const errAudio = { status: 400, payload: { error: { message: 'Unknown name "generateAudio" at parameters' } } };
    comprobar('detecta que sobra generateAudio', gemini.campoSobrante(errAudio, gemini.VEO_OPCIONALES) === 'generateAudio');
    comprobar('generateAudio esta en la lista de sacrificables', gemini.VEO_OPCIONALES.includes('generateAudio'));
    comprobar('el prompt NUNCA esta entre los sacrificables', !gemini.VEO_OPCIONALES.includes('prompt'));

    const filtradoAudio = { response: { generateVideoResponse: { raiMediaFilteredCount: 1, raiMediaFilteredReasons: ['We encountered an issue with the audio for your prompt, which means we could not create your video.'] } } };
    const m = gemini.motivoFiltrado(filtradoAudio);
    comprobar('el bloqueo por audio se explica y dice que hacer', /audio/i.test(m) && /Ajustes/.test(m), m);
    comprobar('un video correcto no se toma por filtrado',
        gemini.motivoFiltrado({ response: { generateVideoResponse: { generatedSamples: [{ video: { uri: 'x' } }] } } }) === null);
    const filtradoGente = { response: { generateVideoResponse: { raiMediaFilteredCount: 2, raiMediaFilteredReasons: ['person generation blocked'] } } };
    comprobar('el bloqueo por personas se explica aparte', /PERSONAS/.test(gemini.motivoFiltrado(filtradoGente)));
    comprobar('un bloqueo sin motivo conocido tambien se explica',
        /filtro de contenido/.test(gemini.motivoFiltrado({ response: { generateVideoResponse: { raiMediaFilteredCount: 1 } } })));
}

/* 10. Errores de fal traducidos a algo accionable. -------------------------- */
{
    /* El 403 es el que devolvio la API de verdad el 7/9/2026 con saldo a cero. */
    const sinSaldo = { status: 403, body: { detail: 'User is locked. Reason: Exhausted balance. Top up your balance at fal.ai/dashboard/billing.' } };
    const m = fal.explain(sinSaldo).message;
    comprobar('sin saldo: lo dice en castellano y sin JSON', /SIN SALDO/.test(m) && !/detail/.test(m), m);
    comprobar('sin saldo: da el enlace para recargar', m.includes('fal.ai/dashboard/billing'));
    comprobar('sin saldo: aclara que la clave NO es el problema', /clave es correcta/i.test(m));
    comprobar('401: manda a regenerar la clave', /no reconoce la clave/.test(fal.explain({ status: 401, body: {} }).message));
    comprobar('401: recuerda el formato id:secreto', /id:secreto/.test(fal.explain({ status: 401, body: {} }).message));
    comprobar('404: dice que el modelo no existe', fal.explain({ status: 404, body: {} }).message.includes('no existe en fal.ai'));
    comprobar('422: enseña lo que rechazo la API', /rechazado los parametros/.test(fal.explain({ status: 422, body: { detail: 'duration' } }).message));
    /* Un error que no es de fal (red caida, por ejemplo) se deja pasar tal cual:
       inventarle una explicacion seria peor que no dar ninguna. */
    const raro = new Error('socket hang up');
    comprobar('un error desconocido se deja intacto', fal.explain(raro) === raro);
}

/* 11. Comparador de versiones del aviso de actualizacion. ------------------- */
{
    comprobar('0.5.0 < 0.6.0', actualizaciones.esMasNueva('0.5.0', 'v0.6.0'));
    comprobar('0.6.0 no es mas nueva que 0.6.0', !actualizaciones.esMasNueva('v0.6.0', 'v0.6.0'));
    comprobar('1.0.0 > 0.9.9', actualizaciones.esMasNueva('0.9.9', '1.0.0'));
    comprobar('0.10.0 > 0.9.0 (no es comparacion de texto)', actualizaciones.esMasNueva('0.9.0', '0.10.0'));
    comprobar('la version actual sale del package.json', /^\d+\.\d+\.\d+/.test(actualizaciones.versionActual()));
}

console.log(`\n${pasan} pasan, ${fallan} fallan\n`);
process.exit(fallan ? 1 : 0);
