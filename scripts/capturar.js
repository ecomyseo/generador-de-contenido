/**
 * capturar.js — capturas de la interfaz, hechas con el propio Electron.
 *
 * POR QUE NO SE USA UN NAVEGADOR EN MODO HEADLESS
 * Ni Chrome ni Edge sirven: la interfaz mantiene abierta una conexion SSE para
 * el progreso de los trabajos, asi que nunca hay "red inactiva" y los dos se
 * quedan esperando hasta el infinito. Electron ya es una dependencia del
 * proyecto y sabe capturarse a si mismo con webContents.capturePage(), que no
 * depende de que la red se calme.
 *
 * OJO si lo lanzas desde una terminal de VS Code: VS Code exporta
 * ELECTRON_RUN_AS_NODE=1, y con esa variable puesta Electron arranca como un
 * Node pelado, `require('electron')` devuelve una ruta en vez de la API, y el
 * script muere diciendo que `app` es undefined. Hay que quitarla:
 *
 *   # 1. en una consola, dejar el servidor levantado:
 *   PORT=4399 NO_OPEN=1 node server/index.js
 *
 *   # 2. en otra:
 *   env -u ELECTRON_RUN_AS_NODE npx electron scripts/capturar.js docs/img/ui
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const SALIDA = process.argv[2] || path.join(__dirname, '..', 'docs', 'img', 'ui');
const PUERTO = Number(process.env.PORT || 4399);
const ANCHO = 1400;
const ALTO = 900;

/**
 * Pantallas que se capturan, en orden.
 *
 * El EDITOR no esta: sin un proyecto cargado la aplicacion se queda en la vista
 * Crear, y una captura que ensena una pantalla distinta de la que dice es peor
 * que no tener captura. Para esa hace falta abrir el programa con una serie
 * dentro y hacerla a mano.
 */
const PANTALLAS = [
    { vista: 'create', nombre: '01-crear', espera: 1500 },
    { vista: 'voice', nombre: '02-mi-voz', espera: 1500 },
    { vista: 'settings', nombre: '03-ajustes', espera: 2500 },
];

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-color-profile', 'srgb');

app.whenReady().then(async () => {
    fs.mkdirSync(SALIDA, { recursive: true });

    const win = new BrowserWindow({
        width: ANCHO,
        height: ALTO,
        show: false,
        backgroundColor: '#0b0e14',
    });

    await win.loadURL(`http://127.0.0.1:${PUERTO}/`);
    await dormir(3000);          // que arranque el JS y se carguen los ajustes

    for (const p of PANTALLAS) {
        /* Cada executeJavaScript se evalua en el MISMO contexto, asi que
           declarar aqui con `const` reventaba en la segunda vuelta con un
           "already declared". Va todo dentro de una funcion anonima. */
        const existe = await win.webContents.executeJavaScript(
            '(function () {'
            + '  var b = document.querySelector(\'[data-view="' + p.vista + '"]\');'
            + '  if (b) { b.click(); }'
            + '  window.scrollTo(0, 0);'
            + '  return Boolean(b);'
            + '})()'
        );
        if (!existe) {
            console.log('  !  no existe la pestana "' + p.vista + '", se salta');
            continue;
        }

        await dormir(p.espera);

        /* El resaltado de la pestana se corrige AQUI, cuando la aplicacion ya
           ha terminado de pintar. Hacerlo justo despues del clic no servia: su
           propio manejador volvia a ponerlo y las capturas salian con dos
           pestanas encendidas a la vez. */
        await win.webContents.executeJavaScript(
            '(function () {'
            + '  document.querySelectorAll(".tabs button").forEach(function (x) { x.classList.remove("active"); });'
            + '  var t = document.querySelector(\'[data-view="' + p.vista + '"]\');'
            + '  if (t) { t.classList.add("active"); }'
            + '})()'
        );
        await dormir(300);

        const img = await win.webContents.capturePage();
        const destino = path.join(SALIDA, p.nombre + '.png');
        fs.writeFileSync(destino, img.toPNG());
        console.log('  ' + p.nombre + '.png  ' + (fs.statSync(destino).size / 1024).toFixed(0) + ' KB');
    }

    win.destroy();
    app.quit();
}).catch((err) => {
    console.error('FALLO:', err.message);
    console.error('Esta el servidor levantado en el puerto ' + PUERTO + '?');
    app.exit(1);
});
