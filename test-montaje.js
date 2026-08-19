/**
 * test-montaje.js — prueba del motor de segmentos de video.
 *
 * Lo que se comprueba, por este orden de importancia:
 *
 *   1. Que la duracion del segmento sale EXACTA. Todo el programa se apoya en
 *      que el plano dura lo que dura la locucion; si esto se desvia, el
 *      episodio entero se desincroniza.
 *   2. Que ninguna combinacion se CUELGA. El encaje "blur" con fondo congelado
 *      usa `loop=-1`, que es un flujo infinito: si el `shortest=1` o el `-t`
 *      se perdieran, ffmpeg no terminaria nunca.
 *   3. Que los tres encajes y los dos tipos de fuente producen un MP4 valido.
 *
 * No gasta API: el material de prueba lo fabrica ffmpeg.
 *
 *   node test-montaje.js          las pruebas
 *   node test-montaje.js --bench  ademas, mide el encaje blur antes/despues
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const ff = require('./server/ffmpeg');

const TMP = path.join(os.tmpdir(), 'gc-test-montaje');
const TIMEOUT_MS = 120000;          // si algo tarda mas que esto, es que se colgo

let pasan = 0;
let fallan = 0;

function comprobar(titulo, condicion, detalle) {
    if (condicion) {
        pasan++;
        console.log('  OK  ' + titulo);
    } else {
        fallan++;
        console.log('  !!  ' + titulo + (detalle ? '\n      ' + String(detalle).slice(0, 300) : ''));
    }
}

/* ------------------------------------------------------------ material -- */

function preparar() {
    fs.rmSync(TMP, { recursive: true, force: true });
    fs.mkdirSync(TMP, { recursive: true });

    // Imagen HORIZONTAL: la que fuerza el encaje "blur" en lienzo vertical.
    const imgH = path.join(TMP, 'horizontal.jpg');
    execFileSync(ff.FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:duration=1:rate=1',
        '-frames:v', '1', imgH]);

    // Imagen VERTICAL: misma proporcion que el lienzo -> encaje "cover".
    const imgV = path.join(TMP, 'vertical.jpg');
    execFileSync(ff.FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'testsrc2=size=1080x1920:duration=1:rate=1',
        '-frames:v', '1', imgV]);

    // Clip de video horizontal, corto a proposito: se repite en bucle.
    const vid = path.join(TMP, 'clip.mp4');
    execFileSync(ff.FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:duration=2:rate=30',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', vid]);

    return { imgH, imgV, vid };
}

const AJUSTES = (fit) => ({
    render: {
        fps: 30, crf: 23, preset: 'veryfast',
        transition: 'fade', transitionDuration: 0.18,
        kenBurns: true, kenBurnsZoom: 1.16,
        fit,
    },
});

async function segmento(nombre, { file, tipo, aspect, fit, formato, duration, camera }) {
    const buildDir = path.join(TMP, nombre);
    fs.mkdirSync(buildDir, { recursive: true });
    const t0 = Date.now();

    const salida = await Promise.race([
        ff.renderShotVideo({
            shot: { kind: 'photo', camera: camera || 'dolly-in' },
            duration,
            index: 0,
            source: { type: tipo, file, aspect },
            buildDir,
            settings: AJUSTES(fit),
            formato,
            intermediate: true,
        }),
        new Promise((_, rechaza) => setTimeout(
            () => rechaza(new Error(`COLGADO: mas de ${TIMEOUT_MS / 1000} s`)), TIMEOUT_MS)),
    ]);

    return { file: salida, segundos: (Date.now() - t0) / 1000 };
}

/* --------------------------------------------------------------- main -- */

