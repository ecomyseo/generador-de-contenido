/**
 * web-read.js — lee una pagina web y la convierte a Markdown limpio.
 *
 * Sirve para hacer un video (o un Short de TikTok) a partir de una entrada de
 * blog, una ficha de producto, una pagina de tienda o cualquier articulo.
 *
 * Lo importante NO es bajarse el HTML: es quedarse con el CONTENIDO y tirar
 * menus, cabeceras, banners de cookies, comentarios y pies de pagina. Si eso no
 * se limpia, la IA escribe un guion sobre el menu de navegacion.
 *
 * Sin dependencias: extractor propio por puntuacion de bloques, al estilo de lo
 * que hace el modo lectura de un navegador.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const { stripMarkup } = require('./extract');

const AGENTE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
    + '(KHTML, like Gecko) Chrome/124.0 Safari/537.36';

/* Lo que NUNCA es el contenido de la pagina. */
const BASURA = /(^|[\s"'_-])(nav|menu|header|footer|sidebar|aside|banner|cookie|consent|gdpr|newsletter|popup|modal|breadcrumb|pagination|social|share|comment|related|widget|advert|promo|subscribe|skip-link)([\s"'_-]|$)/i;

/* ------------------------------------------------------------- descarga -- */

function urlValida(url) {
    let u;
    try {
        u = new URL(url);
    } catch (err) {
        return null;
    }
    if (!/^https?:$/.test(u.protocol)) {
        return null;
    }
    // Misma proteccion que en las descargas: nada de la red interna.
    const host = u.hostname.toLowerCase();
    if (host === 'localhost' || /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)
        || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host === '::1') {
        return null;
    }
    return u;
}

async function descargar(url, timeoutMs = 45000) {
    const u = urlValida(url);
    if (!u) {
        throw new Error('Esa direccion no es valida o apunta a tu red local: ' + String(url).slice(0, 120));
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(u.href, {
            signal: controller.signal,
            redirect: 'follow',
            headers: {
                'user-agent': AGENTE,
                accept: 'text/html,application/xhtml+xml',
                'accept-language': 'es-ES,es;q=0.9,en;q=0.8',
            },
        });
        if (!res.ok) {
            throw new Error(`La pagina ha respondido ${res.status}. Puede que necesite iniciar sesion o que bloquee la lectura automatica.`);
        }
        const tipo = res.headers.get('content-type') || '';
        if (!/text\/html|application\/xhtml|text\/plain/i.test(tipo)) {
            throw new Error('Esa direccion no es una pagina web (es ' + tipo.split(';')[0] + ').');
        }
        const html = await res.text();
        if (html.length > 6 * 1024 * 1024) {
            throw new Error('La pagina es enorme (mas de 6 MB). Prueba con una direccion mas concreta.');
        }
        return { html, url: res.url || u.href };
    } finally {
        clearTimeout(timer);
    }
}

/* -------------------------------------------------------------- metadatos -- */

function meta(html, nombre) {
    const re = new RegExp(
        `<meta[^>]+(?:property|name)=["']${nombre}["'][^>]*content=["']([^"']*)["']`, 'i');
    const alt = new RegExp(
        `<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${nombre}["']`, 'i');
    const m = html.match(re) || html.match(alt);
    return m ? m[1].trim() : '';
}

function metadatos(html, url) {
    const titulo = meta(html, 'og:title')
        || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [, ''])[1].trim();
    return {
        url,
        title: stripMarkup(titulo).slice(0, 300),
        description: stripMarkup(meta(html, 'og:description') || meta(html, 'description')).slice(0, 600),
        siteName: stripMarkup(meta(html, 'og:site_name')).slice(0, 120),
        image: meta(html, 'og:image'),
        type: meta(html, 'og:type'),
        author: stripMarkup(meta(html, 'author') || meta(html, 'article:author')).slice(0, 120),
        published: meta(html, 'article:published_time') || meta(html, 'datePublished'),
    };
}

/* ------------------------------------------- datos de producto (tiendas) -- */

