/**
 * module-scan.js — lee la carpeta de un modulo de codigo y arma un dossier que
 * la IA pueda entender para escribir un video de ayuda.
 *
 * Prioridad de lectura, de mas util a menos:
 *   1. La documentacion escrita (docs/*.md, README) — es lo que mejor explica
 *      QUE hace el modulo y para quien.
 *   2. Metadatos del fichero principal (nombre, version, descripcion, tabs).
 *   3. Opciones de configuracion (Configuration::updateValue / get) — de aqui
 *      salen las pantallas que hay que capturar.
 *   4. Controladores, hooks y plantillas — las PANTALLAS del modulo.
 *   5. Firmas de clases y metodos. Nunca el codigo entero: no cabe y no aporta.
 *
 * Solo se lee la carpeta indicada. Nunca se recorre el disco.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');

const SKIP_DIRS = new Set(['node_modules', '.git', 'vendor', 'logs', 'cache', 'uploads', 'llm_context', 'skills', 'knowledge']);
const MAX_DOC_CHARS = 120000;

function listFiles(dir, { maxDepth = 4, depth = 0, out = [] } = {}) {
    let entries;
    try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
        return out;
    }
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (depth < maxDepth && !SKIP_DIRS.has(entry.name) && !entry.name.startsWith('.')) {
                listFiles(full, { maxDepth, depth: depth + 1, out });
            }
        } else {
            out.push(full);
        }
    }
    return out;
}

function read(file, limit = 200000) {
    try {
        const text = fs.readFileSync(file, 'utf8');
        return text.length > limit ? text.slice(0, limit) + '\n…(recortado)' : text;
    } catch (err) {
        return '';
    }
}

/* ------------------------------------------------- metadatos del modulo -- */

/**
 * Saca del fichero principal lo que describe al modulo de cara al usuario.
 */