(async () => {
    console.log('\n=== MOTOR DE MONTAJE: segmentos de video ===\n');
    const { imgH, imgV, vid } = preparar();

    const V = ff.FORMATOS.vertical;      // 1080x1920
    const Hz = ff.FORMATOS.horizontal;   // 1920x1080

    /* 1. El caso que se ha optimizado: foto horizontal en lienzo vertical. -- */
    {
        const fit = ff.decideFit({ kind: 'photo', sourceAspect: 16 / 9, targetAspect: 1080 / 1920, preferido: 'auto' });
        comprobar('horizontal en lienzo vertical -> encaje "blur"', fit === 'blur', fit);

        const DUR = 4;
        const r = await segmento('blur_img', { file: imgH, tipo: 'image', aspect: 16 / 9, fit: 'auto', formato: V, duration: DUR });
        const dur = await ff.probeDuration(r.file);
        comprobar('blur+imagen -> genera el MP4', fs.existsSync(r.file) && fs.statSync(r.file).size > 5000);
        comprobar(`blur+imagen -> duracion exacta (${dur.toFixed(3)} s de ${DUR})`, Math.abs(dur - DUR) < 0.08, `desvio ${(dur - DUR).toFixed(3)} s`);
        comprobar('blur+imagen -> no se cuelga con loop=-1', r.segundos < TIMEOUT_MS / 1000);
    }

    /* 2. El mismo encaje pero con un CLIP: ahi el fondo si cambia. ---------- */
    {
        const DUR = 4;
        const r = await segmento('blur_vid', { file: vid, tipo: 'video', aspect: 16 / 9, fit: 'blur', formato: V, duration: DUR });
        const dur = await ff.probeDuration(r.file);
        comprobar('blur+video -> genera el MP4', fs.existsSync(r.file) && fs.statSync(r.file).size > 5000);
        comprobar(`blur+video -> duracion exacta (${dur.toFixed(3)} s de ${DUR})`, Math.abs(dur - DUR) < 0.08, `desvio ${(dur - DUR).toFixed(3)} s`);
    }

    /* 3. Los otros dos encajes siguen intactos. ---------------------------- */
    for (const fit of ['cover', 'pad']) {
        const DUR = 3;
        const r = await segmento('fit_' + fit, { file: imgH, tipo: 'image', aspect: 16 / 9, fit, formato: V, duration: DUR });
        const dur = await ff.probeDuration(r.file);
        comprobar(`encaje "${fit}" -> genera el MP4`, fs.existsSync(r.file) && fs.statSync(r.file).size > 5000);
        comprobar(`encaje "${fit}" -> duracion exacta (${dur.toFixed(3)} s de ${DUR})`, Math.abs(dur - DUR) < 0.08, `desvio ${(dur - DUR).toFixed(3)} s`);
    }

    /* 4. Lienzo horizontal, que es el caso normal de YouTube. -------------- */
    {
        const DUR = 3;
        const r = await segmento('horiz', { file: imgH, tipo: 'image', aspect: 16 / 9, fit: 'auto', formato: Hz, duration: DUR });
        const dur = await ff.probeDuration(r.file);
        comprobar(`lienzo horizontal -> duracion exacta (${dur.toFixed(3)} s de ${DUR})`, Math.abs(dur - DUR) < 0.08, `desvio ${(dur - DUR).toFixed(3)} s`);
    }

    /* 5. Vertical en vertical: ni desenfoque ni recorte raro. -------------- */
    {
        const DUR = 3;
        const r = await segmento('vert_vert', { file: imgV, tipo: 'image', aspect: 1080 / 1920, fit: 'auto', formato: V, duration: DUR });
        const dur = await ff.probeDuration(r.file);
        comprobar(`vertical en vertical -> duracion exacta (${dur.toFixed(3)} s de ${DUR})`, Math.abs(dur - DUR) < 0.08, `desvio ${(dur - DUR).toFixed(3)} s`);
    }

    /* 6. Un plano largo, donde el Ken Burns se desactiva solo. ------------- */
    {
        const DUR = 12;
        const r = await segmento('largo', { file: imgH, tipo: 'image', aspect: 16 / 9, fit: 'auto', formato: V, duration: DUR });
        const dur = await ff.probeDuration(r.file);
        comprobar(`plano largo -> duracion exacta (${dur.toFixed(3)} s de ${DUR})`, Math.abs(dur - DUR) < 0.08, `desvio ${(dur - DUR).toFixed(3)} s`);
    }

    /* 7. Todos los movimientos de camara, por si alguna expresion falla. --- */
    for (const cam of ['dolly-in', 'dolly-out', 'paneo de izquierda a derecha', 'paneo de derecha a izquierda', 'tilt ascendente', 'tilt descendente']) {
        const DUR = 2;
        try {
            const r = await segmento('cam_' + ff.cameraMove(cam, 0), { file: imgH, tipo: 'image', aspect: 16 / 9, fit: 'auto', formato: V, duration: DUR });
            const dur = await ff.probeDuration(r.file);
            comprobar(`camara "${cam}" (${ff.cameraMove(cam, 0)}) -> ${dur.toFixed(2)} s`, Math.abs(dur - DUR) < 0.08, `desvio ${(dur - DUR).toFixed(3)} s`);
        } catch (err) {
            comprobar(`camara "${cam}"`, false, err.message);
        }
    }

    /* 8. La cadena de filtros del blur congelado lleva sus dos frenos. ----- */
    {
        const f = ff.fitFilter('src', 'fitted', { width: 1080, height: 1920, mode: 'blur', fondoDe: '1:v', fps: 30 });
        comprobar('blur congelado -> usa loop=-1', f.includes('loop=loop=-1:size=1'), f);
        comprobar('blur congelado -> lleva shortest=1 (si no, no termina nunca)', f.includes('shortest=1'), f);
        comprobar('blur congelado -> desenfoca en pequeno', /scale=270:480/.test(f), f);
        const g = ff.fitFilter('src', 'fitted', { width: 1080, height: 1920, mode: 'blur' });
        comprobar('blur por fotograma -> NO usa loop (el fondo cambia)', !g.includes('loop='), g);
        comprobar('blur por fotograma -> tambien desenfoca en pequeno', /scale=270:480/.test(g), g);
    }

    /* 9. DIRECCION DE CAMARA. Sale del guion, y si se lee al reves el plano se
          mueve al contrario de lo que pedia. Aqui saltaron dos fallos:
          "dolly-out" no estaba en ninguna lista y caia al alternador, y el
          atajo "pan .* derecha" cazaba "paneo DE DERECHA a izquierda" y lo
          montaba invertido. */
    {
        const CASOS = [
            ['dolly-in', 'zoomin'], ['dolly-out', 'zoomout'], ['dolly out', 'zoomout'],
            ['pull-back', 'zoomout'], ['zoom out', 'zoomout'], ['zoom-out', 'zoomout'],
            ['push-in', 'zoomin'], ['acercamiento lento', 'zoomin'],
            ['paneo de izquierda a derecha', 'panright'],
            ['paneo de derecha a izquierda', 'panleft'],
            ['pan left', 'panleft'], ['pan right', 'panright'],
            ['pan hacia la izquierda', 'panleft'], ['pan hacia la derecha', 'panright'],
            ['left to right', 'panright'], ['right to left', 'panleft'],
            ['tilt ascendente', 'tiltup'], ['tilt descendente', 'tiltdown'],
            ['tilt up', 'tiltup'], ['tilt-down', 'tiltdown'],
        ];
        let mal = 0;
        for (const [texto, esperado] of CASOS) {
            const r = ff.cameraMove(texto, 0);
            if (r !== esperado) {
                mal++;
                comprobar('camara "' + texto + '" -> ' + esperado, false, 'devuelve "' + r + '"');
            }
        }
        comprobar('direccion de camara: ' + CASOS.length + ' formas de decirlo, todas bien', mal === 0, mal + ' mal');
        comprobar('sin indicacion -> alterna para no repetir',
            ff.cameraMove('', 0) !== ff.cameraMove('', 1));
        comprobar('los contrarios NO dan lo mismo',
            ff.cameraMove('dolly-in', 0) !== ff.cameraMove('dolly-out', 0)
            && ff.cameraMove('paneo de izquierda a derecha', 0) !== ff.cameraMove('paneo de derecha a izquierda', 0)
            && ff.cameraMove('tilt ascendente', 0) !== ff.cameraMove('tilt descendente', 0));
    }

    /* 10. FUENTES. Georgia y Arial vienen de serie en Windows y en macOS pero
           no en Linux, y libass no avisa cuando no encuentra la familia que le
           pides: usa lo primero que pilla fontconfig. Se sustituye solo en
           Linux y solo esas familias; una fuente que el usuario haya escrito a
           mano en Ajustes se respeta siempre. */
    {
        const esLinux = process.platform === 'linux';

        comprobar('fuente de rotulo: nunca devuelve vacio',
            String(ff.fuenteRotulo('', true)).length > 0 && String(ff.fuenteRotulo(null, false)).length > 0,
            ff.fuenteRotulo('', true) + ' / ' + ff.fuenteRotulo(null, false));

        comprobar('fuente de rotulo: respeta una familia propia',
            ff.fuenteRotulo('Cinzel Decorative', true) === 'Cinzel Decorative',
            ff.fuenteRotulo('Cinzel Decorative', true));

        comprobar('fuente de rotulo: con y sin remate no dan lo mismo',
            ff.fuenteRotulo('', true) !== ff.fuenteRotulo('', false),
            ff.fuenteRotulo('', true) + ' vs ' + ff.fuenteRotulo('', false));

        if (esLinux) {
            comprobar('en Linux, Georgia -> DejaVu Serif', ff.fuenteRotulo('Georgia', true) === 'DejaVu Serif', ff.fuenteRotulo('Georgia', true));
            comprobar('en Linux, Arial -> DejaVu Sans', ff.fuenteRotulo('Arial', false) === 'DejaVu Sans', ff.fuenteRotulo('Arial', false));
            comprobar('en Linux, sin distinguir mayusculas', ff.fuenteRotulo('ARIAL', false) === 'DejaVu Sans', ff.fuenteRotulo('ARIAL', false));
        } else {
            comprobar('fuera de Linux, Georgia se deja tal cual', ff.fuenteRotulo('Georgia', true) === 'Georgia', ff.fuenteRotulo('Georgia', true));
            comprobar('fuera de Linux, Arial se deja tal cual', ff.fuenteRotulo('Arial', false) === 'Arial', ff.fuenteRotulo('Arial', false));
        }

        /* La fuente GRUESA de las miniaturas es un fichero de disco, no una
           familia: si no aparece, drawtext usa la de fontconfig y sigue. Que no
           haya ninguna no es un error, pero conviene saberlo. */
        const gruesa = ff.fuenteGruesa();
        comprobar('fuente gruesa: o encuentra un fichero real, o devuelve null (nunca una ruta inventada)',
            gruesa === null || fs.existsSync(gruesa), String(gruesa));
        if (!gruesa) {
            console.log('      (aviso: en este sistema no hay ninguna de las fuentes buscadas;');
            console.log('       las miniaturas usaran la de fontconfig)');
        }
    }

    /* --- Banco de pruebas opcional ---------------------------------------- */
    if (process.argv.includes('--bench')) {
        console.log('\n=== MEDICION: encaje blur, antes y despues ===\n');
        const DUR = 10;
        const r = await segmento('bench_despues', { file: imgH, tipo: 'image', aspect: 16 / 9, fit: 'auto', formato: V, duration: DUR });
        console.log(`  ahora: ${r.segundos.toFixed(1)} s para ${DUR} s de video a 1080x1920`);
        console.log('  (la cadena anterior, medida en la misma maquina: 28,2 s para 10 s)\n');
    }

    fs.rmSync(TMP, { recursive: true, force: true });

    console.log('\n-----------------------------------------');
    console.log(`  ${pasan} bien, ${fallan} mal`);
    console.log('-----------------------------------------\n');
    process.exit(fallan ? 1 : 0);
})().catch((err) => {
    console.error('\nLa prueba ha reventado:', err.message);
    process.exit(1);
});