/**
 * Muchas tiendas publican el producto en JSON-LD. Si esta, es la mejor fuente:
 * precio, marca, disponibilidad y valoraciones sin adivinar nada.
 */
function datosEstructurados(html) {
    const out = [];
    const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
        try {
            const dato = JSON.parse(m[1].trim());
            out.push(...(Array.isArray(dato) ? dato : [dato]));
        } catch (err) { /* JSON-LD roto: se ignora */ }
    }

    const aplanar = (nodos) => {
        const res = [];
        for (const n of nodos) {
            if (!n || typeof n !== 'object') {
                continue;
            }
            res.push(n);
            if (Array.isArray(n['@graph'])) {
                res.push(...n['@graph']);
            }
        }
        return res;
    };

    const todos = aplanar(out);
    const tipo = (n) => String(n['@type'] || '').toLowerCase();
    const producto = todos.find((n) => tipo(n).includes('product'));
    const articulo = todos.find((n) => /article|blogposting|newsarticle/.test(tipo(n)));
    const receta = todos.find((n) => tipo(n).includes('recipe'));

    const salida = {};
    if (producto) {
        const oferta = Array.isArray(producto.offers) ? producto.offers[0] : producto.offers;
        salida.producto = {
            nombre: producto.name,
            marca: typeof producto.brand === 'object' ? producto.brand.name : producto.brand,
            sku: producto.sku || producto.mpn,
            descripcion: producto.description,
            precio: oferta && (oferta.price || oferta.lowPrice),
            moneda: oferta && oferta.priceCurrency,
            disponible: oferta && String(oferta.availability || '').split('/').pop(),
            valoracion: producto.aggregateRating && producto.aggregateRating.ratingValue,
            opiniones: producto.aggregateRating && producto.aggregateRating.reviewCount,
        };
    }
    if (articulo) {
        salida.articulo = {
            titulo: articulo.headline || articulo.name,
            autor: typeof articulo.author === 'object'
                ? (Array.isArray(articulo.author) ? articulo.author.map((a) => a.name).join(', ') : articulo.author.name)
                : articulo.author,
            fecha: articulo.datePublished,
            seccion: articulo.articleSection,
        };
    }
    if (receta) {
        salida.receta = {
            nombre: receta.name,
            ingredientes: receta.recipeIngredient,
            pasos: Array.isArray(receta.recipeInstructions)
                ? receta.recipeInstructions.map((p) => (typeof p === 'string' ? p : p.text)).filter(Boolean)
                : undefined,
            tiempo: receta.totalTime,
            raciones: receta.recipeYield,
        };
    }
    return salida;
}

/* ------------------------------------------------------------- imagenes -- */

/* Lo que NUNCA es una imagen de contenido: iconos, logos, avatares, banderas,
   pixeles de seguimiento, botones de pago... */
const IMG_BASURA = /(sprite|icon|logo|avatar|badge|placeholder|pixel|tracking|spacer|blank|1x1|loader|spinner|emoji|flag|rating|star|social|share|payment|visa|mastercard|paypal|captcha|gravatar|favicon)/i;

/** Convierte una ruta relativa en absoluta. */
function absoluta(src, baseUrl) {
    try {
        return new URL(src, baseUrl).href;
    } catch (err) {
        return null;
    }
}

/**
 * Saca las imagenes DE CONTENIDO de la pagina.
 *
 * Para un video de un producto o de un articulo, las fotos buenas son las que
 * ya estan en la pagina: la foto real del producto, el grafico del articulo.
 * Generarlas con IA seria inventarse el producto.
 *
 * Se puntua cada una y se descartan iconos, logos y pixeles de seguimiento.
 */
