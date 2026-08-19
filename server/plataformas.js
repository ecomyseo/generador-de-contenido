/**
 * plataformas.js — limites y duraciones que funcionan en cada red social.
 *
 * OJO: el limite tecnico y la duracion que RINDE son cosas muy distintas.
 * TikTok admite 10 minutos, pero un video de 10 minutos no lo ve nadie. Lo que
 * manda en redes cortas es el porcentaje de gente que llega al final, y eso se
 * desploma con la duracion.
 *
 * Estas cifras cambian: las plataformas suben los limites cada pocos meses.
 * Por eso todas son CONFIGURABLES y aqui solo estan los valores de partida.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const PLATAFORMAS = {
    tiktok: {
        id: 'tiktok',
        name: 'TikTok',
        orientation: 'vertical',
        aspect: '9:16',
        width: 1080,
        height: 1920,
        maxSegundos: 600,          // limite tecnico: 10 minutos
        recomendado: 21,           // lo que mejor rinde: entre 15 y 34 s
        rango: [15, 34],
        maxMB: 500,
        formatos: ['mp4', 'mov'],
        subtitulos: 'quemados',
        zonaSegura: { arriba: 0.10, abajo: 0.20, derecha: 0.14 },
        nota: 'La derecha la tapan los botones de me gusta y compartir; abajo, el texto y el usuario. '
            + 'No pongas nada importante en esas franjas.',
    },
    reels: {
        id: 'reels',
        name: 'Instagram Reels',
        orientation: 'vertical',
        aspect: '9:16',
        width: 1080,
        height: 1920,
        maxSegundos: 180,          // hasta 3 minutos
        recomendado: 15,           // lo que mas alcance da: entre 7 y 30 s
        rango: [7, 30],
        maxMB: 650,
        formatos: ['mp4', 'mov'],
        subtitulos: 'quemados',
        zonaSegura: { arriba: 0.12, abajo: 0.22, derecha: 0.14 },
        nota: 'Instagram recorta la miniatura a 4:5 en el perfil: lo importante, centrado.',
    },
    shorts: {
        id: 'shorts',
        name: 'YouTube Shorts',
        orientation: 'vertical',
        aspect: '9:16',
        width: 1080,
        height: 1920,
        maxSegundos: 180,          // hasta 3 minutos
        recomendado: 30,
        rango: [15, 60],
        maxMB: 1000,
        formatos: ['mp4'],
        subtitulos: 'quemados',
        zonaSegura: { arriba: 0.08, abajo: 0.18, derecha: 0.12 },
        nota: 'Se marca como Short automaticamente si es vertical y dura menos del limite.',
    },
    facebook: {
        id: 'facebook',
        name: 'Facebook Reels',
        orientation: 'vertical',
        aspect: '9:16',
        width: 1080,
        height: 1920,
        maxSegundos: 90,
        recomendado: 20,
        rango: [15, 45],
        maxMB: 650,
        formatos: ['mp4'],
        subtitulos: 'quemados',
        zonaSegura: { arriba: 0.10, abajo: 0.20, derecha: 0.12 },
        nota: 'En Facebook casi todo se ve SIN sonido: los subtitulos no son opcionales.',
    },
    youtube: {
        id: 'youtube',
        name: 'YouTube (video normal)',
        orientation: 'horizontal',
        aspect: '16:9',
        width: 1920,
        height: 1080,
        maxSegundos: 43200,        // 12 horas
        recomendado: 600,
        rango: [480, 1200],
        maxMB: 128000,
        formatos: ['mp4', 'mov', 'mkv'],
        subtitulos: 'srt',         // aqui se suben aparte, no se queman
        nota: 'Sube el .srt como pista de subtitulos en vez de quemarlo: YouTube lo indexa y mejora el SEO.',
    },
    instagram_feed: {
        id: 'instagram_feed',
        name: 'Instagram (publicacion)',
        orientation: 'cuadrado',
        aspect: '1:1',
        width: 1080,
        height: 1080,
        maxSegundos: 60,
        recomendado: 30,
        rango: [15, 60],
        maxMB: 650,
        formatos: ['mp4'],
        subtitulos: 'quemados',
    },
    podcast: {
        id: 'podcast',
        name: 'Podcast (audio)',
        orientation: 'cuadrado',
        aspect: '1:1',
        soloAudio: true,
        maxSegundos: 14400,
        recomendado: 1200,
        rango: [600, 2400],
        maxMB: 500,
        formatos: ['mp3'],
        nota: 'Spotify y Apple leen tu RSS. El MP3 a 128 kbps mono sobra para voz.',
    },
};

/* Ritmo de locucion segun el formato. En un video corto se habla MUCHO mas
   rapido que en un documental: es parte del lenguaje del formato. */
const PALABRAS_POR_MINUTO = {
    corto: 175,       // TikTok, Reels, Shorts
    normal: 150,      // YouTube divulgacion
    documental: 140,  // narracion pausada
};

