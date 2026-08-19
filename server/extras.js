/**
 * extras.js — funciones de produccion que no son "generar el video" pero que
 * son las que de verdad ahorran horas: presupuesto antes de gastar, miniaturas,
 * metadatos por red social, transcripciones, duplicar proyectos y ganchos
 * alternativos para probar cual funciona.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');

const project = require('./project');
const providers = require('./providers');
const plataformas = require('./plataformas');

/* ------------------------------------------------------- 1. presupuesto -- */

/**
 * Precios de referencia, en euros por unidad. Son ORIENTATIVOS y cambian cada
 * pocos meses: por eso estan aqui juntos y editables, y por eso el resultado se
 * presenta como una horquilla y no como una cifra exacta.
 */
const PRECIOS = {
    imagen: { unidad: 'imagen', min: 0.02, max: 0.09 },
    video: { unidad: 'clip de 6-8 s', min: 0.25, max: 2.50 },
    voz: { unidad: '1000 caracteres', min: 0.10, max: 0.30 },
    musica: { unidad: 'pista', min: 0.05, max: 0.20 },
    texto: { unidad: 'episodio', min: 0.02, max: 0.15 },
    upscale: { unidad: 'imagen', min: 0.04, max: 0.10 },
};

/**
 * Cuanto va a costar terminar lo que falta.
 *
 * Se calcula sobre lo PENDIENTE, no sobre el total: lo ya generado esta pagado
 * y volver a contarlo daria una cifra alarmante y falsa.
 */
function presupuesto({ epN = null, incluirVideo = false, variantesPorPlano = 3 } = {}) {
    const datos = project.load();
    if (!datos) {
        throw new Error('No hay ningun proyecto abierto.');
    }
    const episodios = epN
        ? (datos.episodes || []).filter((e) => Number(e.n) === Number(epN))
        : (datos.episodes || []);

    let planos = 0;
    let sinImagen = 0;
    let sinVoz = 0;
    let sinClip = 0;
    let caracteres = 0;
    let sinMusica = 0;

    for (const ep of episodios) {
        if (!ep.music || !ep.music.file) {
            sinMusica += 1;
        }
        for (const s of (ep.shots || [])) {
            planos += 1;
            if (!s.selectedImage && s.kind !== 'screenshot') {
                sinImagen += 1;
            }
            const texto = (s.narration || []).join(' ');
            if (texto && !s.voiceFile) {
                sinVoz += 1;
                caracteres += texto.length;
            }
            if (!s.selectedVideo && s.selectedImage) {
                sinClip += 1;
            }
        }
    }

    const linea = (concepto, cantidad, precio) => ({
        concepto,
        cantidad,
        unidad: precio.unidad,
        min: +(cantidad * precio.min).toFixed(2),
        max: +(cantidad * precio.max).toFixed(2),
    });

    const lineas = [
        linea(`Imagenes (${variantesPorPlano} variantes por plano)`, sinImagen * variantesPorPlano, PRECIOS.imagen),
        linea('Locucion', Math.ceil(caracteres / 1000), PRECIOS.voz),
        linea('Musica', sinMusica, PRECIOS.musica),
    ];
    if (incluirVideo) {
        lineas.push(linea('Animar planos (video generativo)', sinClip, PRECIOS.video));
    }

    const conCantidad = lineas.filter((l) => l.cantidad > 0);
    return {
        episodios: episodios.length,
        planos,
        pendiente: { sinImagen, sinVoz, sinClip, sinMusica, caracteres },
        lineas: conCantidad,
        total: {
            min: +conCantidad.reduce((a, l) => a + l.min, 0).toFixed(2),
            max: +conCantidad.reduce((a, l) => a + l.max, 0).toFixed(2),
        },
        aviso: incluirVideo && sinClip
            ? 'El video generativo es, con diferencia, lo mas caro: suele multiplicar por diez el coste del episodio. '
              + 'Con Ken Burns sobre la imagen fija el resultado ya es digno y sale casi gratis.'
            : '',
        nota: 'Cifras ORIENTATIVAS: los precios de las APIs cambian a menudo y dependen del modelo elegido.',
    };
}

/* ------------------------------------------------------- 2. miniaturas -- */

/**
 * Miniatura para YouTube: se genera con IA a partir del contenido del episodio.
 *
 * NO se le pide que escriba el texto dentro de la imagen: los modelos de imagen
 * siguen escribiendo mal, y una miniatura con una falta de ortografia hunde el
 * video. Se genera el fondo y el texto se pone encima con ffmpeg, nitido.
 */
