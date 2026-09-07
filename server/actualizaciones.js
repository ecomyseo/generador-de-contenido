/**
 * actualizaciones.js — ¿hay una version nueva del programa?
 *
 * POR QUE ASI Y NO CON UN ACTUALIZADOR AUTOMATICO
 * electron-updater necesita instaladores firmados y un servidor de
 * actualizaciones; sin certificado, en Windows salta el SmartScreen igual y en
 * macOS ni arranca. Lo que si se puede hacer sin nada de eso es PREGUNTAR a
 * GitHub cual es la ultima release publicada, compararla con la version que
 * corre, y ensenar un aviso con el enlace. El usuario decide cuando.
 *
 * Se consulta como mucho una vez cada seis horas, sin clave (la API publica de
 * GitHub admite 60 peticiones por hora sin autenticar, y esto hace una), y si
 * no hay red o GitHub no contesta, no pasa nada: se calla.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const REPO = 'ecomyseo/generador-de-contenido';
const URL_API = `https://api.github.com/repos/${REPO}/releases/latest`;
const URL_RELEASES = `https://github.com/${REPO}/releases`;
const CADA = 6 * 3600 * 1000;

let cache = { cuando: 0, respuesta: null };

/** "v0.6.0" -> [0, 6, 0] */
function partes(v) {
    return String(v || '').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
}

/** true si `b` es mas nueva que `a`. */
function esMasNueva(a, b) {
    const pa = partes(a);
    const pb = partes(b);
    for (let i = 0; i < 3; i++) {
        if (pb[i] !== pa[i]) {
            return pb[i] > pa[i];
        }
    }
    return false;
}

function versionActual() {
    try {
        return require('../package.json').version;
    } catch (err) {
        return '0.0.0';
    }
}

/**
 * @returns {Promise<{actual:string, ultima:string|null, hayNueva:boolean, url:string, nombre:string, notas:string, comprobado:boolean}>}
 */
async function comprobar({ forzar = false } = {}) {
    const actual = versionActual();
    if (!forzar && cache.respuesta && Date.now() - cache.cuando < CADA) {
        return Object.assign({}, cache.respuesta, { actual, hayNueva: esMasNueva(actual, cache.respuesta.ultima) });
    }

    const base = { actual, ultima: null, hayNueva: false, url: URL_RELEASES, nombre: '', notas: '', comprobado: false };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const res = await fetch(URL_API, {
            headers: { accept: 'application/vnd.github+json', 'user-agent': 'generador-de-contenido' },
            signal: controller.signal,
        });
        if (!res.ok) {
            return base;
        }
        const rel = await res.json();
        const ultima = String(rel.tag_name || rel.name || '').trim();
        const respuesta = {
            actual,
            ultima: ultima || null,
            hayNueva: Boolean(ultima) && esMasNueva(actual, ultima),
            url: rel.html_url || URL_RELEASES,
            nombre: rel.name || ultima,
            notas: String(rel.body || '').slice(0, 1500),
            publicada: rel.published_at || '',
            comprobado: true,
        };
        cache = { cuando: Date.now(), respuesta };
        return respuesta;
    } catch (err) {
        return base;
    } finally {
        clearTimeout(timer);
    }
}

module.exports = { comprobar, esMasNueva, versionActual, REPO, URL_RELEASES };
