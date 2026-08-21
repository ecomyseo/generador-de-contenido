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

    /* 11. VARIAS IMAGENES EN UN PLANO, encadenadas con fundido.
           Lo que se vigila es la DURACION: con N imagenes y N-1 fundidos que
           solapan, la cuenta es d = (D + (N-1)*F) / N. Si se equivoca, el plano
           no dura lo que debe y el episodio entero se desincroniza. */
    {
        const COLORES = ['crimson', 'darkgreen', 'navy', 'goldenrod', 'purple'];
        const fotos = [];
        for (let k = 0; k < COLORES.length; k++) {
            const f = path.join(TMP, 'multi' + k + '.jpg');
            execFileSync(ff.FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
                '-f', 'lavfi', '-i', 'color=c=' + COLORES[k] + ':size=1920x1080:duration=1:rate=1',
                '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:duration=1:rate=1',
                '-filter_complex', '[0][1]blend=all_mode=overlay:all_opacity=0.35',
                '-frames:v', '1', f]);
            fotos.push(f);
        }

        const casos = [
            { n: 2, dur: 6, fmt: 'horizontal' },
            { n: 3, dur: 9, fmt: 'vertical' },
            { n: 4, dur: 12, fmt: 'horizontal' },
            /* Cinco imagenes en cuatro segundos: el fundido tiene que
               encogerse solo o cada foto no llegaria ni a verse. */
            { n: 5, dur: 4, fmt: 'vertical' },
        ];

        for (const c of casos) {
            const buildDir = path.join(TMP, `multi_${c.n}_${c.fmt}_${c.dur}`);
            fs.mkdirSync(buildDir, { recursive: true });
            try {
                const salida = await Promise.race([
                    ff.renderShotVideo({
                        shot: { kind: 'photo', camera: 'dolly-in' },
                        duration: c.dur,
                        index: 0,
                        source: {
                            type: 'imagenes',
                            files: fotos.slice(0, c.n),
                            aspects: fotos.slice(0, c.n).map(() => 16 / 9),
                        },
                        buildDir,
                        settings: Object.assign(AJUSTES('auto'), { render: Object.assign(AJUSTES('auto').render, { imageFade: 0.8 }) }),
                        formato: ff.FORMATOS[c.fmt],
                        intermediate: true,
                    }),
                    new Promise((_, rechaza) => setTimeout(() => rechaza(new Error('COLGADO')), TIMEOUT_MS)),
                ]);
                const dur = await ff.probeDuration(salida);
                comprobar(`${c.n} imagenes en ${c.fmt} -> duracion exacta (${dur.toFixed(3)} s de ${c.dur})`,
                    Math.abs(dur - c.dur) < 0.12, `desvio ${(dur - c.dur).toFixed(3)} s`);
            } catch (err) {
                comprobar(`${c.n} imagenes en ${c.fmt}`, false, err.message);
            }
        }
    }

    /* 12. CODIFICADORES. Lo importante no es cual gane, sino que lo que se
           declare disponible ARRANQUE de verdad: elegir uno que no existe hace
           que el montaje muera a mitad, con horas ya invertidas. */
    {
        const codecs = require('./server/codecs');
        const info = codecs.resumen();

        comprobar('detecta al menos un codificador', info.codecs.some((c) => c.disponible),
            JSON.stringify(info.codecs.map((c) => c.id + ':' + c.disponible)));
        comprobar('libx264 siempre esta (es el plan B universal)',
            info.codecs.some((c) => c.id === 'libx264' && c.disponible));
        comprobar('el automatico es uno de los disponibles',
            info.codecs.some((c) => c.id === info.automatico.id && c.disponible), info.automatico.id);

        const fin = codecs.elegir({ render: { encoder: 'auto', crf: 19 } }, false);
        comprobar('elegir() devuelve -c:v y una calidad', fin.args[0] === '-c:v' && fin.args.length >= 3, fin.args.join(' '));

        /* Pedir uno que no existe NO debe reventar: se cae al automatico. */
        const raro = codecs.elegir({ render: { encoder: 'codec_que_no_existe', crf: 19 } }, false);
        comprobar('un codificador inexistente cae al automatico sin romper',
            Boolean(raro.id) && raro.id !== 'codec_que_no_existe' && Boolean(raro.aviso), raro.id + ' · ' + raro.aviso);

        const p = codecs.paralelismo({ render: {} }, fin);
        comprobar('el paralelismo es al menos 1 y respeta el techo del codificador',
            p >= 1 && (fin.maxParalelo === 0 || p <= fin.maxParalelo), 'paralelo=' + p + ' techo=' + fin.maxParalelo);
        comprobar('se puede fijar a mano', codecs.paralelismo({ render: { paralelo: 2 } }, fin) === 2);
    }

    /* 13. REVISION PREVIA. Es lo que evita descubrir despues de ocho horas
           que catorce planos salieron en negro. */
    {
        const revision = require('./server/revision');

        const listo = revision.revisar({
            shots: [
                { key: '1.1', selectedImage: 'x.jpg', voiceFile: 'v.mp3', narration: ['Hola.'] },
            ],
        });
        /* Los ficheros no existen, asi que tiene que quejarse: eso es
           EXACTAMENTE lo que se quiere. */
        comprobar('detecta ficheros que el proyecto cree tener y no estan', !listo.ok, JSON.stringify(listo.resumen));

        const vacio = revision.revisar({ shots: [] });
        comprobar('un episodio sin planos es grave', !vacio.ok && vacio.problemas.some((p) => p.clave === 'sin-planos'));

        const sinNada = revision.revisar({ shots: [{ key: '1.1', narration: ['Hola.'] }] });
        comprobar('plano sin imagen -> grave', sinNada.problemas.some((p) => p.clave === 'sin-imagen' && p.nivel === 'grave'));
        comprobar('plano con texto y sin voz -> grave', sinNada.problemas.some((p) => p.clave === 'sin-voz' && p.nivel === 'grave'));

        const generadasSinElegir = revision.revisar({
            shots: [{ key: '1.1', narration: [], images: [{ file: 'a.jpg' }, { file: 'b.jpg' }] }],
        });
        comprobar('imagenes generadas pero ninguna elegida -> grave (el material ya esta pagado)',
            generadasSinElegir.problemas.some((p) => p.clave === 'sin-elegir' && p.nivel === 'grave'));

        const cabecera = revision.revisar({ shots: [{ key: '1.1', selectedImage: null, narration: [] }] });
        comprobar('un plano sin narracion es una NOTA, no un fallo',
            cabecera.problemas.some((p) => p.clave === 'sin-texto' && p.nivel === 'nota'));

        comprobar('paraLog devuelve una linea por problema',
            revision.paraLog(sinNada).length === sinNada.problemas.length);
    }

    /* 14. CACHE DE SEGMENTOS. Es de lo mas peligroso del programa: una cache
           mal invalidada entrega un episodio con un plano viejo y NADIE se
           entera, porque el video sale entero y sin errores. Asi que lo que se
           comprueba es que la huella CAMBIE ante cualquier cosa que cambie el
           resultado. */
    {
        const cache = require('./server/cachemontaje');
        const codecA = { args: ['-c:v', 'libx264', '-crf', '19'] };
        const codecB = { args: ['-c:v', 'h264_qsv', '-global_quality', '19'] };

        const foto = path.join(TMP, 'cache-a.jpg');
        execFileSync(ff.FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
            '-f', 'lavfi', '-i', 'color=c=navy:size=640x360:duration=1:rate=1', '-frames:v', '1', foto]);

        const base = {
            shot: { camera: 'dolly-in', kind: 'photo' },
            duration: 8,
            source: { type: 'image', file: foto },
            settings: { render: { fps: 30, fit: 'auto', kenBurns: true, kenBurnsZoom: 1.16, transition: 'fade', transitionDuration: 0.18, imageFade: 0.8 } },
            formato: ff.FORMATOS.horizontal,
            codec: codecA,
            intermediate: true,
        };
        const h = (cambios) => cache.huellaVideo(Object.assign({}, base, cambios));
        const original = h({});

        comprobar('la misma entrada da la misma huella', h({}) === original);

        const distinto = {
            'otra duracion': { duration: 9 },
            'otra camara': { shot: { camera: 'pan left', kind: 'photo' } },
            'otro lienzo': { formato: ff.FORMATOS.vertical },
            'otro codificador': { codec: codecB },
            'paso final en vez de intermedio': { intermediate: false },
            'otro encaje': { settings: { render: Object.assign({}, base.settings.render, { fit: 'cover' }) } },
            'otro zoom': { settings: { render: Object.assign({}, base.settings.render, { kenBurnsZoom: 1.4 }) } },
            'otro fundido entre imagenes': { settings: { render: Object.assign({}, base.settings.render, { imageFade: 1.5 }) } },
            'sin Ken Burns': { settings: { render: Object.assign({}, base.settings.render, { kenBurns: false }) } },
            'otros fps': { settings: { render: Object.assign({}, base.settings.render, { fps: 25 }) } },
            'sin material': { source: null },
        };
        for (const [que, cambio] of Object.entries(distinto)) {
            comprobar(`la huella cambia con: ${que}`, h(cambio) !== original, h(cambio) + ' vs ' + original);
        }

        /* Y con el fichero: si la imagen se regenera, cambia el tamano o la
           fecha, y la huella tiene que enterarse. */
        const antes = h({});
        execFileSync(ff.FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
            '-f', 'lavfi', '-i', 'color=c=crimson:size=1280x720:duration=1:rate=1', '-frames:v', '1', foto]);
        comprobar('la huella cambia si la imagen de origen cambia', h({}) !== antes);

        /* Varias imagenes: cambiar el ORDEN tiene que cambiar la huella, porque
           el video sale distinto. */
        const foto2 = path.join(TMP, 'cache-b.jpg');
        execFileSync(ff.FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
            '-f', 'lavfi', '-i', 'color=c=darkgreen:size=640x360:duration=1:rate=1', '-frames:v', '1', foto2]);
        const orden1 = h({ source: { type: 'imagenes', files: [foto, foto2] } });
        const orden2 = h({ source: { type: 'imagenes', files: [foto2, foto] } });
        comprobar('la huella cambia si se reordenan las imagenes del plano', orden1 !== orden2);

        /* El manifiesto: guardar, leer, y rechazar lo que ya no vale. */
        const bd = path.join(TMP, 'cachedir');
        fs.mkdirSync(bd, { recursive: true });
        const m = cache.leer(bd);
        comprobar('un manifiesto que no existe sale vacio', Object.keys(m.video).length === 0);

        const seg = path.join(bd, 'seg_001.mp4');
        fs.writeFileSync(seg, Buffer.alloc(5000));
        cache.anotar(m, 'video', 0, original, seg);
        cache.guardar(bd, m);

        const releido = cache.leer(bd);
        comprobar('el manifiesto se guarda y se relee', cache.sirve(bd, releido, 'video', 0, original) === seg);
        comprobar('con otra huella NO se reutiliza', cache.sirve(bd, releido, 'video', 0, 'otra') === null);

        /* Un fichero diminuto es lo que deja un montaje cortado a media
           codificacion: reutilizarlo tumbaria el concatenado mucho despues. */
        fs.writeFileSync(seg, Buffer.alloc(10));
        comprobar('un segmento truncado NO se reutiliza', cache.sirve(bd, cache.leer(bd), 'video', 0, original) === null);

        fs.unlinkSync(seg);
        comprobar('un segmento borrado NO se reutiliza', cache.sirve(bd, cache.leer(bd), 'video', 0, original) === null);

        /* La limpieza conserva lo vigente y tira lo demas. */
        const vivo = path.join(bd, 'seg_002.mp4');
        const muerto = path.join(bd, 'video.mp4');
        fs.writeFileSync(vivo, Buffer.alloc(5000));
        fs.writeFileSync(muerto, Buffer.alloc(5000));
        const res = cache.limpiar(bd, [vivo]);
        comprobar('limpiar conserva lo vigente', fs.existsSync(vivo));
        comprobar('limpiar tira los intermedios grandes', !fs.existsSync(muerto) && res.borrados >= 1);
        comprobar('limpiar NUNCA borra el manifiesto', fs.existsSync(path.join(bd, 'montaje.json')));

        /* Huella de audio. */
        const ha = cache.huellaAudio({ voiceFile: null, duration: 8, padStart: 0.35, soundFile: null, soundVolume: 0.18 });
        const hb = cache.huellaAudio({ voiceFile: null, duration: 8, padStart: 0.9, soundFile: null, soundVolume: 0.18 });
        comprobar('la huella de audio cambia con el silencio inicial', ha !== hb);
    }

    /* 15. ESTIMACION DE TIEMPO. */
    {
        const estimar = require('./server/estimar');

        comprobar('reloj() dice minutos', /minutos/.test(estimar.reloj(600)), estimar.reloj(600));
        comprobar('reloj() dice horas', /hora/.test(estimar.reloj(7200)), estimar.reloj(7200));
        comprobar('reloj() con poco tiempo no dice "0 minutos"', !/^0 /.test(estimar.reloj(30)), estimar.reloj(30));

        const gpu = estimar.estimar({
            codec: { id: 'h264_qsv', tipo: 'gpu' }, formato: ff.FORMATOS.horizontal,
            conQuemado: false, segundosVideo: 1600, paralelo: 3,
        });
        const cpu = estimar.estimar({
            codec: { id: 'libx264', tipo: 'cpu' }, formato: ff.FORMATOS.horizontal,
            conQuemado: false, segundosVideo: 1600, paralelo: 3,
        });
        comprobar('sin historico, estimar la GPU mas rapida que la CPU', gpu.segundos < cpu.segundos,
            gpu.texto + ' vs ' + cpu.texto);
        comprobar('sin historico se marca como no medido', gpu.medido === false);

        const quemado = estimar.estimar({
            codec: { id: 'libx264', tipo: 'cpu' }, formato: ff.FORMATOS.horizontal,
            conQuemado: true, segundosVideo: 1600, paralelo: 3,
        });
        comprobar('quemar rotulos sube la estimacion', quemado.segundos > cpu.segundos);

        const conCache = estimar.estimar({
            codec: { id: 'libx264', tipo: 'cpu' }, formato: ff.FORMATOS.horizontal,
            conQuemado: false, segundosVideo: 1600, paralelo: 3, yaHechos: 1200,
        });
        comprobar('lo ya montado descuenta de la estimacion', conCache.segundos < cpu.segundos / 3);

        const nada = estimar.estimar({
            codec: { id: 'libx264', tipo: 'cpu' }, formato: ff.FORMATOS.horizontal,
            conQuemado: false, segundosVideo: 1600, paralelo: 3, yaHechos: 99999,
        });
        comprobar('si ya esta todo montado, la estimacion es cero', nada.segundos === 0);
    }

    /* 16. RITMO Y SILENCIOS. */
    {
        const src = fs.readFileSync(path.join(__dirname, 'server', 'studio.js'), 'utf8');
        const partes = [/const RITMOS = \{[\s\S]*?\n\}/, /function factorRitmo[\s\S]*?\n\}/, /function pausasDe[\s\S]*?\n\}/]
            .map((re) => (re.exec(src) || [''])[0]);
        comprobar('el ritmo y las pausas siguen en studio.js', partes.every(Boolean));

        const m = new Function(partes.join(';') + '; return { factorRitmo, pausasDe, RITMOS };')();
        const aj = (ritmo) => ({ render: { padStart: 0.35, padEnd: 0.6, ritmo } });

        const agil = m.pausasDe({}, aj('agil'));
        const normal = m.pausasDe({}, aj('normal'));
        const solemne = m.pausasDe({}, aj('solemne'));
        comprobar('agil deja menos silencio que normal', agil.antes < normal.antes && agil.despues < normal.despues);
        comprobar('solemne deja mas que normal', solemne.antes > normal.antes && solemne.despues > normal.despues);
        comprobar('un ritmo desconocido cae en normal',
            m.pausasDe({}, aj('loquesea')).antes === normal.antes);

        const propio = m.pausasDe({ pausaAntes: 2.5, pausaDespues: 0 }, aj('agil'));
        comprobar('la pausa de un plano manda sobre el ritmo', propio.antes === 2.5 && propio.despues === 0);
        comprobar('un valor absurdo se topa', m.pausasDe({ pausaAntes: 999 }, aj('normal')).antes === 10);
        comprobar('un valor negativo se topa a cero', m.pausasDe({ pausaAntes: -5 }, aj('normal')).antes === 0);
    }

    /* 17. PLANOS QUE SE HACEN ETERNOS. */
    {
        const revision = require('./server/revision');
        const rev = revision.revisar({
            shots: [
                { key: '1.1', selectedImages: ['a.jpg'], voiceDuration: 150, narration: ['x'], voiceFile: 'v.mp3' },
                { key: '1.2', selectedImages: ['a.jpg', 'b.jpg', 'c.jpg'], voiceDuration: 150, narration: ['x'], voiceFile: 'v.mp3' },
                { key: '1.3', selectedImages: ['a.jpg'], voiceDuration: 20, narration: ['x'], voiceFile: 'v.mp3' },
                { key: '1.4', selectedVideo: 'c.mp4', voiceDuration: 200, narration: ['x'], voiceFile: 'v.mp3' },
            ],
        });
        const p = rev.problemas.find((x) => x.clave === 'plano-largo');
        comprobar('avisa del plano largo con una sola imagen', Boolean(p) && p.nivel === 'aviso');
        comprobar('solo marca el que lo merece', Boolean(p) && p.planos.length === 1 && /1\.1/.test(p.planos[0]),
            p ? JSON.stringify(p.planos) : 'no hay aviso');
        comprobar('un plano largo con VARIAS imagenes no se marca', Boolean(p) && !/1\.2/.test(p.planos.join()));
        comprobar('un CLIP largo no se marca (ya se mueve solo)', Boolean(p) && !/1\.4/.test(p.planos.join()));
        comprobar('el resumen trae la duracion total', rev.resumen.duracion === 520, String(rev.resumen.duracion));
    }

    /* 18. SONORIDAD. YouTube normaliza todo a unos -14 LUFS: si el episodio
           sale mas bajo, la plataforma lo sube y con el sube el ruido de fondo.
           Dejarlo ya en su sitio suena mejor que dejar que lo hagan ellos. */
    {
        comprobar('la cadena de sonoridad apunta a -14 LUFS por defecto',
            /I=-14/.test(ff.cadenaSonoridad({})), String(ff.cadenaSonoridad({})));
        comprobar('deja margen de pico para el recodificado a AAC',
            /TP=-1\.5/.test(ff.cadenaSonoridad({})), String(ff.cadenaSonoridad({})));
        comprobar('se puede desactivar', ff.cadenaSonoridad({ loudnorm: false }) === null);
        comprobar('se puede cambiar el objetivo', /I=-16/.test(ff.cadenaSonoridad({ loudnormI: -16 })));
        comprobar('un objetivo positivo (imposible en LUFS) cae al de por defecto',
            /I=-14/.test(ff.cadenaSonoridad({ loudnormI: 5 })));
    }

    /* 19. KEN BURNS SUAVE. El movimiento era lineal: arrancaba de golpe y
           paraba en seco. Una camara de verdad acelera y frena. */
    {
        const suave = ff.kenBurnsFilter('zoomin', 300, 1920, 1080, 1.16, true);
        const lineal = ff.kenBurnsFilter('zoomin', 300, 1920, 1080, 1.16, false);

        comprobar('la curva suave usa el coseno', /cos\(PI\*on\//.test(suave), suave.slice(0, 90));
        comprobar('la lineal no', !/cos\(/.test(lineal));
        comprobar('se puede volver a la lineal', suave !== lineal);

        /* NINGUNA expresion puede llevar comas: el filtergraph las usa de
           separador y habria que escaparlas por todas partes. */
        const expresiones = suave.match(/[zxy]='[^']*'/g) || [];
        comprobar('ninguna expresion lleva comas dentro',
            expresiones.length > 0 && expresiones.every((e) => !e.includes(',')), expresiones.join(' | '));

        /* Y tiene que empezar en 0 y acabar en 1, o el encuadre inicial y el
           final cambiarian respecto al movimiento lineal. */
        const curva = (on, n) => (1 - Math.cos(Math.PI * on / n)) / 2;
        comprobar('la curva vale 0 al empezar', Math.abs(curva(0, 299)) < 1e-9);
        comprobar('la curva vale 1 al acabar', Math.abs(curva(299, 299) - 1) < 1e-9);
        comprobar('y va siempre hacia adelante',
            [0, 50, 120, 200, 299].every((v, i, a) => i === 0 || curva(a[i], 299) > curva(a[i - 1], 299)));
    }

    /* 20. RECORTE DEL SILENCIO INICIAL de las locuciones. */
    {
        const F = (n) => path.join(TMP, n);
        execFileSync(ff.FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
            '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=0.8',
            '-f', 'lavfi', '-i', 'sine=f=300:d=1.5:r=44100',
            '-filter_complex', '[0][1]concat=n=2:v=0:a=1', F('sil_con.wav')]);
        execFileSync(ff.FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
            '-f', 'lavfi', '-i', 'sine=f=300:d=1.5:r=44100', F('sil_sin.wav')]);
        /* Con la pausa EN MEDIO: es una pausa del locutor y hay que respetarla. */
        execFileSync(ff.FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
            '-f', 'lavfi', '-i', 'sine=f=300:d=0.6:r=44100',
            '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=0.5',
            '-f', 'lavfi', '-i', 'sine=f=300:d=0.6:r=44100',
            '-filter_complex', '[0][1][2]concat=n=3:v=0:a=1', F('sil_medio.wav')]);

        const con = await ff.silencioInicial(F('sil_con.wav'));
        comprobar(`detecta 0,8 s de silencio al principio (${con.toFixed(2)} s)`, Math.abs(con - 0.8) < 0.1);
        comprobar('no ve silencio donde no lo hay', (await ff.silencioInicial(F('sil_sin.wav'))) === 0);
        comprobar('NO toca una pausa a mitad de frase', (await ff.silencioInicial(F('sil_medio.wav'))) === 0);
        comprobar('un fichero que no existe da 0', (await ff.silencioInicial(F('sil_nada.wav'))) === 0);

        /* Y el recorte de verdad: el fichero tiene que quedar mas corto. */
        const antes = await ff.probeDuration(F('sil_con.wav'));
        const quitado = await ff.recortarSilencioInicial(F('sil_con.wav'));
        const despues = await ff.probeDuration(F('sil_con.wav'));
        comprobar(`recorta de verdad (${antes.toFixed(2)} s -> ${despues.toFixed(2)} s)`,
            quitado > 0.5 && despues < antes - 0.5);
        comprobar('y no deja el audio en nada', despues > 1);
        comprobar('sobre uno ya recortado no vuelve a recortar',
            (await ff.recortarSilencioInicial(F('sil_con.wav'))) === 0);
    }

    /* 21. BORRADOR. Sin bajar tambien la resolucion del Ken Burns apenas
           ganaba tiempo, porque el zoompan seguia moviendo los mismos pixeles:
           medido, 14,4 s contra 13,6 s. Con ella, 8,3 s contra 3,9 s. */
    {
        const img = path.join(TMP, 'borr.jpg');
        execFileSync(ff.FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
            '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:duration=1:rate=1', '-frames:v', '1', img]);

        const tiempos = {};
        for (const [nombre, extra] of [['bueno', {}], ['borrador', { borrador: true }]]) {
            const bd = path.join(TMP, 'borr_' + nombre);
            fs.mkdirSync(bd, { recursive: true });
            const t0 = Date.now();
            const salida = await ff.renderShotVideo({
                shot: { kind: 'photo', camera: 'dolly-in' },
                duration: 6, index: 0,
                source: { type: 'image', file: img, aspect: 16 / 9 },
                buildDir: bd,
                settings: { render: Object.assign(AJUSTES('auto').render, extra) },
                formato: ff.FORMATOS.vertical,
                intermediate: true,
            });
            tiempos[nombre] = {
                seg: (Date.now() - t0) / 1000,
                dur: await ff.probeDuration(salida),
                lado: await ff.probeAspect(salida),
                bytes: fs.statSync(salida).size,
            };
        }

        /* Se comprueba el TAMANO, no el reloj. Medir tiempo aqui era una prueba
           fragil: en dos nucleos, con otra cosa corriendo, el borrador podia
           salir igual de lento por casualidad y el fallo no significaba nada.
           Lo que si es determinista es que salga a menos resolucion y ocupe
           menos, que es de donde viene la velocidad. */
        comprobar(`el borrador ocupa mucho menos (${(tiempos.borrador.bytes / 1024).toFixed(0)} KB vs ${(tiempos.bueno.bytes / 1024).toFixed(0)} KB)`,
            tiempos.borrador.bytes < tiempos.bueno.bytes * 0.6);
        console.log(`      (tiempos observados: borrador ${tiempos.borrador.seg.toFixed(1)} s · bueno ${tiempos.bueno.seg.toFixed(1)} s)`);
        /* Y lo MAS importante: aunque sea un borrador, la duracion tiene que
           ser la misma, o el ritmo que se ve no seria el que va a salir. */
        comprobar(`el borrador dura EXACTAMENTE lo mismo (${tiempos.borrador.dur.toFixed(3)} s)`,
            Math.abs(tiempos.borrador.dur - 6) < 0.08 && Math.abs(tiempos.bueno.dur - 6) < 0.08);
    }

    /* 22. ENCAJE POR PLANO. */
    {
        const img = path.join(TMP, 'fitplano.jpg');
        execFileSync(ff.FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
            '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:duration=1:rate=1', '-frames:v', '1', img]);

        const bd = path.join(TMP, 'fitplano');
        fs.mkdirSync(bd, { recursive: true });
        /* Ajustes dicen "blur", el plano dice "pad": tiene que mandar el plano. */
        const salida = await ff.renderShotVideo({
            shot: { kind: 'photo', camera: 'dolly-in', fit: 'pad' },
            duration: 3, index: 0,
            source: { type: 'image', file: img, aspect: 16 / 9 },
            buildDir: bd,
            settings: { render: Object.assign(AJUSTES('blur').render, { fit: 'blur' }) },
            formato: ff.FORMATOS.vertical,
            intermediate: true,
        });
        const dur = await ff.probeDuration(salida);
        comprobar('un plano con encaje propio se monta y dura lo que debe', Math.abs(dur - 3) < 0.08);
    }

    /* 23. AVISO DE LOCUCION MUDA. Un audio que existe pero no suena deja el
           plano en silencio SIN que nada falle: el video sale entero. */
    {
        const revision = require('./server/revision');
        comprobar('el aviso de audio mudo existe en el modulo',
            /audio-mudo/.test(fs.readFileSync(path.join(__dirname, 'server', 'revision.js'), 'utf8')));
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
