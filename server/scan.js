/**
 * scan.js — busca kits de guiones ya existentes en el equipo.
 *
 * Un "kit" es una carpeta que contiene un guion con los marcadores del
 * programa. Se detecta por nombre de fichero y se CONFIRMA leyendo la cabecera,
 * para no listar cualquier .md que pase por ahi.
 *
 * La busqueda esta acotada a proposito: profundidad limitada, carpetas del
 * sistema excluidas, tope de resultados y presupuesto de tiempo. Recorrer un
 * disco entero es lento y no aporta nada.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

/* Carpetas que no se pisan nunca: ni aportan guiones ni acaban de recorrerse. */
const SKIP = new Set([
    'node_modules', '.git', '.svn', 'AppData', 'Windows', 'ProgramData',
    '$Recycle.Bin', 'System Volume Information', 'Program Files',
    'Program Files (x86)', 'Recovery', 'PerfLogs', '.cache', 'venv', '.venv',
    '__pycache__', 'dist', 'build', 'out', 'temp', 'tmp', 'Temp',
]);

/* Ficheros que delatan un kit. */
const CANDIDATE = /^(0?1[_-])?.*guion.*\.md$|^0?1_GUION.*\.md$|^.*_GUION_.*\.md$/i;

/** ¿El fichero tiene de verdad marcadores del programa? */
function looksLikeScript(file) {
    try {
        const fd = fs.openSync(file, 'r');
        const buffer = Buffer.alloc(8192);
        const read = fs.readSync(fd, buffer, 0, 8192, 0);
        fs.closeSync(fd);
        const head = buffer.toString('utf8', 0, read);
        return /^#\s+EPISODIO\s+\d+/im.test(head) || /^\[VOZ\]/im.test(head) || /^\[IMAGEN IA\]/im.test(head);
    } catch (err) {
        return false;
    }
}

/** Cuenta episodios y planos sin cargar el fichero entero en memoria. */
function summarize(file) {
    try {
        const text = fs.readFileSync(file, 'utf8');
        return {
            episodes: (text.match(/^#\s+EPISODIO\s+\d+/gim) || []).length,
            shots: (text.match(/^\[IMAGEN IA\]/gim) || []).length,
            voice: (text.match(/^\[VOZ\]/gim) || []).length,
            title: (text.match(/^#\s+(.+)$/m) || [null, path.basename(file)])[1].trim(),
        };
    } catch (err) {
        return { episodes: 0, shots: 0, voice: 0, title: path.basename(file) };
    }
}

/**
 * Recorre `root` buscando carpetas con guiones.
 */
function scanDir(root, { maxDepth = 4, deadline, results, seen }) {
    if (Date.now() > deadline || results.length >= 60) {
        return;
    }
    const stack = [{ dir: root, depth: 0 }];

    while (stack.length) {
        if (Date.now() > deadline || results.length >= 60) {
            return;
        }
        const { dir, depth } = stack.pop();
        if (seen.has(dir.toLowerCase())) {
            continue;
        }
        seen.add(dir.toLowerCase());

        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch (err) {
            continue; // sin permisos o unidad desconectada: se pasa de largo
        }

        // ¿Hay un guion en ESTA carpeta?
        for (const entry of entries) {
            if (!entry.isFile() || !CANDIDATE.test(entry.name)) {
                continue;
            }
            const file = path.join(dir, entry.name);
            if (!looksLikeScript(file)) {
                continue;
            }
            const info = summarize(file);
            if (!info.episodes) {
                continue;
            }
            results.push({
                dir,
                file: entry.name,
                title: info.title,
                episodes: info.episodes,
                shots: info.shots,
                voice: info.voice,
                hasImagePrompts: entries.some((e) => /PROMPTS_IMAGENES/i.test(e.name)),
                hasVideoPrompts: entries.some((e) => /PROMPTS_VIDEOS/i.test(e.name)),
                hasPodcast: entries.some((e) => /PODCAST/i.test(e.name)),
            });
            break; // una entrada por carpeta
        }

        if (depth >= maxDepth) {
            continue;
        }
        for (const entry of entries) {
            if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP.has(entry.name)) {
                continue;
            }
            stack.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
        }
    }
}

/** Sitios donde mirar por defecto: los del usuario, nunca el disco entero. */
function defaultRoots() {
    const home = os.homedir();
    const roots = [
        path.join(home, 'Documents'),
        path.join(home, 'Documentos'),
        path.join(home, 'Desktop'),
        path.join(home, 'Escritorio'),
        path.join(home, 'Downloads'),
        path.join(home, 'Descargas'),
        path.join(home, 'Videos'),
        path.join(home, 'Videos'),
    ];
    try {
        const config = require('./config');
        roots.unshift(config.ROOT);
        if (config.getSettings().sourceDir) {
            roots.unshift(path.dirname(config.getSettings().sourceDir));
        }
    } catch (err) { /* ajustes no disponibles */ }
    return roots.filter((dir, i, all) => dir && fs.existsSync(dir) && all.indexOf(dir) === i);
}

/**
 * Busca kits. Si se pasa `dir`, se busca solo ahi (con mas profundidad).
 */
function search({ dir, maxDepth, timeoutMs = 12000 } = {}) {
    const results = [];
    const seen = new Set();
    const deadline = Date.now() + timeoutMs;
    const roots = dir ? [dir] : defaultRoots();
    const depth = maxDepth || (dir ? 6 : 4);

    for (const root of roots) {
        scanDir(root, { maxDepth: depth, deadline, results, seen });
    }

    // Los kits mas completos primero.
    results.sort((a, b) => (b.episodes * 10 + b.shots) - (a.episodes * 10 + a.shots));
    return {
        roots,
        results,
        truncated: Date.now() > deadline || results.length >= 60,
        scanned: seen.size,
    };
}

module.exports = { search, defaultRoots, looksLikeScript, summarize };
