/**
 * project.js — estado del proyecto en disco (data/project.json) y gestion de
 * los ficheros generados (imagenes, videos, voz, musica).
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { DATA_DIR, OUTPUT_DIR, getSettings } = require('./config');
const parser = require('./parser');

/* Varios proyectos conviven bajo data/projects/<slug>/. El proyecto activo se
   apunta en data/current.txt. El proyecto "legacy" (data/project.json de las
   primeras versiones) se sigue leyendo si existe. */
const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
const CURRENT_FILE = path.join(DATA_DIR, 'current.txt');
const LEGACY_FILE = path.join(DATA_DIR, 'project.json');

let currentSlug = null;
let cache = null;
let saveTimer = null;

function listProjects() {
    fs.mkdirSync(PROJECTS_DIR, { recursive: true });
    const out = [];
    for (const name of fs.readdirSync(PROJECTS_DIR)) {
        const file = path.join(PROJECTS_DIR, name, 'project.json');
        if (!fs.existsSync(file)) {
            continue;
        }
        try {
            const data = JSON.parse(fs.readFileSync(file, 'utf8'));
            out.push({
                slug: name,
                name: data.name,
                episodes: (data.episodes || []).length,
                importedAt: data.importedAt,
                sourceDir: data.sourceDir,
                active: name === getCurrentSlug(),
            });
        } catch (err) { /* proyecto corrupto: se ignora en el listado */ }
    }
    if (fs.existsSync(LEGACY_FILE)) {
        try {
            const data = JSON.parse(fs.readFileSync(LEGACY_FILE, 'utf8'));
            out.unshift({ slug: '', name: data.name + ' (inicial)', episodes: (data.episodes || []).length, importedAt: data.importedAt, sourceDir: data.sourceDir, active: !getCurrentSlug() });
        } catch (err) { /* nada */ }
    }
    return out.sort((a, b) => String(b.importedAt).localeCompare(String(a.importedAt)));
}

function getCurrentSlug() {
    if (currentSlug !== null) {
        return currentSlug;
    }
    currentSlug = fs.existsSync(CURRENT_FILE) ? fs.readFileSync(CURRENT_FILE, 'utf8').trim() : '';
    return currentSlug;
}

function setCurrent(slug) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    currentSlug = String(slug || '').trim();
    fs.writeFileSync(CURRENT_FILE, currentSlug, 'utf8');
    cache = null; // forzar recarga del proyecto activo
    return currentSlug;
}

/** Carpeta raiz del proyecto activo (o DATA_DIR para el proyecto inicial). */
function projectRoot() {
    const slug = getCurrentSlug();
    return slug ? path.join(PROJECTS_DIR, slug) : DATA_DIR;
}

function projectFile() {
    return path.join(projectRoot(), 'project.json');
}

const ASSETS_DIR = path.join(DATA_DIR, 'assets'); // compatibilidad

/* ------------------------------------------------------------------ disco -- */

function exists() {
    return fs.existsSync(projectFile());
}

function load() {
    if (cache) {
        return cache;
    }
    if (!exists()) {
        return null;
    }
    cache = JSON.parse(fs.readFileSync(projectFile(), 'utf8'));
    return cache;
}

function save(immediate = false) {
    if (!cache) {
        return;
    }
    fs.mkdirSync(projectRoot(), { recursive: true });

    /* El destino y el contenido se CONGELAN aqui, no dentro del temporizador.
       Si no, un cambio de proyecto entre la llamada y el volcado escribiria en
       el project.json equivocado, y si el cache se vacia por el camino se
       escribiria el literal "null" encima del proyecto. */
    const destino = projectFile();
    const datos = JSON.stringify(cache, null, 2);
    const write = () => {
        try {
            fs.writeFileSync(destino, datos, 'utf8');
        } catch (err) {
            console.error('[project] no he podido guardar ' + destino + ': ' + err.message);
        }
    };

    clearTimeout(saveTimer);
    saveTimer = null;
    if (immediate) {
        write();
        return;
    }
    saveTimer = setTimeout(write, 400);
}

/**
 * Importa el kit. Si ya hay proyecto, conserva los assets ya generados de los
 * planos cuya clave (ep.plano) no ha cambiado.
 */
