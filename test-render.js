/**
 * test-render.js — prueba del motor de montaje SIN gastar ni un euro de API.
 * Fabrica imagenes y locuciones falsas con ffmpeg y monta el episodio entero.
 * Uso:  node test-render.js [numeroEpisodio]
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const project = require('./server/project');
const studio = require('./server/studio');
const ff = require('./server/ffmpeg');
const config = require('./server/config');

const EP = Number(process.argv[2] || 1);

const COLORS = ['0x1b2a3a', '0x3a2b1b', '0x2a1b3a', '0x1b3a2b', '0x3a1b2b', '0x2b3a1b', '0x1b1b3a', '0x3a3a1b', '0x243447', '0x47342 4'];

(async () => {
    if (!project.exists()) {
        project.importFromSource(config.getSettings().sourceDir);
    }
    const episode = project.getEpisode(EP);
    const imgDir = project.assetDir(EP, 'images');
    const voiceDir = project.assetDir(EP, 'voice');

    console.log(`\nPreparando material de prueba para el episodio ${EP} (${episode.shots.length} planos)...\n`);

    for (let i = 0; i < episode.shots.length; i++) {
        const shot = episode.shots[i];

        /* Imagen de prueba: degradado de color con ruido, 2560x1440 */
        const imgFile = path.join(imgDir, `${shot.id}_TEST.png`);
        if (!fs.existsSync(imgFile)) {
            const color = (COLORS[i % COLORS.length] || '0x223344').replace(/\s/g, '');
            await ff.ffmpeg([
                '-f', 'lavfi', '-i', `color=c=${color}:s=2560x1440`,
                '-f', 'lavfi', '-i', 'nullsrc=s=2560x1440',
                '-filter_complex', '[0:v]noise=alls=18:allf=t+u,vignette[v]',
                '-map', '[v]', '-frames:v', '1', imgFile,
            ]);
        }
        shot.images = [{ file: project.rel(imgFile), provider: 'test', model: 'ffmpeg', prompt: shot.imagePrompt, createdAt: new Date().toISOString() }];
        shot.selectedImage = project.rel(imgFile);
        shot.selectedVideo = null;
        shot.videos = [];

        /* Locucion de prueba: tono de duracion proporcional al texto real */
        const words = shot.narration.join(' ').split(/\s+/).filter(Boolean).length;
        const seconds = words ? Math.max(2, words / 2.33) : 0; // ~140 palabras/min
        if (seconds > 0) {
            const voiceFile = path.join(voiceDir, `${shot.id}_TEST.mp3`);
            if (!fs.existsSync(voiceFile)) {
                await ff.ffmpeg([
                    '-f', 'lavfi', '-i', `sine=frequency=${180 + i * 12}:duration=${seconds.toFixed(2)}`,
                    '-af', 'volume=0.25,tremolo=f=5:d=0.7',
                    '-c:a', 'libmp3lame', '-b:a', '128k', voiceFile,
                ]);
            }
            shot.voiceFile = project.rel(voiceFile);
            shot.voiceDuration = await ff.probeDuration(voiceFile);
        } else {
            shot.voiceFile = null;
            shot.voiceDuration = 0;
        }
        console.log(`  ${shot.key}  ${String(words).padStart(4)} palabras -> voz ${shot.voiceDuration.toFixed(1)}s  · camara: ${ff.cameraMove(shot.camera, i)}`);
    }

    /* Musica de prueba */
    const musicDir = project.assetDir(EP, 'music');
    const musicFile = path.join(musicDir, 'TEST_music.mp3');
    if (!fs.existsSync(musicFile)) {
        await ff.ffmpeg([
            '-f', 'lavfi', '-i', 'anoisesrc=color=brown:duration=200:amplitude=0.5',
            '-af', 'lowpass=f=400,volume=0.6',
            '-c:a', 'libmp3lame', '-b:a', '128k', musicFile,
        ]);
    }
    episode.music = { prompt: 'prueba', file: project.rel(musicFile), provider: 'test' };
    project.save(true);

    const { total } = studio.buildTimeline(episode);
    console.log(`\nDuracion total calculada: ${studio.hms(total)}\nMontando...\n`);

    const started = Date.now();
    const ctx = {
        log: (m) => process.stdout.write('\r    ' + String(m).padEnd(90).slice(0, 90)),
        progress: (p, m) => process.stdout.write(`\r  [${String(Math.round(p)).padStart(3)}%] ${String(m || '').padEnd(80).slice(0, 80)}`),
        isCancelled: () => false,
    };

    const res = await studio.renderEpisode({ epN: EP, ctx, options: { burnTitles: true, burnSubtitles: false } });
    const realDuration = await ff.probeDuration(res.file);

    console.log('\n\n=== RESULTADO ===');
    console.log('  Fichero        : ' + res.file);
    console.log('  Tamano         : ' + (fs.statSync(res.file).size / 1048576).toFixed(1) + ' MB');
    console.log('  Duracion prevista: ' + studio.hms(total) + '  (' + total.toFixed(2) + 's)');
    console.log('  Duracion real    : ' + studio.hms(realDuration) + '  (' + realDuration.toFixed(2) + 's)');
    console.log('  Desfase          : ' + (realDuration - total).toFixed(3) + 's');
    console.log('  Tiempo de montaje: ' + ((Date.now() - started) / 1000).toFixed(1) + 's');
    console.log('  Subtitulos     : ' + res.srt);
    console.log('');

    if (Math.abs(realDuration - total) > 0.5) {
        console.log('  AVISO: el desfase supera 0,5 s — revisar la sincronia.\n');
        process.exit(1);
    }
    console.log('  Sincronia correcta.\n');
})().catch((err) => {
    console.error('\nFALLO: ' + err.message);
    process.exit(1);
});
