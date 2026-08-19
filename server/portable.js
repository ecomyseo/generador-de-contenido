/**
 * portable.js — llevarse los proyectos de un ordenador a otro.
 *
 * Exporta un proyecto entero a un solo fichero .gcproj (que es un ZIP) e
 * importa lo exportado, terminado o a medias, conservando exactamente por donde
 * ibas: que imagen habias elegido en cada plano, que locuciones estaban hechas,
 * los prompts editados a mano y los planos fijados.
 *
 * NO se exportan las claves de API. Van en el .env de cada equipo y no tienen
 * por que viajar en un fichero que se manda por correo o se deja en un USB.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');

const { DATA_DIR, OUTPUT_DIR, getSettings } = require('./config');
const project = require('./project');
const zip = require('./zip');

const EXT = '.gcproj';
const FORMATO = 2;

/* Modos de exportacion: el peso importa cuando te lo llevas en un portatil. */
const MODOS = {
    completo: {
        id: 'completo',
        name: 'Todo',
        hint: 'Incluye las variantes de imagen descartadas y los videos ya montados. Es la copia exacta, y la mas pesada.',
    },
    trabajo: {
        id: 'trabajo',
        name: 'Solo lo necesario (recomendado)',
        hint: 'El guion, las imagenes ELEGIDAS, los clips, las voces y la musica. Sin variantes descartadas ni videos montados: eso se vuelve a montar en dos clics.',
    },
    guion: {
        id: 'guion',
        name: 'Solo el guion',
        hint: 'Los textos y el estado del proyecto, sin nada de material. Unos pocos kilobytes.',
    },
};

/* ------------------------------------------------------------------ utils -- */

function listarFicheros(dir, base = dir, out = []) {
    if (!fs.existsSync(dir)) {
        return out;
    }
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
            listarFicheros(full, base, out);
        } else {
            out.push({ abs: full, rel: path.relative(base, full).split(path.sep).join('/') });
        }
    }
    return out;
}

function tamano(bytes) {
    if (bytes > 1073741824) return (bytes / 1073741824).toFixed(2) + ' GB';
    if (bytes > 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
    if (bytes > 1024) return (bytes / 1024).toFixed(0) + ' KB';
    return bytes + ' B';
}

function limpiarNombre(t) {
    return String(t || 'proyecto')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_|_$/g, '').slice(0, 70) || 'proyecto';
}

/** Rutas de material que el proyecto usa DE VERDAD. */
function materialEnUso(datos) {
    const usados = new Set();
    for (const ep of datos.episodes || []) {
        for (const s of ep.shots || []) {
            if (s.selectedImage) { usados.add(s.selectedImage); }
            if (s.selectedVideo) { usados.add(s.selectedVideo); }
            if (s.voiceFile) { usados.add(s.voiceFile); }
        }
        if (ep.music && ep.music.file) { usados.add(ep.music.file); }
        if (ep.podcast && ep.podcast.voiceFile) { usados.add(ep.podcast.voiceFile); }
    }
    return usados;
}

/* --------------------------------------------------------------- exportar -- */

function proyectosExportables() {
    return project.listProjects().map((p) => {
        const raiz = p.slug ? path.join(project.PROJECTS_DIR, p.slug) : DATA_DIR;
        const ficheros = listarFicheros(raiz);
        const bytes = ficheros.reduce((a, f) => {
            try { return a + fs.statSync(f.abs).size; } catch (e) { return a; }
        }, 0);
        return Object.assign({}, p, { files: ficheros.length, bytes, size: tamano(bytes) });
    });
}

/**
 * Exporta un proyecto a un solo fichero.
 */
