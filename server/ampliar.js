/**
 * ampliar.js — ampliar un episodio con contenido NUEVO y documentado.
 *
 * El problema que resuelve: la version anterior solo leia la narracion del
 * propio episodio y pedia "escribe 3 planos mas". Con eso la IA no sabia de que
 * iba la serie, que cubrian los demas episodios ni de donde salio el material,
 * asi que repetia lo ya dicho o se inventaba el relleno.
 *
 * Ahora se hace en tres fases:
 *
 *   1. LEER    todo lo que hay: el episodio, la escaleta original (que se
 *              suponia que tenia que cubrir), los OTROS episodios (para no
 *              repetirlos), la biblia de produccion y los documentos que se
 *              adjunten ahora.
 *   2. ANALIZAR  la IA dice que huecos hay, que merece mas profundidad y DONDE
 *              va cada cosa. De ahi salen tambien las consultas de busqueda.
 *   3. INVESTIGAR Y ESCRIBIR  se documenta sobre esos huecos concretos y
 *              escribe los planos, que se insertan en su sitio (no siempre al
 *              final: ampliar un capitulo suele ser dar profundidad en medio).
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');

const project = require('./project');
const providers = require('./providers');
const extract = require('./extract');
const parser = require('./parser');
const investigar = require('./investigar');

/* ------------------------------------------------------------- 1. leer -- */

/** Trocea texto largo dejando el principio y el final, que es lo que importa. */
function recorte(texto, max) {
    const t = String(texto || '');
    if (t.length <= max) {
        return t;
    }
    const mitad = Math.floor(max / 2);
    return t.slice(0, mitad) + '\n\n[...]\n\n' + t.slice(-mitad);
}

/**
 * Reune TODO lo que se sabe del episodio y de la serie.
 *
 * Sin esto la IA amplia a ciegas: no sabe el tono, no sabe que cuentan los
 * otros episodios y acaba repitiendo o contradiciendo.
 */
function reunirContexto(epN) {
    const datos = project.load();
    if (!datos) {
        throw new Error('No hay ningun proyecto abierto.');
    }
    const episode = project.getEpisode(epN);
    const ctx = {
        serie: datos.name || '',
        episodio: {
            n: episode.n,
            titulo: episode.title,
            subtitulo: episode.subtitle || '',
            planos: (episode.shots || []).length,
            palabras: (episode.shots || []).flatMap((s) => s.narration || [])
                .join(' ').split(/\s+/).filter(Boolean).length,
        },
        narracion: (episode.shots || [])
            .map((s) => `[${s.key}] (${s.section}) ${(s.narration || []).join(' ')}`)
            .join('\n'),
        otrosEpisodios: (datos.episodes || [])
            .filter((e) => e.n !== episode.n)
            .map((e) => `EP${e.n} "${e.title}": `
                + (e.shots || []).flatMap((s) => s.narration || []).join(' ').slice(0, 700))
            .join('\n\n'),
        escaleta: null,
        biblia: '',
        secciones: [...new Set((episode.shots || []).map((s) => s.section).filter(Boolean))],
    };

    /* La escaleta original dice que TENIA que cubrir el episodio. Comparar lo
       escrito con lo planeado es la forma mas fiable de encontrar huecos. */
    const dir = datos.sourceDir;
    if (dir && fs.existsSync(dir)) {
        try {
            const f = path.join(dir, 'escaleta.json');
            if (fs.existsSync(f)) {
                const esc = JSON.parse(fs.readFileSync(f, 'utf8'));
                ctx.premisa = esc.premise || '';
                ctx.tono = esc.tone || '';
                ctx.escaleta = (esc.episodes || []).find((e) => Number(e.n) === Number(epN)) || null;
            }
        } catch (err) { /* escaleta ilegible: se sigue sin ella */ }
        try {
            const b = path.join(dir, '05_BIBLIA_PRODUCCION.md');
            if (fs.existsSync(b)) {
                ctx.biblia = recorte(fs.readFileSync(b, 'utf8'), 4000);
            }
        } catch (err) { /* sin biblia */ }
    }

    return ctx;
}

