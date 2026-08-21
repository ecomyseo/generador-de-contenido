/**
 * app.js — construye el servidor y lo arranca. Es la pieza que comparten el
 * arranque por consola (server/index.js) y la aplicacion de Windows
 * (electron/main.js), que lo levanta dentro de su propio proceso.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');
const express = require('express');

const config = require('./config');
const routes = require('./routes');

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.md': 'text/plain; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
};

/**
 * Sirve ficheros que pueden estar EMPAQUETADOS dentro del ejecutable. No se
 * puede usar express.static: en el .exe de pkg estos ficheros viven en un
 * sistema de ficheros virtual que solo se lee con fs.readFileSync.
 */
function serveBundled(baseDir, indexFile) {
    return (req, res, next) => {
        let rel = decodeURIComponent(req.path).replace(/^\/+/, '');
        if (!rel && indexFile) {
            rel = indexFile;
        }
        if (!rel || rel.includes('..') || path.isAbsolute(rel)) {
            return next();
        }
        const file = path.join(baseDir, rel.split('/').join(path.sep));
        try {
            const body = fs.readFileSync(file);
            res.set('Content-Type', MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
            return res.end(body);
        } catch (err) {
            return next();
        }
    };
}

/**
 * El servidor solo escucha en 127.0.0.1, pero eso no basta: con DNS rebinding,
 * una web abierta en tu navegador puede resolver su dominio a 127.0.0.1 y hablar
 * con esta API. Sin esta comprobacion, esa web podria leer tus proyectos o
 * cambiarte las claves. Se exige que la peticion diga venir de localhost.
 */
function guardiaLocal(puerto) {
    const permitidos = new Set([
        '127.0.0.1:' + puerto, 'localhost:' + puerto, '[::1]:' + puerto,
    ]);
    return (req, res, next) => {
        const host = String(req.headers.host || '').toLowerCase();
        if (!permitidos.has(host)) {
            return res.status(403).json({
                ok: false,
                error: 'Peticion rechazada: solo se atiende a 127.0.0.1 (recibido "' + host + '").',
            });
        }
        const origin = req.headers.origin;
        if (origin && !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(origin)) {
            return res.status(403).json({
                ok: false,
                error: 'Peticion rechazada: viene de otra pagina (' + origin + ').',
            });
        }
        return next();
    };
}

function buildApp(puerto) {
    const app = express();
    app.use(guardiaLocal(puerto));
    app.use(express.json({ limit: '25mb' }));

    // Material generado: ficheros reales en disco. express.static porque el
    // video necesita peticiones por rango para poder navegarlo.
    app.use('/assets', express.static(config.DATA_DIR, { maxAge: '1h' }));
    app.use('/output', express.static(config.OUTPUT_DIR, { acceptRanges: true }));

    app.use('/api', routes);

    app.use('/docs', serveBundled(path.join(config.BUNDLE_ROOT, 'docs')));
    app.use('/', serveBundled(path.join(config.BUNDLE_ROOT, 'public'), 'index.html'));

    app.use((err, req, res, next) => {
        console.error('[http]', err.message);
        res.status(500).json({ ok: false, error: err.message });
    });

    return app;
}

/** Primer puerto libre a partir del deseado. */
function findFreePort(start, host = '127.0.0.1', attempts = 30) {
    return new Promise((resolve, reject) => {
        let port = start;
        const tryPort = () => {
            if (port > start + attempts) {
                return reject(new Error('No hay ningun puerto libre entre ' + start + ' y ' + (start + attempts)));
            }
            const tester = net.createServer();
            tester.once('error', () => { port += 1; tryPort(); });
            tester.once('listening', () => tester.close(() => resolve(port)));
            tester.listen(port, host);
        };
        tryPort();
    });
}

/** ¿Hay ya otra instancia de Generador de Contenido en ese puerto? */
async function isOurs(port, host = '127.0.0.1') {
    try {
        const res = await fetch(`http://${host}:${port}/api/health`, { signal: AbortSignal.timeout(2000) });
        const json = await res.json();
        return Boolean(json && json.ok && json.data && json.data.tools);
    } catch (err) {
        return false;
    }
}

/**
 * Crea el fichero .env la primera vez, a partir de la plantilla empaquetada.
 */
function ensureEnvFile() {
    if (fs.existsSync(config.ENV_FILE)) {
        return false;
    }
    try {
        const template = fs.readFileSync(path.join(config.BUNDLE_ROOT, '.env.example'), 'utf8');
        fs.writeFileSync(config.ENV_FILE, template, 'utf8');
        return true;
    } catch (err) {
        return false;
    }
}

/**
 * Arranca el servidor en el primer puerto libre y devuelve {url, port, server}.
 */
async function start({ port = Number(process.env.PORT || 4321), host = '127.0.0.1' } = {}) {
    ensureEnvFile();
    const free = await findFreePort(port, host);
    const app = buildApp(free);
    return new Promise((resolve, reject) => {
        const server = app.listen(free, host, () => {
            /* Se deja hecha la deteccion de codificadores ANTES de que nadie la
               pida, y sin esperarla. La primera vez cuesta un segundo largo, y
               si se hace cuando el usuario abre Ajustes o le da a montar, se
               nota. Aqui no lo nota nadie.

               Si falla, da igual: se probara cuando haga falta. */
            try {
                require('./codecs').precalentar();
            } catch (err) { /* nunca puede impedir que el servidor arranque */ }

            resolve({ server, port: free, host, url: `http://${host}:${free}` });
        });
        server.on('error', reject);
    });
}

module.exports = { buildApp, start, findFreePort, isOurs, ensureEnvFile, serveBundled };