function exportarProyecto({ slug, modo = 'trabajo', destino, ctx }) {
    const raiz = slug ? path.join(project.PROJECTS_DIR, slug) : DATA_DIR;
    const projectFile = path.join(raiz, 'project.json');
    if (!fs.existsSync(projectFile)) {
        throw new Error('Ese proyecto no existe o no tiene datos.');
    }
    const datos = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
    const usados = materialEnUso(datos);

    const entradas = [];
    const avisos = [];

    // 1. Estado del proyecto
    entradas.push({ name: 'project.json', file: projectFile });

    // 2. Guiones (.md). Si el proyecto apunta a una carpeta de fuera, se copia
    //    igualmente: en el otro ordenador esa ruta no va a existir.
    const guionDir = path.join(raiz, 'guion');
    if (fs.existsSync(guionDir)) {
        for (const f of listarFicheros(guionDir)) {
            entradas.push({ name: 'guion/' + f.rel, file: f.abs });
        }
    } else if (datos.sourceDir && fs.existsSync(datos.sourceDir)) {
        /* OJO: aqui NO se recorre en profundidad. La carpeta del guion puede
           contener el propio programa o cualquier otra cosa, y un export tiene
           que llevarse el kit, no el disco entero. Solo el primer nivel. */
        let copiados = 0;
        for (const e of fs.readdirSync(datos.sourceDir, { withFileTypes: true })) {
            if (!e.isFile() || !/\.(md|png|jpe?g)$/i.test(e.name)) {
                continue;
            }
            entradas.push({ name: 'guion/' + e.name, file: path.join(datos.sourceDir, e.name) });
            copiados += 1;
        }
        if (copiados) {
            avisos.push('Los guiones estaban fuera de la carpeta del proyecto; se han copiado dentro del fichero.');
        }
    }

    // 3. Material
    let descartadas = 0;
    if (modo !== 'guion') {
        const assetsDir = path.join(raiz, 'assets');
        for (const f of listarFicheros(assetsDir)) {
            const relProyecto = path.relative(DATA_DIR, f.abs).split(path.sep).join('/');
            const esVariante = /\/images\//.test('/' + f.rel) && !usados.has(relProyecto);
            const esIntermedio = /\/build\//.test('/' + f.rel);
            if (esIntermedio) {
                continue; // ficheros de trabajo de ffmpeg: se regeneran solos
            }
            if (modo === 'trabajo' && esVariante) {
                descartadas += 1;
                continue;
            }
            entradas.push({ name: 'assets/' + f.rel, file: f.abs });
        }
    }

    // 4. Videos ya montados (solo en modo completo)
    if (modo === 'completo') {
        const outDir = slug ? path.join(OUTPUT_DIR, slug) : OUTPUT_DIR;
        for (const f of listarFicheros(outDir)) {
            entradas.push({ name: 'output/' + f.rel, file: f.abs });
        }
    }

    // 5. Grabaciones de voz propias: viajan con el proyecto para poder seguir
    //    locutando igual en el otro equipo.
    const vozDir = path.join(DATA_DIR, 'voz');
    if (modo === 'completo' && fs.existsSync(vozDir)) {
        for (const f of listarFicheros(vozDir)) {
            entradas.push({ name: 'voz/' + f.rel, file: f.abs });
        }
    }

    // 6. Manifiesto
    const totalEpisodios = (datos.episodes || []).length;
    const planos = (datos.episodes || []).reduce((a, e) => a + (e.shots || []).length, 0);
    const conImagen = (datos.episodes || []).reduce((a, e) => a + (e.shots || []).filter((s) => s.selectedImage).length, 0);
    const conVoz = (datos.episodes || []).reduce((a, e) => a + (e.shots || []).filter((s) => s.voiceFile).length, 0);
    const montados = (datos.episodes || []).filter((e) => e.outputFile).length;

    const manifiesto = {
        formato: FORMATO,
        programa: 'Generador de Contenido',
        exportadoEl: new Date().toISOString(),
        modo,
        slug: slug || 'inicial',
        nombre: datos.name || slug,
        resumen: {
            episodios: totalEpisodios,
            planos,
            planosConImagen: conImagen,
            planosLocutados: conVoz,
            episodiosMontados: montados,
        },
        ajustesDeProyecto: (() => {
            const s = getSettings();
            // Se llevan los ajustes que definen COMO se ve y suena, no las
            // claves ni las rutas del ordenador de origen.
            return {
                style: s.style,
                render: s.render,
                languages: s.languages,
                voice: { elevenVoiceId: s.voice.elevenVoiceId, stability: s.voice.stability,
                    similarity: s.voice.similarity, style: s.voice.style, speed: s.voice.speed },
                providers: s.providers,
                models: s.models,
                freepik: s.freepik,
            };
        })(),
        avisos,
    };
    entradas.push({ name: 'manifiesto.json', data: Buffer.from(JSON.stringify(manifiesto, null, 2), 'utf8') });
    entradas.push({
        name: 'LEEME.txt',
        data: Buffer.from(
            'PROYECTO DE GENERADOR DE CONTENIDO\r\n'
            + '==================================\r\n\r\n'
            + 'Proyecto : ' + (datos.name || slug) + '\r\n'
            + 'Exportado: ' + new Date().toLocaleString('es-ES') + '\r\n'
            + 'Modo     : ' + MODOS[modo].name + '\r\n\r\n'
            + 'Para abrirlo en otro ordenador: abre Generador de Contenido, pestana\r\n'
            + 'Crear > Importar proyecto, y elige este fichero.\r\n\r\n'
            + 'NO contiene tus claves de API: esas se quedan en cada ordenador.\r\n',
            'utf8'),
    });

    const nombreFichero = limpiarNombre(datos.name || slug) + '_' + new Date().toISOString().slice(0, 10) + EXT;
    const salida = destino && destino.toLowerCase().endsWith(EXT)
        ? destino
        : path.join(destino || OUTPUT_DIR, nombreFichero);
    fs.mkdirSync(path.dirname(salida), { recursive: true });

    if (ctx) {
        ctx.log(`Empaquetando ${entradas.length} ficheros...`);
    }
    const r = zip.createZip(entradas, salida, {
        onProgress: (hechos, total, bytes) => {
            if (ctx) {
                ctx.progress((hechos / total) * 100, `Empaquetando ${hechos}/${total} (${tamano(bytes)})`);
            }
        },
    });

    return {
        file: salida,
        entries: r.entries,
        bytes: r.size,
        size: tamano(r.size),
        modo,
        descartadas,
        resumen: manifiesto.resumen,
    };
}

