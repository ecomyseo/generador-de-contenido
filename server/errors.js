/**
 * errors.js — traduce errores tecnicos a instrucciones accionables.
 * Lo usan tanto la API (routes.js) como la cola de trabajos (jobs.js): un fallo
 * dentro de un trabajo largo tiene que explicarse igual de bien que uno directo.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

/**
 * Quita cualquier credencial de un texto ANTES de que se vea.
 *
 * Los mensajes de error acaban en el panel de trabajos, en un aviso emergente,
 * en el log de la consola y muchas veces en una captura que el usuario pega en
 * un foro pidiendo ayuda. Una clave ahi es una clave regalada.
 */
function sinSecretos(texto) {
    let t = String(texto);

    // Credenciales en formato clave=valor, esten dentro de una URL o sueltas.
    t = t.replace(/((?:^|[?&\s])(?:key|api_key|apikey|token|access_token|secret|password|sig|signature)=)[^&\s"']+/gi, '$1[oculta]');
    t = t.replace(/\b(AIza[0-9A-Za-z_\-]{10,})/g, '[clave de Google oculta]');
    t = t.replace(/\b(sk-[A-Za-z0-9_\-]{12,})/g, '[clave oculta]');
    t = t.replace(/\b(sk_[A-Za-z0-9]{12,})/g, '[clave oculta]');
    t = t.replace(/\b(r8_[A-Za-z0-9]{12,})/g, '[clave oculta]');
    t = t.replace(/(Bearer\s+)[A-Za-z0-9._\-]{12,}/gi, '$1[oculto]');

    // Y, por si acaso, las claves REALES que haya configuradas ahora mismo.
    try {
        const { keyStatus, getKey } = require('./config');
        for (const proveedor of Object.keys(keyStatus())) {
            const valor = getKey(proveedor);
            if (valor && valor.length > 8) {
                t = t.split(valor).join('[clave de ' + proveedor + ' oculta]');
            }
        }
    } catch (err) { /* si no se puede leer la config, ya se ha limpiado por patron */ }

    return t;
}

function explain(err) {
    const message = sinSecretos(err && err.message ? err.message : String(err));
    const config = require('./config');

    /* Saturacion del proveedor (529 de Anthropic, 503 en general). No es culpa
       del usuario ni de su clave: se arregla esperando y reintentando. */
    if (/\b529\b|overloaded/i.test(message)) {
        return 'El proveedor de IA esta SATURADO ahora mismo (error 529). No es culpa tuya ni de tu clave.\n\n'
            + 'Espera un par de minutos y pulsa REINTENTAR en este mismo trabajo: continuara donde lo dejo, '
            + 'sin volver a generar lo que ya estaba hecho.\n\n'
            + 'Si te pasa a menudo, cambia el proveedor de texto en Ajustes (Gemini suele ir mas descargado).';
    }
    if (/\b503\b|temporarily unavailable|service unavailable/i.test(message)) {
        return 'El proveedor de IA no esta disponible en este momento. Espera un poco y pulsa REINTENTAR.';
    }
    if (/\b504\b|timeout|ETIMEDOUT|aborted/i.test(message)) {
        return 'La peticion ha tardado demasiado y se ha cortado. Pulsa REINTENTAR: continuara donde lo dejo.\n\n'
            + 'Detalle: ' + message;
    }

    if (/EPERM|EACCES/i.test(message)) {
        return 'Windows no me deja escribir en la carpeta de trabajo:\n' + config.ROOT
            + '\n\nCierra Generador de Contenido y vuelve a abrirlo: se pasara solo a tu carpeta de Documentos.'
            + '\nSi sigue fallando, desinstalalo y vuelve a instalarlo SIN elegir "Archivos de programa"'
            + ' (deja la carpeta que propone el instalador), o usa la version PORTABLE en una carpeta tuya.';
    }
    if (/ENOSPC/i.test(message)) {
        return 'No queda espacio en el disco. Libera sitio y vuelve a intentarlo.';
    }
    if (/EBUSY/i.test(message)) {
        return 'Hay un fichero en uso por otro programa. Cierra el reproductor de video o el explorador y reintenta.';
    }
    if (/EMFILE|ENFILE/i.test(message)) {
        return 'Demasiados ficheros abiertos a la vez. Baja el numero de trabajos en paralelo y reintenta.';
    }
    if (/ENOTFOUND|ECONNREFUSED|ENETUNREACH|EAI_AGAIN/i.test(message)) {
        return 'No hay conexion con el proveedor de IA. Comprueba tu internet y pulsa REINTENTAR.\n\n'
            + 'Detalle: ' + message;
    }
    if (/ENOENT.*ffmpeg|ffmpeg.*ENOENT/i.test(message)) {
        return 'No encuentro el motor de video (ffmpeg). Reinstala el programa: falta la carpeta bin.';
    }
    return message;
}

module.exports = { explain, sinSecretos };
