/**
 * doctor.js — comprobacion del entorno: ffmpeg, claves, guion y parseo.
 * Ejecutar con:  npm run doctor
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const config = require('./config');
const ff = require('./ffmpeg');
const parser = require('./parser');

(async () => {
    let problems = 0;
    const line = (icon, text) => console.log('  ' + icon + '  ' + text);

    console.log('\n=== GENERADOR DE CONTENIDO — revision del entorno ===\n');

    line('•', 'Node: ' + process.version);

    const tools = await ff.checkTools();
    if (tools.ok) {
        line('OK', 'ffmpeg: ' + tools.version);
    } else {
        problems++;
        line('!!', 'ffmpeg NO funciona: ' + tools.error);
        line('  ', 'Solucion: ejecuta "npm install" dentro de generador-de-contenido.');
    }

    console.log('');
    const keys = config.keyStatus();
    for (const [provider, info] of Object.entries(keys)) {
        line(info.present ? 'OK' : '--', `${provider.padEnd(12)} ${info.env}${info.present ? '' : '  (vacia)'}`);
    }
    if (!Object.values(keys).some((k) => k.present)) {
        problems++;
        console.log('\n  !!  No hay ninguna clave. Copia .env.example a .env y rellena al menos una.');
    }

    console.log('');
    const dir = config.getSettings().sourceDir;
    const guion = path.join(dir, '01_GUION_YOUTUBE.md');
    if (!fs.existsSync(guion)) {
        problems++;
        line('!!', 'No encuentro 01_GUION_YOUTUBE.md en ' + dir);
        line('  ', 'Cambia la carpeta del guion en la pantalla de Ajustes.');
    } else {
        try {
            const proj = parser.importProject(dir);
            const shots = proj.episodes.reduce((a, e) => a + e.shots.length, 0);
            const voice = proj.episodes.reduce((a, e) => a + e.shots.reduce((b, s) => b + s.narration.length, 0), 0);
            line('OK', `Guion leido: ${proj.episodes.length} episodios, ${shots} planos, ${voice} bloques de voz`);
            for (const ep of proj.episodes) {
                const sinPrompt = ep.shots.filter((s) => !s.imagePrompt).length;
                line('  ', `EP${String(ep.n).padStart(2, '0')}  ${String(ep.shots.length).padStart(2)} planos · ${String(ep.wordCount).padStart(4)} palabras · ~${Math.round(ep.wordCount / 140)} min` + (sinPrompt ? `  (${sinPrompt} sin prompt!)` : ''));
            }
        } catch (err) {
            problems++;
            line('!!', 'Fallo al leer el guion: ' + err.message);
        }
    }

    console.log('');
    console.log(problems ? `  Resultado: ${problems} problema(s) que resolver.\n` : '  Resultado: todo listo. Arranca con "npm start".\n');
    process.exit(problems ? 1 : 0);
})();
