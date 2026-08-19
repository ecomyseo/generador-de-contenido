/**
 * idiomas.js — sistema multiidioma del proyecto.
 *
 * La idea: un proyecto tiene UN idioma principal (en el que la IA escribe el
 * guion, que es donde manda el estilo) y una lista de idiomas adicionales a los
 * que se traduce todo lo demas. Cada episodio guarda una VERSION por idioma con
 * su narracion, sus rotulos, su locucion y su montaje.
 *
 * Por que aqui y no en `settings.json`: los idiomas son del PROYECTO. Una serie
 * documental en espanol y un TikTok en ingles conviven, y unos ajustes globales
 * harian que el ultimo proyecto creado le cambiara el idioma a los demas — el
 * mismo fallo que ya paso con la orientacion.
 *
 * PRIORIDAD (lo que pidio el usuario y tiene sentido de produccion):
 *   1. TEXTO   — se genera/traduce siempre, en todos los idiomas elegidos.
 *   2. IMAGEN  — se comparte entre idiomas salvo que lleve texto en pantalla.
 *   3. VOZ     — solo en los idiomas marcados para locutar (cuesta dinero).
 *   4. VIDEO   — solo en los idiomas marcados (lo mas caro de todo).
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const project = require('./project');
const translate = require('./translate');

/** Configuracion de idiomas por defecto de un proyecto nuevo. */
function porDefecto(principal = 'es') {
    return {
        principal,
        adicionales: [],
        /* Que se produce en cada idioma. El principal siempre lleva todo. */
        conVoz: [principal],
        conVideo: [principal],
        conSubtitulos: [principal],
        /* Idioma que se esta VIENDO ahora mismo en el editor. No afecta a lo
           que hay guardado: solo a lo que se pinta en pantalla. */
        viendo: principal,
    };
}

/** Todos los idiomas del proyecto, principal primero y sin repetidos. */
function todos(idiomas) {
    const cfg = idiomas || porDefecto();
    const salida = [cfg.principal];
    for (const l of cfg.adicionales || []) {
        if (l && !salida.includes(l)) {
            salida.push(l);
        }
    }
    return salida;
}

/** Configuracion de idiomas del proyecto abierto (con valores por defecto). */
function del(proyecto) {
    const d = proyecto || project.load();
    if (!d) {
        return porDefecto();
    }
    if (!d.idiomas) {
        d.idiomas = porDefecto();
    }
    // Garantias: el principal nunca puede faltar de las listas de produccion.
    const cfg = d.idiomas;
    for (const clave of ['conVoz', 'conVideo', 'conSubtitulos']) {
        if (!Array.isArray(cfg[clave])) {
            cfg[clave] = [cfg.principal];
        } else if (!cfg[clave].includes(cfg.principal)) {
            cfg[clave] = [cfg.principal].concat(cfg[clave]);
        }
    }
    if (!Array.isArray(cfg.adicionales)) {
        cfg.adicionales = [];
    }
    if (!cfg.viendo || !todos(cfg).includes(cfg.viendo)) {
        cfg.viendo = cfg.principal;
    }
    return cfg;
}

function guardar(cfg) {
    const d = project.load();
    if (!d) {
        return null;
    }
    d.idiomas = Object.assign(del(d), cfg || {});
    // Nunca se admite un principal que no exista en la lista de idiomas.
    if (!translate.IDIOMAS.some((l) => l.code === d.idiomas.principal)) {
        d.idiomas.principal = 'es';
    }
    d.idiomas.adicionales = (d.idiomas.adicionales || [])
        .filter((l) => l !== d.idiomas.principal
            && translate.IDIOMAS.some((x) => x.code === l));
    project.save(true);
    return del(d);
}

/* ------------------------------------------------- versiones por idioma -- */

/**
 * Bloque de contenido de un plano en un idioma concreto.
 *
 * El idioma PRINCIPAL no se duplica: vive en los campos de siempre del plano
 * (`narration`, `titles`, `voiceFile`...). Asi un proyecto de un solo idioma
 * queda exactamente igual que antes y no hay que migrar nada.
 */
function versionPlano(shot, lang, principal) {
    if (lang === principal) {
        return {
            narration: shot.narration || [],
            titles: shot.titles || [],
            voiceFile: shot.voiceFile || null,
            voiceDuration: shot.voiceDuration || 0,
        };
    }
    if (!shot.i18n) {
        shot.i18n = {};
    }
    if (!shot.i18n[lang]) {
        shot.i18n[lang] = { narration: [], titles: [], voiceFile: null, voiceDuration: 0 };
    }
    return shot.i18n[lang];
}