/** Texto del contexto, listo para meter en un prompt. */
function contextoATexto(c, conOtros = true) {
    const partes = [
        `SERIE: ${c.serie}`,
        c.premisa ? `PREMISA: ${c.premisa}` : '',
        c.tono ? `TONO: ${c.tono}` : '',
        '',
        `EPISODIO ${c.episodio.n}: "${c.episodio.titulo}"`,
        c.episodio.subtitulo ? c.episodio.subtitulo : '',
        `Ahora mismo tiene ${c.episodio.planos} planos y ${c.episodio.palabras} palabras habladas.`,
        '',
    ];

    if (c.escaleta) {
        partes.push('LO QUE ESTE EPISODIO TENIA QUE CUBRIR (escaleta original):');
        if (c.escaleta.hook) { partes.push(`  Gancho: ${c.escaleta.hook}`); }
        for (const b of (c.escaleta.blocks || [])) {
            partes.push(`  - ${b.title}: ${b.covers || ''}`);
        }
        if (c.escaleta.cliffhanger) { partes.push(`  Cierre: ${c.escaleta.cliffhanger}`); }
        partes.push('');
    }

    partes.push('GUION ACTUAL DEL EPISODIO, plano a plano:', c.narracion, '');

    if (conOtros && c.otrosEpisodios) {
        partes.push('QUE CUENTAN LOS DEMAS EPISODIOS (no invadas su terreno ni repitas):',
            recorte(c.otrosEpisodios, 6000), '');
    }
    return partes.filter((x) => x !== null).join('\n');
}

/* --------------------------------------------------------- 2. analizar -- */

/**
 * La IA lee todo y dice QUE FALTA. Este paso es el que hace que la ampliacion
 * sea util: sin el, se limita a alargar por el final.
 */
async function analizar({ epN, contexto, material, instruccion, providerId, ctx }) {
    if (ctx) { ctx.log('Leyendo el episodio y buscando que le falta...'); }

    const salida = await providers.call('text', {
        system: `Analizas un episodio ya escrito para AMPLIARLO con contenido nuevo.

Respondes EXCLUSIVAMENTE un JSON valido, sin markdown:
{
  "resumen": "de que va el episodio ahora, en 2 frases",
  "yaCubierto": ["lo que ya se cuenta, para no repetirlo"],
  "huecos": [
    {"que":"que falta o que merece mas profundidad",
     "porQue":"por que anadirlo mejora el episodio",
     "despuesDe":"clave del plano tras el que deberia ir, por ejemplo 1.7, o \\"final\\"",
     "planos": 2}
  ],
  "busquedas": ["consultas concretas para documentarse sobre esos huecos"],
  "avisos": ["contradicciones o errores que has visto en lo ya escrito"]
}

REGLAS:
- Los huecos salen de comparar lo ESCRITO con lo que la escaleta decia que
  tenia que cubrir, y con lo que el tema pide y no esta.
- "despuesDe" importa: ampliar un capitulo casi nunca es alargarlo por el final,
  es dar profundidad donde se paso de puntillas. Usa "final" solo si de verdad
  lo que falta es un cierre o una continuacion.
- NO propongas huecos que ya cubren OTROS episodios.
- "busquedas": terminos concretos, con nombres propios y fechas. Nada generico.
- Si ves un error factual o una contradiccion en lo escrito, dilo en "avisos".`,
        prompt: `${contexto}
${material ? '\n\nMATERIAL NUEVO APORTADO AHORA:\n' + material : ''}
${instruccion ? '\n\nLO QUE PIDE EL USUARIO: ' + instruccion : ''}

Analiza y devuelve el JSON.`,
        maxTokens: 4000,
    }, providerId);

    try {
        const limpio = String(salida).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
        const a = limpio.indexOf('{');
        const b = limpio.lastIndexOf('}');
        const json = JSON.parse(a >= 0 && b > a ? limpio.slice(a, b + 1) : limpio);
        if (ctx) {
            ctx.log(`${(json.huecos || []).length} huecos detectados.`);
            for (const av of (json.avisos || [])) { ctx.log('  AVISO: ' + av); }
        }
        return json;
    } catch (err) {
        throw new Error('La IA no devolvio un analisis valido. Empieza por: ' + String(salida).slice(0, 200));
    }
}

/* ---------------------------------------------------------- 3. escribir -- */

/**
 * Escribe los planos que rellenan UN hueco.
 *
 * Se escribe hueco a hueco, no todos de golpe: cada uno tiene su sitio en el
 * guion y su propio contexto (que va antes y que va despues), y pedirlos juntos
 * hace que la IA los amontone al final sin encajarlos.
 */