/* --------------------------------------------------------------- importar -- */

function leerManifiesto(zipFile) {
    const { readZip } = require('./extract');
    const entradas = readZip(fs.readFileSync(zipFile));
    const leer = entradas.get('manifiesto.json');
    if (!leer) {
        throw new Error('Ese fichero no es un proyecto de Generador de Contenido (le falta el manifiesto).');
    }
    return JSON.parse(leer().toString('utf8'));
}

/**
 * Importa un proyecto exportado. Nunca pisa uno existente: si el identificador
 * ya esta ocupado, entra con un sufijo.
 */
function importarProyecto({ zipFile, activar = true, aplicarAjustes = false, ctx }) {
    if (!fs.existsSync(zipFile)) {
        throw new Error('No encuentro el fichero: ' + zipFile);
    }
    const manifiesto = leerManifiesto(zipFile);
    if (Number(manifiesto.formato) > FORMATO) {
        throw new Error('Ese proyecto se exporto con una version MAS NUEVA del programa. Actualiza Generador de Contenido para poder abrirlo.');
    }

    /* El slug viene DENTRO del fichero importado, que puede haber llegado por
       correo o en un USB. Si se usa tal cual en path.join, un slug como
       "../../.." escribe donde quiera. Se limpia a un nombre simple. */
    const base = limpiarNombre(manifiesto.slug === 'inicial' ? 'importado' : manifiesto.slug)
        .replace(/[^A-Za-z0-9_-]/g, '-').replace(/^-+|-+$/g, '') || 'importado';

    let slug = base;
    let destino = path.join(project.PROJECTS_DIR, slug);
    let n = 2;
    while (fs.existsSync(destino)) {
        slug = base + '-' + n;
        destino = path.join(project.PROJECTS_DIR, slug);
        n += 1;
    }
    // Comprobacion final: pase lo que pase, dentro de la carpeta de proyectos.
    const raizProyectos = path.resolve(project.PROJECTS_DIR);
    if (!path.resolve(destino).startsWith(raizProyectos + path.sep)) {
        throw new Error('El proyecto importado trae un identificador no valido.');
    }

    if (ctx) {
        ctx.log('Extrayendo "' + manifiesto.nombre + '"...');
    }
    const temporal = destino + '.tmp';
    fs.rmSync(temporal, { recursive: true, force: true });
    zip.extractZip(zipFile, temporal, {
        onProgress: (h, t) => { if (ctx) { ctx.progress((h / t) * 100, `Extrayendo ${h}/${t}`); } },
    });

    // La carpeta "voz" y "output" no van dentro del proyecto: van aparte.
    const vozTmp = path.join(temporal, 'voz');
    if (fs.existsSync(vozTmp)) {
        const vozDestino = path.join(DATA_DIR, 'voz');
        fs.mkdirSync(vozDestino, { recursive: true });
        for (const f of listarFicheros(vozTmp)) {
            const salida = path.join(vozDestino, f.rel.split('/').join(path.sep));
            if (!fs.existsSync(salida)) {          // no se pisan tus grabaciones
                fs.mkdirSync(path.dirname(salida), { recursive: true });
                fs.copyFileSync(f.abs, salida);
            }
        }
        fs.rmSync(vozTmp, { recursive: true, force: true });
    }
    const outTmp = path.join(temporal, 'output');
    if (fs.existsSync(outTmp)) {
        const outDestino = path.join(OUTPUT_DIR, slug);
        fs.mkdirSync(outDestino, { recursive: true });
        for (const f of listarFicheros(outTmp)) {
            const salida = path.join(outDestino, f.rel.split('/').join(path.sep));
            fs.mkdirSync(path.dirname(salida), { recursive: true });
            fs.copyFileSync(f.abs, salida);
        }
        fs.rmSync(outTmp, { recursive: true, force: true });
    }

    fs.renameSync(temporal, destino);

    /* Las rutas del material se guardan relativas a data/, asi que al cambiar de
       identificador de proyecto hay que reescribirlas o el programa no
       encontraria ni una imagen. */
    const projectFile = path.join(destino, 'project.json');
    const datos = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
    const nuevaBase = 'projects/' + slug + '/assets/';

    const rehacer = (ruta) => {
        if (!ruta) {
            return ruta;
        }
        const m = String(ruta).replace(/\\/g, '/').match(/assets\/(.*)$/);
        return m ? nuevaBase + m[1] : ruta;
    };
    for (const ep of datos.episodes || []) {
        for (const s of ep.shots || []) {
            s.selectedImage = rehacer(s.selectedImage);
            s.selectedVideo = rehacer(s.selectedVideo);
            s.voiceFile = rehacer(s.voiceFile);
            (s.images || []).forEach((x) => { x.file = rehacer(x.file); });
            (s.videos || []).forEach((x) => { x.file = rehacer(x.file); });
        }
        if (ep.music) { ep.music.file = rehacer(ep.music.file); }
        if (ep.podcast) { ep.podcast.voiceFile = rehacer(ep.podcast.voiceFile); }
        // Los MP4 se montaron en el otro ordenador: aqui esa ruta no existe.
        ep.outputFile = null;
        ep.outputs = [];
    }
    // Los guiones ahora estan DENTRO del proyecto.
    const guionDir = path.join(destino, 'guion');
    datos.sourceDir = fs.existsSync(guionDir) ? guionDir : datos.sourceDir;
    datos.importadoEl = new Date().toISOString();
    fs.writeFileSync(projectFile, JSON.stringify(datos, null, 2), 'utf8');

    /* Se descartan las referencias a material que no ha viajado (por ejemplo,
       al exportar "solo el guion"): mejor un plano vacio que uno roto. */
    let perdidos = 0;
    for (const ep of datos.episodes || []) {
        for (const s of ep.shots || []) {
            const existe = (r) => r && fs.existsSync(path.join(DATA_DIR, r.split('/').join(path.sep)));
            if (s.selectedImage && !existe(s.selectedImage)) { s.selectedImage = null; perdidos += 1; }
            if (s.selectedVideo && !existe(s.selectedVideo)) { s.selectedVideo = null; }
            if (s.voiceFile && !existe(s.voiceFile)) { s.voiceFile = null; s.voiceDuration = 0; }
            s.images = (s.images || []).filter((x) => existe(x.file));
            s.videos = (s.videos || []).filter((x) => existe(x.file));
        }
        if (ep.music && ep.music.file && !fs.existsSync(path.join(DATA_DIR, ep.music.file.split('/').join(path.sep)))) {
            ep.music.file = null;
        }
    }
    fs.writeFileSync(projectFile, JSON.stringify(datos, null, 2), 'utf8');

    if (aplicarAjustes && manifiesto.ajustesDeProyecto) {
        const { saveSettings } = require('./config');
        // Nunca se tocan las claves: no viajan en el fichero.
        saveSettings(manifiesto.ajustesDeProyecto);
    }
    if (activar) {
        project.setCurrent(slug);
    }

    return {
        slug,
        nombre: manifiesto.nombre,
        resumen: manifiesto.resumen,
        modo: manifiesto.modo,
        exportadoEl: manifiesto.exportadoEl,
        perdidos,
        avisos: manifiesto.avisos || [],
    };
}

module.exports = { MODOS, EXT, proyectosExportables, exportarProyecto, importarProyecto, leerManifiesto, tamano };
