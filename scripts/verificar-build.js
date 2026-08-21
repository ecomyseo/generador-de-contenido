/**
 * verificar-build.js — comprobar que lo compilado ARRANCA, antes de publicarlo.
 *
 * POR QUE EXISTE
 * Se publico una version cuyo `package.json` dentro del `.asar` habia perdido
 * los ocho primeros bytes. Node no podia leer el paquete, TODOS los `require`
 * morian, y la aplicacion se cerraba al instante sin ventana, sin mensaje y sin
 * registro. Doble clic y no pasa nada.
 *
 * electron-builder no se entera: para el, empaquetar salio bien. El fichero
 * estaba ahi, pesaba lo suyo y el instalador se genero sin una sola queja. La
 * unica forma de detectarlo era abrir el asar y mirar dentro.
 *
 * Asi que eso es lo que hace esto: usa el PROPIO Electron empaquetado como si
 * fuera Node —que es lo unico capaz de leer un asar— y comprueba que el
 * package.json se parsea y que los modulos del servidor se cargan. Si algo
 * falla, se planta con codigo 1 y no se publica nada.
 *
 * Corre solo detras de `npm run build`, y tambien en CI.
 *
 *   node scripts/verificar-build.js              busca la carpeta sola
 *   node scripts/verificar-build.js ruta/a/dir   una concreta
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const RAIZ = path.resolve(__dirname, '..');

/* Modulos que tienen que poder cargarse. No es una lista exhaustiva: si estos
   entran, el asar esta sano. */
const MODULOS = [
    'server/config',
    'server/ffmpeg',
    'server/codecs',
    'server/revision',
    'server/cachemontaje',
    'server/estimar',
    'server/app',
];

/** Carpetas donde electron-builder deja el build sin empaquetar, por sistema. */
function buscarDesempaquetado(dir) {
    const candidatas = [
        path.join(dir, 'win-unpacked'),
        path.join(dir, 'linux-unpacked'),
        path.join(dir, 'mac', 'Generador de Contenido.app', 'Contents'),
        path.join(dir, 'mac-arm64', 'Generador de Contenido.app', 'Contents'),
    ];
    return candidatas.filter((c) => fs.existsSync(c));
}

/** El ejecutable de Electron dentro de una carpeta desempaquetada. */
function ejecutableDe(carpeta) {
    const posibles = [
        path.join(carpeta, 'Generador de Contenido.exe'),
        path.join(carpeta, 'generador-de-contenido'),
        path.join(carpeta, 'MacOS', 'Generador de Contenido'),
    ];
    const encontrado = posibles.find((p) => fs.existsSync(p));
    if (encontrado) { return encontrado; }
    /* Plan B: lo que haya con pinta de ejecutable principal. */
    for (const f of fs.readdirSync(carpeta)) {
        if (/^Generador/i.test(f) && !f.includes('.')) {
            return path.join(carpeta, f);
        }
    }
    return null;
}

function comprobar(carpeta) {
    const exe = ejecutableDe(carpeta);
    if (!exe) {
        return { ok: false, error: 'No encuentro el ejecutable en ' + carpeta };
    }
    const asar = fs.existsSync(path.join(carpeta, 'resources', 'app.asar'))
        ? path.join(carpeta, 'resources', 'app.asar')
        : path.join(carpeta, 'Resources', 'app.asar');
    if (!fs.existsSync(asar)) {
        return { ok: false, error: 'No hay app.asar en ' + carpeta };
    }

    /* ELECTRON_RUN_AS_NODE hace que el binario de Electron se comporte como
       Node. Es la unica forma de leer el asar desde fuera de la aplicacion. */
    const guion = [
        'const fs=require("fs"),path=require("path");',
        'const A=' + JSON.stringify(asar) + ';',
        'const salida={paquete:null,modulos:{}};',
        'try{const p=JSON.parse(fs.readFileSync(path.join(A,"package.json"),"utf8"));',
        '  salida.paquete={version:p.version,main:p.main};}',
        'catch(e){salida.paquete={error:e.message};}',
        'for(const m of ' + JSON.stringify(MODULOS) + '){',
        '  try{require(path.join(A,m));salida.modulos[m]="ok";}',
        '  catch(e){salida.modulos[m]=String(e.message).split("\\n")[0];}}',
        'console.log("___"+JSON.stringify(salida)+"___");',
    ].join('');

    const r = spawnSync(exe, ['-e', guion], {
        encoding: 'utf8',
        timeout: 120000,
        env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }),
        stdio: ['ignore', 'pipe', 'pipe'],
    });

    const m = /___(.*)___/s.exec(r.stdout || '');
    if (!m) {
        return {
            ok: false,
            error: 'El ejecutable no ha respondido.\n'
                + (r.stderr || '').slice(0, 500),
        };
    }

    const datos = JSON.parse(m[1]);
    const problemas = [];
    if (datos.paquete.error) {
        problemas.push('El package.json del asar NO SE PUEDE LEER: ' + datos.paquete.error);
    } else if (!datos.paquete.main) {
        problemas.push('El package.json del asar no dice cual es el "main".');
    }
    for (const [mod, estado] of Object.entries(datos.modulos)) {
        if (estado !== 'ok') {
            problemas.push(mod + ' no carga: ' + estado);
        }
    }
    return { ok: problemas.length === 0, problemas, datos };
}

/* ------------------------------------------------------------------ main -- */

const dir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(RAIZ, 'dist');
if (!fs.existsSync(dir)) {
    console.error('No existe ' + dir + '. Compila primero.');
    process.exit(1);
}

const carpetas = fs.existsSync(path.join(dir, 'resources')) || fs.existsSync(path.join(dir, 'Resources'))
    ? [dir]                       // ya apunta a una desempaquetada
    : buscarDesempaquetado(dir);

if (!carpetas.length) {
    console.error('No he encontrado ninguna carpeta desempaquetada en ' + dir + '.');
    console.error('Se comprueba win-unpacked, linux-unpacked o el .app de macOS.');
    process.exit(1);
}

console.log('\n=== COMPROBANDO QUE LO COMPILADO ARRANCA ===\n');
let fallos = 0;

for (const carpeta of carpetas) {
    console.log('  ' + path.relative(RAIZ, carpeta));
    const r = comprobar(carpeta);
    if (r.error) {
        console.log('    !! ' + r.error);
        fallos += 1;
        continue;
    }
    if (r.ok) {
        console.log(`    OK  package.json valido (version ${r.datos.paquete.version}, main ${r.datos.paquete.main})`);
        console.log(`    OK  ${Object.keys(r.datos.modulos).length} modulos cargan`);
    } else {
        for (const p of r.problemas) {
            console.log('    !! ' + p);
        }
        fallos += 1;
    }
}

console.log('');
if (fallos) {
    console.error('  ESTE BUILD NO ARRANCARIA. No lo publiques.\n');
    console.error('  La causa mas comun es haber tocado package.json MIENTRAS');
    console.error('  electron-builder lo empaquetaba: el asar se queda con una');
    console.error('  copia a medias y todos los require mueren.\n');
    console.error('  Compila otra vez sin tocar nada del proyecto entretanto.\n');
    process.exit(1);
}
console.log('  Todo correcto: el build arranca.\n');
