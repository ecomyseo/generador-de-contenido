/**
 * investigar.js — la IA busca informacion e IMAGENES REALES sobre un tema.
 *
 * Dos cosas distintas que van juntas:
 *   1. DOCUMENTARSE: sacar los hechos, fechas, nombres y cifras del tema para
 *      que el guion no se invente nada.
 *   2. ILUSTRAR: reunir muchas imagenes reales para llenar un episodio o un
 *      podcast largo, que es donde mas se sufre (un podcast de 20 minutos con
 *      cuatro imagenes generadas se ve pobrisimo).
 *
 * Las imagenes NO se piden "a ojo": se sacan de fuentes con licencia clara
 * (Wikimedia Commons, Openverse) y de las paginas que la propia IA identifica
 * como relevantes. Cada imagen se guarda con su autor, su licencia y su origen,
 * porque publicar una foto sin saber de quien es acaba en un aviso de copyright.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const providers = require('./providers');
const webRead = require('./web-read');

const AGENTE = 'GeneradorContenido/1.0 (herramienta local de produccion de video)';

/* ------------------------------------------------------- 1. documentarse -- */

/**
 * Pide a la IA que estructure lo que sabe del tema y proponga por donde buscar.
 *
 * Devuelve tambien los TERMINOS DE BUSQUEDA de imagen, que es la parte que mas
 * se nota: buscar "penicilina" da logos de farmacia; buscar "Alexander Fleming
 * laboratorio 1928 placa de Petri" da lo que sirve.
 */
async function documentar({ tema, idioma = 'espanol de Espana', profundidad = 'normal', providerId, ctx }) {
    if (ctx) { ctx.log('Documentando el tema...'); }

    const bloques = profundidad === 'profunda' ? 12 : 7;
    const salida = await providers.call('text', {
        system: `Eres documentalista de television. Preparas el dossier de un tema ANTES de escribir el guion.

Respondes EXCLUSIVAMENTE un JSON valido, sin markdown:
{
  "resumen": "de que va, en 3-4 frases",
  "hechos": [{"dato":"","cuando":"","porQueImporta":""}],
  "personas": [{"nombre":"","quienEs":""}],
  "lugares": [""],
  "cifras": [{"cifra":"","deQue":""}],
  "controversias": [""],
  "dudas": ["lo que NO se sabe con certeza y no hay que afirmar"],
  "busquedasImagen": [{"consulta":"","paraQue":""}],
  "paginasUtiles": [{"url":"","porQue":""}]
}

REGLAS:
- ${bloques} hechos como minimo, con fechas concretas cuando las haya.
- "dudas" es OBLIGATORIO y es lo mas importante: todo lo que sea discutido,
  legendario o de atribucion dudosa va aqui, para que el guion no lo afirme.
- "busquedasImagen": ${bloques} consultas CONCRETAS y en el idioma que mejor
  resultados de. Nada de terminos genericos: nombres propios, anos, objetos
  concretos. Una consulta de una palabra no sirve.
- "paginasUtiles": paginas que de verdad existan y sean de referencia
  (Wikipedia, museos, archivos, universidades, prensa seria). Si no estas
  seguro de una URL, no la pongas.
- Idioma de las respuestas: ${idioma}.`,
        prompt: `Tema: ${tema}`,
        maxTokens: 6000,
    }, providerId);

    try {
        const limpio = String(salida).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
        const a = limpio.indexOf('{');
        const b = limpio.lastIndexOf('}');
        const json = JSON.parse(a >= 0 && b > a ? limpio.slice(a, b + 1) : limpio);
        if (ctx) {
            ctx.log(`Dossier: ${(json.hechos || []).length} hechos, `
                + `${(json.busquedasImagen || []).length} busquedas de imagen, `
                + `${(json.dudas || []).length} puntos dudosos.`);
        }
        return json;
    } catch (err) {
        throw new Error('La IA no devolvio un dossier valido. Empieza por: ' + String(salida).slice(0, 200));
    }
}