function extraerImagenes(html, baseUrl, contenidoHtml) {
    const vistas = new Map();

    const anadir = (src, { alt = '', peso = 0, ancho = 0, alto = 0 } = {}) => {
        if (!src || /^data:/i.test(src)) {
            return;
        }
        const url = absoluta(src.trim().split(/\s+/)[0], baseUrl);
        if (!url || !/^https?:/i.test(url)) {
            return;
        }
        if (IMG_BASURA.test(url) || IMG_BASURA.test(alt)) {
            return;
        }
        // Descarta lo que ya se sabe pequeno por los atributos.
        if ((ancho && ancho < 300) || (alto && alto < 200)) {
            return;
        }
        const previa = vistas.get(url);
        if (previa) {
            previa.peso = Math.max(previa.peso, peso);
            previa.alt = previa.alt || alt;
            return;
        }
        vistas.set(url, { url, alt: stripMarkup(alt).slice(0, 220), peso, ancho, alto });
    };

    // 1. La imagen social: casi siempre la principal de la pagina.
    anadir(meta(html, 'og:image'), { alt: meta(html, 'og:image:alt'), peso: 100 });
    anadir(meta(html, 'twitter:image'), { peso: 90 });

    // 2. Las que declara el JSON-LD (producto, articulo, receta).
    for (const nodo of (function () {
        const out = [];
        const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
        let m;
        while ((m = re.exec(html)) !== null) {
            try {
                const d = JSON.parse(m[1].trim());
                out.push(...(Array.isArray(d) ? d : [d]));
            } catch (err) { /* roto */ }
        }
        return out;
    })()) {
        const imgs = nodo && nodo.image;
        for (const img of (Array.isArray(imgs) ? imgs : [imgs])) {
            if (typeof img === 'string') {
                anadir(img, { peso: 95, alt: nodo.name || '' });
            } else if (img && img.url) {
                anadir(img.url, { peso: 95, alt: img.caption || nodo.name || '' });
            }
        }
    }

    // 3. Las que estan DENTRO del contenido (no en el menu ni en el pie).
    const dentro = contenidoHtml || html;
    const re = /<img\b([^>]*)>/gi;
    let m;
    while ((m = re.exec(dentro)) !== null) {
        const attrs = m[1];
        const val = (n) => {
            const x = attrs.match(new RegExp(n + '\\s*=\\s*["\']([^"\']+)["\']', 'i'));
            return x ? x[1] : '';
        };
        /* Muchas paginas cargan las imagenes al vuelo: la buena esta en
           data-src o en el srcset, y el src lleva un placeholder gris. */
        const src = val('data-srcset') || val('srcset') || val('data-src')
            || val('data-lazy-src') || val('data-original') || val('src');
        anadir(src, {
            alt: val('alt'),
            peso: 50,
            ancho: parseInt(val('width'), 10) || 0,
            alto: parseInt(val('height'), 10) || 0,
        });
    }

    // 4. Imagenes de fondo declaradas en el estilo.
    const reFondo = /background-image\s*:\s*url\(["']?([^"')]+)["']?\)/gi;
    while ((m = reFondo.exec(dentro)) !== null) {
        anadir(m[1], { peso: 30 });
    }

    return Array.from(vistas.values()).sort((a, b) => b.peso - a.peso);
}

/**
 * Descarga las imagenes y descarta las que resulten ser pequenas de verdad.
 * El tamano declarado en el HTML miente a menudo; el fichero, no.
 */
/**
 * Muchas webs (Wikipedia, wikis, WordPress) sirven miniaturas: la direccion
 * lleva el ancho dentro. Una foto de 250 px no da para un video en 1080p, y el
 * Ken Burns hace zoom encima, asi que se pide la version grande antes de bajarla.
 * Si la version grande no existe, la descarga reintenta con la original.
 */
