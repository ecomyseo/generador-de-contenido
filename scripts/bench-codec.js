/**
 * bench-codec.js — mide QUE codificador conviene en ESTA maquina.
 *
 * No hay una respuesta universal: depende de la CPU, de si hay GPU y de que
 * driver este instalado. Este script prueba los que de verdad arrancan aqui,
 * mide cuanto tardan y CUANTA CALIDAD PIERDEN, y saca una tabla.
 *
 * La calidad se mide con VMAF, que es la metrica de Netflix y la unica que se
 * parece a lo que ve una persona. PSNR y SSIM premian cosas que el ojo no nota.
 * Referencia rapida de VMAF: 95+ es indistinguible, 90+ es muy bueno, por
 * debajo de 80 se empieza a ver.
 *
 *   node scripts/bench-codec.js                      con material sintetico
 *   node scripts/bench-codec.js ruta/al/video.mp4    con material tuyo (mejor)
 *   node scripts/bench-codec.js video.mp4 20         20 segundos en vez de 10
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { FFMPEG } = require('../server/ffmpeg');

const TMP = path.join(os.tmpdir(), 'gc-bench-codec');
const SEG = Number(process.argv[3]) || 10;
const FUENTE = process.argv[2] || null;

/* Candidatos, del mas comun al mas exotico. `args` son los parametros de
   calidad de cada uno: NO son equivalentes entre si, cada familia tiene su
   propia escala, y por eso hay que medir en vez de suponer. */
const CANDIDATOS = [
    { id: 'libx264-veryfast', enc: 'libx264', args: ['-preset', 'veryfast', '-crf', '20'], nota: 'CPU · lo que usa el paso intermedio' },
    { id: 'libx264-medium', enc: 'libx264', args: ['-preset', 'medium', '-crf', '19'], nota: 'CPU · lo que usa la entrega final' },
    { id: 'libx264-slow', enc: 'libx264', args: ['-preset', 'slow', '-crf', '19'], nota: 'CPU · mas lento, algo mejor' },
    { id: 'h264_qsv', enc: 'h264_qsv', args: ['-preset', 'medium', '-global_quality', '20'], nota: 'GPU Intel (Quick Sync)' },
    { id: 'h264_qsv-rapido', enc: 'h264_qsv', args: ['-preset', 'veryfast', '-global_quality', '22'], nota: 'GPU Intel, al maximo' },
    { id: 'h264_nvenc', enc: 'h264_nvenc', args: ['-preset', 'p4', '-cq', '22'], nota: 'GPU NVIDIA' },
    { id: 'h264_amf', enc: 'h264_amf', args: ['-quality', 'balanced', '-qp_i', '22', '-qp_p', '22'], nota: 'GPU AMD' },
    { id: 'h264_mf', enc: 'h264_mf', args: ['-rate_control', 'quality', '-quality', '70'], nota: 'Media Foundation (Windows)' },
    { id: 'libx265', enc: 'libx265', args: ['-preset', 'fast', '-crf', '24'], nota: 'CPU · HEVC, ficheros mas pequenos' },
    { id: 'hevc_qsv', enc: 'hevc_qsv', args: ['-preset', 'medium', '-global_quality', '24'], nota: 'GPU Intel · HEVC' },
    { id: 'hevc_nvenc', enc: 'hevc_nvenc', args: ['-preset', 'p4', '-cq', '26'], nota: 'GPU NVIDIA · HEVC' },
];

function ff(args, { silencioso = true } = {}) {
    return spawnSync(FFMPEG, args, {
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
        stdio: silencioso ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    });
}

/** Arranca este codificador aqui de verdad? */
function funciona(enc, args) {
    const r = ff(['-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'testsrc2=size=640x360:duration=0.4:rate=25',
        '-c:v', enc, ...args, '-f', 'null', '-']);
    /* Se mira el CODIGO DE SALIDA, no si escribio algo en stderr: x265 y algun
       otro escriben su version por ahi aunque todo haya ido bien, y mirando el
       texto se descartaban codificadores perfectamente validos. */
    return r.status === 0;
}

/** VMAF de `prueba` contra `original`. Null si no se puede medir. */
function vmaf(original, prueba) {
    const log = path.join(TMP, 'vmaf.json');
    const r = ff(['-hide_banner', '-loglevel', 'error',
        '-i', prueba, '-i', original,
        '-lavfi', `[0:v]setpts=PTS-STARTPTS[d];[1:v]setpts=PTS-STARTPTS[r];[d][r]libvmaf=log_fmt=json:log_path=${log.replace(/\\/g, '/').replace(/:/g, '\\:')}`,
        '-f', 'null', '-']);
    if (r.status !== 0 || !fs.existsSync(log)) {
        return null;
    }
    try {
        const j = JSON.parse(fs.readFileSync(log, 'utf8'));
        return j.pooled_metrics?.vmaf?.mean ?? j.VMAF_score ?? null;
    } catch (err) {
        return null;
    }
}

function reloj(s) {
    return s < 60 ? s.toFixed(1) + ' s' : Math.floor(s / 60) + ' min ' + Math.round(s % 60) + ' s';
}

/* ------------------------------------------------------------------ main -- */

fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

const original = path.join(TMP, 'original.mp4');

console.log('\n=== QUE CODIFICADOR CONVIENE EN ESTA MAQUINA ===\n');
console.log(`  CPU      : ${os.cpus().length} nucleos · ${(os.cpus()[0] || {}).model || 'desconocida'}`);
console.log(`  Muestra  : ${SEG} s a 1920x1080 · 30 fps`);

if (FUENTE && fs.existsSync(FUENTE)) {
    console.log(`  Material : ${path.basename(FUENTE)}\n`);
    execFileSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-t', String(SEG), '-i', FUENTE,
        '-vf', 'scale=1920:1080,fps=30', '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '14', original]);
} else {
    /* Sin material propio se fabrica algo CON MOVIMIENTO y con degradados: un
       patron plano y quieto sale bien con cualquier codificador y no distingue
       nada, que es el error clasico de estos bancos de pruebas. */
    console.log('  Material : sintetico (pasale un .mp4 tuyo para medir mejor)\n');
    execFileSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', `testsrc2=size=1920x1080:duration=${SEG}:rate=30`,
        '-f', 'lavfi', '-i', `life=size=480x270:mold=10:rate=30:ratio=0.1:death_color=#404040:life_color=#a0c0ff`,
        '-filter_complex', '[1:v]scale=1920:1080[l];[0:v][l]blend=all_mode=screen:all_opacity=0.5,noise=alls=6:allf=t+u',
        '-t', String(SEG), '-c:v', 'libx264', '-preset', 'medium', '-crf', '14', original]);
}

const mbOriginal = fs.statSync(original).size / 1048576;
console.log(`  Referencia sin comprimir apenas: ${mbOriginal.toFixed(1)} MB\n`);

const filas = [];
for (const c of CANDIDATOS) {
    process.stdout.write(`  probando ${c.id.padEnd(18)}`);
    if (!funciona(c.enc, c.args)) {
        console.log(' no disponible aqui');
        continue;
    }
    const salida = path.join(TMP, c.id + '.mp4');
    const t0 = Date.now();
    const r = ff(['-y', '-hide_banner', '-loglevel', 'error', '-i', original,
        '-c:v', c.enc, ...c.args, '-pix_fmt', 'yuv420p', salida]);
    const segundos = (Date.now() - t0) / 1000;
    if (r.status !== 0 || !fs.existsSync(salida)) {
        console.log(' fallo al codificar');
        continue;
    }
    const mb = fs.statSync(salida).size / 1048576;
    const q = vmaf(original, salida);
    filas.push({ ...c, segundos, mb, vmaf: q, x: SEG / segundos });
    console.log(` ${reloj(segundos).padStart(8)}  VMAF ${q === null ? ' n/d ' : q.toFixed(1)}`);
}

if (!filas.length) {
    console.log('\n  Ningun codificador ha funcionado. Algo raro pasa con ffmpeg.\n');
    process.exit(1);
}

filas.sort((a, b) => a.segundos - b.segundos);
const masLento = filas[filas.length - 1];

console.log('\n\n  RESULTADOS (ordenados por velocidad)\n');
console.log('  ' + 'codificador'.padEnd(19) + 'tiempo'.padStart(9) + 'x tiempo real'.padStart(15)
    + 'tamano'.padStart(10) + 'VMAF'.padStart(8) + '   ' + 'que es');
console.log('  ' + '-'.repeat(100));
for (const f of filas) {
    const veredicto = f.vmaf === null ? '' : (f.vmaf >= 95 ? ' indistinguible' : f.vmaf >= 90 ? ' muy bueno' : f.vmaf >= 80 ? ' aceptable' : ' se nota');
    console.log('  ' + f.id.padEnd(19)
        + reloj(f.segundos).padStart(9)
        + (f.x.toFixed(1) + 'x').padStart(15)
        + (f.mb.toFixed(1) + ' MB').padStart(10)
        + (f.vmaf === null ? '   n/d' : f.vmaf.toFixed(1).padStart(8))
        + '   ' + f.nota + veredicto);
}

console.log('\n  EXTRAPOLADO a un episodio de 200 planos de 8 s (unos 27 min de video):\n');
for (const f of filas) {
    const horas = (27 * 60 / SEG) * f.segundos / 3600;
    console.log('  ' + f.id.padEnd(19) + (horas < 1 ? (horas * 60).toFixed(0) + ' min' : horas.toFixed(1) + ' h').padStart(10)
        + '   (solo la codificacion, sin filtros ni Ken Burns)');
}

const mejor = filas.filter((f) => f.vmaf === null || f.vmaf >= 90).sort((a, b) => a.segundos - b.segundos)[0];
if (mejor) {
    console.log(`\n  RECOMENDADO AQUI: ${mejor.id}`);
    console.log(`  El mas rapido de los que mantienen la calidad (VMAF ${mejor.vmaf === null ? 'n/d' : mejor.vmaf.toFixed(1)}),`);
    console.log(`  ${(masLento.segundos / mejor.segundos).toFixed(1)} veces mas rapido que el mas lento de la lista.\n`);
}

fs.rmSync(TMP, { recursive: true, force: true });