async function escribirHueco({ hueco, contexto, dossier, material, episode, format, providerId, ctx }) {
    const cuantos = Math.max(1, Math.min(8, Number(hueco.planos) || 2));
    const shots = episode.shots || [];

    /* Que hay justo antes y justo despues del sitio donde va: sin esto, lo
       nuevo no encaja y se nota el pegote. */
    let idx = shots.findIndex((s) => s.key === hueco.despuesDe);
    if (idx < 0) { idx = shots.length - 1; }
    const antes = shots.slice(Math.max(0, idx - 1), idx + 1)
        .map((s) => `[${s.key}] ${(s.narration || []).join(' ')}`).join('\n');
    const despues = shots.slice(idx + 1, idx + 3)
        .map((s) => `[${s.key}] ${(s.narration || []).join(' ')}`).join('\n');

    if (ctx) { ctx.log(`  escribiendo ${cuantos} planos: ${String(hueco.que).slice(0, 60)}...`); }

    const personajes = require('./personajes');
    const reglasReparto = personajes.paraPrompt();

    const out = await providers.call('text', {
        system: `Escribes planos NUEVOS que se insertan en mitad de un guion que ya existe.

FORMATO (lo lee un programa, se respeta al pie de la letra):
[IMAGEN IA] <prompt EN INGLES describiendo el plano>
[VOZ] <narracion>
[ROTULO] <texto en pantalla, opcional>

REGLAS:
- Cada marcador en UNA linea, empezando la linea.
- EXACTAMENTE ${cuantos} planos, cada uno con su [IMAGEN IA] y su [VOZ].
- Lo que escribas va ENTRE el fragmento "ANTES" y el "DESPUES": tiene que
  encadenar con los dos. Ni resumen de lo anterior ni presentacion nueva.
- NO repitas nada de lo ya contado.
- Mismo tono, mismo registro y misma longitud de frase que el guion actual.
- NO TE INVENTES DATOS. Si algo no esta en el material, no se dice. Nada de
  cifras, fechas ni citas inventadas.
- Nada de preambulos ni comentarios: solo los marcadores.
${reglasReparto ? '\n' + reglasReparto : ''}`,
        prompt: `${contexto}

LO QUE HAY QUE AÑADIR AQUI: ${hueco.que}
POR QUE: ${hueco.porQue || ''}

VA JUSTO DESPUES DE ESTO:
${antes || '(el principio del episodio)'}

Y JUSTO ANTES DE ESTO:
${despues || '(el final del episodio)'}
${dossier ? '\n\nMATERIAL DOCUMENTADO — usa SOLO estos datos:\n' + dossier : ''}
${material ? '\n\nMATERIAL APORTADO:\n' + recorte(material, 12000) : ''}

Escribe los ${cuantos} planos.`,
        maxTokens: 6000,
    }, providerId);

    const falso = `# EPISODIO ${episode.n} — ${episode.title}\n\n### ${hueco.que || 'Ampliacion'}\n${String(out).trim()}`;
    const eps = parser.parseScript(falso);
    return eps.length ? parser.buildShots(eps[0], {}, {}) : [];
}

/* ------------------------------------------------------------ orquesta -- */

/**
 * Amplia un episodio. En modo automatico (por defecto) hace todo solo:
 * lee, analiza, se documenta y escribe.
 *
 * @param {number}   epN
 * @param {string}   instruccion  peticion concreta del usuario (opcional)
 * @param {string[]} documentos   rutas de material del proyecto a incorporar
 * @param {boolean}  investigarWeb  buscar informacion nueva sobre los huecos
 * @param {number}   maxPlanos    tope de planos a anadir en total
 */