function importFromSource(sourceDir) {
    const dir = sourceDir || getSettings().sourceDir;
    const fresh = parser.importProject(dir);
    const previous = load();

    if (previous) {
        const oldShots = new Map();
        for (const ep of previous.episodes) {
            for (const shot of ep.shots) {
                oldShots.set(shot.id, shot);
            }
        }
        for (const ep of fresh.episodes) {
            const oldEp = previous.episodes.find((e) => e.n === ep.n);
            if (oldEp) {
                ep.music = oldEp.music || ep.music;
                ep.youtube = oldEp.youtube || ep.youtube;
                ep.outputFile = oldEp.outputFile || null;
                if (ep.podcast && oldEp.podcast) {
                    ep.podcast.voiceFile = oldEp.podcast.voiceFile || null;
                    ep.podcast.outputFile = oldEp.podcast.outputFile || null;
                }
            }
            for (const shot of ep.shots) {
                const old = oldShots.get(shot.id);
                if (!old) {
                    continue;
                }
                shot.images = old.images || [];
                shot.selectedImage = old.selectedImage || null;
                shot.videos = old.videos || [];
                shot.selectedVideo = old.selectedVideo || null;
                shot.voiceFile = old.voiceFile || null;
                shot.voiceDuration = old.voiceDuration || 0;
                shot.notes = old.notes || '';
                shot.locked = Boolean(old.locked);
                if (old.locked) {
                    // Un plano bloqueado conserva sus prompts editados a mano.
                    shot.imagePrompt = old.imagePrompt;
                    shot.videoPrompt = old.videoPrompt;
                    shot.camera = old.camera;
                }
            }
        }

        // Lo que es del PROYECTO sobrevive a reimportar el guion.
        fresh.salida = previous.salida || null;
        fresh.watermark = previous.watermark || null;
        fresh.idiomas = previous.idiomas || null;
        fresh.personajes = previous.personajes || null;
    }

    cache = fresh;
    save(true);
    return cache;
}

/**
 * Como se entrega ESTE proyecto: orientacion, relacion de aspecto de las
 * imagenes, ritmo y subtitulos.
 *
 * Vive en el proyecto, NO en los ajustes globales. Antes se guardaba en
 * `settings.json` al crear el proyecto, y como los ajustes son unicos para todo
 * el programa, crear un TikTok reconfiguraba en silencio el documental que
 * tenias a medias: mandaba el ultimo proyecto creado, no el que estabas
 * montando. De ahi salieron tres episodios de un documental en 1080x1080.
 */
function getSalida() {
    const d = load();
    return (d && d.salida) || null;
}

/**
 * Marca de agua / logotipo del PROYECTO. Un episodio puede tener la suya propia
 * en `episode.watermark`, y esa gana sobre esta.
 */
function getWatermark() {
    const d = load();
    return (d && d.watermark) || null;
}

function setWatermark(marca) {
    const d = load();
    if (!d) {
        return null;
    }
    d.watermark = marca || null;
    save(true);
    return d.watermark;
}

function setSalida(salida) {
    const d = load();
    if (!d) {
        return null;
    }
    d.salida = salida || null;
    save(true);
    return d.salida;
}

function reset() {
    cache = null;
    if (exists()) {
        fs.unlinkSync(projectFile());
    }
}

/** Borra un proyecto entero (JSON y material). No toca los guiones de origen. */
function deleteProject(slug) {
    const clean = String(slug || '').trim();
    if (!clean) {
        throw new Error('No se puede borrar el proyecto inicial desde aqui.');
    }
    /* Esto es un rmSync RECURSIVO: un slug como ".." borraria la carpeta de
       datos entera. Se exige un nombre simple y ademas se comprueba que la
       carpeta resultante cuelga de projects/. */
    if (!/^[A-Za-z0-9_-]+$/.test(clean)) {
        throw new Error('Identificador de proyecto no valido: ' + clean);
    }
    const raiz = path.resolve(PROJECTS_DIR);
    const dir = path.resolve(raiz, clean);
    if (!dir.startsWith(raiz + path.sep)) {
        throw new Error('Identificador de proyecto no valido: ' + clean);
    }
    if (!fs.existsSync(dir)) {
        throw new Error('Ese proyecto no existe.');
    }
    fs.rmSync(dir, { recursive: true, force: true });
    if (getCurrentSlug() === clean) {
        setCurrent('');
    }
    return true;
}

/* ------------------------------------------------------------- busquedas -- */

function getEpisode(n) {
    const project = load();
    if (!project) {
        throw new Error('No hay proyecto importado todavia. Pulsa "Importar guion".');
    }
    const ep = project.episodes.find((e) => Number(e.n) === Number(n));
    if (!ep) {
        throw new Error('No existe el episodio ' + n);
    }
    return ep;
}

function getShot(epN, shotId) {
    const ep = getEpisode(epN);
    const shot = ep.shots.find((s) => s.id === shotId);
    if (!shot) {
        throw new Error('No existe el plano ' + shotId);
    }
    return { episode: ep, shot };
}

/* ---------------------------------------------------------------- assets -- */