/** Escribe la version de un plano en un idioma. */
function ponerVersionPlano(shot, lang, principal, datos) {
    const v = versionPlano(shot, lang, principal);
    Object.assign(v, datos);
    if (lang === principal) {
        if (datos.narration) { shot.narration = datos.narration; }
        if (datos.titles) { shot.titles = datos.titles; }
        if ('voiceFile' in datos) { shot.voiceFile = datos.voiceFile; }
        if ('voiceDuration' in datos) { shot.voiceDuration = datos.voiceDuration; }
    }
    return v;
}

/** Version de un episodio (titulo, subtitulo, metadatos de YouTube). */
function versionEpisodio(ep, lang, principal) {
    if (lang === principal) {
        return {
            title: ep.title,
            subtitle: ep.subtitle,
            seoTitle: ep.seoTitle,
            youtube: ep.youtube || null,
            outputFile: ep.outputFile || null,
            podcastFile: ep.podcastFile || null,
        };
    }
    if (!ep.i18n) {
        ep.i18n = {};
    }
    if (!ep.i18n[lang]) {
        ep.i18n[lang] = {
            title: ep.title, subtitle: ep.subtitle, seoTitle: ep.seoTitle,
            youtube: null, outputFile: null, podcastFile: null,
        };
    }
    return ep.i18n[lang];
}

function ponerVersionEpisodio(ep, lang, principal, datos) {
    if (lang === principal) {
        Object.assign(ep, datos);
        return ep;
    }
    const v = versionEpisodio(ep, lang, principal);
    Object.assign(v, datos);
    return v;
}

/* --------------------------------------------------------- traducciones -- */

/**
 * Traduce un episodio entero a un idioma: narracion, rotulos, titulo y
 * subtitulo. Es lo primero que se hace al anadir un idioma, porque el TEXTO
 * tiene prioridad sobre todo lo demas.
 */
async function traducirEpisodio({ epN, lang, providerId, ctx, forzar = false }) {
    const cfg = del();
    const ep = project.getEpisode(epN);
    if (lang === cfg.principal) {
        return { lang, planos: 0, nota: 'Es el idioma principal: no hay nada que traducir.' };
    }

    if (ctx) {
        ctx.log(`Traduciendo el episodio ${epN} a ${translate.idioma(lang).name}...`);
    }

    /* Se manda TODO junto (narracion + rotulos + titulos) en una sola tanda por
       tipo: el traductor ya agrupa de doce en doce y cachea por hash, asi que
       repetir la operacion no vuelve a gastar. */
    const planos = ep.shots || [];
    const narraciones = planos.map((s) => (s.narration || []).join('\n'));
    const rotulos = planos.map((s) => (s.titles || []).join('\n'));

    const trNarr = await translate.translateMany({
        texts: narraciones, from: cfg.principal, to: lang, episode: ep, providerId, ctx,
    });
    const trRot = await translate.translateMany({
        texts: rotulos, from: cfg.principal, to: lang, episode: ep, providerId, ctx,
    });
    const [trTitulo, trSub] = await translate.translateMany({
        texts: [ep.title || '', ep.subtitle || ''],
        from: cfg.principal, to: lang, episode: ep, providerId, ctx,
    });

    let n = 0;
    planos.forEach((shot, i) => {
        const v = versionPlano(shot, lang, cfg.principal);
        // Si ya habia texto traducido y el usuario no pide forzar, se respeta:
        // puede haberlo corregido a mano.
        if (forzar || !(v.narration || []).length) {
            v.narration = String(trNarr[i] || '').split('\n').filter(Boolean);
            n += 1;
        }
        if (forzar || !(v.titles || []).length) {
            v.titles = String(trRot[i] || '').split('\n').filter(Boolean);
        }
    });
    ponerVersionEpisodio(ep, lang, cfg.principal, {
        title: trTitulo || ep.title,
        subtitle: trSub || ep.subtitle,
    });

    project.save(true);
    return { lang, planos: n };
}

/** Traduce el episodio a TODOS los idiomas adicionales del proyecto. */
async function traducirTodos({ epN, providerId, ctx, forzar = false }) {
    const cfg = del();
    const salida = [];
    for (const lang of cfg.adicionales || []) {
        salida.push(await traducirEpisodio({ epN, lang, providerId, ctx, forzar }));
    }
    return salida;
}

module.exports = {
    porDefecto,
    todos,
    del,
    guardar,
    versionPlano,
    ponerVersionPlano,
    versionEpisodio,
    ponerVersionEpisodio,
    traducirEpisodio,
    traducirTodos,
};
