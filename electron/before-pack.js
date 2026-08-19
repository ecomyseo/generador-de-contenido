/**
 * before-pack.js — deja ffmpeg y ffprobe listos para empaquetar.
 *
 * POR QUE NO SE PONEN LAS RUTAS A MANO
 * `extraResources` de electron-builder solo admite rutas fijas escritas en el
 * package.json, y la de estos dos binarios NO es la misma en cada sistema:
 *
 *     ffmpeg-static    node_modules/ffmpeg-static/ffmpeg[.exe]
 *                      descarga SOLO el binario del sistema donde se instala
 *     ffprobe-static   node_modules/ffprobe-static/bin/<sistema>/<arch>/ffprobe
 *                      y no siempre trae todas las combinaciones: en la maquina
 *                      donde se escribio esto faltaban darwin/x64 y linux/x64
 *
 * Escribir esas rutas a mano compila sin quejarse y entrega una aplicacion que
 * no monta nada, que es el peor de los fallos posibles: no se ve hasta que el
 * usuario le da a Montar. Asi que se resuelven con require() —que es quien de
 * verdad sabe donde estan— y se copian a electron/bin/, que es lo unico que
 * mira extraResources.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const DESTINO = path.join(__dirname, 'bin');

/** Binario de ffprobe para un sistema y arquitectura, con plan B. */
function buscarFfprobe(plataforma, arch) {
    const base = path.join(RAIZ, 'node_modules', 'ffprobe-static', 'bin');
    const nombre = plataforma === 'win32' ? 'ffprobe.exe' : 'ffprobe';

    const exacto = path.join(base, plataforma, arch, nombre);
    if (fs.existsSync(exacto)) {
        return { file: exacto, aviso: '' };
    }

    /* La arquitectura pedida no esta. Antes de rendirse se prueba cualquier
       otra del MISMO sistema: en un Mac con Apple Silicon el binario x64 corre
       bajo Rosetta, y un ffprobe que funciona por traduccion es infinitamente
       mejor que ninguno. Se avisa, eso si, bien fuerte. */
    const dirSistema = path.join(base, plataforma);
    if (fs.existsSync(dirSistema)) {
        for (const otra of fs.readdirSync(dirSistema)) {
            const alternativo = path.join(dirSistema, otra, nombre);
            if (fs.existsSync(alternativo)) {
                return {
                    file: alternativo,
                    aviso: `ffprobe para ${plataforma}/${arch} no existe en ffprobe-static; `
                        + `se empaqueta el de ${plataforma}/${otra}.`,
                };
            }
        }
    }
    return { file: null, aviso: '' };
}

function copiar(origen, destino) {
    fs.copyFileSync(origen, destino);
    if (process.platform !== 'win32') {
        fs.chmodSync(destino, 0o755);   // sin el permiso de ejecucion no arranca
    }
}

/**
 * electron-builder llama a esto antes de empaquetar cada plataforma/arquitectura.
 */
module.exports = async function beforePack(context) {
    const plataforma = context.electronPlatformName || process.platform;   // win32 · darwin · linux
    const arch = context.arch === 1 ? 'x64' : (context.arch === 3 ? 'arm64' : 'x64');
    const exe = plataforma === 'win32' ? '.exe' : '';

    fs.rmSync(DESTINO, { recursive: true, force: true });
    fs.mkdirSync(DESTINO, { recursive: true });

    console.log(`  • preparando binarios  plataforma=${plataforma} arch=${arch}`);

    /* --- ffmpeg ---------------------------------------------------------- */
    let ffmpeg = null;
    try {
        ffmpeg = require('ffmpeg-static');
    } catch (err) { /* ni instalado */ }

    if (!ffmpeg || !fs.existsSync(ffmpeg)) {
        throw new Error(
            'No encuentro el binario de ffmpeg.\n\n'
            + 'ffmpeg-static descarga SOLO el del sistema donde se instala, asi que hay que\n'
            + `compilar para ${plataforma} desde un ${plataforma} (o desde CI, que es para lo que\n`
            + 'esta el flujo de .github/workflows/build.yml).\n\n'
            + 'Si estas en el sistema correcto, prueba: npm install ffmpeg-static --force'
        );
    }
    copiar(ffmpeg, path.join(DESTINO, 'ffmpeg' + exe));
    console.log(`  • ffmpeg   ${path.relative(RAIZ, ffmpeg)}`);

    /* --- ffprobe --------------------------------------------------------- */
    const { file: ffprobe, aviso } = buscarFfprobe(plataforma, arch);
    if (!ffprobe) {
        throw new Error(
            `No encuentro el binario de ffprobe para ${plataforma}/${arch}.\n\n`
            + 'Sin ffprobe el programa no sabe cuanto dura una locucion, que es de donde sale\n'
            + 'la duracion de cada plano: la aplicacion compilaria y luego no montaria nada.\n\n'
            + 'Prueba: npm install ffprobe-static --force'
        );
    }
    if (aviso) {
        console.log('  !  ' + aviso);
    }
    copiar(ffprobe, path.join(DESTINO, 'ffprobe' + exe));
    console.log(`  • ffprobe  ${path.relative(RAIZ, ffprobe)}`);
};