function episodeDir(epN) {
    const dir = path.join(projectRoot(), 'assets', 'ep' + String(epN).padStart(2, '0'));
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

/* Las unicas subcarpetas de material que existen. `kind` llega desde la
   peticion HTTP, asi que NO se concatena a la ruta sin comprobarlo: con un
   "../.." se escribiria fuera de la carpeta del proyecto. */
const TIPOS_ASSET = new Set(['images', 'videos', 'voice', 'music', 'podcast', 'build', 'logos', 'docs']);

function assetDir(epN, kind) {
    if (!TIPOS_ASSET.has(kind)) {
        throw new Error('Tipo de material no valido: ' + kind);
    }
    const dir = path.join(episodeDir(epN), kind);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

function buildDir(epN) {
    const dir = path.join(episodeDir(epN), 'build');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

function outputDir() {
    // Cada proyecto entrega en su propia subcarpeta, para no mezclar series.
    const slug = getCurrentSlug();
    const dir = slug ? path.join(OUTPUT_DIR, slug) : OUTPUT_DIR;
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

/**
 * Ruta absoluta a partir de la relativa que se guarda en el proyecto.
 *
 * Por aqui pasan TODAS las rutas de material, incluidas las de un project.json
 * importado de otro ordenador. Nunca puede salir de data/: si lo hiciera, un
 * .gcproj manipulado conseguiria que el programa leyera —o borrara, al quitar
 * una variante— ficheros de cualquier parte del disco.
 */
function abs(relative) {
    if (!relative) {
        return null;
    }
    const base = path.resolve(DATA_DIR);
    const candidata = path.resolve(base, String(relative));
    if (candidata !== base && !candidata.startsWith(base + path.sep)) {
        throw new Error('Ruta de material fuera de la carpeta de datos: ' + relative);
    }
    return candidata;
}

/** Ruta relativa a data/ para guardar en el JSON y servir por HTTP. */
function rel(absolute) {
    return path.relative(DATA_DIR, absolute).split(path.sep).join('/');
}

function saveAsset(epN, kind, filename, buffer) {
    const dir = assetDir(epN, kind);
    // El nombre tampoco puede traer separadores ni "..".
    const limpio = String(filename).replace(/[\\/]/g, '_').replace(/\.{2,}/g, '.');
    const file = path.join(dir, limpio);
    if (!file.startsWith(dir + path.sep)) {
        throw new Error('Nombre de fichero no valido: ' + filename);
    }
    fs.writeFileSync(file, buffer);
    return rel(file);
}

function stamp() {
    const d = new Date();
    return [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, '0'),
        String(d.getDate()).padStart(2, '0'),
        String(d.getHours()).padStart(2, '0'),
        String(d.getMinutes()).padStart(2, '0'),
        String(d.getSeconds()).padStart(2, '0'),
    ].join('') + String(Math.floor(Math.random() * 900) + 100);
}

/* -------------------------------------------------------------- resumen -- */

function summary() {
    const project = load();
    if (!project) {
        return null;
    }
    return {
        name: project.name,
        sourceDir: project.sourceDir,
        importedAt: project.importedAt,
        // La salida propia de la serie, para poder ENSENARLA. Que no se viera
        // en ninguna parte es lo que hizo que tres episodios de un documental
        // salieran en 1080x1080 sin que nadie se diera cuenta hasta el final.
        salida: project.salida || null,
        watermark: project.watermark || null,
        idiomas: project.idiomas || null,
        personajes: project.personajes || null,
        episodes: project.episodes.map((ep) => {
            const shots = ep.shots.length;
            const withImage = ep.shots.filter((s) => s.selectedImage).length;
            const withVideo = ep.shots.filter((s) => s.selectedVideo).length;
            const withVoice = ep.shots.filter((s) => s.voiceFile).length;
            const voiceSeconds = ep.shots.reduce((a, s) => a + (s.voiceDuration || 0), 0);
            return {
                n: ep.n,
                title: ep.title,
                subtitle: ep.subtitle,
                seoTitle: ep.seoTitle,
                shots,
                withImage,
                withVideo,
                withVoice,
                wordCount: ep.wordCount,
                voiceSeconds: Math.round(voiceSeconds),
                hasMusic: Boolean(ep.music && ep.music.file),
                outputFile: ep.outputFile,
                podcastFile: ep.podcast ? ep.podcast.outputFile : null,
                progress: shots ? Math.round(((withImage + withVoice) / (shots * 2)) * 100) : 0,
            };
        }),
    };
}

module.exports = {
    PROJECTS_DIR,
    ASSETS_DIR,
    listProjects,
    getCurrentSlug,
    setCurrent,
    projectRoot,
    projectFile,
    deleteProject,
    exists,
    load,
    save,
    importFromSource,
    getSalida,
    setSalida,
    getWatermark,
    setWatermark,
    reset,
    getEpisode,
    getShot,
    episodeDir,
    assetDir,
    buildDir,
    outputDir,
    abs,
    rel,
    saveAsset,
    stamp,
    summary,
};
