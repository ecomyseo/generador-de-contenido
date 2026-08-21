/**
 * bench-kb.js — cuanto cuesta el Ken Burns segun la resolucion a la que trabaja.
 *
 * El programa hace el zoompan SIEMPRE a 1920x1080, sea cual sea el lienzo de
 * salida. Si la salida es 1080x1920 y la imagen se va a encajar dentro con
 * fondo borroso, el ancho util son 1080: trabajar a 1920 es mover casi el doble
 * de pixeles por cada fotograma para tirar la mitad despues.
 *
 * Esto mide cuanto se gana bajando esa resolucion de trabajo.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { FFMPEG } = require('../server/ffmpeg');

const TMP = path.join(os.tmpdir(), 'gc-bench-kb');
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

const SEG = 10;
const FPS = 30;
const N = SEG * FPS - 1;
const W = 1080;
const H = 1920;          // salida vertical, que es donde mas se nota

const img = path.join(TMP, 'i.jpg');
execFileSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:duration=1:rate=1', '-frames:v', '1', img]);

const par = (n) => Math.round(n / 2) * 2;

function medir(kw, kh) {
    const bw = par(kw * 1.3);
    const bh = par(kh * 1.3);
    const filtro =
        `[0:v]scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},`
        + `zoompan=z='1+0.16*(1-cos(PI*on/${N}))/2':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`
        + `:d=1:s=${kw}x${kh}:fps=${FPS},setsar=1[src];`
        + `[1:v]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,`
        + `gblur=sigma=7,scale=${W}:${H},loop=loop=-1:size=1:start=0,fps=${FPS},setsar=1[bg];`
        + `[src]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];`
        + `[bg][fg]overlay=(W-w)/2:(H-h)/2:shortest=1,format=yuv420p[v]`;

    const salida = path.join(TMP, `o_${kw}x${kh}.mp4`);
    const t0 = Date.now();
    const r = spawnSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error',
        '-loop', '1', '-framerate', String(FPS), '-t', String(SEG), '-i', img,
        '-i', img,
        '-filter_complex', filtro, '-map', '[v]', '-t', String(SEG),
        '-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', '20', salida],
        { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
    const seg = (Date.now() - t0) / 1000;
    if (r.status !== 0) {
        return { seg: null, error: String(r.stderr || '').split('\n')[0] };
    }
    return { seg, mb: fs.statSync(salida).size / 1048576, salida };
}

console.log(`\n=== COSTE DEL KEN BURNS SEGUN SU RESOLUCION DE TRABAJO ===\n`);
console.log(`  Salida ${W}x${H} · ${SEG} s · ${FPS} fps · zoom 1.16 · h264_qsv\n`);

const casos = [
    [1920, 1080, 'lo que hace hoy: siempre 1920x1080'],
    [1440, 810, 'tres cuartos'],
    [1080, 608, 'a medida del ancho de salida'],
    [720, 405, 'dos tercios de eso'],
    [640, 360, 'un tercio (lo que pediria un borrador)'],
];

const filas = [];
for (const [kw, kh, nota] of casos) {
    const r = medir(kw, kh);
    if (r.seg === null) {
        console.log(`  ${(kw + 'x' + kh).padEnd(11)} FALLO: ${r.error}`);
        continue;
    }
    filas.push({ kw, kh, nota, ...r });
    console.log(`  ${(kw + 'x' + kh).padEnd(11)} ${r.seg.toFixed(1).padStart(6)} s   ${r.mb.toFixed(2)} MB   ${nota}`);
}

/* Y cuanta calidad se pierde, medida contra el de mayor resolucion. */
if (filas.length > 1) {
    console.log('\n  Calidad frente al de 1920x1080 (VMAF):\n');
    const ref = filas[0].salida;
    for (const f of filas.slice(1)) {
        const log = path.join(TMP, 'v.json');
        const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error',
            '-i', f.salida, '-i', ref,
            '-lavfi', `[0:v]setpts=PTS-STARTPTS[d];[1:v]setpts=PTS-STARTPTS[r];[d][r]libvmaf=log_fmt=json:log_path=${log.replace(/\\/g, '/').replace(/:/g, '\\:')}`,
            '-f', 'null', '-'], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
        let v = null;
        if (r.status === 0 && fs.existsSync(log)) {
            try { v = JSON.parse(fs.readFileSync(log, 'utf8')).pooled_metrics.vmaf.mean; } catch (e) { /* n/d */ }
        }
        const gana = ((filas[0].seg - f.seg) / filas[0].seg * 100).toFixed(0);
        console.log(`  ${(f.kw + 'x' + f.kh).padEnd(11)} VMAF ${v === null ? ' n/d ' : v.toFixed(1)}   ${gana}% mas rapido`);
    }
}

console.log('');
fs.rmSync(TMP, { recursive: true, force: true });