/**
 * Aire entre planos, segun el ritmo.
 *
 * En un documental el silencio antes y despues de cada frase es la mitad del
 * tono. En un video de 21 segundos es lo contrario: con el margen de documental
 * (0,35 + 0,65 s) ocho planos suman OCHO SEGUNDOS de silencio, casi la mitad
 * del video, y un TikTok de 21 s acaba durando 31. Los cortes van secos.
 */
const MARGENES = {
    corto: { padStart: 0.10, padEnd: 0.22, minShotDuration: 1.2, transitionDuration: 0.18 },
    normal: { padStart: 0.25, padEnd: 0.5, minShotDuration: 2.5, transitionDuration: 0.35 },
    documental: { padStart: 0.35, padEnd: 0.65, minShotDuration: 3.5, transitionDuration: 0.45 },
};

/**
 * Cuantas palabras caben de verdad en esos segundos.
 *
 * No es una regla de tres con las palabras por minuto: hay que descontar el
 * silencio que se anade en cada plano, porque tambien ocupa tiempo en pantalla.
 * Sin descontarlo, todos los videos cortos salen un 40% mas largos de lo pedido.
 */
function palabrasPara(segundos, ritmo = 'normal') {
    const ppm = PALABRAS_POR_MINUTO[ritmo] || PALABRAS_POR_MINUTO.normal;
    const m = MARGENES[ritmo] || MARGENES.normal;
    const aire = planosPara(segundos, ritmo) * (m.padStart + m.padEnd);
    const hablando = Math.max(segundos * 0.5, segundos - aire);
    return Math.max(12, Math.round((hablando / 60) * ppm));
}

/**
 * Cuantos planos pide un video de esa duracion.
 * En corto se cambia de plano cada 2-3 segundos; en documental, cada 25-40.
 */
function planosPara(segundos, ritmo = 'normal') {
    if (ritmo === 'corto') {
        /* Un plano cada 4,5 s, no cada 3. Con uno cada 3 s, un video de 21 s
           salian 7 planos para 55 palabras: SIETE PALABRAS POR PLANO. Con ese
           reparto el modelo no puede escribir una frase entera y devuelve un
           telegrama de fragmentos inconexos ("Las camas altas dan miedo." /
           "A ras de suelo, sin ayuda."). El corte rapido se consigue igual,
           pero cabe una frase de verdad en cada plano. */
        return Math.max(3, Math.min(9, Math.round(segundos / 4.5)));
    }
    if (ritmo === 'normal') {
        return Math.max(4, Math.round(segundos / 25));
    }
    return Math.max(6, Math.round(segundos / 35));
}

/**
 * Comprueba si un video cumple lo que pide una plataforma.
 */
function comprobar(plataforma, { segundos, width, height, bytes, ext }) {
    const p = PLATAFORMAS[plataforma];
    if (!p) {
        return { ok: false, avisos: ['Plataforma desconocida: ' + plataforma] };
    }
    const avisos = [];
    const errores = [];

    if (segundos > p.maxSegundos) {
        errores.push(`Dura ${Math.round(segundos)} s y ${p.name} admite como maximo ${p.maxSegundos} s.`);
    } else if (p.rango && segundos > p.rango[1] * 1.5) {
        avisos.push(`Dura ${Math.round(segundos)} s. En ${p.name} lo que mejor funciona son ${p.rango[0]}-${p.rango[1]} s: `
            + 'a partir de ahi cae mucho la gente que llega al final.');
    }

    if (width && height && !p.soloAudio) {
        const proporcion = width / height;
        const esperada = p.width / p.height;
        if (Math.abs(proporcion - esperada) > 0.02) {
            errores.push(`Es ${width}x${height} y ${p.name} quiere ${p.aspect} (${p.width}x${p.height}). `
                + 'Vuelve a montarlo con esa orientacion.');
        } else if (width < p.width) {
            avisos.push(`Es ${width}x${height}: menos resolucion de la ideal (${p.width}x${p.height}).`);
        }
    }

    if (bytes && p.maxMB && bytes > p.maxMB * 1048576) {
        errores.push(`Pesa ${(bytes / 1048576).toFixed(0)} MB y el limite son ${p.maxMB} MB. `
            + 'Sube el CRF en Ajustes > Montaje para que pese menos.');
    }

    if (ext && p.formatos && !p.formatos.includes(String(ext).replace('.', '').toLowerCase())) {
        errores.push(`Es .${ext} y ${p.name} admite: ${p.formatos.join(', ')}.`);
    }

    if (p.subtitulos === 'quemados') {
        avisos.push('En ' + p.name + ' la mayoria lo vera SIN sonido: comprueba que los subtitulos van quemados.');
    }

    return { ok: errores.length === 0, errores, avisos, plataforma: p };
}

module.exports = { PLATAFORMAS, PALABRAS_POR_MINUTO, MARGENES, palabrasPara, planosPara, comprobar };
