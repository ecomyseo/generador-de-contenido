/**
 * studio.js — las operaciones de produccion: generar imagenes, animarlas,
 * locutar, poner musica y montar el episodio.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');

const { getSettings: getSettingsGlobales } = require('./config');
const providers = require('./providers');
const project = require('./project');
const ff = require('./ffmpeg');
const translate = require('./translate');
const plataformas = require('./plataformas');

/* ---------------------------------------------------- ajustes efectivos -- */

/**
 * Los ajustes que valen para el proyecto ABIERTO.
 *
 * Los ajustes de `settings.json` son unicos para todo el programa, pero la
 * orientacion, el aspecto de las imagenes y el ritmo de corte son propios de
 * cada serie: un documental es 16:9 y pausado, un TikTok es 9:16 y seco.
 *
 * Antes esto se resolvia escribiendo los ajustes globales al crear el proyecto,
 * y el resultado era que mandaba el ULTIMO proyecto creado sobre todos los
 * demas. Crear un video de producto dejaba el documental a medias configurado
 * en vertical, y sus episodios salian con las imagenes 16:9 metidas a la fuerza
 * en un lienzo 9:16 con barras borrosas. Aqui la salida del proyecto se pone
 * ENCIMA de la global, y solo para los campos que son suyos.
 */
function getSettings() {
    const globales = getSettingsGlobales();
    const salida = project.getSalida();
    if (!salida) {
        return globales;   // proyectos antiguos: se comportan como siempre
    }

    const render = Object.assign({}, globales.render);
    if (salida.orientation) {
        render.orientation = salida.orientation;
    }
    if (typeof salida.burnSubtitles === 'boolean') {
        render.burnSubtitles = salida.burnSubtitles;
    }
    Object.assign(render, plataformas.MARGENES[salida.ritmo] || {});

    /* La proporcion con la que se PIDEN las imagenes y los clips a la IA tiene
       que ir con la orientacion del video. La mayoria de los formatos no declara
       `aspect` (solo lo hacen los de redes), y sin esto caian a la proporcion
       global: por eso un documental horizontal acabo con los clips generados en
       9:16 y luego encajados a la fuerza en un lienzo 16:9. */
    const ASPECTO_DE = {
        horizontal: '16:9', vertical: '9:16', cuadrado: '1:1',
        both: '16:9', todos: '16:9',   // se entrega en varios; se pide el principal
    };
    const style = Object.assign({}, globales.style);
    const aspecto = salida.aspect || ASPECTO_DE[salida.orientation];
    if (aspecto) {
        style.aspect = aspecto;
    }

    return Object.assign({}, globales, { render, style });
}

/* ------------------------------------------------------------- prompts -- */

function composeImagePrompt(shot, settings) {
    const suffix = (settings.style.imageSuffix || '').trim();
    const base = (shot.imagePrompt || '').trim();
    return suffix ? `${base}${base.endsWith('.') ? '' : '.'} ${suffix}` : base;
}

function composeVideoPrompt(shot, settings, segundos, proveedor) {
    const suffix = (settings.style.videoSuffix || '').trim();
    const camera = (shot.camera || '').trim();
    const base = (shot.videoPrompt || shot.imagePrompt || '').trim();
    const parts = [base];
    if (camera) {
        parts.push(`Camera: ${camera}.`);
    }

    /* Sincronia labial, ANTES del sufijo de estilo.
       El primer intento la ponia al final, razonando que lo ultimo que se lee
       pesa mas. El problema es que Kling y compania TRUNCAN el prompt por
       detras, asi que lo primero que se perdia era justo esto. El sufijo de
       estilo es decorativo y la sincronia no: si algo se ha de caer, que se
       caiga el estilo.

       El texto que se manda depende del modelo, y de eso se encarga labios.js:
       Veo y Grok pronuncian de verdad y reciben el dialogo literal; los mudos
       reciben solo "esta hablando" o "boca cerrada", que es lo unico que saben
       representar.

       Si algo falla aqui (un reparto a medio escribir, un plano importado sin
       hablantes) NO se tumba la generacion del clip: se anima sin la nota de
       labios, que es exactamente como funcionaba antes. */
    try {
        const prov = proveedor || settings.providers.video;
        const labios = require('./labios').paraPrompt(shot, settings, {
            segundos,
            proveedor: prov,
            modelo: require('./videomodelos').configurado(settings, prov).modelo,
        });
        if (labios) {
            parts.push(labios);
        }
    } catch (err) {
        console.warn('[studio] no se pudo componer la sincronia labial:', err.message);
    }

    if (suffix) {
        parts.push(suffix);
    }

    return parts.join(' ');
}

/** Texto que se locuta para un plano: sus lineas [VOZ] unidas. */
function narrationText(shot) {
    return (shot.narration || []).join('\n\n').replace(/\*/g, '').trim();
}

/* ------------------------------------------------------------- imagenes -- */

/**
 * Lee del disco la imagen que se va a usar como PARTIDA, si se ha pedido.
 *
 * `base` puede ser:
 *   - 'seleccionada'  la imagen elegida del propio plano (rehacerla con otro
 *                     estilo sin perder el encuadre)
 *   - una ruta relativa de material del proyecto (otra imagen, un logo...)
 */
function leerImagenBase(base, shot) {
    if (!base) {
        return null;
    }
    const rel = base === 'seleccionada' ? shot.selectedImage : base;
    if (!rel) {
        throw new Error('Has pedido usar la imagen actual como base, pero este plano todavia no tiene ninguna.');
    }
    const file = project.abs(rel);
    if (!fs.existsSync(file)) {
        throw new Error('No encuentro la imagen de partida: ' + rel);
    }
    return {
        buffer: fs.readFileSync(file),
        mime: /\.jpe?g$/i.test(file) ? 'image/jpeg' : (/\.webp$/i.test(file) ? 'image/webp' : 'image/png'),
    };
}

async function generateShotImages({ epN, shotId, count, providerId, promptOverride, ctx, base, instruccion }) {
    const settings = getSettings();
    const { shot } = project.getShot(epN, shotId);
    if (promptOverride) {
        shot.imagePrompt = promptOverride;
    }
    const n = Math.max(1, Math.min(4, Number(count) || settings.style.variantsPerShot || 3));
    let prompt = composeImagePrompt(shot, settings);

    /* Con imagen de partida, lo que se manda NO es la descripcion de una imagen
       nueva: es la instruccion de que hacerle a la que ya hay. Si el usuario no
       escribe ninguna, se asume que quiere el mismo plano con el estilo de la
       serie. */
    /* REFERENCIAS DE PERSONAJE.
       Si en el plano sale alguien del reparto con foto, esa foto se manda a la
       IA. Es lo unico que consigue que el mismo personaje tenga la misma cara
       en el episodio 1 y en el 8: describirlo con palabras nunca basta. */
    const personajesMod = require('./personajes');
    const refs = [];
    for (const p of personajesMod.referenciasDe(shot)) {
        const descripcion = [p.aspecto, p.genero, p.edad].filter(Boolean).join(', ');
        for (const rel of (p.fotos || []).slice(0, 2)) {
            try {
                const abs = project.abs(rel);
                if (!fs.existsSync(abs)) { continue; }
                refs.push({
                    buffer: fs.readFileSync(abs),
                    mime: /\.jpe?g$/i.test(abs) ? 'image/jpeg' : 'image/png',
                    texto: `Reference photo of ${p.nombre}${descripcion ? ' (' + descripcion + ')' : ''}:`,
                });
            } catch (err) { /* foto ilegible: se sigue sin ella */ }
        }
    }
    /* Y lo mismo con los LUGARES y OBJETOS recurrentes: en un documental, la
       misma villa sale distinta en cada plano porque cada imagen se genera de
       cero. Se detectan solos por su nombre en el prompt o en la escena. */
    const elems = personajesMod.elementosDe(shot);
    for (const e of elems) {
        for (const rel of (e.fotos || []).slice(0, 1)) {
            try {
                const abs = project.abs(rel);
                if (!fs.existsSync(abs)) { continue; }
                refs.push({
                    buffer: fs.readFileSync(abs),
                    mime: /\.jpe?g$/i.test(abs) ? 'image/jpeg' : 'image/png',
                    texto: `Reference image of ${e.nombre}${e.descripcion ? ' (' + e.descripcion + ')' : ''}:`,
                });
            } catch (err) { /* referencia ilegible */ }
        }
    }

    if (refs.length) {
        const quienes = personajesMod.referenciasDe(shot).map((p) => p.nombre)
            .concat(elems.map((e) => e.nombre)).join(', ');
        prompt += `

The reference photos above show: ${quienes}. `
            + 'Keep these people looking EXACTLY as in their reference photos: same face, '
            + 'same hair, same age, same build. Their clothing and the setting follow the scene description.';
    }

    const partida = leerImagenBase(base, shot);
    if (partida) {
        const orden = (instruccion || '').trim();
        prompt = orden
            ? `${orden}\n\nKeep the composition and the main subject of the reference image unless the instruction says otherwise.`
            : `Recreate this reference image keeping its composition and subject, restyled as: ${prompt}`;
    }

    if (!prompt) {
        throw new Error('El plano ' + shotId + ' no tiene prompt de imagen.');
    }

    if (ctx) {
        ctx.log(`Generando ${n} variantes para ${shotId}`
            + (partida ? ' a partir de la imagen adjunta' : '')
            + (refs.length ? ` · con ${refs.length} foto(s) de personaje` : '') + '...');
    }

    const results = await providers.call('image', {
        prompt,
        negative: settings.style.imageNegative,
        aspect: settings.style.aspect,
        count: n,
        baseImage: partida ? partida.buffer : undefined,
        baseMime: partida ? partida.mime : undefined,
        refImages: refs.length ? refs : undefined,
    }, providerId);

    const added = [];
    for (const img of results) {
        if (!img.buffer || !img.buffer.length) {
            continue;
        }
        const name = `${shotId}_${project.stamp()}.${img.ext || 'png'}`;
        const relPath = project.saveAsset(epN, 'images', name, img.buffer);
        const entry = {
            file: relPath,
            provider: img.provider,
            model: img.model,
            prompt,
            createdAt: new Date().toISOString(),
        };
        shot.images.unshift(entry);
        added.push(entry);
    }
    if (!shot.selectedImage && added.length) {
        shot.selectedImage = added[0].file;
    }
    project.save();
    return added;
}

/* --------------------------------------------------- efectos de sonido -- */

/**
 * Genera el efecto de sonido de un plano a partir de su marcador [SONIDO].
 *
 * El efecto se mezcla MUY por debajo de la voz al montar: es ambiente, no un
 * golpe. En ficcion sonora y audiodrama es la mitad del producto, y hasta ahora
 * el marcador se parseaba y se tiraba a la basura.
 */
async function generateShotSound({ epN, shotId, providerId, promptOverride, ctx }) {
    const { shot } = project.getShot(epN, shotId);
    if (promptOverride) {
        shot.sound = promptOverride;
    }
    const texto = (shot.sound || '').trim();
    if (!texto) {
        throw new Error('El plano ' + shotId + ' no tiene marcador [SONIDO].');
    }

    /* La duracion la marca el plano, como todo lo demas. El generador tiene un
       tope de 22 s: si el plano es mas largo, el efecto se repite en bucle al
       mezclar, que es lo normal en un ambiente. */
    const settings = getSettings();
    const duracion = Math.min(22, Math.max(2, shotDuration(shot, settings)));

    if (ctx) { ctx.log(`Generando el sonido de ${shotId} (${duracion.toFixed(1)}s)...`); }

    const res = await providers.call('sfx', {
        prompt: texto,
        durationSec: duracion,
    }, providerId);

    const nombre = `${shotId}_sfx_${project.stamp()}.${res.ext || 'mp3'}`;
    shot.soundFile = project.saveAsset(epN, 'music', nombre, res.buffer);
    project.save();
    return { file: shot.soundFile, prompt: texto, duration: duracion };
}