/** El dossier, en texto, para meterlo en el prompt del guion. */
function dossierATexto(d) {
    if (!d) { return ''; }
    const lista = (arr, fn) => (arr || []).map(fn).filter(Boolean).join('\n');
    return [
        d.resumen ? `RESUMEN\n${d.resumen}` : '',
        lista(d.hechos, (h) => `- ${h.dato}${h.cuando ? ` (${h.cuando})` : ''}${h.porQueImporta ? ` — ${h.porQueImporta}` : ''}`)
            ? `\nHECHOS\n${lista(d.hechos, (h) => `- ${h.dato}${h.cuando ? ` (${h.cuando})` : ''}${h.porQueImporta ? ` — ${h.porQueImporta}` : ''}`)}` : '',
        lista(d.personas, (p) => `- ${p.nombre}: ${p.quienEs}`) ? `\nPERSONAS\n${lista(d.personas, (p) => `- ${p.nombre}: ${p.quienEs}`)}` : '',
        lista(d.cifras, (c) => `- ${c.cifra} — ${c.deQue}`) ? `\nCIFRAS\n${lista(d.cifras, (c) => `- ${c.cifra} — ${c.deQue}`)}` : '',
        (d.controversias || []).length ? `\nCONTROVERSIAS\n${(d.controversias || []).map((x) => '- ' + x).join('\n')}` : '',
        (d.dudas || []).length
            ? `\nLO QUE NO SE SABE CON CERTEZA — no lo afirmes como un hecho:\n${(d.dudas || []).map((x) => '- ' + x).join('\n')}`
            : '',
    ].filter(Boolean).join('\n');
}

/* ------------------------------------------------- 2. buscar imagenes -- */

/**
 * Wikimedia Commons. Es la mejor fuente para temas historicos, cientificos y
 * geograficos: todo tiene licencia clara y autor identificado.
 */
async function buscarCommons(consulta, limite = 20) {
    const url = 'https://commons.wikimedia.org/w/api.php'
        + '?action=query&format=json&origin=*'
        + '&generator=search&gsrnamespace=6'
        + `&gsrsearch=${encodeURIComponent(consulta)}`
        + `&gsrlimit=${Math.min(50, limite)}`
        + '&prop=imageinfo&iiprop=url|extmetadata|size'
        + '&iiurlwidth=1600';
    const res = await fetch(url, { headers: { 'user-agent': AGENTE, accept: 'application/json' } });
    if (!res.ok) {
        return [];
    }
    const json = await res.json();
    const paginas = (json.query && json.query.pages) || {};
    return Object.values(paginas).map((p) => {
        const info = (p.imageinfo || [])[0] || {};
        const meta = info.extmetadata || {};
        const valor = (k) => (meta[k] && meta[k].value ? String(meta[k].value).replace(/<[^>]+>/g, '').trim() : '');
        return {
            url: info.thumburl || info.url,
            urlOriginal: info.url,
            ancho: info.thumbwidth || info.width,
            alto: info.thumbheight || info.height,
            titulo: String(p.title || '').replace(/^File:/, ''),
            autor: valor('Artist'),
            licencia: valor('LicenseShortName') || valor('License'),
            fuente: 'Wikimedia Commons',
            pagina: info.descriptionurl,
            consulta,
        };
    }).filter((i) => i.url && /\.(jpe?g|png|webp)$/i.test(String(i.urlOriginal || '')));
}

/**
 * Openverse (Creative Commons). Complementa a Commons con fotografia moderna,
 * producto y vida cotidiana, que es donde Commons flojea.
 */
async function buscarOpenverse(consulta, limite = 20) {
    const url = 'https://api.openverse.org/v1/images/'
        + `?q=${encodeURIComponent(consulta)}`
        + `&page_size=${Math.min(50, limite)}`
        + '&license_type=all-cc&mature=false';
    const res = await fetch(url, { headers: { 'user-agent': AGENTE, accept: 'application/json' } });
    if (!res.ok) {
        return [];
    }
    const json = await res.json();
    return (json.results || []).map((r) => ({
        url: r.url,
        urlOriginal: r.url,
        ancho: r.width,
        alto: r.height,
        titulo: r.title || '',
        autor: r.creator || '',
        licencia: (r.license || '').toUpperCase() + (r.license_version ? ' ' + r.license_version : ''),
        fuente: r.source || 'Openverse',
        pagina: r.foreign_landing_url,
        consulta,
    })).filter((i) => i.url);
}