function versionGrande(url) {
    // Wikimedia: /thumb/a/ab/Nombre.jpg/250px-Nombre.jpg
    let m = url.match(/\/(\d{2,4})px-/);
    if (m && parseInt(m[1], 10) < 1024) {
        return url.replace(/\/\d{2,4}px-/, '/1024px-');
    }
    // WordPress y similares: nombre-800x600.jpg -> nombre.jpg
    m = url.match(/-(\d{2,4})x(\d{2,4})(\.[a-z]{3,4})(?:$|\?)/i);
    if (m && parseInt(m[1], 10) < 1024) {
        return url.replace(/-\d{2,4}x\d{2,4}(\.[a-z]{3,4})/i, '$1');
    }
    return null;
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function descargarImagenes(imagenes, { max = 12, onProgress } = {}) {
    const salida = [];
    let primera = true;

    /* Un servidor que ve venir doce peticiones seguidas en un segundo responde
       429 y se acabaron las fotos. Se va con calma y se respeta el Retry-After. */
    const pedir = async (url, intento = 0) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        try {
            const res = await fetch(url, {
                signal: controller.signal,
                headers: { 'user-agent': AGENTE, accept: 'image/*,*/*' },
            });
            if ((res.status === 429 || res.status === 503) && intento < 2) {
                const espera = Math.min(15000,
                    (parseInt(res.headers.get('retry-after'), 10) || (intento + 1) * 2) * 1000);
                await dormir(espera);
                return pedir(url, intento + 1);
            }
            return res;
        } finally {
            clearTimeout(timer);
        }
    };

    for (const img of imagenes) {
        if (salida.length >= max) {
            break;
        }
        try {
            if (!primera) {
                await dormir(350);
            }
            primera = false;

            const grande = versionGrande(img.url);
            let res = grande ? await pedir(grande) : null;
            if (!res || !res.ok) {
                res = await pedir(img.url);
            }
            if (!res.ok) {
                continue;
            }
            const tipo = res.headers.get('content-type') || '';
            if (!/^image\//i.test(tipo) || /svg/i.test(tipo)) {
                continue;   // los SVG suelen ser iconos y no valen para video
            }
            const buffer = Buffer.from(await res.arrayBuffer());
            // Menos de 15 KB es casi seguro un icono o un separador.
            if (buffer.length < 15000 || buffer.length > 25 * 1024 * 1024) {
                continue;
            }
            salida.push({
                url: img.url,
                alt: img.alt,
                buffer,
                bytes: buffer.length,
                ext: /png/i.test(tipo) ? 'png' : (/webp/i.test(tipo) ? 'webp' : 'jpg'),
            });
            if (onProgress) {
                onProgress(salida.length, max, img.url);
            }
        } catch (err) { /* imagen inaccesible: se pasa a la siguiente */ }
    }
    return salida;
}

/* --------------------------------------------------- mirar las imagenes -- */

const MIMES = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg' };

/**
 * Le ensena a la IA cada foto descargada y le pide que diga QUE SE VE.
 *
 * Sin esto, lo unico que sabemos de una imagen es su atributo `alt`, que en la
 * mitad de las paginas esta vacio y en la otra mitad dice "imagen1.jpg". Con la
 * descripcion real, la IA que escribe el guion puede elegir la foto que toca en
 * cada plano y, sobre todo, escribir la narracion de lo que se esta viendo.
 *
 * De paso hace de filtro: lo que la vista reconoce como logo, banner o anuncio
 * se descarta, que es basura que el filtro por nombre de fichero no pilla.
 */