/* ------------------------------------------- retoque de imagen (Magnific) -- */

/**
 * Aplica un retoque de Magnific a la imagen elegida del plano y guarda el
 * resultado como una variante nueva, que pasa a ser la seleccionada.
 * La original NO se borra: siempre se puede volver a ella.
 *
 * @param {'upscale'|'relight'|'style'} what
 */
async function enhanceShotImage({ epN, shotId, what, providerId, prompt, referenceShotId, ctx }) {
    const { episode, shot } = project.getShot(epN, shotId);
    if (!shot.selectedImage) {
        throw new Error('El plano ' + shotId + ' no tiene ninguna imagen elegida todavia.');
    }
    const sourceFile = project.abs(shot.selectedImage);
    if (!fs.existsSync(sourceFile)) {
        throw new Error('No encuentro el fichero de la imagen elegida.');
    }
    const imageBuffer = fs.readFileSync(sourceFile);

    const LABEL = { upscale: 'Ampliando', relight: 'Reiluminando', style: 'Aplicando estilo a' };
    if (ctx) {
        ctx.log(`${LABEL[what]} ${shot.key}...`);
    }

    const args = {
        imageBuffer,
        prompt: prompt || shot.imagePrompt,
        onProgress: ctx ? (m) => ctx.log(m) : undefined,
    };

    if (what === 'style') {
        // La referencia de estilo es otro plano ya aprobado (por defecto, el
        // primero del episodio que tenga imagen): asi toda la serie casa.
        const reference = referenceShotId
            ? episode.shots.find((s) => s.id === referenceShotId)
            : episode.shots.find((s) => s.selectedImage && s.id !== shotId);
        if (reference && reference.selectedImage) {
            const refFile = project.abs(reference.selectedImage);
            if (fs.existsSync(refFile)) {
                args.referenceBuffer = fs.readFileSync(refFile);
            }
        }
    }

    const res = await providers.call(what, args, providerId);
    const suffix = { upscale: 'x', relight: 'luz', style: 'est' }[what];
    const name = `${shotId}_${suffix}_${project.stamp()}.${res.ext || 'png'}`;
    const relPath = project.saveAsset(epN, 'images', name, res.buffer);

    const entry = {
        file: relPath,
        provider: res.provider,
        model: res.model,
        prompt: args.prompt,
        derivedFrom: shot.selectedImage,
        enhancement: what,
        createdAt: new Date().toISOString(),
    };
    shot.images.unshift(entry);
    shot.selectedImage = relPath;
    project.save();
    return entry;
}

/* ------------------------------------------------- capturas de pantalla -- */

/**
 * Mira la captura que ha subido el usuario y comprueba que es la que se pedia.
 * Si lo es, puede ajustar la narracion a lo que de VERDAD se ve (nombres reales
 * de los campos, orden de las pestanas), que es donde un tutorial se nota falso.
 */