async function generarMiniatura({ epN, texto, providerId, variantes = 3, ctx }) {
    const episode = project.getEpisode(epN);
    const serie = require('./ampliar').resumenSerie(epN);
    const resumen = (episode.shots || [])
        .flatMap((s) => s.narration || []).join(' ').slice(0, 1500);

    if (ctx) { ctx.log('Pensando la miniatura y el texto que va encima...'); }

    /* Se piden VARIOS ANGULOS distintos, no tres versiones de la misma idea.
       Probar miniaturas es la palanca mas barata que hay en YouTube, y tres
       variaciones del mismo encuadre no son una prueba: son la misma apuesta. */
    const salida = await providers.call('text', {
        system: `Disenas miniaturas de YouTube y escribes el texto que va encima.

Respondes EXCLUSIVAMENTE un JSON valido, sin markdown:
{
  "palabrasClave": ["las 3-5 por las que este video deberia salir en la busqueda"],
  "miniaturas": [
    {"angulo":"que apuesta hace esta miniatura",
     "prompt":"prompt de imagen EN INGLES",
     "texto":"3-5 PALABRAS que van encima, en MAYUSCULAS",
     "porQue":"por que esta puede funcionar"}
  ]
}

REGLAS DE LA IMAGEN:
- Un unico sujeto claro y grande. Deja UN LADO libre para el texto.
- Colores saturados y mucho contraste: se ve a tamano de sello en un movil.
- Cara humana con emocion legible si el tema lo permite: es lo que mas funciona.
- NADA de texto, letras ni numeros en la imagen. Ni carteles, ni libros abiertos.
  Los modelos de imagen siguen escribiendo mal y una falta hunde el video.
- Composicion 16:9 con el sujeto FUERA del centro exacto.

REGLAS DEL TEXTO DE ENCIMA:
- 3 a 5 palabras. Mas no se lee en un movil.
- Que abra una pregunta o prometa algo concreto, sin mentir.
- NO repitas el titulo del video: la miniatura y el titulo se complementan,
  no se duplican. Si el titulo dice "que", la miniatura dice "cuanto" o "por que".

ANGULOS: cada miniatura tiene que apostar por algo DISTINTO — el rostro con
emocion, el objeto o dato impactante, el antes/despues, la escena en tension,
el detalle que no se espera. No tres versiones de lo mismo.

SEO: "palabrasClave" son los terminos por los que la gente BUSCARIA esto, no
un resumen del contenido.`,
        prompt: `${serie}

Contenido del episodio: ${resumen}

Escribe ${Math.max(1, Math.min(4, Number(variantes) || 3))} miniaturas con angulos distintos.`,
        maxTokens: 2000,
    }, providerId);

    let plan;
    try {
        const limpio = String(salida).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
        const a = limpio.indexOf('{');
        const b = limpio.lastIndexOf('}');
        plan = JSON.parse(a >= 0 && b > a ? limpio.slice(a, b + 1) : limpio);
    } catch (err) {
        // Si el JSON falla se sigue con una sola miniatura: mejor eso que nada.
        plan = { miniaturas: [{ angulo: 'general', prompt: String(salida).trim(), texto: '' }], palabrasClave: [] };
    }

    const propuestas = (plan.miniaturas || []).slice(0, 4).filter((m) => m && m.prompt);
    if (!propuestas.length) {
        throw new Error('La IA no ha propuesto ninguna miniatura.');
    }

    const guardadas = [];
    for (let i = 0; i < propuestas.length; i++) {
        const m = propuestas[i];
        if (ctx) { ctx.log(`  ${i + 1}/${propuestas.length}: ${m.angulo || 'miniatura'}`); }
        try {
            const imgs = await providers.call('image', {
                prompt: m.prompt + ' No text, no letters, no numbers anywhere in the image.',
                aspect: '16:9',
                count: 1,
            }, providerId);
            for (const img of imgs) {
                if (!img.buffer || !img.buffer.length) { continue; }
                guardadas.push({
                    file: project.saveAsset(epN, 'images',
                        `miniatura_${i + 1}_${project.stamp()}.${img.ext || 'png'}`, img.buffer),
                    angulo: m.angulo || '',
                    texto: m.texto || texto || '',
                    porQue: m.porQue || '',
                    prompt: m.prompt,
                });
            }
        } catch (err) {
            if (ctx) { ctx.log(`  esa miniatura ha fallado: ${err.message}`); }
        }
    }
    if (!guardadas.length) {
        throw new Error('El proveedor no ha devuelto ninguna imagen.');
    }

    episode.thumbnails = (episode.thumbnails || []).concat(
        guardadas.map((g) => Object.assign({ createdAt: new Date().toISOString() }, g)));
    episode.thumbnail = guardadas[0].file;
    episode.palabrasClave = plan.palabrasClave || [];
    project.save(true);

    if (ctx) {
        ctx.log(`${guardadas.length} miniaturas listas.`);
        if ((plan.palabrasClave || []).length) {
            ctx.log('Palabras clave: ' + plan.palabrasClave.join(', '));
        }
    }
    return { miniaturas: guardadas, palabrasClave: plan.palabrasClave || [] };
}