async function describirImagenes(imagenes, { onProgress, concurrencia = 3 } = {}) {
    const providers = require('./providers');   // tardio: evita dependencia circular
    if (!providers.disponible('vision')) {
        // Sin proveedor de vision se sigue adelante con el alt de toda la vida.
        return imagenes.map((img) => ({ ...img, vista: img.alt || '', sirve: true }));
    }

    const system = `Describes fotos de una pagina web para que otra IA escriba el guion de un video.
Respondes EXCLUSIVAMENTE un JSON valido, sin markdown ni explicaciones:
{"vista": "que se ve en la foto, UNA sola frase, en espanol, concreta y corta",
 "tipo": "producto|persona|paisaje|objeto|diagrama|grafico|documento|logo|banner|anuncio|otro",
 "sirve": true|false}
"sirve" es false si es un logo, un banner, un anuncio, un boton, una marca de agua
o una imagen decorativa vacia: cosas que no aportan nada en pantalla en un video.
En "vista" se concreto: no digas "una imagen medica", di "una placa de Petri con
una colonia de moho verde y un halo alrededor". Maximo 30 palabras: si te alargas,
la respuesta se corta por la mitad y no sirve.`;

    /* La respuesta llega con ```json, o cortada, o directamente en prosa. Nada de
       eso puede tirar la descripcion: peor que una descripcion imperfecta es
       quedarse sin ninguna. Se rescata lo que haya. */
    const leerRespuesta = (txt) => {
        const bruto = String(txt || '').trim();
        const limpio = bruto.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
        const a = limpio.indexOf('{');
        const b = limpio.lastIndexOf('}');
        if (a >= 0 && b > a) {
            try {
                return JSON.parse(limpio.slice(a, b + 1));
            } catch (err) { /* seguimos rescatando */ }
        }
        // JSON cortado: se saca el campo "vista" a mano, que es el que importa.
        const m = limpio.match(/"vista"\s*:\s*"((?:[^"\\]|\\.)*)/);
        if (m) {
            const tipo = (limpio.match(/"tipo"\s*:\s*"([a-z]+)"/i) || [])[1];
            return { vista: m[1].replace(/\\n/g, ' ').replace(/\\"/g, '"'), tipo, sirve: !/"sirve"\s*:\s*false/.test(limpio) };
        }
        // Ni JSON hay: si ha contestado en prosa, esa prosa ya describe la foto.
        return /^[{["]/.test(limpio) ? null : { vista: limpio.slice(0, 300) };
    };

    const salida = [];
    const cola = imagenes.slice();
    let hechas = 0;

    const trabajador = async () => {
        for (;;) {
            const i = imagenes.length - cola.length;
            const img = cola.shift();
            if (!img) {
                return;
            }
            let vista = img.alt || '';
            let tipo = 'otro';
            let sirve = true;
            try {
                const txt = await providers.call('vision', {
                    imageBuffer: img.buffer,
                    mime: MIMES[img.ext] || 'image/jpeg',
                    /* Holgado a proposito: los modelos que razonan gastan parte de
                       este presupuesto PENSANDO, y con el margen justo la respuesta
                       llega cortada a la mitad de la frase. */
                    maxTokens: 1500,
                    system,
                    prompt: `Mira la foto y describela.${img.alt ? `\nEl texto alternativo de la pagina dice: "${img.alt}" (puede estar mal, fiate de lo que veas).` : ''}`,
                });
                const json = leerRespuesta(txt) || {};
                vista = String(json.vista || '').trim() || vista;
                tipo = String(json.tipo || 'otro').trim();
                sirve = json.sirve !== false;
            } catch (err) {
                /* Si la vista falla (modelo sin vision, cuota, imagen rara) no se
                   tira la imagen: se queda con el alt y se da por buena. */
            }
            salida[i] = { ...img, vista, tipo, sirve };
            hechas += 1;
            if (onProgress) {
                onProgress(hechas, imagenes.length, vista);
            }
        }
    };

    await Promise.all(
        Array.from({ length: Math.min(concurrencia, imagenes.length) }, trabajador)
    );

    return salida.filter(Boolean);
}

/* ------------------------------------------------- extraer el contenido -- */

/**
 * Se queda con el trozo de HTML que de verdad es el articulo.
 *
 * Primero prueba con las etiquetas semanticas (<article>, <main>, role=main).
 * Si no las hay, puntua cada <div>/<section> por cantidad de texto en parrafos
 * y penaliza los que se llaman "menu", "sidebar", "footer"...
 */
function bloquePrincipal(html) {
    const limpio = html
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(script|style|noscript|svg|iframe|form|button|select)[\s\S]*?<\/\1>/gi, '')
        .replace(/<(nav|header|footer|aside)[\s\S]*?<\/\1>/gi, '');

    const semantico = limpio.match(/<article[^>]*>([\s\S]*?)<\/article>/i)
        || limpio.match(/<main[^>]*>([\s\S]*?)<\/main>/i)
        || limpio.match(/<[^>]+role=["']main["'][^>]*>([\s\S]*?)<\/\w+>/i);
    if (semantico && stripMarkup(semantico[1]).length > 400) {
        return semantico[1];
    }

    // Puntuacion por densidad de texto en parrafos.
    let mejor = { texto: 0, html: limpio };
    const re = /<(div|section)([^>]*)>([\s\S]{400,}?)<\/\1>/gi;
    let m;
    while ((m = re.exec(limpio)) !== null) {
        const atributos = m[2] || '';
        if (BASURA.test(atributos)) {
            continue;
        }
        const dentro = m[3];
        const parrafos = (dentro.match(/<p[^>]*>[\s\S]*?<\/p>/gi) || []).join(' ');
        const puntos = stripMarkup(parrafos).length;
        if (puntos > mejor.texto) {
            mejor = { texto: puntos, html: dentro };
        }
    }
    return mejor.html;
}

/** Convierte el HTML del contenido a Markdown legible. */
function aMarkdown(html, baseUrl) {
    let t = html;

    // Enlaces e imagenes ANTES de tirar las etiquetas.
    t = t.replace(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, texto) => {
        const limpio = stripMarkup(texto).trim();
        if (!limpio) {
            return '';
        }
        let absoluta = href;
        try {
            absoluta = new URL(href, baseUrl).href;
        } catch (err) { /* se deja como venga */ }
        return /^https?:/i.test(absoluta) ? `[${limpio}](${absoluta})` : limpio;
    });
    t = t.replace(/<img[^>]+alt=["']([^"']+)["'][^>]*>/gi, (_, alt) => (alt.trim() ? `\n![${alt.trim()}]\n` : ''));

    // Estructura.
    for (let n = 6; n >= 1; n--) {
        t = t.replace(new RegExp(`<h${n}[^>]*>([\\s\\S]*?)<\\/h${n}>`, 'gi'),
            (_, c) => '\n\n' + '#'.repeat(n) + ' ' + stripMarkup(c).trim() + '\n\n');
    }
    t = t.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, c) => '\n- ' + stripMarkup(c).trim());
    t = t.replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, c) => '**' + stripMarkup(c).trim() + '**');
    t = t.replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, c) => '*' + stripMarkup(c).trim() + '*');
    t = t.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, c) => '\n\n> ' + stripMarkup(c).trim() + '\n\n');
    t = t.replace(/<\/(p|div|tr|h\d)>/gi, '\n\n');
    t = t.replace(/<br\s*\/?>/gi, '\n');

    return stripMarkup(t)
        .replace(/\n{3,}/g, '\n\n')
        .replace(/[ \t]{2,}/g, ' ')
        .split('\n')
        .map((l) => l.trim())
        // Fuera las lineas sueltas que son restos de menu ("Inicio", "Blog"...).
        .filter((l, i, todas) => !(l.length < 3 && !/^#/.test(l) && todas[i - 1] === ''))
        .filter(esProsa)
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/**
 * ¿Esta linea es texto para leer, o es un resto tecnico?
 *
 * Muchas paginas dejan por el camino restos de JSON, CSS o formulas (las fichas
 * de Wikipedia, sin ir mas lejos, sueltan cosas como `C=CC=C3)C(=O)N2C1C(O)=O`).
 * Eso no se puede narrar y encima ensucia el prompt. Se descarta lo que tiene
 * poca proporcion de letras.
 */
function esProsa(linea) {
    const l = linea.trim();
    if (!l) {
        return true;
    }
    // Los titulos se respetan siempre: son la estructura del documento.
    if (/^#{1,6}\s/.test(l)) {
        return true;
    }
    /* El contenido de una lista o una cita TAMBIEN se comprueba: el ruido de las
       fichas tecnicas llega precisamente en forma de vinetas. Se le quita la
       marca para juzgar el texto de dentro. */
    const cuerpo = l.replace(/^([-*>]|\d+\.)\s+/, '').trim();
    if (cuerpo.length < 25) {
        return true;
    }
    // Restos evidentes de JSON o CSS.
    if (/^[{}[\]]/.test(cuerpo) || /"\s*:\s*["{[]/.test(cuerpo) || /\{\s*"\w+"\s*:/.test(cuerpo)) {
        return false;
    }
    /* Se mide sobre el texto SIN los enlaces markdown: una linea con enlaces
       largos es prosa perfectamente legible, aunque la URL tenga muchos
       simbolos. */
    const sinEnlaces = cuerpo.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
    if (sinEnlaces.trim().length < 20) {
        return true;
    }
    const letras = (sinEnlaces.match(/[\p{L}\s]/gu) || []).length;
    return letras / sinEnlaces.length >= 0.72;
}

/* ------------------------------------------------------------- publico -- */

/**
 * Lee una URL y devuelve su contenido en Markdown, mas lo que se sepa de ella.
 */
async function leerUrl(url) {
    const { html, url: finalUrl } = await descargar(url);
    const info = metadatos(html, finalUrl);
    const estructurados = datosEstructurados(html);
    const contenido = bloquePrincipal(html);
    const markdown = aMarkdown(contenido, finalUrl);
    const imagenes = extraerImagenes(html, finalUrl, contenido);

    if (markdown.length < 200 && !Object.keys(estructurados).length) {
        throw new Error('Apenas he sacado texto de esa pagina. '
            + 'Suele pasar cuando el contenido lo pinta JavaScript despues de cargar '
            + '(tiendas y redes sociales sobre todo). Copia el texto a mano y usa la opcion "Texto pegado".');
    }

    const partes = [];
    if (info.title) { partes.push('# ' + info.title); }
    partes.push('');
    partes.push('**Fuente:** ' + finalUrl);
    if (info.siteName) { partes.push('**Sitio:** ' + info.siteName); }
    if (info.author) { partes.push('**Autor:** ' + info.author); }
    if (info.published) { partes.push('**Publicado:** ' + info.published); }
    if (info.description) { partes.push('', '**Resumen:** ' + info.description); }

    if (estructurados.producto) {
        const p = estructurados.producto;
        partes.push('', '## Datos del producto');
        if (p.nombre) { partes.push('- **Nombre:** ' + p.nombre); }
        if (p.marca) { partes.push('- **Marca:** ' + p.marca); }
        if (p.precio) { partes.push('- **Precio:** ' + p.precio + ' ' + (p.moneda || '')); }
        if (p.disponible) { partes.push('- **Disponibilidad:** ' + p.disponible); }
        if (p.valoracion) { partes.push('- **Valoracion:** ' + p.valoracion + '/5 (' + (p.opiniones || '?') + ' opiniones)'); }
        if (p.sku) { partes.push('- **Referencia:** ' + p.sku); }
    }
    if (estructurados.receta) {
        const r = estructurados.receta;
        partes.push('', '## Receta');
        if (r.raciones) { partes.push('- **Raciones:** ' + r.raciones); }
        if (r.ingredientes) { partes.push('', '**Ingredientes:**', ...r.ingredientes.map((x) => '- ' + x)); }
        if (r.pasos) { partes.push('', '**Pasos:**', ...r.pasos.map((x, i) => (i + 1) + '. ' + x)); }
    }

    partes.push('', '---', '', markdown);

    const texto = partes.join('\n');
    return {
        url: finalUrl,
        markdown: texto,
        meta: info,
        structured: estructurados,
        imagenes,
        words: texto.split(/\s+/).filter(Boolean).length,
        chars: texto.length,
    };
}

/** Lee varias URLs, tolerando que alguna falle. */
async function leerVarias(urls, { onProgress } = {}) {
    const ok = [];
    const fallos = [];
    for (let i = 0; i < urls.length; i++) {
        if (onProgress) {
            onProgress(i + 1, urls.length, urls[i]);
        }
        try {
            ok.push(await leerUrl(urls[i]));
        } catch (err) {
            fallos.push({ url: urls[i], error: err.message });
        }
    }
    return { paginas: ok, fallos };
}

module.exports = { leerUrl, leerVarias, urlValida, aMarkdown, bloquePrincipal, datosEstructurados, extraerImagenes, descargarImagenes, describirImagenes };
