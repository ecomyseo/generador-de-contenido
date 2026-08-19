/**
 * build.js — construye la distribucion de Windows: un .exe autocontenido mas la
 * carpeta bin/ con ffmpeg. No hace falta Node.js en el ordenador de destino.
 *
 * Uso:  npm run build
 * Sale: dist/GeneradorContenido/  (y dist/GeneradorContenido-win64.zip)
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const DIST = path.join(ROOT, 'dist');
const APP = path.join(DIST, 'GeneradorContenido');
const EXE_NAME = 'GeneradorContenido.exe';

function log(text) {
    console.log('  ' + text);
}

function step(text) {
    console.log('\n> ' + text);
}

function rmrf(target) {
    if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
    }
}

function copyDir(from, to) {
    fs.mkdirSync(to, { recursive: true });
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        const src = path.join(from, entry.name);
        const dst = path.join(to, entry.name);
        if (entry.isDirectory()) {
            copyDir(src, dst);
        } else {
            fs.copyFileSync(src, dst);
        }
    }
}

function mb(file) {
    return (fs.statSync(file).size / 1048576).toFixed(1) + ' MB';
}

/* ------------------------------------------------------------------ build -- */

console.log('\n=== GENERADOR DE CONTENIDO — construccion del ejecutable de Windows ===');

step('Limpiando dist/');
rmrf(DIST);
fs.mkdirSync(APP, { recursive: true });

step('Compilando el .exe (la primera vez descarga el motor de Node, tarda un rato)');
// Se invoca el script de pkg con Node directamente, no el shim .cmd: con
// shell:true una ruta con espacios ("D:\mis proyectos\...") se parte en dos y
// el comando falla.
const pkgEntry = path.join(ROOT, 'node_modules', '@yao-pkg', 'pkg', 'lib-es5', 'bin.js');
const built = spawnSync(process.execPath, [
    pkgEntry,
    '.',
    '--targets', 'node22-win-x64',
    '--output', path.join(APP, EXE_NAME),
    '--compress', 'GZip',
], { cwd: ROOT, stdio: 'inherit' });

if (built.status !== 0) {
    console.error('\nFALLO al compilar el ejecutable.');
    process.exit(1);
}

const exePath = path.join(APP, EXE_NAME);
if (!fs.existsSync(exePath)) {
    console.error('\nFALLO: no se ha generado ' + exePath);
    process.exit(1);
}
log('Ejecutable: ' + mb(exePath));

step('Copiando ffmpeg y ffprobe a bin/');
const binDir = path.join(APP, 'bin');
fs.mkdirSync(binDir, { recursive: true });

const ffmpegSrc = require('ffmpeg-static');
const ffprobeSrc = require('ffprobe-static').path;
for (const [src, name] of [[ffmpegSrc, 'ffmpeg.exe'], [ffprobeSrc, 'ffprobe.exe']]) {
    if (!src || !fs.existsSync(src)) {
        console.error('\nFALLO: no encuentro ' + name + ' en node_modules. Ejecuta "npm install".');
        process.exit(1);
    }
    fs.copyFileSync(src, path.join(binDir, name));
    log(name + ': ' + mb(path.join(binDir, name)));
}

step('Anadiendo ficheros de acompanamiento');
fs.copyFileSync(path.join(ROOT, '.env.example'), path.join(APP, '.env.example'));
copyDir(path.join(ROOT, 'docs'), path.join(APP, 'docs'));
log('.env.example y docs/ copiados (los docs tambien van dentro del .exe)');

fs.writeFileSync(path.join(APP, 'ARRANCAR (si el exe no abre).bat'), `@echo off
title Generador de Contenido
cd /d "%~dp0"
echo.
echo   Arrancando Generador de Contenido...
echo.
"%~dp0${EXE_NAME}"
echo.
echo   El programa se ha cerrado. Lee el mensaje de arriba.
pause
`, 'utf8');
log('lanzador .bat de respaldo escrito');

