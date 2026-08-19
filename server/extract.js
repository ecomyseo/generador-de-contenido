/**
 * extract.js — saca el texto de la fuente que traiga el usuario.
 *
 *   .txt .md .markdown   lectura directa
 *   .docx .epub          son ficheros ZIP: lector ZIP propio + limpieza de XML
 *   .pdf                 NO se parsea aqui. Los modelos modernos (Gemini,
 *                        Claude, OpenAI) leen el PDF nativamente mucho mejor
 *                        que cualquier extractor casero, asi que se envia tal
 *                        cual como documento adjunto.
 *   .html .htm           limpieza de etiquetas
 *
 * Sin dependencias externas: solo zlib de Node.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

/* ------------------------------------------------------------- lector ZIP -- */

/**
 * Lee un ZIP desde su directorio central. Soporta almacenado (0) y deflate (8),
 * que es todo lo que usan DOCX y EPUB.
 */
function readZip(buffer) {
    // Fin del directorio central: firma 0x06054b50, buscada desde el final.
    let eocd = -1;
    for (let i = buffer.length - 22; i >= 0 && i > buffer.length - 66000; i--) {
        if (buffer.readUInt32LE(i) === 0x06054b50) {
            eocd = i;
            break;
        }
    }
    if (eocd < 0) {
        throw new Error('No parece un fichero ZIP valido (DOCX/EPUB corrupto?)');
    }

    const entryCount = buffer.readUInt16LE(eocd + 10);
    let offset = buffer.readUInt32LE(eocd + 16);
    const files = new Map();

    for (let i = 0; i < entryCount; i++) {
        if (buffer.readUInt32LE(offset) !== 0x02014b50) {
            break;
        }
        const method = buffer.readUInt16LE(offset + 10);
        const compressedSize = buffer.readUInt32LE(offset + 20);
        const nameLength = buffer.readUInt16LE(offset + 28);
        const extraLength = buffer.readUInt16LE(offset + 30);
        const commentLength = buffer.readUInt16LE(offset + 32);
        const localOffset = buffer.readUInt32LE(offset + 42);
        // El estandar ZIP manda "/", pero algunas herramientas de Windows
        // (Compress-Archive, entre otras) escriben "\". Se normaliza.
        const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength).replace(/\\/g, '/');

        // En la cabecera local los campos de longitud pueden diferir: se releen.
        const localNameLength = buffer.readUInt16LE(localOffset + 26);
        const localExtraLength = buffer.readUInt16LE(localOffset + 28);
        const dataStart = localOffset + 30 + localNameLength + localExtraLength;
        const raw = buffer.subarray(dataStart, dataStart + compressedSize);

        files.set(name, () => {
            if (method === 0) {
                return raw;
            }
            if (method === 8) {
                return zlib.inflateRawSync(raw);
            }
            throw new Error('Metodo de compresion ZIP no soportado: ' + method);
        });

        offset += 46 + nameLength + extraLength + commentLength;
    }
    return files;
}

/* --------------------------------------------------------------- limpieza -- */

function decodeEntities(text) {
    const named = {
        amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
        aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
        ntilde: 'ñ', Ntilde: 'Ñ', uuml: 'ü', laquo: '«', raquo: '»',
        mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘',
        ldquo: '“', rdquo: '”',
    };
    return String(text)
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
        .replace(/&([a-z]+);/gi, (m, name) => (named[name] !== undefined ? named[name] : m));
}

/** Convierte XHTML/XML a texto plano conservando los saltos de parrafo. */
function stripMarkup(xml) {
    return decodeEntities(
        String(xml)
            .replace(/<\?xml[\s\S]*?\?>/g, '')
            .replace(/<!--[\s\S]*?-->/g, '')
            .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
            // Saltos de parrafo antes de quitar etiquetas.
            .replace(/<\/(p|div|h[1-6]|li|tr|br|w:p)\s*\/?>/gi, '\n')
            .replace(/<w:br\s*\/?>/gi, '\n')
            .replace(/<[^>]+>/g, '')
    )
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/^[ \t]+|[ \t]+$/gm, '')
        .trim();
}

/* ----------------------------------------------------------------- DOCX -- */

function fromDocx(buffer) {
    const zip = readZip(buffer);
    const doc = zip.get('word/document.xml');
    if (!doc) {
        throw new Error('El .docx no contiene word/document.xml');
    }
    return stripMarkup(doc().toString('utf8'));
}

/* ----------------------------------------------------------------- EPUB -- */

