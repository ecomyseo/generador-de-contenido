/**
 * comprobar-ui.js — carga la interfaz y avisa si algo revienta.
 *
 * POR QUE HACE FALTA
 * `node --check` solo dice que el fichero PARSEA. Un `document.getElementById`
 * sobre un id que no existe parsea perfectamente y luego tumba el resto del
 * arranque de la interfaz: la pantalla se queda a medio pintar y en la consola
 * del navegador hay un error que nadie ve, porque la aplicacion no la abre
 * ningun desarrollador con las herramientas puestas.
 *
 * Esto carga la pagina de verdad en Electron, escucha la consola y el evento
 * de errores no capturados, y se planta si aparece alguno.
 *
 *   # consola 1
 *   PORT=4399 NO_OPEN=1 node server/index.js
 *   # consola 2
 *   env -u ELECTRON_RUN_AS_NODE npx electron scripts/comprobar-ui.js
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { app, BrowserWindow } = require('electron');

const PUERTO = Number(process.env.PORT || 4399);
const VISTAS = ['create', 'episodes', 'editor', 'voice', 'jobs', 'output', 'settings', 'help'];

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
    const problemas = [];

    const win = new BrowserWindow({ width: 1400, height: 900, show: false });

    /* Nivel 3 = error. Los avisos de seguridad de Electron sobre la CSP salen
       por aqui tambien y no son cosa nuestra: se filtran por texto. */
    win.webContents.on('console-message', (e, nivel, mensaje, linea, fuente) => {
        if (nivel < 2) { return; }
        if (/Electron Security Warning/i.test(mensaje)) { return; }
        problemas.push(`consola: ${mensaje}  (${fuente}:${linea})`);
    });
    win.webContents.on('render-process-gone', (e, det) => {
        problemas.push('el proceso de la pagina ha muerto: ' + det.reason);
    });

    try {
        await win.loadURL(`http://127.0.0.1:${PUERTO}/`);
    } catch (err) {
        console.error('No he podido cargar la interfaz. Esta el servidor en el puerto ' + PUERTO + '?');
        app.exit(1);
        return;
    }

    /* Se engancha un capturador de errores no capturados ANTES de tocar nada:
       los que salten al cambiar de pestana tienen que contarse tambien. */
    await win.webContents.executeJavaScript(
        'window.__fallos = [];'
        + 'window.addEventListener("error", function (e) { window.__fallos.push(String(e.message)); });'
        + 'window.addEventListener("unhandledrejection", function (e) { window.__fallos.push("promesa: " + String(e.reason)); });'
        + 'true;'
    );

    await dormir(4000);          // que arranque y cargue ajustes

    /* Se recorren TODAS las vistas: la mitad de los fallos de interfaz solo
       aparecen al pintar una pantalla concreta. */
    for (const vista of VISTAS) {
        const hay = await win.webContents.executeJavaScript(
            '(function () {'
            + '  var b = document.querySelector(\'[data-view="' + vista + '"]\');'
            + '  if (b) { b.click(); }'
            + '  return Boolean(b);'
            + '})()'
        );
        if (!hay) {
            problemas.push('no existe la pestana "' + vista + '"');
            continue;
        }
        await dormir(900);
    }

    /* Y las cosas nuevas, que son las que pueden faltar. */
    const faltan = await win.webContents.executeJavaScript(
        '(function () {'
        + '  var ids = ["btnBuscar","btnCoste","btnPrevio","btnBorrador","btnRenderTodos",'
        + '             "btnRender","selEncoder","selDiseno","plantillasBox","renderBox"];'
        + '  var sinFuncion = ["abrirPrevio","abrirBuscar","confirmarMontaje","pintarDisenos","pintarPlantillas"]'
        + '     .filter(function (n) { return typeof window[n] !== "function"; });'
        + '  return { ids: ids.filter(function (i) { return !document.getElementById(i); }),'
        + '           fns: sinFuncion };'
        + '})()'
    );
    for (const id of faltan.ids) { problemas.push('falta el elemento #' + id); }
    for (const fn of faltan.fns) { problemas.push('falta la funcion ' + fn + '()'); }

    const fallos = await win.webContents.executeJavaScript('window.__fallos');
    for (const f of fallos) { problemas.push('error en la pagina: ' + f); }

    console.log('');
    if (problemas.length) {
        console.log('=== LA INTERFAZ TIENE PROBLEMAS ===\n');
        for (const p of problemas) { console.log('  !! ' + p); }
        console.log('');
        win.destroy();
        app.exit(1);
        return;
    }
    console.log('=== INTERFAZ CORRECTA ===\n');
    console.log('  ' + VISTAS.length + ' pestanas se pintan sin errores');
    console.log('  todos los botones y funciones nuevos estan\n');
    win.destroy();
    app.quit();
}).catch((err) => {
    console.error('FALLO: ' + err.message);
    app.exit(1);
});
