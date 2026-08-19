/**
 * index.js — arranque por CONSOLA (modo desarrollo o .exe de consola).
 * La aplicacion de Windows no pasa por aqui: usa electron/main.js, que levanta
 * el mismo servidor dentro de su propio proceso.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { spawn } = require('child_process');

const config = require('./config');
const server = require('./app');
const ff = require('./ffmpeg');

const PORT = Number(process.env.PORT || 4321);
const HOST = process.env.HOST || '127.0.0.1';

function openBrowser(url) {
    if (process.env.NO_OPEN === '1') {
        return;
    }
    try {
        if (process.platform === 'win32') {
            spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        } else if (process.platform === 'darwin') {
            spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
        } else {
            spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
        }
    } catch (err) {
        console.log('  (Abrelo tu mismo en el navegador: ' + url + ')');
    }
}

/**
 * Deja la ventana abierta para poder leer el mensaje. Sin esto, la consola
 * desaparece al instante y parece que el programa "no hace nada".
 */
function holdWindow(code) {
    if (!process.stdin.isTTY) {
        process.exit(code);
        return;
    }
    console.log('  Pulsa Enter para cerrar esta ventana.');
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    process.stdin.once('data', () => process.exit(code));
}

(async () => {
    try {
        const created = server.ensureEnvFile();
        const tools = await ff.checkTools();
        const keys = config.keyStatus();
        const ready = Object.entries(keys).filter(([, v]) => v.present).map(([k]) => k);

        console.log('');
        console.log('  ╔══════════════════════════════════════════════════════════╗');
        console.log('  ║   GENERADOR DE CONTENIDO — video y podcast con IA         ║');
        console.log('  ╚══════════════════════════════════════════════════════════╝');
        console.log('');
        console.log('  ffmpeg   : ' + (tools.ok ? tools.version : 'NO DISPONIBLE — ' + tools.error));
        console.log('  Claves   : ' + (ready.length ? ready.join(', ') : 'ninguna todavia'));
        console.log('  Guion    : ' + (config.getSettings().sourceDir || 'ninguno encontrado (usa la pestana "Crear")'));
        console.log('  Trabajo  : ' + config.ROOT);
        console.log('');

        if (!tools.ok) {
            console.log('  !! No encuentro ffmpeg. Debe estar en la carpeta bin\\ junto al programa.');
            console.log('');
        }
        if (created) {
            console.log('  He creado el fichero .env para tus claves de API.');
            console.log('');
        }

        // Si ya hay un Generador de Contenido abierto, no se arranca otro.
        if (await server.isOurs(PORT, HOST)) {
            const url = `http://${HOST}:${PORT}`;
            console.log('  Generador de Contenido YA ESTABA ABIERTO en ' + url);
            console.log('  Te lo abro. (No hace falta arrancarlo dos veces.)');
            console.log('');
            openBrowser(url);
            return holdWindow(0);
        }

        const info = await server.start({ port: PORT, host: HOST });
        if (info.port !== PORT) {
            console.log(`  (El puerto ${PORT} estaba ocupado; uso el ${info.port}.)`);
            console.log('');
        }
        console.log('  Abre en el navegador:  ' + info.url);
        console.log('  DEJA ESTA VENTANA ABIERTA mientras trabajes. (Ctrl+C para parar)');
        console.log('');
        openBrowser(info.url);

    } catch (err) {
        console.log('');
        console.log('  !! ERROR AL ARRANCAR');
        console.log('  ' + (err && err.message ? err.message : String(err)));
        console.log('');
        holdWindow(1);
    }
})();

process.on('uncaughtException', (err) => {
    console.log('');
    console.log('  !! ERROR INESPERADO: ' + (err && err.message ? err.message : String(err)));
    console.log('');
    holdWindow(1);
});