function fromEpub(buffer) {
    const zip = readZip(buffer);

    // El contenedor apunta al OPF, y el OPF define el orden de lectura (spine).
    let opfPath = null;
    const container = zip.get('META-INF/container.xml');
    if (container) {
        const m = container().toString('utf8').match(/full-path="([^"]+)"/);
        if (m) {
            opfPath = m[1];
        }
    }
    if (!opfPath) {
        opfPath = Array.from(zip.keys()).find((k) => k.endsWith('.opf'));
    }
    if (!opfPath) {
        throw new Error('El .epub no tiene fichero OPF');
    }

    const opf = zip.get(opfPath)().toString('utf8');
    const baseDir = path.posix.dirname(opfPath) === '.' ? '' : path.posix.dirname(opfPath) + '/';

    // manifest: id -> href
    const manifest = {};
    for (const item of opf.match(/<item\b[^>]*>/gi) || []) {
        const id = (item.match(/id="([^"]+)"/i) || [])[1];
        const href = (item.match(/href="([^"]+)"/i) || [])[1];
        if (id && href) {
            manifest[id] = href;
        }
    }

    // spine: orden real de los capitulos
    const order = [];
    for (const ref of opf.match(/<itemref\b[^>]*>/gi) || []) {
        const idref = (ref.match(/idref="([^"]+)"/i) || [])[1];
        if (idref && manifest[idref]) {
            order.push(manifest[idref]);
        }
    }
    const hrefs = order.length
        ? order
        : Object.values(manifest).filter((h) => /\.x?html?$/i.test(h));

    const chapters = [];
    for (const href of hrefs) {
        const clean = decodeURIComponent(href.split('#')[0]);
        const entry = zip.get(baseDir + clean) || zip.get(clean);
        if (!entry) {
            continue;
        }
        const text = stripMarkup(entry().toString('utf8'));
        if (text.length > 200) {
            chapters.push(text);
        }
    }
    if (!chapters.length) {
        throw new Error('No he podido leer ningun capitulo del .epub');
    }
    return chapters.join('\n\n\n');
}

/* ---------------------------------------------------------------- publico -- */

const NATIVE_PDF = '__PDF__';

/**
 * Devuelve {kind:'text', text} o {kind:'pdf', buffer} (para mandarlo al modelo).
 */
function extract(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    const buffer = fs.readFileSync(filePath);

    switch (ext) {
        case '.txt':
        case '.md':
        case '.markdown':
        case '.rtf':
            return { kind: 'text', text: stripRtf(buffer.toString('utf8')) };
        case '.html':
        case '.htm':
        case '.xhtml':
            return { kind: 'text', text: stripMarkup(buffer.toString('utf8')) };
        case '.docx':
            return { kind: 'text', text: fromDocx(buffer) };
        case '.epub':
            return { kind: 'text', text: fromEpub(buffer) };
        case '.pdf':
            return { kind: 'pdf', buffer, mime: 'application/pdf' };
        case '.doc':
            throw new Error('El formato .doc antiguo no se puede leer. Abrelo en Word y guardalo como .docx o .pdf.');
        default:
            // Ultimo intento: si parece texto, se acepta.
            const text = buffer.toString('utf8');
            if (/[\x00-\x08\x0e-\x1f]/.test(text.slice(0, 2000))) {
                throw new Error('No se que formato es "' + ext + '". Formatos admitidos: PDF, DOCX, EPUB, TXT, MD, HTML.');
            }
            return { kind: 'text', text: text.trim() };
    }
}

function stripRtf(text) {
    if (!text.startsWith('{\\rtf')) {
        return text;
    }
    return text
        .replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
        .replace(/\\par[d]?/g, '\n')
        .replace(/\{\\\*[^}]*\}/g, '')
        .replace(/\\[a-z]+-?\d*\s?/gi, '')
        .replace(/[{}]/g, '')
        .trim();
}

/** Corta el texto en trozos por parrafos, sin partir frases. */
function chunk(text, maxChars = 60000) {
    const paragraphs = String(text).split(/\n{2,}/);
    const chunks = [];
    let buffer = '';
    for (const paragraph of paragraphs) {
        if (buffer.length + paragraph.length + 2 > maxChars && buffer) {
            chunks.push(buffer.trim());
            buffer = '';
        }
        buffer += paragraph + '\n\n';
    }
    if (buffer.trim()) {
        chunks.push(buffer.trim());
    }
    return chunks;
}

function wordCount(text) {
    return String(text).split(/\s+/).filter(Boolean).length;
}

module.exports = { extract, chunk, wordCount, stripMarkup, readZip, NATIVE_PDF };