fs.writeFileSync(path.join(APP, 'LEEME.txt'), `GENERADOR DE CONTENIDO
==============

COMO SE USA
-----------
1. Haz doble clic en ${EXE_NAME}
2. Se abre una ventana negra y, detras, tu navegador en http://127.0.0.1:4321
3. Ve a Ajustes y pega tus claves de API (minimo la de Google Gemini)
4. Pestana Episodios -> "Importar / recargar guion"

Para cerrarlo: cierra la ventana negra.

NO NECESITAS INSTALAR NADA. Ni Node.js, ni ffmpeg. Todo va dentro.

QUE HAY AQUI
------------
  ${EXE_NAME}     El programa entero
  bin\\               ffmpeg y ffprobe (el motor de video). NO LOS BORRES.
  docs\\              Manual de usuario, doc tecnica y guia de altas de IA
  .env.example       Plantilla de claves de API
  .env               [se crea solo] Tus claves. NO LO COMPARTAS CON NADIE.
  data\\              [se crea solo] Proyecto, imagenes, clips, voces
  output\\            [se crea solo] Los MP4, MP3, subtitulos y capitulos

DONDE PONGO ESTA CARPETA
------------------------
Donde quieras. Al arrancar busca la carpeta que contiene 01_GUION_YOUTUBE.md
subiendo desde su propia ubicacion. Lo mas comodo es dejarla DENTRO de la
carpeta del documental. Si no la encuentra, se pone a mano en
Ajustes -> Estilo visual -> Carpeta del guion.

SI WINDOWS TE AVISA
-------------------
Windows SmartScreen puede decir "Se protegio el equipo" porque el ejecutable no
esta firmado digitalmente. Pulsa "Mas informacion" -> "Ejecutar de todas formas".
Tu antivirus tambien puede tardar un poco la primera vez: es normal en programas
que llevan ffmpeg dentro.

SI PARECE QUE NO HACE NADA
--------------------------
Lo mas habitual es que YA LO TENGAS ABIERTO. El programa no arranca dos veces:
si detecta que ya esta funcionando, te abre el navegador y te lo dice.

Mira si tienes otra ventana negra abierta, o abre el navegador directamente en
http://127.0.0.1:4321

Si aun asi no ves nada, haz doble clic en "ARRANCAR (si el exe no abre).bat":
ese lanzador deja la ventana abierta y te ensena el error.

PARA CERRARLO DEL TODO
----------------------
Cierra la ventana negra. Si no la encuentras: Administrador de tareas
(Ctrl+Shift+Esc) -> busca "GeneradorContenido.exe" -> Finalizar tarea.

Ecom Experts - AFL-3.0
`, 'utf8');
log('LEEME.txt escrito');

/* ------------------------------------------------------------------- zip -- */

step('Comprimiendo');
const zipPath = path.join(DIST, 'GeneradorContenido-win64.zip');
const zipped = spawnSync('powershell', [
    '-NoProfile', '-NonInteractive', '-Command',
    `Compress-Archive -Path "${APP}\\*" -DestinationPath "${zipPath}" -Force`,
], { stdio: 'inherit' });

if (zipped.status === 0 && fs.existsSync(zipPath)) {
    log('ZIP: ' + mb(zipPath));
} else {
    log('(No se ha podido comprimir; la carpeta esta lista igualmente.)');
}

/* --------------------------------------------------------------- resumen -- */

let total = 0;
(function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            walk(full);
        } else {
            total += fs.statSync(full).size;
        }
    }
})(APP);

console.log('\n=== LISTO ===');
console.log('  Carpeta : ' + APP);
console.log('  Tamano  : ' + (total / 1048576).toFixed(1) + ' MB');
if (fs.existsSync(zipPath)) {
    console.log('  ZIP     : ' + zipPath);
}
console.log('\n  Para probarlo: doble clic en ' + path.join(APP, EXE_NAME) + '\n');
