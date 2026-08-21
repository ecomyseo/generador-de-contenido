/**
 * main.js — Generador de Contenido como aplicacion de Windows.
 *
 * Ventana propia, menu nativo, dialogos nativos de fichero y carpeta.
 * Sin consola negra, sin navegador, sin escribir ninguna direccion.
 * El motor (Express + ffmpeg) corre DENTRO de este mismo proceso, en un puerto
 * local que el usuario no ve nunca.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require('electron');

/**
 * Comprueba de VERDAD si se puede escribir en una carpeta: crea un fichero y lo
 * borra.
 *
 * OJO: `fs.accessSync(dir, W_OK)` NO sirve en Windows. Solo mira el atributo de
 * solo lectura, no los permisos ACL, asi que dice que "Archivos de programa" es
 * escribible y luego el mkdir real falla con EPERM.
 */
function canWrite(dir) {
    const probe = path.join(dir, '.gc-permiso-' + process.pid);
    try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(probe, 'x');
        fs.unlinkSync(probe);
        return true;
    } catch (err) {
        return false;
    }
}

/**
 * Elige donde viven .env, data/ y output/.
 * Orden: carpeta del portable -> carpeta del ejecutable -> Documentos.
 */
function resolveWorkDir() {
    const documents = path.join(app.getPath('documents'), 'Generador de Contenido');
    const candidates = [];

    /* La version PORTABLE si guarda junto a si misma: es lo que se espera de un
       portable, y ahi no hay desinstalador que borre nada. */
    if (process.env.PORTABLE_EXECUTABLE_DIR) {
        candidates.push(process.env.PORTABLE_EXECUTABLE_DIR);
    }

    /* La version INSTALADA nunca guarda dentro de su carpeta de instalacion.
       Aunque sea escribible (una instalacion por usuario lo es), el
       DESINSTALADOR borra esa carpeta entera: se llevaria por delante el .env,
       los proyectos y los videos. Va siempre a Documentos. */

    // Si ya se trabajo antes en Documentos, se sigue ahi.
    if (fs.existsSync(path.join(documents, 'data'))) {
        candidates.unshift(documents);
    }
    candidates.push(documents);

    for (const dir of candidates) {
        if (canWrite(dir)) {
            return dir;
        }
    }

    fs.mkdirSync(documents, { recursive: true });
    return documents;
}

if (app.isPackaged) {
    const workDir = resolveWorkDir();
    process.env.GENERADOR_ROOT = workDir;
    /* ffmpeg viaja como recurso, fuera del asar.
       La extension SOLO la lleva Windows. Estaba escrita a pelo, asi que en Mac
       y en Linux estas dos variables apuntaban a un fichero inexistente: el
       programa se caia a buscar ffmpeg en el PATH del sistema y, si el usuario
       no lo tenia instalado aparte, no montaba nada. Y el mensaje de error no
       decia eso, decia que no encontraba el comando. */
    const exe = process.platform === 'win32' ? '.exe' : '';
    const resBin = path.join(process.resourcesPath, 'bin');
    process.env.FFMPEG_PATH = path.join(resBin, 'ffmpeg' + exe);
    process.env.FFPROBE_PATH = path.join(resBin, 'ffprobe' + exe);
}

/* CARGA DE LOS MODULOS DEL SERVIDOR.
   Va dentro de un try porque estos require estaban SUELTOS, fuera de cualquier
   proteccion, y si alguno fallaba la aplicacion se cerraba al instante sin
   decir absolutamente nada: doble clic y no pasa nada.

   Paso de verdad: una instalacion con el package.json del asar corrupto —le
   faltaban los ocho primeros bytes— hacia que Node no pudiera leer el paquete
   y TODOS los require murieran. Sin ventana, sin mensaje, sin registro. La
   unica forma de averiguarlo fue abrir el asar a mano.

   Ahora se enseña que ha pasado y se deja una copia en un fichero, que es lo
   unico que se le puede pedir a alguien que nos lo cuente. */