/**
 * Quema el texto sobre una miniatura y la deja lista para subir a YouTube.
 *
 * El texto NO lo escribe el modelo de imagen a proposito: sigue escribiendo mal
 * y una falta de ortografia en la miniatura hunde el video. Se pone aqui con
 * ffmpeg, nitido y con contorno para que se lea sobre cualquier fondo.
 *
 * Sale a 1280x720 y por debajo de 2 MB, que son los limites de YouTube.
 */
async function quemarTextoMiniatura({ epN, file, texto, posicion = 'izquierda', ctx }) {
    const ff = require('./ffmpeg');
    const abs = project.abs(file);
    if (!fs.existsSync(abs)) {
        throw new Error('No encuentro la miniatura: ' + file);
    }
    const limpio = String(texto || '').trim().toUpperCase().slice(0, 60);
    const salida = path.join(project.assetDir(epN, 'images'), `thumb_final_${project.stamp()}.jpg`);

    await ff.miniaturaConTexto({
        entrada: abs, salida, texto: limpio, posicion, onLog: ctx && ctx.log,
    });

    const rel = project.rel(salida);
    const episode = project.getEpisode(epN);
    episode.thumbnailFinal = rel;
    project.save(true);
    return { file: rel, bytes: fs.statSync(salida).size };
}

/* --------------------------------------------- 3. metadatos por plataforma -- */

/**
 * Titulo, descripcion y etiquetas ADAPTADOS a cada red.
 *
 * No vale el mismo texto para todas: YouTube premia la descripcion larga con
 * palabras clave, TikTok los hashtags cortos, LinkedIn el tono profesional sin
 * hashtags de moda. Escribir esto a mano para cinco redes es media hora.
 */
async function metadatosPorPlataforma({ epN, redes, providerId, ctx }) {
    const episode = project.getEpisode(epN);
    const serie = require('./ampliar').resumenSerie(epN);
    const texto = (episode.shots || []).flatMap((s) => s.narration || []).join(' ').slice(0, 8000);
    const objetivo = (redes && redes.length ? redes : ['youtube', 'tiktok', 'instagram_feed', 'facebook'])
        .filter((r) => plataformas.PLATAFORMAS[r]);

    if (ctx) { ctx.log(`Escribiendo metadatos para ${objetivo.length} plataformas...`); }

    const salida = await providers.call('text', {
        system: `Escribes los textos de publicacion de un video para varias redes.
Cada red tiene su lenguaje: NO repitas el mismo texto en todas.

- youtube: titulo de menos de 70 caracteres con la palabra clave delante.
  Descripcion larga (150-250 palabras) con el tema desarrollado y las marcas de
  tiempo si tiene sentido. Etiquetas separadas por comas.
- tiktok: una linea con gancho + 4-6 hashtags cortos y muy usados.
- instagram_feed: 2-3 frases con salto de linea y 8-12 hashtags al final.
- facebook: 2 frases claras, sin hashtags, invitando a comentar.
- linkedin: tono profesional, que se aprende de esto, sin hashtags de moda.

Devuelves EXCLUSIVAMENTE un JSON:
{"youtube":{"titulo":"","descripcion":"","etiquetas":[]},"tiktok":{"texto":"","hashtags":[]}, ...}
Solo las plataformas pedidas. Sin markdown.`,
        prompt: `Plataformas: ${objetivo.join(', ')}

${serie}

Contenido:
${texto}`,
        maxTokens: 3000,
    }, providerId);

    let json;
    try {
        const limpio = String(salida).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
        const a = limpio.indexOf('{');
        const b = limpio.lastIndexOf('}');
        json = JSON.parse(a >= 0 && b > a ? limpio.slice(a, b + 1) : limpio);
    } catch (err) {
        throw new Error('La IA no devolvio un JSON valido: ' + String(salida).slice(0, 200));
    }

    episode.social = json;
    project.save(true);
    return json;
}

/* ----------------------------------------------------- 4. transcripcion -- */

/** Texto completo del episodio, para blog, notas del programa o accesibilidad. */
function transcripcion({ epN, conTiempos = true, formato = 'txt' }) {
    const episode = project.getEpisode(epN);
    const studio = require('./studio');
    const { timeline } = studio.buildTimeline(episode);

    const hms = (s) => {
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const sec = Math.floor(s % 60);
        return (h ? String(h).padStart(2, '0') + ':' : '')
            + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
    };

    const lineas = [];
    if (formato === 'md') {
        lineas.push(`# ${episode.title}`, '');
        if (episode.subtitle) { lineas.push(`*${episode.subtitle}*`, ''); }
    } else {
        lineas.push(episode.title, '='.repeat(episode.title.length), '');
    }

    let seccion = '';
    (episode.shots || []).forEach((s, i) => {
        const t = timeline[i];
        if (s.section && s.section !== seccion) {
            seccion = s.section;
            lineas.push('', formato === 'md' ? `## ${seccion}` : seccion.toUpperCase(), '');
        }
        const texto = (s.narration || []).join(' ').trim();
        if (!texto) { return; }
        lineas.push(conTiempos && t ? `[${hms(t.start)}] ${texto}` : texto, '');
    });

    return {
        texto: lineas.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
        palabras: (episode.shots || []).flatMap((s) => s.narration || [])
            .join(' ').split(/\s+/).filter(Boolean).length,
    };
}