function readMainFile(file) {
    const code = read(file, 400000);
    const meta = {};
    const buscar = (re) => {
        const m = code.match(re);
        return m ? m[1].trim() : '';
    };
    meta.name = buscar(/\$this->name\s*=\s*'([^']+)'/);
    meta.version = buscar(/\$this->version\s*=\s*'([^']+)'/);
    meta.author = buscar(/\$this->author\s*=\s*'([^']+)'/);
    meta.displayName = buscar(/displayName\s*=\s*\$this->(?:l|trans)\(\s*'([^']+)'/)
        || buscar(/displayName\s*=\s*'([^']+)'/);
    meta.description = buscar(/description\s*=\s*\$this->(?:l|trans)\(\s*'([^']+)'/)
        || buscar(/description\s*=\s*'([^']+)'/);
    meta.psVersions = buscar(/'min'\s*=>\s*'([^']+)'/);

    /* OJO: con la bandera /g, String.match() devuelve las coincidencias
       ENTERAS, no los grupos. Hay que usar matchAll y quedarse con el grupo 1;
       intentar recortar con un replace codicioso vacia el resultado. */
    const todos = (re) => Array.from(new Set(
        Array.from(code.matchAll(re), (m) => m[1]).filter(Boolean)
    ));

    // Hooks: donde engancha el modulo en la tienda.
    meta.hooks = todos(/registerHook\(\s*'([A-Za-z]+)'/g);

    // Opciones de configuracion. Los nombres de campo del formulario son la
    // mejor fuente: son literalmente los ajustes que ve el usuario.
    const desdeFormulario = todos(/'name'\s*=>\s*'([A-Z][A-Z0-9_]{3,})'/g);
    const desdeConfiguration = todos(/Configuration::(?:updateValue|get|hasKey)\(\s*'([A-Z][A-Z0-9_]{3,})'/g);
    meta.configKeys = Array.from(new Set(desdeFormulario.concat(desdeConfiguration)))
        .filter((k) => !/^PS_/.test(k) && !/^GMARTOS_/.test(k))
        .slice(0, 150);
    meta.formFields = desdeFormulario.slice(0, 150);

    // Pestanas del back-office.
    meta.tabs = todos(/'class_name'\s*=>\s*'([A-Za-z]+)'/g);

    // Titulos de las pestanas del formulario de configuracion: cada una suele
    // ser una SECCION de ajustes, y por tanto una captura distinta.
    meta.formTabs = todos(/'title'\s*=>\s*\$this->(?:l|trans)\(\s*'([^']{3,60})'/g).slice(0, 40);

    return meta;
}

/* ----------------------------------------------------------- estructura -- */

function classify(files, root) {
    const rel = (f) => path.relative(root, f).split(path.sep).join('/');
    const out = {
        docs: [], adminControllers: [], frontControllers: [], classes: [],
        templates: [], js: [], css: [], sql: [], translations: [], other: [],
    };
    for (const f of files) {
        const r = rel(f);
        const lower = r.toLowerCase();
        if (/\.md$/.test(lower)) { out.docs.push(r); }
        else if (/^controllers\/admin\//.test(lower)) { out.adminControllers.push(r); }
        else if (/^controllers\/front\//.test(lower)) { out.frontControllers.push(r); }
        else if (/^classes\//.test(lower)) { out.classes.push(r); }
        else if (/\.tpl$/.test(lower)) { out.templates.push(r); }
        else if (/\.js$/.test(lower)) { out.js.push(r); }
        else if (/\.css$/.test(lower)) { out.css.push(r); }
        else if (/\.sql$/.test(lower)) { out.sql.push(r); }
        else if (/^translations\//.test(lower)) { out.translations.push(r); }
        else if (!/index\.php$/.test(lower)) { out.other.push(r); }
    }
    return out;
}

/**
 * De cada controlador de admin saca su nombre legible: cada uno suele ser una
 * PANTALLA del modulo, y por tanto una captura.
 */
function screensFromControllers(root, controllers) {
    return controllers
        .filter((c) => !/index\.php$/i.test(c))
        .map((c) => {
            const base = path.basename(c, '.php');
            const code = read(path.join(root, c), 60000);
            const titulo = (code.match(/\$this->(?:page_header_toolbar_title|meta_title)\s*=\s*\$?this?->?\w*\(?\s*'([^']+)'/) || [])[1] || '';
            return {
                file: c,
                controller: base.replace(/Controller$/, ''),
                title: titulo,
                hasList: /renderList|\$this->fields_list/.test(code),
                hasForm: /renderForm|\$this->fields_form/.test(code),
            };
        });
}

/* -------------------------------------------------------------- dossier -- */

/**
 * Lee el modulo y devuelve el dossier para la IA.
 */
function scanModule(root) {
    if (!fs.existsSync(root)) {
        throw new Error('No existe esa carpeta: ' + root);
    }
    const stat = fs.statSync(root);
    if (!stat.isDirectory()) {
        throw new Error('Eso no es una carpeta: ' + root);
    }

    const files = listFiles(root);
    if (!files.length) {
        throw new Error('La carpeta esta vacia.');
    }
    const nombreCarpeta = path.basename(root);
    const grupos = classify(files, root);

    // Fichero principal: <carpeta>.php en la raiz.
    const mainCandidates = [
        path.join(root, nombreCarpeta + '.php'),
        ...files.filter((f) => path.dirname(f) === root && /\.php$/.test(f) && !/index\.php$/.test(f)),
    ];
    const mainFile = mainCandidates.find((f) => fs.existsSync(f));
    const meta = mainFile ? readMainFile(mainFile) : {};

    // Documentacion: lo mas valioso. Se prioriza la de usuario.
    const orden = (d) => {
        const l = d.toLowerCase();
        if (/user|usuario|manual|guia|guide|buyer/.test(l)) return 0;
        if (/readme/.test(l)) return 1;
        if (/technical|tecnic/.test(l)) return 2;
        if (/developer|dev/.test(l)) return 3;
        return 4;
    };
    const docsOrdenados = grupos.docs.slice().sort((a, b) => orden(a) - orden(b));

    let presupuesto = MAX_DOC_CHARS;
    const documentacion = [];
    for (const d of docsOrdenados) {
        if (presupuesto <= 0) {
            break;
        }
        const texto = read(path.join(root, d), presupuesto);
        if (texto.trim().length < 80) {
            continue;
        }
        documentacion.push({ file: d, chars: texto.length, text: texto });
        presupuesto -= texto.length;
    }

    const pantallas = screensFromControllers(root, grupos.adminControllers);

    return {
        root,
        folder: nombreCarpeta,
        meta,
        counts: {
            files: files.length,
            docs: grupos.docs.length,
            adminControllers: pantallas.length,
            frontControllers: grupos.frontControllers.length,
            classes: grupos.classes.length,
            templates: grupos.templates.length,
        },
        structure: grupos,
        screens: pantallas,
        documentation: documentacion,
        docsIncluded: documentacion.map((d) => d.file),
        docsOmitted: docsOrdenados.filter((d) => !documentacion.some((x) => x.file === d)),
    };
}

/**
 * Convierte el dossier en el texto que se le manda a la IA.
 */
function toBrief(dossier) {
    const m = dossier.meta || {};
    const partes = [];

    partes.push(`MODULO: ${dossier.folder}`);
    if (m.displayName) { partes.push(`Nombre visible: ${m.displayName}`); }
    if (m.version) { partes.push(`Version: ${m.version}`); }
    if (m.description) { partes.push(`Descripcion: ${m.description}`); }
    if (m.author) { partes.push(`Autor: ${m.author}`); }

    if (dossier.screens.length) {
        partes.push('\nPANTALLAS DE ADMINISTRACION (cada una es candidata a captura):');
        for (const p of dossier.screens) {
            partes.push(`- ${p.controller}${p.title ? ' — "' + p.title + '"' : ''}`
                + (p.hasList ? ' [listado]' : '') + (p.hasForm ? ' [formulario]' : ''));
        }
    }
    if (m.tabs && m.tabs.length) {
        partes.push(`\nPESTANAS EN EL MENU: ${m.tabs.join(', ')}`);
    }
    if (m.hooks && m.hooks.length) {
        partes.push(`\nDONDE ACTUA EN LA TIENDA (hooks): ${m.hooks.join(', ')}`);
    }
    if (m.configKeys && m.configKeys.length) {
        partes.push(`\nOPCIONES DE CONFIGURACION (${m.configKeys.length}): ${m.configKeys.join(', ')}`);
    }
    if (dossier.structure.frontControllers.length) {
        partes.push(`\nPARTE PUBLICA (front): ${dossier.structure.frontControllers.join(', ')}`);
    }

    partes.push('\n\n===== DOCUMENTACION DEL MODULO =====');
    for (const d of dossier.documentation) {
        partes.push(`\n----- ${d.file} -----\n${d.text}`);
    }

    return partes.join('\n');
}

module.exports = { scanModule, toBrief, listFiles };