let server;
let config;
try {
    server = require('../server/app');
    config = require('../server/config');
} catch (err) {
    const detalle = [
        'No se han podido cargar los modulos del programa.',
        '',
        'Error: ' + (err && err.message ? err.message : String(err)),
        '',
        'Esto suele significar que la instalacion esta danada o incompleta.',
        'Lo mas rapido es volver a descargarla:',
        'https://github.com/ecomyseo/generador-de-contenido/releases',
        '',
        (err && err.stack) ? err.stack : '',
    ].join('\n');

    /* Una copia en disco, junto al ejecutable o en el temporal: el dialogo se
       cierra y se olvida, el fichero se puede adjuntar a un issue. */
    let dondeQuedo = '';
    try {
        const os = require('os');
        dondeQuedo = path.join(os.tmpdir(), 'generador-de-contenido-arranque.log');
        fs.writeFileSync(dondeQuedo, new Date().toISOString() + '\n' + detalle, 'utf8');
    } catch (e) { /* si ni eso se puede, queda el dialogo */ }

    /* showErrorBox funciona ANTES de whenReady, que es justo lo que hace falta
       aqui: el fallo ocurre al cargar, antes de que exista ninguna ventana. */
    try {
        dialog.showErrorBox(
            'Generador de Contenido no puede arrancar',
            detalle + (dondeQuedo ? '\n\nCopia de este mensaje en:\n' + dondeQuedo : '')
        );
    } catch (e) {
        console.error(detalle);
    }
    app.exit(1);
}

let win = null;
let serverInfo = null;

/* --------------------------------------------------------------- ventana -- */

function createWindow() {
    win = new BrowserWindow({
        width: 1440,
        height: 940,
        minWidth: 1024,
        minHeight: 680,
        show: false,
        backgroundColor: '#0b0e14',
        title: 'Generador de Contenido',
        icon: path.join(__dirname, 'icon.ico'),
        autoHideMenuBar: false,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            spellcheck: false,
        },
    });

    win.once('ready-to-show', () => {
        win.show();
        win.maximize();
    });

    // Los enlaces externos se abren en el navegador del sistema, no dentro
    // de la aplicacion.
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:/i.test(url)) {
            shell.openExternal(url);
        }
        return { action: 'deny' };
    });

    /* La ventana NO puede navegar fuera del propio programa. Sin esto, un enlace
       (o un texto que venga de la IA convertido en enlace) podria cargar una
       pagina externa DENTRO de la app, con el preload puesto. */
    win.webContents.on('will-navigate', (evento, url) => {
        const permitido = serverInfo && url.startsWith(serverInfo.url);
        if (!permitido) {
            evento.preventDefault();
            if (/^https?:/i.test(url)) {
                shell.openExternal(url);
            }
        }
    });

    // Ni permisos del navegador (camara, ubicacion...) salvo el microfono, que
    // hace falta para grabar tu voz.
    win.webContents.session.setPermissionRequestHandler((wc, permiso, permitir) => {
        permitir(permiso === 'media' || permiso === 'audioCapture');
    });

    win.on('closed', () => { win = null; });
    return win;
}

/* ------------------------------------------------------------------ menu -- */