async function ampliarEpisodio({
    epN, instruccion, documentos = [], investigarWeb = true,
    maxPlanos = 8, providerId, ctx,
}) {
    const episode = project.getEpisode(epN);
    const contexto = reunirContexto(epN);
    const contextoTexto = contextoATexto(contexto);

    /* Documentos adjuntos: PDF, EPUB, DOCX... Se leen ANTES de analizar, para
       que el analisis ya tenga en cuenta lo que aportan. */
    let material = '';
    for (const rel of documentos) {
        try {
            const abs = project.abs(rel);
            if (!fs.existsSync(abs)) {
                ctx.log('No encuentro el documento: ' + rel);
                continue;
            }
            const r = extract.extract(abs);
            if (r.kind === 'pdf') {
                ctx.log(`${path.basename(abs)}: es un PDF sin texto extraible; se ignora.`);
                continue;
            }
            material += (material ? '\n\n' : '') + `--- ${path.basename(abs)} ---\n` + (r.text || '');
            ctx.log(`${path.basename(abs)}: ${extract.wordCount(r.text || '')} palabras leidas.`);
        } catch (err) {
            ctx.log('No he podido leer ' + rel + ': ' + err.message);
        }
    }

    ctx.progress(10, 'Analizando el episodio');
    const analisis = await analizar({
        epN, contexto: contextoTexto, material: recorte(material, 20000),
        instruccion, providerId, ctx,
    });

    let huecos = (analisis.huecos || []).filter((h) => h && h.que);
    if (!huecos.length) {
        return {
            anadidos: 0,
            analisis,
            nota: 'La IA no ha encontrado nada que anadir: el episodio ya cubre lo que tenia que cubrir. '
                + 'Si aun asi quieres ampliarlo, dile en la instruccion por donde.',
        };
    }

    /* Se respeta el tope de planos repartiendolo entre los huecos, empezando
       por los primeros (que la IA devuelve por importancia). */
    let restantes = Math.max(1, Math.min(30, Number(maxPlanos) || 8));
    huecos = huecos.filter((h) => {
        if (restantes <= 0) { return false; }
        h.planos = Math.min(Number(h.planos) || 2, restantes);
        restantes -= h.planos;
        return true;
    });

    /* DOCUMENTARSE sobre los huecos concretos. Es lo que diferencia ampliar de
       rellenar: sin datos nuevos, la IA solo puede repetir con otras palabras. */
    let dossier = '';
    if (investigarWeb && (analisis.busquedas || []).length) {
        ctx.progress(25, 'Documentandose sobre lo que falta');
        try {
            const d = await investigar.documentar({
                tema: `${contexto.episodio.titulo}. Aspectos concretos: `
                    + (analisis.busquedas || []).slice(0, 8).join('; '),
                idioma: 'espanol de Espana',
                profundidad: 'profunda',
                providerId, ctx,
            });
            dossier = investigar.dossierATexto(d);
        } catch (err) {
            ctx.log('No he podido documentarme: ' + err.message + '. Se amplia con lo que hay.');
        }
    }

    /* ESCRIBIR, hueco a hueco, e insertar cada bloque en su sitio. */
    const insertados = [];
    for (let i = 0; i < huecos.length; i++) {
        if (ctx.isCancelled()) { break; }
        ctx.progress(40 + (i / huecos.length) * 55, `Escribiendo ${i + 1}/${huecos.length}`);
        try {
            const nuevos = await escribirHueco({
                hueco: huecos[i], contexto: contextoTexto, dossier, material,
                episode, providerId, ctx,
            });
            if (!nuevos.length) {
                ctx.log('  ese hueco no ha devuelto planos utilizables.');
                continue;
            }
            /* Se insertan DESPUES del plano indicado, no al final. */
            let pos = episode.shots.findIndex((s) => s.key === huecos[i].despuesDe);
            pos = pos < 0 ? episode.shots.length : pos + 1;
            episode.shots.splice(pos, 0, ...nuevos);
            insertados.push({ hueco: huecos[i].que, planos: nuevos.length, en: huecos[i].despuesDe });
        } catch (err) {
            ctx.log('  ' + err.message);
        }
    }

    if (!insertados.length) {
        throw new Error('No he podido escribir ningun plano nuevo. Revisa el proveedor de texto.');
    }

    /* RENUMERAR todo el episodio: al insertar en medio, las claves y los ids de
       los planos posteriores se descolocan. Se rehacen de una pasada.
       Se conservan los assets porque van en el propio objeto del plano. */
    episode.shots.forEach((s, i) => {
        const n = i + 1;
        s.n = n;
        s.key = `${epN}.${n}`;
        s.id = `ep${String(epN).padStart(2, '0')}_s${String(n).padStart(2, '0')}`;
    });

    project.save(true);
    const total = insertados.reduce((a, x) => a + x.planos, 0);
    ctx.log(`Anadidos ${total} planos en ${insertados.length} sitios. `
        + `El episodio pasa a tener ${episode.shots.length}.`);

    return {
        anadidos: total,
        total: episode.shots.length,
        insertados,
        analisis,
        conDossier: Boolean(dossier),
        avisos: analisis.avisos || [],
    };
}

/**
 * Contexto COMPACTO de la serie, para el resto de funciones que escriben texto
 * (mejorar, miniatura, ganchos, metadatos de redes).
 *
 * Todas ellas veian solo el episodio suelto: sin la premisa ni el tono, la IA
 * inventa un registro distinto cada vez y la serie deja de sonar a la misma
 * serie. Es barato de incluir y se nota en todo.
 */
function resumenSerie(epN) {
    let c;
    try {
        c = reunirContexto(epN);
    } catch (err) {
        return '';
    }
    const otros = (c.otrosEpisodios || '').slice(0, 1200);
    return [
        c.serie ? `Serie: ${c.serie}` : '',
        c.premisa ? `Premisa: ${c.premisa}` : '',
        c.tono ? `Tono de la serie: ${c.tono}` : '',
        `Episodio ${c.episodio.n}: "${c.episodio.titulo}"${c.episodio.subtitulo ? ' — ' + c.episodio.subtitulo : ''}`,
        c.escaleta && (c.escaleta.blocks || []).length
            ? 'Lo que cubre este episodio: ' + c.escaleta.blocks.map((b) => b.title).join(' · ')
            : '',
        otros ? 'Otros episodios de la serie:\n' + otros : '',
    ].filter(Boolean).join('\n');
}

module.exports = {
    reunirContexto,
    contextoATexto,
    resumenSerie,
    analizar,
    ampliarEpisodio,
};