/* -------------------------------------------------- 5. ganchos alternativos -- */

/**
 * Varios primeros planos distintos para el mismo video.
 *
 * En redes, el gancho decide si el video se ve o no. Probar tres y quedarse con
 * el que funciona es la diferencia entre 500 y 50.000 visualizaciones, y no
 * cuesta nada porque solo se reescribe el primer bloque.
 */
async function ganchosAlternativos({ epN, cuantos = 3, providerId, ctx }) {
    const episode = project.getEpisode(epN);
    const serie = require('./ampliar').resumenSerie(epN);
    const primero = (episode.shots || [])[0];
    if (!primero) {
        throw new Error('El episodio no tiene planos.');
    }
    const contexto = (episode.shots || []).slice(0, 4)
        .flatMap((s) => s.narration || []).join(' ').slice(0, 1500);

    if (ctx) { ctx.log(`Escribiendo ${cuantos} ganchos alternativos...`); }

    const salida = await providers.call('text', {
        system: `Escribes GANCHOS: la primera frase de un video, la que decide si se sigue viendo.

Cada gancho tiene que:
- Entrar por lo mas fuerte, raro o contraintuitivo. Nada de presentarse.
- Abrir algo que el resto del video cierra.
- Ser DISTINTO de los demas en el ANGULO, no solo en las palabras.

Angulos posibles: la pregunta incomoda, el dato que no cuadra, la escena
concreta, el error comun, la promesa acotada, la confesion en primera persona.

Devuelves EXCLUSIVAMENTE un JSON:
{"ganchos":[{"angulo":"","texto":""}]}`,
        prompt: `${serie}

Escribe ${cuantos} ganchos para este video.

Gancho actual: ${(primero.narration || []).join(' ')}

De que va el video: ${contexto}`,
        maxTokens: 1500,
    }, providerId);

    try {
        const limpio = String(salida).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
        const a = limpio.indexOf('{');
        const b = limpio.lastIndexOf('}');
        const json = JSON.parse(a >= 0 && b > a ? limpio.slice(a, b + 1) : limpio);
        return { ganchos: (json.ganchos || []).slice(0, cuantos), actual: (primero.narration || []).join(' ') };
    } catch (err) {
        throw new Error('La IA no devolvio un JSON valido.');
    }
}

/* ------------------------------------------------- 6. duplicar proyecto -- */

/**
 * Copia un proyecto entero con otro nombre.
 *
 * Para probar una version distinta (otro tono, otra duracion, otro idioma) sin
 * perder la que ya funciona. Se copia TODO el material: si se compartieran los
 * ficheros, borrar una imagen en la copia la borraria en el original.
 */
function duplicarProyecto({ slug, nombreNuevo }) {
    const origen = path.join(project.PROJECTS_DIR, slug);
    if (!fs.existsSync(path.join(origen, 'project.json'))) {
        throw new Error('No encuentro el proyecto: ' + slug);
    }
    const base = String(nombreNuevo || (slug + '-copia'))
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    let destinoSlug = base;
    let n = 2;
    while (fs.existsSync(path.join(project.PROJECTS_DIR, destinoSlug))) {
        destinoSlug = `${base}-${n++}`;
    }
    const destino = path.join(project.PROJECTS_DIR, destinoSlug);

    fs.cpSync(origen, destino, { recursive: true });

    const file = path.join(destino, 'project.json');
    const datos = JSON.parse(fs.readFileSync(file, 'utf8'));
    datos.name = (nombreNuevo || datos.name + ' (copia)');
    /* Las entregas NO se copian: son de la version original y confundirian.
       El material (imagenes, voz) si, que es lo que cuesta dinero. */
    for (const ep of (datos.episodes || [])) {
        ep.outputFile = null;
        ep.podcastFile = null;
    }
    fs.writeFileSync(file, JSON.stringify(datos, null, 2), 'utf8');

    return { slug: destinoSlug, name: datos.name };
}

module.exports = {
    PRECIOS,
    presupuesto,
    generarMiniatura,
    metadatosPorPlataforma,
    transcripcion,
    ganchosAlternativos,
    duplicarProyecto,
};