function buildMenu() {
    const template = [
        {
            label: '&Archivo',
            submenu: [
                {
                    label: 'Carpeta de entregas',
                    accelerator: 'CmdOrCtrl+E',
                    click: () => shell.openPath(config.OUTPUT_DIR),
                },
                {
                    label: 'Carpeta de material',
                    click: () => shell.openPath(config.DATA_DIR),
                },
                {
                    label: 'Carpeta de trabajo',
                    click: () => shell.openPath(config.ROOT),
                },
                { type: 'separator' },
                { label: 'Salir', accelerator: 'Alt+F4', role: 'quit' },
            ],
        },
        {
            label: '&Edicion',
            submenu: [
                { label: 'Deshacer', role: 'undo' },
                { label: 'Rehacer', role: 'redo' },
                { type: 'separator' },
                { label: 'Cortar', role: 'cut' },
                { label: 'Copiar', role: 'copy' },
                { label: 'Pegar', role: 'paste' },
                { label: 'Seleccionar todo', role: 'selectAll' },
            ],
        },
        {
            label: '&Ver',
            submenu: [
                { label: 'Recargar', accelerator: 'F5', click: () => win && win.reload() },
                { type: 'separator' },
                { label: 'Acercar', role: 'zoomIn' },
                { label: 'Alejar', role: 'zoomOut' },
                { label: 'Tamano normal', role: 'resetZoom' },
                { type: 'separator' },
                { label: 'Pantalla completa', accelerator: 'F11', role: 'togglefullscreen' },
                { label: 'Herramientas de desarrollo', accelerator: 'F12', role: 'toggleDevTools' },
            ],
        },
        {
            label: 'A&yuda',
            submenu: [
                {
                    label: 'Manual de usuario',
                    accelerator: 'F1',
                    click: () => openDoc('01_MANUAL_USUARIO.md'),
                },
                { label: 'Guia de IAs y altas', click: () => openDoc('03_GUIA_IAS_Y_ALTAS.md') },
                { label: 'Documentacion tecnica', click: () => openDoc('02_DOC_TECNICA.md') },
                { type: 'separator' },
                {
                    label: 'Diagnostico',
                    click: async () => {
                        const ff = require('../server/ffmpeg');
                        const tools = await ff.checkTools();
                        const keys = config.keyStatus();
                        const ready = Object.entries(keys).filter(([, v]) => v.present).map(([k]) => k);
                        dialog.showMessageBox(win, {
                            type: 'info',
                            title: 'Diagnostico',
                            message: 'Generador de Contenido ' + app.getVersion(),
                            detail:
                                'Motor de video: ' + (tools.ok ? 'correcto' : 'NO DISPONIBLE') + '\n' +
                                'Claves de API: ' + (ready.length ? ready.join(', ') : 'ninguna configurada') + '\n\n' +
                                'Carpeta de trabajo:\n' + config.ROOT + '\n\n' +
                                'Entregas:\n' + config.OUTPUT_DIR,
                            buttons: ['Cerrar'],
                        });
                    },
                },
                {
                    label: 'Acerca de',
                    click: () => dialog.showMessageBox(win, {
                        type: 'info',
                        title: 'Acerca de Generador de Contenido',
                        message: 'Generador de Contenido ' + app.getVersion(),
                        detail: 'Del libro (o de una idea) al video terminado.\n\nEcom Experts — AFL-3.0',
                        buttons: ['Cerrar'],
                    }),
                },
            ],
        },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function openDoc(name) {
    const file = path.join(config.BUNDLE_ROOT, 'docs', name);
    if (fs.existsSync(file)) {
        shell.openPath(file);
    } else if (serverInfo) {
        shell.openExternal(serverInfo.url + '/docs/' + name);
    }
}

/* ------------------------------------------------ dialogos nativos (IPC) -- */

/**
 * Reinicia la aplicacion entera.
 *
 * En la version de escritorio el servidor corre DENTRO de este proceso, asi que
 * un `process.exit()` cerraria el programa y no lo volveria a abrir. Hay que
 * pedirle a Electron que se relance.
 */
ipcMain.handle('reiniciar-app', async () => {
    app.relaunch();
    app.exit(0);
    return true;
});

ipcMain.handle('pick-file', async (event, filters) => {
    const result = await dialog.showOpenDialog(win, {
        title: 'Elige el fichero de origen',
        properties: ['openFile'],
        filters: filters || [
            { name: 'Documentos', extensions: ['pdf', 'docx', 'epub', 'txt', 'md', 'html', 'htm', 'rtf'] },
            { name: 'Todos', extensions: ['*'] },
        ],
    });
    if (result.canceled || !result.filePaths.length) {
        return null;
    }
    const file = result.filePaths[0];
    return { path: file, name: path.basename(file), size: fs.statSync(file).size };
});

ipcMain.handle('pick-media', async (event, kind) => {
    const filters = {
        images: [{ name: 'Imagenes', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
        videos: [{ name: 'Video', extensions: ['mp4', 'mov', 'webm', 'mkv'] }],
        music: [{ name: 'Audio', extensions: ['mp3', 'wav', 'm4a', 'ogg', 'flac'] }],
    }[kind] || [{ name: 'Todos', extensions: ['*'] }];

    const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
    if (result.canceled || !result.filePaths.length) {
        return null;
    }
    const file = result.filePaths[0];
    return { path: file, name: path.basename(file), size: fs.statSync(file).size };
});

/** Donde guardar el proyecto exportado. */
ipcMain.handle('save-project', async (event, nombreSugerido) => {
    const r = await dialog.showSaveDialog(win, {
        title: 'Guardar el proyecto para llevartelo',
        defaultPath: nombreSugerido || 'proyecto.gcproj',
        filters: [{ name: 'Proyecto de Generador de Contenido', extensions: ['gcproj'] }],
    });
    return r.canceled ? null : r.filePath;
});

/** Que proyecto exportado abrir. */
ipcMain.handle('open-project', async () => {
    const r = await dialog.showOpenDialog(win, {
        title: 'Elige el proyecto que quieres importar',
        properties: ['openFile'],
        filters: [
            { name: 'Proyecto de Generador de Contenido', extensions: ['gcproj'] },
            { name: 'Todos', extensions: ['*'] },
        ],
    });
    return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});

ipcMain.handle('pick-folder', async () => {
    const result = await dialog.showOpenDialog(win, {
        title: 'Elige la carpeta que contiene los guiones',
        properties: ['openDirectory'],
    });
    return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
});

/* Solo se abren TRES carpetas conocidas. Sin la lista blanca, la interfaz
   podria pedir que se abriera cualquier ruta, y shell.openPath sobre un .exe o
   un .bat lo EJECUTA. */
ipcMain.handle('open-path', async (event, target) => {
    const map = { output: config.OUTPUT_DIR, assets: config.DATA_DIR, root: config.ROOT };
    const dir = map[target];
    if (!dir) {
        return 'destino no permitido';
    }
    return shell.openPath(dir);
});

ipcMain.handle('confirm', async (event, { title, message, detail }) => {
    const result = await dialog.showMessageBox(win, {
        type: 'warning',
        title: title || 'Confirmar',
        message: message || '',
        detail: detail || '',
        buttons: ['Cancelar', 'Continuar'],
        defaultId: 0,
        cancelId: 0,
    });
    return result.response === 1;
});

ipcMain.handle('app-info', async () => ({
    version: app.getVersion(),
    root: config.ROOT,
    output: config.OUTPUT_DIR,
    native: true,
}));

/* --------------------------------------------------------------- arranque -- */

// Una sola instancia: si ya esta abierta, se trae al frente en vez de abrir otra.
if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', () => {
        if (win) {
            if (win.isMinimized()) {
                win.restore();
            }
            win.focus();
        }
    });

    app.whenReady().then(async () => {
        buildMenu();
        createWindow();

        try {
            serverInfo = await server.start({ port: 4321 });
            await win.loadURL(serverInfo.url);

            // La primera vez, se dice DONDE van a quedar las entregas. Si el
            // programa se instalo en Archivos de programa, no se puede escribir
            // ahi y se trabaja en Documentos: mejor avisar que dejar al usuario
            // buscando sus MP4.
            const marker = path.join(config.ROOT, '.ubicacion-avisada');
            if (app.isPackaged && !fs.existsSync(marker)) {
                try {
                    fs.writeFileSync(marker, new Date().toISOString(), 'utf8');
                } catch (e) { /* si no se puede, se avisa igual */ }
                dialog.showMessageBox(win, {
                    type: 'info',
                    title: 'Donde se guarda tu trabajo',
                    message: 'Tus proyectos y videos se guardaran aqui:',
                    detail: config.ROOT +
                        '\n\nLos videos terminados apareceran en la subcarpeta "output".' +
                        '\n\nLo tienes siempre a mano en el menu Archivo.',
                    buttons: ['Entendido'],
                });
            }
        } catch (err) {
            dialog.showErrorBox(
                'No se ha podido arrancar Generador de Contenido',
                (err && err.message ? err.message : String(err)) +
                '\n\nCarpeta de trabajo:\n' + config.ROOT
            );
            app.quit();
        }
    });

    /* En macOS cerrar la ventana NO cierra la aplicacion: se queda en el Dock
       y vuelve con un clic, que es lo que espera cualquiera que use un Mac.
       El manejador 'activate' de abajo es justo el que la reabre, y sin esto
       nunca llegaba a ejecutarse porque el programa ya se habia ido. */
    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') {
            app.quit();
        }
    });
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
            if (serverInfo) {
                win.loadURL(serverInfo.url);
            }
        }
    });
}

process.on('uncaughtException', (err) => {
    dialog.showErrorBox('Error inesperado', err && err.stack ? err.stack : String(err));
});