/**
 * Busca imagenes para TODAS las consultas del dossier y las junta sin repetir.
 *
 * Va secuencial y con pausa: son APIs publicas y gratuitas, y machacarlas a
 * peticiones simultaneas es la forma segura de que te corten.
 */
async function buscarImagenes({ consultas, porConsulta = 12, fuentes = ['commons', 'openverse'], ctx }) {
    const vistas = new Set();
    const salida = [];
    const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

    for (let i = 0; i < consultas.length; i++) {
        const q = typeof consultas[i] === 'string' ? consultas[i] : consultas[i].consulta;
        if (!q) { continue; }
        if (ctx) { ctx.progress((i / consultas.length) * 60, `Buscando imagenes: ${q}`); }

        const lotes = [];
        try {
            if (fuentes.includes('commons')) { lotes.push(await buscarCommons(q, porConsulta)); }
            await dormir(250);
            if (fuentes.includes('openverse')) { lotes.push(await buscarOpenverse(q, porConsulta)); }
        } catch (err) {
            if (ctx) { ctx.log(`  "${q}": ${err.message}`); }
        }

        for (const img of lotes.flat()) {
            const clave = String(img.urlOriginal || img.url).split('?')[0];
            if (vistas.has(clave)) { continue; }
            vistas.add(clave);
            salida.push(img);
        }
        await dormir(250);
    }

    if (ctx) { ctx.log(`${salida.length} imagenes candidatas de ${consultas.length} busquedas.`); }
    return salida;
}

/**
 * Busca, descarga y describe con vision. Deja las imagenes listas para usar.
 *
 * Se describen porque el nombre de fichero de Commons ("File:IMG_2831.jpg") no
 * dice nada: sin mirarlas, elegir cual va en cada plano es imposible.
 */
async function reunirImagenes({ consultas, max = 40, describir = true, ctx }) {
    const candidatas = await buscarImagenes({ consultas, ctx });
    if (!candidatas.length) {
        return { imagenes: [], nota: 'Las busquedas no han devuelto ninguna imagen utilizable.' };
    }

    if (ctx) { ctx.log(`Descargando hasta ${max} imagenes...`); }
    const descargadas = await webRead.descargarImagenes(
        candidatas.map((c) => ({ url: c.url, alt: c.titulo, peso: 50 })),
        { max, onProgress: (n, m) => ctx && ctx.progress(60 + (n / m) * 20, `Descargando ${n}/${m}`) });

    /* Se recupera la ficha (autor, licencia, origen) de cada descargada: es lo
       que permite acreditar la imagen si el video se publica. */
    const porUrl = new Map(candidatas.map((c) => [c.url, c]));
    let conFicha = descargadas.map((d) => Object.assign({}, d, porUrl.get(d.url) || {}));

    if (describir) {
        if (ctx) { ctx.log(`Mirando las ${conFicha.length} imagenes...`); }
        conFicha = await webRead.describirImagenes(conFicha, {
            onProgress: (n, t) => ctx && ctx.progress(80 + (n / t) * 20, `Mirando ${n}/${t}`),
        });
        conFicha = conFicha.filter((i) => i.sirve !== false);
    }

    return {
        imagenes: conFicha,
        creditos: conFicha
            .filter((i) => i.autor || i.licencia)
            .map((i) => `${i.titulo || 'Imagen'} — ${i.autor || 'autor desconocido'} (${i.licencia || 'licencia sin especificar'}) · ${i.fuente}`),
    };
}

module.exports = {
    documentar,
    dossierATexto,
    buscarCommons,
    buscarOpenverse,
    buscarImagenes,
    reunirImagenes,
};