async function checkShotCapture({ epN, shotId, providerId, rewrite = true, ctx }) {
    const { shot } = project.getShot(epN, shotId);
    if (shot.kind !== 'screenshot') {
        throw new Error('Ese plano no es una captura de pantalla.');
    }
    if (!shot.selectedImage) {
        throw new Error('Sube primero la captura del plano ' + shot.key + '.');
    }
    const file = project.abs(shot.selectedImage);
    if (!fs.existsSync(file)) {
        throw new Error('No encuentro el fichero de la captura.');
    }
    const imageBuffer = fs.readFileSync(file);
    const mime = /\.jpe?g$/i.test(file) ? 'image/jpeg' : 'image/png';
    const c = shot.capture || {};

    if (ctx) {
        ctx.log('Revisando la captura de ' + shot.key + '...');
    }

    const salida = await providers.call('vision', {
        imageBuffer,
        mime,
        maxTokens: 1200,
        system: `Revisas capturas de pantalla para un video de ayuda. Eres exigente pero practico.
Respondes EXCLUSIVAMENTE un JSON valido, sin markdown:
{"ok": true|false, "comment": "una frase en espanol diciendo si sirve y, si no, que falta",
 "visible": "lo que se ve realmente en la imagen, en una frase",
 "narration": "la narracion corregida para que encaje con lo que se ve, o cadena vacia si la original ya vale"}`,
        prompt: `SE PEDIA ESTA CAPTURA:
- Pantalla: ${c.screen || '(sin detallar)'}
- Se debe ver: ${c.mustShow || '(sin detallar)'}
- Como llegar: ${c.howTo || '(sin detallar)'}

NARRACION QUE LA ACOMPANA:
"${(shot.narration || []).join(' ')}"

Mira la imagen y responde:
1. Es esta la pantalla que se pedia? Se ve lo que tenia que verse?
2. Si en la imagen los campos o pestanas se llaman DISTINTO de lo que dice la
   narracion, reescribela con los nombres REALES. Si ya encaja, devuelve "".
3. Avisa si hay datos personales o claves de API a la vista.`,
    }, providerId);

    let r;
    try {
        const limpio = String(salida).replace(/^\`\`\`(?:json)?\s*/i, '').replace(/\`\`\`\s*$/, '').trim();
        r = JSON.parse(limpio);
    } catch (err) {
        r = { ok: true, comment: String(salida).slice(0, 300), visible: '', narration: '' };
    }

    shot.captureCheck = {
        ok: Boolean(r.ok),
        comment: String(r.comment || '').slice(0, 400),
        visible: String(r.visible || '').slice(0, 400),
        checkedAt: new Date().toISOString(),
    };

    // Si la IA propone una narracion que encaja mejor con lo que se ve, se
    // aplica: la original la escribio sin haber visto la pantalla.
    if (rewrite && r.narration && String(r.narration).trim().length > 20) {
        shot.narrationOriginal = shot.narrationOriginal || shot.narration.slice();
        shot.narration = [String(r.narration).trim()];
        shot.captureCheck.rewritten = true;
        // La voz ya no vale: se locuto con el texto viejo.
        shot.voiceFile = null;
        shot.voiceDuration = 0;
    }

    project.save();
    return shot.captureCheck;
}

/**
 * Ejecuta `fn` sobre todos los elementos, como mucho `limite` a la vez.
 *
 * POR QUE HACE FALTA
 * El montaje iba plano a plano, esperando a que terminara cada uno. Con 200
 * planos y un ffmpeg por plano, la maquina se pasaba el rato con un solo nucleo
 * ocupado y los demas mirando. Aqui se mantienen `limite` en vuelo.
 *
 * El limite NO es "todos los nucleos": lo decide codecs.paralelismo(), porque
 * las GPU limitan cuantas codificaciones simultaneas aceptan y pasarse de ahi
 * hace que las de mas fallen a media faena.
 *
 * Si uno falla, se deja de repartir trabajo nuevo y se propaga el error: seguir
 * montando los 190 planos restantes para acabar tirandolo todo es tiempo
 * regalado.
 */
/**
 * De que material se monta un plano.
 *
 * Un plano puede llevar UNA imagen (lo normal), VARIAS que se funden entre si,
 * o un clip de video. Esta funcion es el UNICO sitio donde se decide, para que
 * el montaje, la revision previa y el previo no puedan discrepar: si cada uno
 * lo resolviera por su cuenta, la revision diria que esta listo y el montaje
 * sacaria otra cosa.
 *
 * Un fichero que ya no existe se ignora aqui mismo. Vale mas montar el plano
 * con las dos imagenes que quedan que reventar por la tercera que se borro.
 */
function fuenteDe(shot) {
    const clip = shot.selectedVideo ? project.abs(shot.selectedVideo) : null;
    if (clip && fs.existsSync(clip)) {
        return { type: 'video', file: clip };
    }

    /* Varias imagenes. `selectedImages` manda; `selectedImage` se conserva
       porque los proyectos anteriores a esto solo tienen ese campo. */
    const varias = Array.isArray(shot.selectedImages) ? shot.selectedImages : [];
    const files = varias
        .map((rel) => (rel ? project.abs(rel) : null))
        .filter((f) => f && fs.existsSync(f));

    if (files.length > 1) {
        return { type: 'imagenes', files };
    }
    if (files.length === 1) {
        return { type: 'image', file: files[0] };
    }

    const img = shot.selectedImage ? project.abs(shot.selectedImage) : null;
    if (img && fs.existsSync(img)) {
        return { type: 'image', file: img };
    }
    return null;
}

async function enParalelo(items, limite, fn, onAvance) {
    const salida = new Array(items.length);
    let siguiente = 0;
    let hechos = 0;
    let muerto = null;

    const obrero = async () => {
        for (;;) {
            if (muerto) { return; }
            const i = siguiente;
            siguiente += 1;
            if (i >= items.length) { return; }
            try {
                salida[i] = await fn(items[i], i);
            } catch (err) {
                muerto = muerto || err;
                return;
            }
            hechos += 1;
            if (onAvance) { onAvance(hechos, items.length, items[i], i); }
        }
    };

    const cuantos = Math.max(1, Math.min(limite, items.length));
    await Promise.all(Array.from({ length: cuantos }, obrero));
    if (muerto) { throw muerto; }
    return salida;
}

/* ---------------------------------------------------------------- video -- */

async function generateShotVideo({ epN, shotId, providerId, promptOverride, durationSec, ctx }) {
    const settings = getSettings();
    const { shot } = project.getShot(epN, shotId);
    if (promptOverride) {
        shot.videoPrompt = promptOverride;
    }
    const seconds = Number(durationSec) || shot.suggestedDuration || 6;
    const prompt = composeVideoPrompt(shot, settings, seconds, providerId || settings.providers.video);

    /* El clip se anima a partir de la imagen ELEGIDA del plano, que ya se
       genero con las fotos de los personajes: la coherencia de cara viaja sola
       de la imagen al video y no hay que volver a mandar las referencias.

       Si el plano no tiene imagen todavia pero si sale un personaje con foto,
       se usa su foto como semilla: mejor arrancar de su cara real que de la
       nada, que es donde el modelo se inventa a otra persona. */
    let imageFile = shot.selectedImage ? project.abs(shot.selectedImage) : null;
    if (!imageFile || !fs.existsSync(imageFile)) {
        const conFoto = require('./personajes').referenciasDe(shot).find((p) => (p.fotos || []).length);
        if (conFoto) {
            const cand = project.abs(conFoto.fotos[0]);
            if (fs.existsSync(cand)) {
                imageFile = cand;
                if (ctx) { ctx.log(`  sin imagen: se parte de la foto de ${conFoto.nombre}`); }
            }
        }
    }
    const imageBuffer = imageFile && fs.existsSync(imageFile) ? fs.readFileSync(imageFile) : null;
    const mime = imageFile && /\.jpe?g$/i.test(imageFile) ? 'image/jpeg' : 'image/png';

    /* Cuanto va a costar, ANTES de pedirlo. Sale del modelo elegido, no del
       proveedor: es la cifra que hace que alguien cambie a Lite a tiempo. */
    const coste = require('./videomodelos').coste(settings, seconds, providerId);
    if (ctx) {
        ctx.log(`Animando ${shotId} (${seconds}s) con ${coste.nombre || coste.proveedor}`
            + (coste.resolucion ? ` a ${coste.resolucion}` : '')
            + ` — ~${coste.eurClip.toFixed(2).replace('.', ',')} €${coste.conocido ? '' : ' (modelo fuera del catalogo: estimacion)'}...`);
    }

    const args = {
        prompt,
        durationSec: seconds,
        aspect: settings.style.aspect,
        onProgress: ctx ? (m) => ctx.log(m) : undefined,
    };
    if (imageBuffer) {
        args.imageBuffer = imageBuffer;
        args.imageMime = mime;
        args.imageDataUri = `data:${mime};base64,${imageBuffer.toString('base64')}`;
    }

    const res = await providers.call('video', args, providerId);
    const name = `${shotId}_${project.stamp()}.${res.ext || 'mp4'}`;
    const relPath = project.saveAsset(epN, 'videos', name, res.buffer);
    const duration = await ff.probeDuration(project.abs(relPath));

    const entry = {
        file: relPath,
        provider: res.provider,
        model: res.model,
        resolucion: res.resolucion || coste.resolucion || '',
        costeEstimado: coste.eurClip,
        prompt,
        duration,
        tieneAudio: Boolean(res.tieneAudio),
        createdAt: new Date().toISOString(),
    };

    /* Grok Imagine entrega el clip CON audio. El montaje lo descarta a
       proposito (ver el "-an" de ffmpeg.js): el plano dura lo que dura la
       locucion y el clip se repite en bucle para llegar, asi que su audio
       sonaria cortado. Se avisa para que no parezca que se ha perdido. */
    if (entry.tieneAudio && ctx) {
        ctx.log('  nota: el clip trae audio propio; el montaje usa la locucion y lo descarta '
            + '(el fichero suelto en data/ si lo conserva)');
    }

    shot.videos.unshift(entry);
    if (!shot.selectedVideo) {
        shot.selectedVideo = entry.file;
    }
    project.save();
    return entry;
}

/* ------------------------------------------------------------------ voz -- */

async function generateShotVoice({ epN, shotId, providerId, voiceId, textOverride, lang, ctx }) {
    const settings = getSettings();
    const i18n = require('./idiomas');
    const { episode, shot } = project.getShot(epN, shotId);
    const cfg = i18n.del();

    /* En que idioma se locuta. Por defecto, el que se este viendo en el editor:
       lo natural es que "Locutar" grabe lo que tienes delante. */
    const destino = lang || cfg.viendo || cfg.principal;
    const version = i18n.versionPlano(shot, destino, cfg.principal);

    let text = (textOverride || (version.narration || []).join('\n\n')).replace(/\*/g, '').trim();

    /* Si ese idioma todavia no tiene texto, se traduce al vuelo desde el
       principal en vez de fallar: pedir "locuta en ingles" y que conteste que
       no hay texto en ingles seria absurdo teniendo el original delante. */
    if (!text && destino !== cfg.principal) {
        const original = narrationText(shot);
        if (original) {
            text = await translate.translateOne({
                text: original, from: cfg.principal, to: destino, episode, ctx,
            });
            version.narration = String(text).split(/\n{2,}/).filter(Boolean);
        }
    }

    if (!text) {
        // Plano sin narracion (cabecera, transicion): no hay nada que locutar.
        version.voiceFile = null;
        version.voiceDuration = 0;
        if (destino === cfg.principal) {
            shot.voiceFile = null;
            shot.voiceDuration = 0;
        }
        project.save();
        return { skipped: true, lang: destino };
    }
    if (ctx) {
        ctx.log(`Locutando ${shotId} en ${translate.idioma(destino).name} (${text.length} caracteres)...`);
    }

    /* REPARTO A VARIAS VOCES.
       Si el plano tiene hablantes distintos con voces distintas asignadas, cada
       bloque se locuta con SU voz y luego se pegan en un solo audio. Sin esto,
       una entrevista o un audiolibro con dialogo sonarian con la misma voz para
       todos, que es justo lo que se quiere evitar. */
    const personajes = require('./personajes');
    const reparto = personajes.del();
    const hablantes = shot.speakers || [];
    const bloques = (version.narration || []);
    const vocesUsadas = bloques
        .map((_, i) => personajes.vozDe(hablantes[i], reparto))
        .map((v) => (v ? v.voiceId : ''));
    const variasVoces = !textOverride && bloques.length > 1
        && new Set(vocesUsadas).size > 1;

    if (variasVoces) {
        const trozos = [];
        for (let i = 0; i < bloques.length; i++) {
            const linea = String(bloques[i] || '').replace(/\*\*/g, '').trim();
            if (!linea) { continue; }
            const quien = personajes.buscar(hablantes[i] || personajes.NARRADOR, reparto);
            const voz = personajes.vozDe(hablantes[i], reparto);
            if (ctx) {
                ctx.log(`  ${quien ? quien.nombre : 'Narrador'}: ${linea.slice(0, 48)}...`);
            }
            /* Se le pasa lo que va ANTES y DESPUES: ElevenLabs encadena la
               entonacion con eso. Sin ello, cada intervencion arranca con el
               tono de "empezar a leer" y el dialogo suena a frases pegadas.
               `ajustes` es el tono del personaje: un entrevistado que cuenta
               algo suyo no puede sonar igual que un narrador. */
            const parte = await providers.call('voice', {
                text: linea,
                voice: (voz && voz.voiceId) || voiceId,
                ajustes: voz && voz.ajustes,
                previo: i > 0 ? String(bloques[i - 1] || '') : '',
                siguiente: String(bloques[i + 1] || ''),
                idioma: destino,
            }, (voz && voz.provider) || providerId);
            const nombreParte = `${shotId}_${destino}_v${i + 1}_${project.stamp()}.${parte.ext || 'mp3'}`;
            trozos.push(project.abs(project.saveAsset(epN, 'voice', nombreParte, parte.buffer)));
        }
        if (!trozos.length) {
            return { skipped: true, lang: destino };
        }
        const unido = `${shotId}_${destino}_${project.stamp()}.mp3`;
        const destinoAbs = path.join(project.assetDir(epN, 'voice'), unido);
        await ff.concatAudio(trozos, destinoAbs, { onLog: ctx && ctx.log });

        const relUnido = project.rel(destinoAbs);

        /* Los proveedores de voz a veces devuelven medio segundo de nada antes
           de la primera palabra. Como la duracion del plano sale de aqui, ese
           silencio se sumaba al que ya pone el programa y el episodio se iba
           haciendo mas lento plano a plano sin que se supiera por que. */
        if (settings.render.recortarSilencio !== false) {
            const quitado = await ff.recortarSilencioInicial(destinoAbs, ctx && ctx.log);
            if (quitado && ctx) {
                ctx.log(`  ${shotId}: quitados ${quitado.toFixed(2)} s de silencio al principio de la locucion`);
            }
        }

        const dur = await ff.probeDuration(destinoAbs);
        version.voiceFile = relUnido;
        version.voiceDuration = dur;
        if (destino === cfg.principal) {
            shot.voiceFile = relUnido;
            shot.voiceDuration = dur;
        }
        shot.voiceLang = destino;
        shot.voiceProvider = 'reparto';
        shot.voiceModel = `${new Set(vocesUsadas).size} voces`;
        project.save();
        return { file: relUnido, duration: dur, lang: destino, voces: new Set(vocesUsadas).size };
    }

    /* Una sola voz: la del hablante del primer bloque, si la tiene. */
    const unica = personajes.vozDe(hablantes[0], reparto);
    const res = await providers.call('voice', {
        text,
        voice: (unica && unica.voiceId) || voiceId,
        ajustes: unica && unica.ajustes,
        idioma: destino,
    }, (unica && unica.provider) || providerId);
    const name = `${shotId}_${destino}_${project.stamp()}.${res.ext || 'mp3'}`;
    const relPath = project.saveAsset(epN, 'voice', name, res.buffer);

    /* Ver el comentario del camino de varias voces: el silencio inicial se
       quita ANTES de medir, o la duracion guardada no valdria. */
    if (settings.render.recortarSilencio !== false) {
        const quitado = await ff.recortarSilencioInicial(project.abs(relPath), ctx && ctx.log);
        if (quitado && ctx) {
            ctx.log(`  ${shotId}: quitados ${quitado.toFixed(2)} s de silencio al principio de la locucion`);
        }
    }

    const duration = await ff.probeDuration(project.abs(relPath));

    version.voiceFile = relPath;
    version.voiceDuration = duration;
    if (destino === cfg.principal) {
        shot.voiceFile = relPath;
        shot.voiceDuration = duration;
    }
    shot.voiceLang = destino;
    shot.voiceProvider = res.provider;
    shot.voiceModel = res.model;
    project.save();
    return { file: relPath, duration, lang: destino, provider: res.provider, model: res.model };
}

/* --------------------------------------------------------------- musica -- */

function defaultMusicPrompt(episode) {
    const cues = episode.shots.map((s) => s.music).filter(Boolean);
    const flavour = cues.length ? cues.join('; ') : 'epico y sobrio, cuerdas y percusion';
    return `Instrumental cinematic documentary score, no vocals, orchestral strings and low percussion, solemn and majestic, slow build, historical epic mood. Episode tone: ${flavour}. Loopable bed, no abrupt ending.`;
}

async function generateEpisodeMusic({ epN, providerId, promptOverride, durationSec, ctx }) {
    const episode = project.getEpisode(epN);
    const prompt = (promptOverride || episode.music.prompt || defaultMusicPrompt(episode)).trim();
    const total = Number(durationSec) || estimateEpisodeDuration(episode) || 180;

    if (ctx) {
        ctx.log(`Componiendo lecho musical (${Math.round(total)}s)...`);
    }

    const res = await providers.call('music', {
        prompt,
        durationSec: Math.min(300, total),
        onProgress: ctx ? (m) => ctx.log(m) : undefined,
    }, providerId);

    const name = `ep${String(epN).padStart(2, '0')}_music_${project.stamp()}.${res.ext || 'mp3'}`;
    const relPath = project.saveAsset(epN, 'music', name, res.buffer);
    episode.music = { prompt, file: relPath, provider: res.provider, model: res.model };
    project.save();
    return episode.music;
}

/* ------------------------------------------------------------- duracion -- */

/**
 * Cuanto se estiran o encogen los silencios que rodean la voz.
 *
 * Es lo que mas cambia la SENSACION de un documental, y hasta ahora habia que
 * tocar padStart y padEnd a mano sabiendo lo que se hacia. Un multiplicador
 * sobre los dos es mas facil de entender y mas dificil de romper.
 */
const RITMOS = {
    agil: 0.55,       // encadenado, para redes y videos cortos
    normal: 1,
    pausado: 1.7,     // deja respirar, para documental narrado
    solemne: 2.4,     // mucho aire entre frases
};

function factorRitmo(settings) {
    const nombre = String(settings?.render?.ritmo || 'normal').toLowerCase();
    return RITMOS[nombre] === undefined ? 1 : RITMOS[nombre];
}

/**
 * Silencios de un plano, ya con el ritmo aplicado.
 *
 * Un plano puede llevar los suyos propios (`pausaAntes` y `pausaDespues`): un
 * silencio antes de la frase que remata un bloque vale mas que cualquier
 * efecto, y eso no se puede decidir en Ajustes para todo el episodio.
 */
function pausasDe(shot, settings) {
    const r = settings.render;
    const f = factorRitmo(settings);
    const antes = shot && Number.isFinite(Number(shot.pausaAntes))
        ? Number(shot.pausaAntes)
        : (Number(r.padStart) || 0) * f;
    const despues = shot && Number.isFinite(Number(shot.pausaDespues))
        ? Number(shot.pausaDespues)
        : (Number(r.padEnd) || 0) * f;
    /* Tope de seguridad: un valor absurdo escrito a mano no puede convertir un
       plano de 8 segundos en uno de tres minutos. */
    return {
        antes: Math.max(0, Math.min(10, antes)),
        despues: Math.max(0, Math.min(10, despues)),
    };
}

function shotDuration(shot, settings) {
    const r = settings.render;
    if (shot.voiceDuration > 0) {
        const p = pausasDe(shot, settings);
        return Math.max(Number(r.minShotDuration) || 3.5, shot.voiceDuration + p.antes + p.despues);
    }
    // Sin voz: usa la duracion sugerida del guion (doc 04) o el minimo.
    return Math.max(Number(r.minShotDuration) || 3.5, shot.suggestedDuration || 5);
}

function estimateEpisodeDuration(episode) {
    const settings = getSettings();
    return episode.shots.reduce((acc, s) => acc + shotDuration(s, settings), 0);
}

/**
 * Linea de tiempo del episodio: donde empieza y cuanto dura cada plano.
 */
/**
 * Linea de tiempo del episodio EN UN IDIOMA.
 *
 * La duracion de cada plano la marca su locucion, y la locucion cambia de un
 * idioma a otro: el mismo episodio dura distinto en espanol y en aleman. Por eso
 * la linea de tiempo se calcula por idioma y no una sola vez.
 */
function buildTimeline(episode, lang) {
    const settings = getSettings();
    const i18n = require('./idiomas');
    const cfg = i18n.del();
    const idioma = lang || cfg.viendo || cfg.principal;

    let cursor = 0;
    const timeline = episode.shots.map((shot, index) => {
        const v = i18n.versionPlano(shot, idioma, cfg.principal);
        /* Se le pasa a `shotDuration` un plano con la voz de ESTE idioma, para
           que la duracion salga de la locucion que se va a montar de verdad. */
        const duration = shotDuration(
            Object.assign({}, shot, { voiceDuration: v.voiceDuration || 0 }), settings);
        const item = {
            index,
            id: shot.id,
            key: shot.key,
            section: shot.section,
            start: cursor,
            duration,
            padStart: pausasDe(shot, settings).antes,
            voiceDuration: v.voiceDuration || 0,
            voiceFile: v.voiceFile || null,
            narration: v.narration || [],
            titles: v.titles || [],
            lang: idioma,
            hasImage: Boolean(shot.selectedImage),
            hasVideo: Boolean(shot.selectedVideo),
            hasVoice: Boolean(v.voiceFile),
        };
        cursor += duration;
        return item;
    });
    return { timeline, total: cursor, lang: idioma };
}

/* ---------------------------------------------------------------- render -- */

async function renderEpisode({ epN, ctx, options = {} }) {
    let settings = getSettings();

    /* BORRADOR: se pide por montaje, no se guarda en Ajustes. Se CLONA antes
       de tocarlo: `getSettings()` devuelve el objeto real y de compartirlo se
       quedaria el modo borrador puesto para siempre, sin que nadie lo hubiera
       elegido y sin forma evidente de quitarlo. */
    if (options.borrador) {
        settings = Object.assign({}, settings, {
            render: Object.assign({}, settings.render, { borrador: true }),
        });
        ctx.log('BORRADOR: un tercio de lado y el codificador a toda velocidad. Para verlo, no para publicarlo.');
    }
    const episode = project.getEpisode(epN);
    const outDir = project.outputDir();

    // Un mismo episodio puede entregarse en varios formatos (horizontal para
    // YouTube, vertical para Shorts/TikTok/Reels). El audio, los rotulos y los
    // subtitulos se calculan UNA vez; solo cambia el lienzo del video.
    const orientacion = options.orientation || settings.render.orientation || 'horizontal';
    const formatos = ff.formatosDe(orientacion);

    /* IDIOMA del montaje. Por defecto el que se esta viendo en el editor: si
       has cambiado a ingles y le das a montar, esperas el video en ingles. */
    const i18nMod = require('./idiomas');
    const cfgIdiomas = i18nMod.del();
    const idiomaMontaje = options.lang || cfgIdiomas.viendo || cfgIdiomas.principal;
    const esPrincipal = idiomaMontaje === cfgIdiomas.principal;

    /* REVISION PREVIA. Montar 200 planos son horas; enterarse al final de que
       catorce salieron en negro porque nunca se eligio imagen es tirar toda esa
       tarde. Y el video no "falla": sale entero y simplemente esta mal, asi que
       hay que verlo completo para darse cuenta.

       Con `options.forzar` se monta igualmente. Hay casos legitimos: ver como
       va un episodio con la mitad de los planos hechos. */
    const revision = require('./revision');
    const rev = revision.revisar(episode, idiomaMontaje);
    for (const linea of revision.paraLog(rev)) {
        ctx.log(linea);
    }
    if (!rev.ok && !options.forzar) {
        const err = new Error(
            'El episodio no esta listo para montar:\n\n'
            + rev.problemas.filter((p) => p.nivel === 'grave')
                .map((p) => '  · ' + p.titulo + '. ' + p.detalle + (p.consejo ? '\n    ' + p.consejo : ''))
                .join('\n')
            + '\n\nArreglalo, o vuelve a darle a Montar y confirma para hacerlo de todas formas.'
        );
        err.revision = rev;
        err.codigo = 'REVISION';
        throw err;
    }
    if (rev.ok) {
        ctx.log(`Revision: ${rev.resumen.planos} planos, ${rev.resumen.conImagen} con imagen, ${rev.resumen.conVoz} con voz. Todo listo.`);
    }

    const entregas = [];

    for (let f = 0; f < formatos.length; f++) {
        const formato = formatos[f];
        if (formatos.length > 1) {
            ctx.log(`Formato ${f + 1}/${formatos.length}: ${formato.nombre}`);
        }
        entregas.push(await renderUnFormato({
            epN, episode, settings, formato, ctx, options,
            // El idioma se PASA: se calcula aqui pero se usa ahi dentro, y son
            // funciones distintas.
            idiomaMontaje, esPrincipal,
            base: f / formatos.length,
            tramo: 1 / formatos.length,
            unico: formatos.length === 1,
        }));
    }

    episode.outputFile = entregas[0].file;
    episode.outputs = entregas.map((e) => e.file);
    episode.renderedAt = new Date().toISOString();
    project.save(true);

    ctx.progress(100, entregas.length > 1
        ? `Listos ${entregas.length} formatos`
        : 'Listo: ' + path.basename(entregas[0].file));

    return { file: entregas[0].file, files: entregas.map((e) => e.file), duration: entregas[0].duration, srt: entregas[0].srt };
}

/**
 * Monta el episodio en UN formato concreto.
 */
async function renderUnFormato({ epN, episode, settings, formato, ctx, options, idiomaMontaje, esPrincipal, base, tramo, unico }) {
    const arrancoEn = Date.now();
    const buildDir = project.buildDir(epN);
    const outDir = project.outputDir();
    const paso = (p, msg) => ctx.progress((base + (p / 100) * tramo) * 100,
        (unico ? '' : `[${formato.aspect}] `) + msg);

    /* CACHE DE SEGMENTOS. Antes se vaciaba la carpeta de trabajo entera y se
       volvian a codificar los 200 planos aunque solo hubiera cambiado uno. Y si
       el montaje se cortaba en el plano 180, se empezaba de cero.

       Ahora se conserva lo que sigue valiendo, y solo eso: los intermedios
       grandes (video.mp4, las pistas de audio, el MP4 final) se rehacen siempre
       porque cuestan poco al lado de los segmentos y ocupan cientos de megas.

       Con `options.rehacer` se tira todo y se empieza limpio, para cuando algo
       huela raro y se quiera descartar la cache como sospechosa. */
    const cache = require('./cachemontaje');
    let manifiesto = options.rehacer ? { version: cache.VERSION, video: {}, audio: {} } : cache.leer(buildDir);
    const limpieza = cache.limpiar(buildDir, options.rehacer ? [] : cache.vigentes(buildDir, manifiesto));
    if (limpieza.liberado > 50 * 1048576) {
        ctx.log(`Carpeta de trabajo: ${(limpieza.liberado / 1048576).toFixed(0)} MB liberados.`);
    }

    const { timeline, total } = buildTimeline(episode, idiomaMontaje);
    if (!timeline.length) {
        throw new Error('El episodio no tiene planos.');
    }

    // Si se queman rotulos o subtitulos, el mux final recodifica: los segmentos
    // son intermedios y se generan en modo rapido.
    const willReencode = Boolean(options.burnTitles ?? settings.render.burnTitles)
        || Boolean(options.burnSubtitles ?? settings.render.burnSubtitles);

    paso(2, `Montando ${timeline.length} planos (${fmt(total)}) en ${formato.width}x${formato.height}`);

    /* Cuanto se espera que tarde. Sale del historico de ESTA maquina con ESTE
       codificador; la primera vez es un calculo a ojo y se dice. */
    try {
        const codecEst = require('./codecs').elegir(settings, false);
        const est = require('./estimar').estimar({
            codec: codecEst,
            formato,
            conQuemado: willReencode,
            segundosVideo: total,
            paralelo: require('./codecs').paralelismo(settings, codecEst),
        });
        ctx.log(`Tiempo estimado: ${est.texto}`
            + (est.medido ? ` (segun tus ${est.muestras} montajes anteriores)` : ' (calculo a ojo: aun no hay medidas de esta maquina)'));
    } catch (err) { /* la estimacion nunca puede impedir montar */ }

    /* 1. Segmentos de video, VARIOS A LA VEZ.
       Antes iban de uno en uno: con 200 planos, la maquina se pasaba horas con
       un solo nucleo ocupado. El numero de simultaneos lo decide codecs.js
       segun los nucleos y, si se codifica por GPU, segun cuantas sesiones
       admite la tarjeta. */
    const codec = require('./codecs').elegir(settings, willReencode);
    const enVuelo = require('./codecs').paralelismo(settings, codec);

    if (codec.aviso) {
        ctx.log(codec.aviso);
    }
    ctx.log(`Codificador: ${codec.nombre}`
        + (codec.tipo === 'gpu' ? ' (por hardware)' : ' (por CPU)')
        + ` · ${enVuelo} plano${enVuelo > 1 ? 's' : ''} a la vez`);

    const trabajos = episode.shots.map((shot, i) => ({ shot, item: timeline[i], i }));

    let reutilizados = 0;
    const videoSegments = await enParalelo(trabajos, enVuelo, async (t) => {
        if (ctx.isCancelled()) {
            throw new Error('Cancelado por el usuario');
        }
        const { shot, item, i } = t;
        const source = fuenteDe(shot);

        if (source && source.type === 'imagenes') {
            /* Cada imagen puede venir con una proporcion distinta, y de eso
               depende como se encaja cada una en el lienzo. */
            source.aspects = [];
            for (const f of source.files) {
                source.aspects.push(await ff.probeAspect(f));
            }
            source.aspect = source.aspects[0];
        } else if (source) {
            source.aspect = await ff.probeAspect(source.file);
        }

        /* Ya esta hecho y nada de lo que le afecta ha cambiado? */
        const huella = cache.huellaVideo({
            shot, duration: item.duration, source, settings, formato, codec, intermediate: willReencode,
        });
        const guardado = cache.sirve(buildDir, manifiesto, 'video', i, huella);
        if (guardado) {
            reutilizados += 1;
            return guardado;
        }

        const hecho = await ff.renderShotVideo({
            shot, duration: item.duration, index: i, source, buildDir, settings, formato,
            intermediate: willReencode,
            /* Con varios planos a la vez el log se entrelaza, asi que SOLO se
               dejan pasar los avisos de verdad. El "va por el 40%" de cada uno
               convertia la pantalla en ruido ilegible. */
            onLog: (m) => { if (!/montando\.\.\./.test(m)) { ctx.log(`Plano ${i + 1}: ${m}`); } },
        });
        cache.anotar(manifiesto, 'video', i, huella, hecho);
        return hecho;
    }, (hechos, total, t) => {
        /* El progreso ya no puede ir "plano 3, plano 4": terminan desordenados.
           Se cuenta cuantos van, que ademas es lo que de verdad importa. */
        paso(2 + (hechos / total) * 55,
            `${hechos}/${total} planos montados`
            + (reutilizados ? ` · ${reutilizados} reaprovechados` : '')
            + (t ? ` (ultimo: ${t.shot.key}, ${fmt(t.item.duration)})` : ''));

        /* El manifiesto se guarda SOBRE LA MARCHA, no al final. Es lo que
           permite reanudar: si se corta la luz en el plano 180, la proxima vez
           los 179 anteriores estan anotados y se reutilizan. Guardar solo al
           terminar no habria servido de nada, que es justo el caso que duele. */
        if (hechos % 10 === 0 || hechos === total) {
            cache.guardar(buildDir, manifiesto);
        }
    });

    cache.guardar(buildDir, manifiesto);
    if (reutilizados) {
        ctx.log(`${reutilizados} de ${trabajos.length} planos estaban ya montados y sin cambios: reaprovechados.`);
    }

    /* 2. Segmentos de audio.
       Va en DOS FASES a proposito:

       (a) Rehacer las locuciones que falten. EN SERIE y de una en una, porque
           cada una es una llamada de pago al proveedor de voz: lanzarlas en
           paralelo multiplicaria el gasto por sorpresa y ademas se comeria
           cualquier limite de peticiones por minuto.

       (b) Montar las pistas con ffmpeg. Eso si va en paralelo: es local, no
           cuesta nada y con 200 planos eran minutos esperando por gusto. */
    const audioSegments = [];
    const vocesPorPlano = new Array(episode.shots.length).fill(null);

    for (let i = 0; i < episode.shots.length; i++) {
        const shot = episode.shots[i];
        const item = timeline[i];
        let voiceFile = item.voiceFile ? project.abs(item.voiceFile) : null;
        paso(57 + (i / episode.shots.length) * 6, `Comprobando audio ${i + 1}/${episode.shots.length}`);

        /* SI EL PLANO DICE TENER VOZ Y EL FICHERO NO ESTA, SE VUELVE A LOCUTAR.
           Pasa cuando se ha vaciado la carpeta de material a mano, o cuando el
           proyecto se ha movido de sitio. Antes se montaba ese plano en
           SILENCIO sin decir nada: el video salia entero pero mudo justo ahi,
           y no habia forma de darse cuenta hasta verlo.

           SOLO AUDIO. Las IMAGENES y los CLIPS que falten NO se regeneran nunca
           aqui: cuestan mucho mas y la decision de gastar en ellos es del
           usuario, no del montaje. Un plano sin imagen se monta en negro (ver
           el bucle de arriba) y se ve en el log a que plano le falta. */
        if (voiceFile && !fs.existsSync(voiceFile)) {
            ctx.log(`Plano ${i + 1}: falta el audio locutado, lo genero otra vez.`);
            try {
                await generateShotVoice({ epN, shotId: shot.id, lang: idiomaMontaje, ctx });
                const nuevo = require('./idiomas').versionPlano(shot, idiomaMontaje, require('./idiomas').del().principal);
                voiceFile = nuevo.voiceFile ? project.abs(nuevo.voiceFile) : null;
                if (voiceFile && !fs.existsSync(voiceFile)) { voiceFile = null; }
            } catch (err) {
                ctx.log(`Plano ${i + 1}: no he podido rehacer la locucion (${err.message}). Va en silencio.`);
                voiceFile = null;
            }
        }

        vocesPorPlano[i] = voiceFile;
    }

    /* (b) Ya se sabe que voz lleva cada plano: a montar pistas, varias a la vez. */
    let audioReusados = 0;
    const pistas = await enParalelo(
        episode.shots.map((shot, i) => ({ shot, item: timeline[i], i })),
        enVuelo,
        async (t) => {
            if (ctx.isCancelled()) {
                throw new Error('Cancelado por el usuario');
            }
            const { shot, item, i } = t;
            const voiceFile = vocesPorPlano[i];
            const sonido = shot.soundFile ? project.abs(shot.soundFile) : null;
            const volumen = Number(settings.render.soundVolume) || 0.18;

            /* Igual que con el video: si nada de lo que le afecta ha cambiado,
               se reutiliza. */
            const huellaA = cache.huellaAudio({
                voiceFile, duration: item.duration, padStart: item.padStart,
                soundFile: sonido, soundVolume: volumen,
            });
            const guardadoA = cache.sirve(buildDir, manifiesto, 'audio', i, huellaA);
            if (guardadoA) {
                audioReusados += 1;
                return guardadoA;
            }

            const hechoA = await ff.renderShotAudio({
                voiceFile, duration: item.duration, padStart: item.padStart, index: i, buildDir,
                // Efecto de sonido del plano, si lo tiene, mezclado bajo la voz.
                soundFile: sonido,
                soundVolume: volumen,
            });
            cache.anotar(manifiesto, 'audio', i, huellaA, hechoA);
            return hechoA;
        },
        (hechos, total) => {
            paso(63 + (hechos / total) * 6, `${hechos}/${total} pistas de audio`
                + (audioReusados ? ` · ${audioReusados} reaprovechadas` : ''));
        });

    audioSegments.push(...pistas);
    cache.guardar(buildDir, manifiesto);

    /* 3. Concatenar */
    paso(70, 'Uniendo el video...');
    const videoConcat = path.join(buildDir, 'video.mp4');
    await ff.concatFiles(videoSegments, videoConcat, buildDir, { onLog: ctx.log });

    paso(75, 'Uniendo la narracion...');
    const voiceTrack = path.join(buildDir, 'voice_track.wav');
    await ff.concatFiles(audioSegments, voiceTrack, buildDir, { audio: true, onLog: ctx.log });

    /* 4. Musica y mezcla */
    paso(80, 'Mezclando musica...');
    const musicFile = episode.music && episode.music.file ? project.abs(episode.music.file) : null;
    const mixFile = path.join(buildDir, 'mix.wav');
    await ff.mixAudio({ voiceTrack, musicFile, total, outFile: mixFile, settings, onLog: ctx.log });

    /* 5. Rotulos y subtitulos */
    paso(85, 'Generando rotulos y subtitulos...');
    const assPath = path.join(buildDir, 'titles.ass');
    fs.writeFileSync(assPath, ff.buildTitlesAss(timeline, settings, formato), 'utf8');
    // Subtitulos: uno por cada idioma pedido. El primero es el que se quema.
    const idiomas = settings.languages || { source: 'es', audio: 'es', subtitles: ['es'] };
    const idiomaAudio = idiomas.audio || idiomas.source || 'es';
    /* El codigo de idioma acaba en el NOMBRE de un fichero, asi que se valida:
       solo "es", "en", "es-419"... nada de barras ni puntos. */
    const valido = (l) => /^[a-z]{2}(-[A-Za-z0-9]{2,4})?$/.test(String(l || ''));
    const pedidos = ((idiomas.subtitles && idiomas.subtitles.length) ? idiomas.subtitles : [idiomaAudio])
        .filter(valido);
    if (!pedidos.length) {
        pedidos.push(valido(idiomaAudio) ? idiomaAudio : 'es');
    }

    const subtitulos = [];
    for (const lang of pedidos) {
        let lineas = timeline;
        if (lang !== idiomaAudio) {
            paso(85, `Traduciendo subtitulos a ${translate.idioma(lang).name}...`);
            const textos = timeline.map((t) => (t.narration || []).join(' '));
            const traducidos = await translate.translateMany({
                texts: textos, from: idiomaAudio, to: lang, episode, ctx,
            });
            lineas = timeline.map((t, i) => Object.assign({}, t, { narration: [traducidos[i]] }));
        }
        const contenido = ff.buildNarrationSrt(lineas);
        const fichero = path.join(buildDir, `subs_${lang}.srt`);
        fs.writeFileSync(fichero, contenido, 'utf8');
        subtitulos.push({ lang, file: fichero, content: contenido });
    }
    const srtPath = subtitulos[0].file;
    const srt = subtitulos[0].content;

    /* SUBTITULOS CON RESALTE. El .srt sigue saliendo siempre —es el que se
       sube a YouTube como pista aparte— pero para QUEMARLOS en el video se
       usa un .ass, que es el unico formato que sabe marcar la palabra que se
       esta diciendo. Solo se genera si se van a quemar: si no, sobra. */
    let assSubs = null;
    if ((options.burnSubtitles ?? settings.render.burnSubtitles)
        && settings.render.subResalte !== false) {
        assSubs = path.join(buildDir, 'subs_resalte.ass');
        fs.writeFileSync(assSubs, ff.buildSubtitulosAss(timeline, settings, formato), 'utf8');
    }

    /* 6. Mux final */
    paso(88, 'Codificando el episodio final...');
    const slug = `EP${String(epN).padStart(2, '0')}_${(episode.title || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')}`;
    const finalName = slug + (esPrincipal ? '' : '.' + idiomaMontaje) + (unico ? '' : formato.sufijo) + '.mp4';
    const finalInBuild = path.join(buildDir, finalName);

    const burnAss = (options.burnTitles ?? settings.render.burnTitles) ? assPath : null;
    /* Si hay .ass con resalte manda ese; si no, el .srt de siempre. */
    const burnSrt = (options.burnSubtitles ?? settings.render.burnSubtitles)
        ? (assSubs || srtPath)
        : null;

    /* Marca de agua: la del episodio manda sobre la del proyecto, para poder
       poner un patrocinador distinto en un episodio suelto. Se copia al
       directorio de trabajo porque ffmpeg corre con `cwd: buildDir` y asi no
       hay que pelear con rutas absolutas ni con espacios en el nombre. */
    let logo = null;
    const marca = episode.watermark || project.getWatermark();
    if (marca && marca.file && !options.sinLogo) {
        const origen = project.abs(marca.file);
        if (fs.existsSync(origen)) {
            const destino = path.join(buildDir, 'logo' + path.extname(origen));
            fs.copyFileSync(origen, destino);
            logo = {
                file: destino,
                posicion: marca.posicion || 'abajo-derecha',
                escala: marca.escala || 0.12,
                opacidad: marca.opacidad || 0.85,
            };
            ctx.log(`Marca de agua: ${path.basename(origen)} (${logo.posicion})`);
        } else {
            ctx.log('AVISO: la marca de agua configurada ya no existe, se monta sin ella.');
        }
    }

    await ff.muxFinal({
        videoFile: videoConcat,
        audioFile: mixFile,
        outFile: finalInBuild,
        buildDir,
        settings,
        formato,
        burnAss,
        burnSrt,
        logo,
        onLog: ctx.log,
        // Para poder decir por donde va: es el paso mas largo del montaje.
        duracion: total,
    });

    /* 6b. CARETAS — cabecera y cierre, si las hay.
       Se pegan AL FINAL DEL TODO, cuando el episodio ya esta montado y con sus
       rotulos y subtitulos quemados. Meterlas antes obligaria a desplazar
       TODOS los tiempos del .ass, del .srt y de los capitulos, que es
       exactamente donde se rompe la sincronia.

       Son OPCIONALES: sin ellas, todo funciona como antes. */
    let conCaretas = finalInBuild;
    const caretas = [];
    for (const [cual, rel] of [['cabecera', settings.render.careta], ['cierre', settings.render.cierre]]) {
        if (!rel) { continue; }
        const abs = project.abs(rel);
        if (!fs.existsSync(abs)) {
            ctx.log(`AVISO: la ${cual} configurada ya no existe (${rel}), se monta sin ella.`);
            continue;
        }
        try {
            paso(96, `Preparando la ${cual}...`);
            const norm = path.join(buildDir, `careta_${cual}.mp4`);
            const r = await ff.normalizarCareta({ file: abs, salida: norm, formato, settings, onLog: ctx.log });
            caretas.push({ cual, file: r.file, duracion: r.duracion });
            ctx.log(`  ${cual}: ${r.duracion.toFixed(1)} s`);
        } catch (err) {
            /* Una careta que no se puede preparar NO puede tirar el episodio
               entero abajo despues de todo lo que ha costado montarlo. */
            ctx.log(`AVISO: no he podido preparar la ${cual} (${err.message}). Se monta sin ella.`);
        }
    }

    if (caretas.length) {
        const orden = [];
        const cab = caretas.find((c) => c.cual === 'cabecera');
        const cie = caretas.find((c) => c.cual === 'cierre');
        if (cab) { orden.push(cab.file); }
        orden.push(finalInBuild);
        if (cie) { orden.push(cie.file); }

        const conCar = path.join(buildDir, 'con_caretas.mp4');
        paso(97, 'Pegando cabecera y cierre...');
        await ff.concatFiles(orden, conCar, buildDir, { onLog: ctx.log });
        conCaretas = conCar;

        const extra = caretas.reduce((a, c) => a + c.duracion, 0);
        ctx.log(`Caretas anadidas: ${extra.toFixed(1)} s mas de video.`);
        /* Y los capitulos se desplazan lo que dure la cabecera, o apuntarian
           todos a un sitio distinto del que dicen. */
        if (cab) {
            episode.desplazoCapitulos = cab.duracion;
        }
    }

    /* 7. Entrega */
    const finalOut = path.join(outDir, finalName);
    fs.copyFileSync(conCaretas, finalOut);
    // Un .srt por idioma. El sufijo del codigo es el que YouTube usa para
    // asignar la pista al subirlo.
    for (const sub of subtitulos) {
        const nombre = subtitulos.length > 1 ? `${slug}.${sub.lang}.srt` : `${slug}.srt`;
        fs.writeFileSync(path.join(outDir, nombre), sub.content, 'utf8');
    }
    fs.writeFileSync(path.join(outDir, slug + '_rotulos.ass'), fs.readFileSync(assPath, 'utf8'), 'utf8');
    fs.writeFileSync(path.join(outDir, slug + '_capitulos.txt'),
        buildChapters(timeline, episode.desplazoCapitulos || 0), 'utf8');

    episode.renderedDuration = total;

    /* Lo que ha costado DE VERDAD, para que la proxima estimacion acierte.
       Solo se apunta si NO se ha reaprovechado nada: un montaje que reutilizo
       190 de 200 planos tardo poquisimo, y meter ese dato en el historico
       haria que la siguiente estimacion prometiera diez minutos para un
       episodio que se monta de cero. */
    if (!reutilizados) {
        try {
            require('./estimar').apuntar({
                codecId: codec.id,
                formato,
                conQuemado: willReencode,
                segundosVideo: total,
                segundosReales: (Date.now() - arrancoEn) / 1000,
            });
        } catch (err) { /* el historico no puede estropear una entrega */ }
    }

    const tardo = (Date.now() - arrancoEn) / 1000;
    ctx.log(`Montado en ${require('./estimar').reloj(tardo)}`
        + (reutilizados ? ` (${reutilizados} planos reaprovechados)` : '') + '.');

    return { file: finalOut, duration: total, srt: path.join(outDir, slug + '.srt'), formato: formato.id };
}

/**
 * Capitulos de YouTube a partir de las secciones del guion.
 */
function buildChapters(timeline, desplazo) {
    const lines = [];
    let lastSection = null;
    /* Si hay cabecera, todo el episodio empieza mas tarde y los capitulos
       tienen que moverse con el, o apuntarian a un sitio equivocado. */
    const d = Number(desplazo) || 0;
    for (const item of timeline) {
        const section = (item.section || '').split('—')[0].trim();
        if (section && section !== lastSection) {
            lines.push(`${hms(item.start + d)} ${section}`);
            lastSection = section;
        }
    }
    if (lines.length && !lines[0].startsWith('00:00')) {
        lines.unshift('00:00 Inicio');
    }
    return lines.join('\n') + '\n';
}

function hms(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(sec).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function fmt(seconds) {
    return hms(seconds);
}

/* --------------------------------------------------------------- podcast -- */

/**
 * El audio de un bloque del podcast: el que ya estaba, o uno recien locutado.
 *
 * Un fichero de MENOS DE 512 BYTES no cuenta como audio: es el resto de una
 * locucion que fallo a medias. Reusarlo era lo que reventaba el montaje mas
 * adelante, porque ffmpeg no producia nada con esa entrada y el rename del
 * segmento moria con un ENOENT.
 *
 * La extension la decide lo que llegue: una linea que es solo una acotacion se
 * resuelve con un silencio, y ese silencio puede venir en WAV. Fijar ".mp3" a
 * ciegas dejaba un WAV con nombre de MP3.
 */
async function audioDelBloque({ voiceDir, base, texto, voz, previo, siguiente, rehacer, ctx, etiqueta }) {
    const candidatos = ['mp3', 'wav', 'ogg'].map((e) => path.join(voiceDir, `${base}.${e}`));
    const aviso = (m) => { if (ctx) { ctx.log(`  ${etiqueta || 'Bloque'}: ${m}`); } };

    if (rehacer) {
        // Se tira lo que hubiera: se ha pedido locutar de cero.
        for (const f of candidatos) {
            try { if (fs.existsSync(f)) { fs.unlinkSync(f); } } catch (err) { /* siguiente */ }
        }
    } else {
        const bueno = candidatos.find((f) => fs.existsSync(f) && fs.statSync(f).size > 512);
        if (bueno) { return bueno; }
        /* Habia fichero pero no sirve (cero bytes o casi): se dice y se rehace.
           Callarselo era lo que hacia el fallo dificil de entender. */
        const roto = candidatos.find((f) => fs.existsSync(f));
        if (roto) {
            aviso('el audio guardado esta vacio, lo vuelvo a locutar.');
            try { fs.unlinkSync(roto); } catch (err) { /* da igual */ }
        }
    }

    const res = await providers.call('voice', {
        text: texto,
        voice: voz && voz.voiceId,
        ajustes: voz && voz.ajustes,
        previo,
        siguiente,
        // En un reintento hay que saltarse tambien la cache global: servir otra
        // vez el mismo audio guardado daria exactamente el mismo fallo.
        sinCache: Boolean(rehacer),
    }, voz && voz.provider);

    if (!res || !res.buffer || res.buffer.length < 128) {
        throw new Error('el proveedor de voz ha devuelto un audio vacio');
    }
    const destino = path.join(voiceDir, `${base}.${res.ext || 'mp3'}`);
    fs.writeFileSync(destino, res.buffer);
    return destino;
}

async function renderPodcast({ epN, ctx }) {
    const settings = getSettings();
    const episode = project.getEpisode(epN);
    if (!episode.podcast) {
        throw new Error('Este episodio no tiene guion de podcast (falta 02_GUION_PODCAST.md).');
    }
    const buildDir = project.buildDir(epN);
    const voiceDir = project.assetDir(epN, 'podcast');

    const lines = episode.podcast.narration.filter(Boolean);
    if (!lines.length) {
        throw new Error('El guion de podcast no tiene lineas [VOZ].');
    }

    /* REPARTO. Un podcast a varias voces se locutaba entero con una sola: se
       llamaba al proveedor sin mirar quien hablaba. Ahora cada bloque suena con
       la voz de su personaje, igual que en el video. */
    const personajes = require('./personajes');
    const reparto = personajes.del();
    const hablantes = episode.podcast.speakers || [];
    const conReparto = new Set(lines.map((_, i) => {
        const v = personajes.vozDe(hablantes[i], reparto);
        return v ? v.voiceId : '';
    })).size > 1;
    if (conReparto) {
        ctx.log('Podcast a varias voces: cada bloque con la suya.');
    }

    const segments = [];
    /* bloque del guion -> posicion en `segments`. Ver mas abajo, donde se llena. */
    const posicionDe = new Map();
    for (let i = 0; i < lines.length; i++) {
        if (ctx.isCancelled()) {
            throw new Error('Cancelado por el usuario');
        }
        const quien = personajes.buscar(hablantes[i] || personajes.NARRADOR, reparto);
        ctx.progress((i / lines.length) * 70,
            `Locutando bloque ${i + 1}/${lines.length}${conReparto && quien ? ' — ' + quien.nombre : ''}`);

        const voz = personajes.vozDe(hablantes[i], reparto);
        /* La cache lleva un hash del TEXTO Y DE LA VOZ. Antes era solo el
           numero de bloque: si cambiabas el reparto o corregias una frase, se
           servia el audio viejo y no habia forma de regenerarlo. */
        const firma = require('crypto').createHash('sha1')
            .update(String(lines[i]) + '|' + ((voz && voz.voiceId) || 'defecto'))
            .digest('hex').slice(0, 10);
        const base = `pod_${String(i + 1).padStart(3, '0')}_${firma}`;
        const segFile = path.join(buildDir, `pod_${String(i + 1).padStart(3, '0')}.wav`);
        const crudo = path.join(buildDir, `aud_${String(901 + i).padStart(3, '0')}.wav`);

        /* SI FALTA EL AUDIO, SE GENERA. No se salta el bloque: un hueco en
           medio del programa es peor que tardar un poco mas.
           Dos vueltas: la primera aprovecha lo que haya en cache, la segunda
           lo tira y vuelve a locutar desde cero. Solo si las dos fallan se
           deja el bloque fuera, y se dice en el log. */
        let hecho = false;
        for (let intento = 0; intento < 2 && !hecho; intento++) {
            try {
                const cacheFile = await audioDelBloque({
                    voiceDir, base, texto: String(lines[i]).replace(/\*\*/g, ''), voz,
                    previo: i > 0 ? String(lines[i - 1] || '') : '',
                    siguiente: String(lines[i + 1] || ''),
                    // En la segunda vuelta no se acepta nada de lo que ya habia.
                    rehacer: intento > 0,
                    ctx,
                    etiqueta: `Bloque ${i + 1}`,
                });
                const dur = Number(await ff.probeDuration(cacheFile)) || 0;
                if (dur <= 0) {
                    throw new Error('el audio locutado mide cero');
                }
                await ff.renderShotAudio({
                    voiceFile: cacheFile,
                    duration: dur + 0.9,
                    padStart: 0.15,
                    index: 900 + i,
                    buildDir,
                });
                /* Se comprueba que ESTA antes de renombrarlo. Este era el fallo:
                   ffmpeg no producia nada (entrada de cero bytes) y el rename
                   moria con ENOENT tumbando el programa entero. */
                if (!fs.existsSync(crudo)) {
                    throw new Error('ffmpeg no ha escrito el segmento');
                }
                fs.renameSync(crudo, segFile);
                hecho = true;
            } catch (err) {
                if (intento === 0) {
                    ctx.log(`  Bloque ${i + 1}: ${err.message}. Lo vuelvo a locutar.`);
                } else {
                    ctx.log(`  Bloque ${i + 1}: ${err.message}. Sigue fallando; se queda fuera.`);
                }
            }
        }
        if (!hecho) { continue; }
        /* Se apunta EN QUE POSICION de la pista ha quedado cada bloque del
           guion. Las sintonias y cortinillas se colocan "detras del bloque N",
           y si algun bloque se ha saltado, N ya no coincide con su posicion:
           la musica acabaria sonando en mitad de otra frase. */
        posicionDe.set(i, segments.length);
        segments.push(segFile);
    }

    if (!segments.length) {
        throw new Error('No se ha podido locutar ningun bloque del podcast. '
            + 'Revisa el log de este trabajo: suele ser la clave de la voz o el modelo elegido.');
    }

    // OJO: aqui es ctx.progress, no paso(): paso() solo existe dentro de
    // renderUnFormato. Escribir paso() aqui reventaba el podcast siempre.
    /* SINTONIA Y CORTINILLAS.
       Un podcast conversacional no es narracion seguida: abre con la sintonia,
       separa las secciones con cortinillas y cierra con la sintonia otra vez.
       Sin esto suena a alguien leyendo un texto de corrido. */
    const marcas = episode.podcast.marcas || [];
    if (marcas.length) {
        ctx.progress(72, `Insertando ${marcas.length} sintonias y cortinillas...`);
        const musicaDir = project.assetDir(epN, 'music');

        /* Se generan una sola vez por TIPO: la sintonia del principio y la del
           final son la misma pieza, y las seis cortinillas tambien. Generar una
           por marca seria pagar seis veces por el mismo sonido. */
        const cache = new Map();
        const piezaDe = async (tipo, indicacion, rehacer) => {
            if (!rehacer && cache.has(tipo)) { return cache.get(tipo); }
            const segundos = tipo === 'sintonia' ? 15 : 3;
            const destino = path.join(musicaDir, `${tipo}_${project.stamp()}.mp3`);
            /* La pieza guardada solo vale si tiene contenido: un fichero a cero
               es el resto de una generacion que fallo, y reusarlo hace que
               ffmpeg no produzca nada mas adelante. */
            const yaHecha = rehacer ? null : fs.readdirSync(musicaDir).find(
                (f) => f.startsWith(tipo + '_') && fs.statSync(path.join(musicaDir, f)).size > 512);
            if (yaHecha) {
                cache.set(tipo, path.join(musicaDir, yaHecha));
                return cache.get(tipo);
            }
            try {
                const prompt = tipo === 'sintonia'
                    ? `Podcast theme music, ${segundos} seconds, memorable short motif, `
                      + `clean modern production, resolves cleanly at the end. ${indicacion || ''}`
                    : `Short podcast transition sting, ${segundos} seconds, single musical gesture, `
                      + `clean and unobtrusive, no melody. ${indicacion || ''}`;
                const res = await providers.call(tipo === 'sintonia' ? 'music' : 'sfx',
                    { prompt, durationSec: segundos });
                fs.writeFileSync(destino, res.buffer);
                cache.set(tipo, destino);
                return destino;
            } catch (err) {
                ctx.log(`  no he podido generar la ${tipo}: ${err.message}`);
                cache.set(tipo, null);
                return null;
            }
        };

        /* Se insertan de ATRAS hacia adelante: insertando de delante a atras,
           cada insercion desplaza los indices de las marcas siguientes. */
        const ordenadas = marcas.slice().sort((a, b) => b.trasVoz - a.trasVoz);
        for (const marca of ordenadas) {
            if (ctx.isCancelled()) { break; }
            const idx = 800 + segments.length + ordenadas.indexOf(marca);
            const segFile = path.join(buildDir, `mark_${String(idx).padStart(3, '0')}.wav`);
            const crudo = path.join(buildDir, `aud_${String(idx + 1).padStart(3, '0')}.wav`);

            /* Igual que con la voz: si la pieza no esta o no sirve, se GENERA
               otra vez antes de darla por perdida. Quedarse sin la sintonia de
               cabecera porque un fichero salio a cero seria absurdo. */
            let puesta = false;
            for (let intento = 0; intento < 2 && !puesta; intento++) {
                const pieza = await piezaDe(marca.tipo, marca.indicacion, intento > 0);
                if (!pieza || !fs.existsSync(pieza)) { continue; }
                try {
                    /* La pieza se pasa por el mismo tratamiento que la voz para
                       que todos los segmentos tengan el mismo formato y
                       `concatFiles` pueda unirlos sin recodificar. */
                    const dur = Number(await ff.probeDuration(pieza)) || 0;
                    if (dur <= 0) { throw new Error('la pieza mide cero'); }
                    await ff.renderShotAudio({
                        voiceFile: pieza, duration: dur, padStart: 0, index: idx, buildDir,
                    });
                    if (!fs.existsSync(crudo)) {
                        throw new Error('ffmpeg no ha escrito el segmento');
                    }
                    fs.renameSync(crudo, segFile);
                    puesta = true;
                } catch (err) {
                    ctx.log(`  ${marca.tipo}: ${err.message}.`
                        + (intento === 0 ? ' La genero otra vez.' : ' Sigue fallando; va sin ella.'));
                }
            }
            if (!puesta) { continue; }

            /* `trasVoz` es el numero de bloque del GUION, no la posicion en la
               pista. Se traduce con el mapa; si ese bloque se salto, se busca
               el ultimo anterior que si este. */
            let pos = segments.length;
            for (let b = marca.trasVoz; b >= 0; b--) {
                if (posicionDe.has(b)) { pos = posicionDe.get(b) + 1; break; }
                if (b === 0) { pos = 0; }
            }
            pos = Math.max(0, Math.min(segments.length, pos));
            segments.splice(pos, 0, segFile);
        }
        ctx.log(`Estructura sonora: ${marcas.filter((m) => m.tipo === 'sintonia').length} sintonias, `
            + `${marcas.filter((m) => m.tipo === 'cortinilla').length} cortinillas.`);
    }

    /* ULTIMA COMPROBACION ANTES DE UNIR.
       Entre que se escribe un segmento y que se unen todos pasan minutos, y en
       ese rato el antivirus puede haberse llevado alguno por delante. Si falta,
       se REHACE a partir del audio que ya esta locutado —no cuesta nada, es solo
       ffmpeg— en vez de dejar que el concat muera con un codigo ilegible. */
    ctx.progress(74, 'Comprobando los segmentos...');
    const rehechos = [];
    for (let s = segments.length - 1; s >= 0; s--) {
        if (fs.existsSync(segments[s])) { continue; }
        const nombre = path.basename(segments[s]);
        const bloque = /^pod_(\d+)\.wav$/.exec(nombre);
        let recuperado = false;
        if (bloque) {
            const i = Number(bloque[1]) - 1;
            const origen = fs.readdirSync(voiceDir)
                .find((f) => f.startsWith(`pod_${bloque[1]}_`) && fs.statSync(path.join(voiceDir, f)).size > 512);
            if (origen) {
                try {
                    const fuente = path.join(voiceDir, origen);
                    const dur = Number(await ff.probeDuration(fuente)) || 0;
                    const crudo = path.join(buildDir, `aud_${String(901 + i).padStart(3, '0')}.wav`);
                    await ff.renderShotAudio({
                        voiceFile: fuente, duration: dur + 0.9, padStart: 0.15, index: 900 + i, buildDir,
                    });
                    if (fs.existsSync(crudo)) {
                        fs.renameSync(crudo, segments[s]);
                        recuperado = true;
                        rehechos.push(nombre);
                    }
                } catch (err) { /* se cae al descarte de abajo */ }
            }
        }
        if (!recuperado) {
            /* No se ha podido rehacer (una sintonia perdida, por ejemplo).
               Se quita de la lista: es mejor un programa sin esa cortinilla que
               ningun programa. */
            ctx.log(`  Falta el segmento ${nombre} y no he podido rehacerlo: va sin el.`);
            segments.splice(s, 1);
        }
    }
    if (rehechos.length) {
        ctx.log(`Rehechos ${rehechos.length} segmentos que habian desaparecido de la carpeta de montaje.`);
    }

    ctx.progress(75, 'Uniendo la narracion...');
    const track = path.join(buildDir, 'podcast_voice.wav');
    await ff.concatFiles(segments, track, buildDir, { audio: true, onLog: ctx.log });
    const total = await ff.probeDuration(track);

    ctx.progress(85, 'Mezclando musica...');
    const musicFile = episode.music && episode.music.file ? project.abs(episode.music.file) : null;
    const mixFile = path.join(buildDir, 'podcast_mix.wav');
    await ff.mixAudio({ voiceTrack: track, musicFile, total, outFile: mixFile, settings, onLog: ctx.log });

    ctx.progress(94, 'Exportando MP3...');
    const slug = `EP${String(epN).padStart(2, '0')}_PODCAST`;
    const outFile = path.join(project.outputDir(), slug + '.mp3');
    await ff.toMp3(mixFile, outFile, { onLog: ctx.log });

    episode.podcast.outputFile = outFile;
    episode.podcast.duration = total;
    project.save(true);
    ctx.progress(100, 'Podcast listo');
    return { file: outFile, duration: total };
}

/* -------------------------------------------------------- ayudas con IA -- */

const SYSTEM_VISUAL = `Eres director de fotografia de una serie documental de historia alternativa
("El Ocaso Romano"). Estilo: fotorrealista cinematografico, luz dramatica, grano de pelicula, 16:9,
paleta de azules profundos, ocres de desierto y oro. Nunca texto ni logotipos en la imagen.
Devuelves SOLO el prompt en ingles, en una linea, sin comillas ni explicaciones.`;

async function improveImagePrompt({ epN, shotId, instruction, providerId }) {
    const { shot } = project.getShot(epN, shotId);
    const context = [
        `Seccion del guion: ${shot.section}`,
        shot.narration.length ? `Narracion que acompana: ${shot.narration.join(' ').slice(0, 900)}` : '',
        shot.scene ? `Escena dramatizada: ${shot.scene}` : '',
        `Prompt actual: ${shot.imagePrompt}`,
        instruction ? `Peticion del director: ${instruction}` : '',
    ].filter(Boolean).join('\n');

    const out = await providers.call('text', {
        system: SYSTEM_VISUAL,
        prompt: `Mejora este prompt de imagen para que el plano sea mas concreto, mas cinematografico y coherente con la narracion.\n\n${context}`,
        maxTokens: 600,
    }, providerId);
    return out.replace(/^["'`]+|["'`]+$/g, '').trim();
}

async function improveVideoPrompt({ epN, shotId, instruction, providerId }) {
    const { shot } = project.getShot(epN, shotId);
    const out = await providers.call('text', {
        system: SYSTEM_VISUAL.replace('director de fotografia', 'director de fotografia y operador de camara'),
        prompt: `Escribe el prompt de video (image-to-video) para animar este plano fijo. Movimiento sutil y realista, sin temblor de camara, 5-8 segundos.
Imagen de partida: ${shot.imagePrompt}
Movimiento pedido en el guion: ${shot.camera || 'libre'}
${instruction ? 'Peticion del director: ' + instruction : ''}`,
        maxTokens: 500,
    }, providerId);
    return out.replace(/^["'`]+|["'`]+$/g, '').trim();
}

async function generateYoutubeMeta({ epN, providerId }) {
    const episode = project.getEpisode(epN);
    const script = episode.shots.map((s) => s.narration.join(' ')).join('\n').slice(0, 9000);
    const out = await providers.call('text', {
        system: `Eres estratega de contenidos de un canal de YouTube de historia. Escribes en espanol de Espana.
Devuelves EXCLUSIVAMENTE un JSON valido con las claves: title (string, max 90 caracteres, con gancho),
description (string, 3 parrafos + una linea de creditos), tags (array de 15 strings cortos).
Nada de texto fuera del JSON, nada de markdown.`,
        prompt: `Serie: "El Ocaso Romano", documental de historia alternativa (el cristianismo nunca se vuelve hegemonico).
Episodio ${episode.n}: ${episode.title}. ${episode.subtitle}
Titulo de referencia propuesto por la biblia: ${episode.seoTitle || '(ninguno)'}
Narracion del episodio:
${script}`,
        maxTokens: 2000,
    }, providerId);

    let parsed;
    try {
        const clean = out.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
        parsed = JSON.parse(clean);
    } catch (err) {
        throw new Error('La IA no devolvio un JSON valido. Respuesta: ' + out.slice(0, 300));
    }
    episode.youtube = {
        title: String(parsed.title || '').slice(0, 100),
        description: String(parsed.description || ''),
        tags: Array.isArray(parsed.tags) ? parsed.tags.map(String).slice(0, 20) : [],
    };
    project.save();
    return episode.youtube;
}

/* ------------------------------------------------- mejorar con IA (todo) -- */

/**
 * Que se le pide a la IA segun lo que se este mejorando.
 *
 * `usarActual: false` significa "empieza de cero": se le da el contexto del
 * plano (narracion, escena, seccion) pero NO el texto que ya hay, para que no
 * se limite a parafrasearlo. Es la diferencia entre pulir y volver a proponer.
 */
const MEJORAS = {
    narracion: {
        etiqueta: 'la narracion',
        system: `Eres guionista de documental. Escribes narracion para LOCUTAR: tiene que sonar
natural dicha en voz alta, con frases que encadenan unas con otras.
Devuelves SOLO el texto, sin comillas, sin comentarios y sin marcadores.`,
        instruccionCon: 'Reescribe esta narracion para que sea mas concreta y suene mejor dicha en voz alta. Manten la misma longitud aproximada y las mismas ideas.',
        instruccionSin: 'Escribe la narracion de este plano desde cero. No repitas la que habia: propon otra manera de contarlo.',
    },
    rotulos: {
        etiqueta: 'los rotulos',
        system: `Escribes rotulos para pantalla: cortos, concretos y legibles de un vistazo.
Un rotulo por linea. Sin comillas, sin vinetas, sin numeracion. Maximo 60 caracteres cada uno.`,
        instruccionCon: 'Mejora estos rotulos: mas cortos, mas concretos, sin repetir lo que ya dice la voz.',
        instruccionSin: 'Propon los rotulos de este plano desde cero, a partir de la narracion.',
    },
    imagen: {
        etiqueta: 'el prompt de imagen',
        system: `Eres director de fotografia. Escribes prompts de imagen EN INGLES, muy concretos:
sujeto, encuadre, luz, atmosfera y estilo. Devuelves SOLO el prompt, en una sola linea.`,
        instruccionCon: 'Mejora este prompt de imagen: mas concreto, mejor encuadre y luz, coherente con la narracion.',
        instruccionSin: 'Escribe desde cero el prompt de imagen de este plano, a partir de la narracion y la escena.',
    },
    video: {
        etiqueta: 'el prompt de video',
        system: `Eres director. Escribes prompts de video EN INGLES describiendo el MOVIMIENTO:
que hace la camara y que se mueve en el plano. Devuelves SOLO el prompt, en una sola linea.`,
        instruccionCon: 'Mejora este prompt de video: movimiento de camara mas claro y creible, sin cambios bruscos.',
        instruccionSin: 'Escribe desde cero el prompt de video de este plano, partiendo de la imagen y la narracion.',
    },
    escena: {
        etiqueta: 'la escena',
        system: `Describes la dramatizacion de un plano: personaje, lugar, momento y accion concreta.
Una o dos frases. Devuelves SOLO la descripcion.`,
        instruccionCon: 'Mejora esta descripcion de escena: mas concreta, con un detalle que se pueda ver.',
        instruccionSin: 'Propon desde cero la dramatizacion de este plano.',
    },
    titulo: {
        etiqueta: 'el titulo del episodio',
        system: `Escribes titulos de episodio: concretos, con gancho, sin clickbait vacio y sin
signos de exclamacion. Devuelves SOLO el titulo, sin comillas.`,
        instruccionCon: 'Mejora este titulo manteniendo de que va el episodio.',
        instruccionSin: 'Propon un titulo nuevo para este episodio a partir de su contenido.',
    },
};

/**
 * Mejora con IA cualquier campo de texto de un plano o de un episodio.
 *
 * Un solo camino para todo (narracion, rotulos, prompts, escena, titulo) en vez
 * de una funcion por campo: lo unico que cambia entre ellos es el system y la
 * instruccion, y tenerlos juntos evita que se vayan separando con el tiempo.
 */
async function mejorarConIA({ epN, shotId, campo, instruccion, usarActual = true, providerId, idioma }) {
    const receta = MEJORAS[campo];
    if (!receta) {
        throw new Error('No se puede mejorar "' + campo + '". Opciones: ' + Object.keys(MEJORAS).join(', '));
    }
    const episode = project.getEpisode(epN);
    const shot = shotId ? project.getShot(epN, shotId).shot : null;

    const actualDe = () => {
        if (campo === 'titulo') { return episode.title || ''; }
        if (!shot) { return ''; }
        if (campo === 'narracion') { return (shot.narration || []).join('\n\n'); }
        if (campo === 'rotulos') { return (shot.titles || []).join('\n'); }
        if (campo === 'imagen') { return shot.imagePrompt || ''; }
        if (campo === 'video') { return shot.videoPrompt || shot.imagePrompt || ''; }
        if (campo === 'escena') { return shot.scene || ''; }
        return '';
    };

    /* El contexto de la SERIE (premisa, tono, que cubren los demas episodios).
       Sin el, cada mejora inventa un registro distinto y la serie deja de
       sonar a la misma serie. */
    let serie = '';
    try { serie = require('./ampliar').resumenSerie(epN); } catch (err) { /* sin escaleta */ }

    const contexto = [
        serie,
        shot ? `Seccion del guion: ${shot.section}` : `Episodio: ${episode.title}`,
        shot && (shot.narration || []).length ? `Narracion del plano: ${(shot.narration || []).join(' ').slice(0, 1200)}` : '',
        shot && shot.scene ? `Escena: ${shot.scene}` : '',
        !shot ? `Resumen del episodio: ${(episode.shots || []).map((s) => (s.narration || []).join(' ')).join(' ').slice(0, 2500)}` : '',
        usarActual && actualDe() ? `TEXTO ACTUAL (mejoralo):\n${actualDe()}` : '',
        instruccion ? `Peticion concreta: ${instruccion}` : '',
        idioma ? `Escribe en ${translate.idioma(idioma).prompt}.` : '',
    ].filter(Boolean).join('\n');

    const out = await providers.call('text', {
        system: receta.system,
        prompt: `${usarActual ? receta.instruccionCon : receta.instruccionSin}\n\n${contexto}`,
        maxTokens: 2000,
    }, providerId);

    return String(out).replace(/^```[a-z]*\s*|```$/g, '').replace(/^["'`]+|["'`]+$/g, '').trim();
}

/* ------------------------------------------- ampliar y rehacer episodios -- */

/**
 * Ampliar un episodio vive en `ampliar.js`: lee la escaleta original, los demas
 * episodios, el material de origen y los documentos que se adjunten, se
 * documenta sobre lo que falta e inserta los planos EN SU SITIO. Aqui solo se
 * reexporta para no romper a quien ya lo llamaba desde studio.
 */
function ampliarEpisodio(args) {
    return require('./ampliar').ampliarEpisodio(args);
}

/**
 * Rehace un episodio ENTERO de una pasada: imagenes, voz y montaje.
 *
 * Es la opcion de "no me gusta como ha quedado, hazlo otra vez". Por defecto
 * respeta los planos bloqueados (`locked`), que es donde el usuario ya ha
 * decidido algo a mano y no quiere perderlo.
 */
async function regenerarEpisodio({ epN, partes = ['images', 'voice', 'render'], respetarBloqueados = true, providerId, ctx }) {
    const episode = project.getEpisode(epN);
    const hechas = {};

    const planos = (episode.shots || []).filter((s) => !(respetarBloqueados && s.locked));

    if (partes.includes('images')) {
        ctx.log(`Rehaciendo imagenes de ${planos.length} planos...`);
        let n = 0;
        for (const shot of planos) {
            if (ctx.isCancelled()) { throw new Error('Cancelado por el usuario'); }
            if (shot.kind === 'screenshot') { continue; }   // las capturas las pone el usuario
            try {
                await generateShotImages({ epN, shotId: shot.id, providerId, ctx });
                n += 1;
            } catch (err) {
                ctx.log(`  ${shot.key}: ${err.message}`);
            }
            ctx.progress(5 + (n / Math.max(1, planos.length)) * 40, `Imagenes ${n}/${planos.length}`);
        }
        hechas.images = n;
    }

    if (partes.includes('voice')) {
        ctx.log('Rehaciendo la locucion...');
        let n = 0;
        for (const shot of planos) {
            if (ctx.isCancelled()) { throw new Error('Cancelado por el usuario'); }
            if (!narrationText(shot)) { continue; }
            try {
                await generateShotVoice({ epN, shotId: shot.id, ctx });
                n += 1;
            } catch (err) {
                ctx.log(`  ${shot.key}: ${err.message}`);
            }
            ctx.progress(45 + (n / Math.max(1, planos.length)) * 30, `Voz ${n}/${planos.length}`);
        }
        hechas.voice = n;
    }

    if (partes.includes('render')) {
        ctx.progress(80, 'Montando...');
        hechas.render = await renderEpisode({ epN, ctx, options: {} });
    }

    return hechas;
}

module.exports = {
    composeImagePrompt,
    composeVideoPrompt,
    narrationText,
    generateShotImages,
    enhanceShotImage,
    checkShotCapture,
    generateShotVideo,
    generateShotVoice,
    generateShotSound,
    generateEpisodeMusic,
    defaultMusicPrompt,
    shotDuration,
    estimateEpisodeDuration,
    buildTimeline,
    renderEpisode,
    renderPodcast,
    improveImagePrompt,
    improveVideoPrompt,
    generateYoutubeMeta,
    mejorarConIA,
    MEJORAS,
    ampliarEpisodio,
    regenerarEpisodio,
    hms,
    // Los ajustes ya mezclados con la salida del proyecto abierto. Se exporta
    // para poder comprobar en las pruebas que un proyecto no pisa a otro.
    __ajustes: getSettings,
};
