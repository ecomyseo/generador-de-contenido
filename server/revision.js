/**
 * revision.js — mira si un episodio esta listo ANTES de montarlo.
 *
 * POR QUE EXISTE
 * Montar un episodio de 200 planos son horas. Descubrir al final que catorce
 * planos salieron en negro porque nunca se eligio imagen, o que hay tres mudos
 * porque falta la locucion, significa tirar todo ese tiempo. Y el video sale
 * "bien": no falla nada, simplemente esta mal, y hay que verlo entero para
 * enterarse.
 *
 * Asi que se comprueba antes, que cuesta un segundo.
 *
 * QUE ES GRAVE Y QUE NO
 *   grave  -> el episodio saldria roto o vacio. Se avisa y se pide confirmar.
 *   aviso  -> se puede montar, pero probablemente no es lo que se queria.
 *   nota   -> informacion util, nada que arreglar.
 *
 * NO decide por el usuario: devuelve la lista y quien monta elige. Hay casos
 * legitimos de montar a medias (ver como va un episodio con la mitad de los
 * planos hechos).
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const project = require('./project');

/* Segundos a partir de los cuales un plano de UNA sola imagen se hace pesado.
   No es un capricho: con el zoom por defecto, el Ken Burns deja de percibirse
   pasados los ~107 s (ver MIN_ZOOM_POR_SEGUNDO en ffmpeg.js), asi que a partir
   de ahi lo que hay en pantalla es una foto quieta y nada mas. A los 90 ya se
   nota, y ahora hay solucion: repartir el plano entre varias imagenes. */
const PLANO_LARGO = 90;

/** El plano tiene imagen o clip elegido, y el fichero existe de verdad? */
function visualDe(shot) {
    const clip = shot.selectedVideo ? project.abs(shot.selectedVideo) : null;
    if (clip && fs.existsSync(clip)) {
        return { tipo: 'video', file: clip };
    }
    if (clip) {
        return { tipo: 'video-roto', file: clip };
    }
    /* Varias imagenes encadenadas con fundido. Si alguna se ha perdido pero
       queda al menos una, el plano se monta igual: se avisa, pero no es grave. */
    const varias = (Array.isArray(shot.selectedImages) ? shot.selectedImages : [])
        .map((rel) => (rel ? project.abs(rel) : null));
    if (varias.length) {
        const vivas = varias.filter((f) => f && fs.existsSync(f));
        if (vivas.length === varias.length) {
            return { tipo: vivas.length > 1 ? 'imagenes' : 'imagen', file: vivas[0], cuantas: vivas.length };
        }
        if (vivas.length) {
            return { tipo: 'imagenes-incompletas', file: vivas[0], cuantas: vivas.length, faltan: varias.length - vivas.length };
        }
        return { tipo: 'imagen-rota', file: varias[0] };
    }

    const img = shot.selectedImage ? project.abs(shot.selectedImage) : null;
    if (img && fs.existsSync(img)) {
        return { tipo: 'imagen', file: img };
    }
    if (img) {
        return { tipo: 'imagen-rota', file: img };
    }
    /* Sin elegir, pero puede haber variantes generadas esperando a que alguien
       las mire: eso NO es lo mismo que no tener nada, y el consejo cambia. */
    const hay = (shot.images || []).length + (shot.videos || []).length;
    return { tipo: hay ? 'sin-elegir' : 'sin-nada', variantes: hay };
}

/** Texto que este plano deberia locutar. */
function textoDe(shot) {
    return (shot.narration || []).join(' ').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Revisa un episodio.
 *
 * @param {object} episode
 * @param {string} [lang]  idioma en el que se va a montar
 * @returns {{ok:boolean, grave:number, problemas:Array, resumen:object}}
 */
function revisar(episode, lang) {
    const shots = (episode && episode.shots) || [];
    const idiomas = require('./idiomas');
    const principal = (() => {
        try { return idiomas.del().principal; } catch (err) { return null; }
    })();

    const sinNada = [];
    const sinElegir = [];
    const ficheroPerdido = [];
    const incompletos = [];
    const sinVoz = [];
    const vozPerdida = [];
    const mudosAdrede = [];
    const larguisimos = [];
    const mudos = [];

    for (let i = 0; i < shots.length; i++) {
        const shot = shots[i];
        const etiqueta = shot.key || `plano ${i + 1}`;

        /* --- imagen o clip --- */
        const v = visualDe(shot);
        if (v.tipo === 'sin-nada') { sinNada.push(etiqueta); }
        else if (v.tipo === 'sin-elegir') { sinElegir.push(`${etiqueta} (${v.variantes} sin elegir)`); }
        else if (v.tipo === 'imagen-rota' || v.tipo === 'video-roto') { ficheroPerdido.push(etiqueta); }
        else if (v.tipo === 'imagenes-incompletas') { incompletos.push(`${etiqueta} (faltan ${v.faltan} de ${v.faltan + v.cuantas})`); }

        /* --- planos que se van a hacer eternos --- */
        const dura = Number(shot.voiceDuration) || Number(shot.suggestedDuration) || 0;
        /* Cuantas imagenes tiene ASIGNADAS, exista o no el fichero ahora
           mismo: que falte uno es otro problema y se reporta aparte. Lo que
           decide si el plano se va a hacer eterno es cuantas hay puestas. */
        const cuantasImagenes = (Array.isArray(shot.selectedImages) && shot.selectedImages.length)
            ? shot.selectedImages.length
            : (shot.selectedImage ? 1 : 0);
        /* Un CLIP de video no se hace eterno: ya se mueve solo. */
        const esClip = Boolean(shot.selectedVideo);
        if (dura >= PLANO_LARGO && cuantasImagenes === 1 && !esClip) {
            larguisimos.push(etiqueta + ' (' + Math.round(dura) + ' s)');
        }

        /* --- locucion --- */
        const texto = textoDe(shot);
        let version = shot;
        if (lang && principal && lang !== principal) {
            try { version = idiomas.versionPlano(shot, lang, principal) || shot; } catch (err) { /* se usa el plano */ }
        }
        const voz = version.voiceFile ? project.abs(version.voiceFile) : null;

        if (!texto) {
            /* Un plano sin texto no es un fallo: hay cabeceras y transiciones
               que van a proposito sin nadie hablando. */
            mudosAdrede.push(etiqueta);
        } else if (!voz) {
            sinVoz.push(etiqueta);
        } else if (!fs.existsSync(voz)) {
            vozPerdida.push(etiqueta);
        } else {
            /* Un audio que pesa cuatro bytes por segundo es silencio: la
               generacion salio mal y el plano va a ir mudo sin que nada falle.
               Se mira el TAMANO y no el nivel real porque medirlo de verdad son
               200 llamadas a ffprobe y esto tiene que ir en un segundo. */
            try {
                const bytes = fs.statSync(voz).size;
                const seg = Number(version.voiceDuration) || 0;
                if (seg > 1 && bytes / seg < 600) {
                    mudos.push(etiqueta);
                }
            } catch (err) { /* si no se puede mirar, no se dice nada */ }
        }
    }

    const problemas = [];
    const lista = (arr, max = 8) => arr.slice(0, max).join(', ') + (arr.length > max ? ` y ${arr.length - max} mas` : '');

    if (!shots.length) {
        problemas.push({
            nivel: 'grave', clave: 'sin-planos',
            titulo: 'El episodio no tiene planos',
            detalle: 'No hay nada que montar. Revisa que el guion se haya importado bien.',
        });
    }

    if (sinNada.length) {
        problemas.push({
            nivel: 'grave', clave: 'sin-imagen',
            titulo: `${sinNada.length} plano${sinNada.length > 1 ? 's' : ''} sin ninguna imagen`,
            detalle: `Se montaria${sinNada.length > 1 ? 'n' : ''} en NEGRO: ${lista(sinNada)}.`,
            consejo: 'Genera las imagenes de esos planos antes de montar (Editor -> 1 · Imagenes).',
            planos: sinNada,
        });
    }

    if (sinElegir.length) {
        problemas.push({
            nivel: 'grave', clave: 'sin-elegir',
            titulo: `${sinElegir.length} plano${sinElegir.length > 1 ? 's tienen' : ' tiene'} imagenes generadas pero ninguna elegida`,
            detalle: `Se montaria${sinElegir.length > 1 ? 'n' : ''} en NEGRO aunque el material ya este pagado: ${lista(sinElegir)}.`,
            consejo: 'Es solo un clic en cada plano del Editor. Que esten generadas no basta: hay que elegir cual.',
            planos: sinElegir,
        });
    }

    if (ficheroPerdido.length) {
        problemas.push({
            nivel: 'grave', clave: 'fichero-perdido',
            titulo: `${ficheroPerdido.length} plano${ficheroPerdido.length > 1 ? 's apuntan' : ' apunta'} a un fichero que ya no esta`,
            detalle: `El proyecto recuerda una imagen o un clip que se ha borrado o movido: ${lista(ficheroPerdido)}.`,
            consejo: 'Vuelve a generar o a elegir el material de esos planos.',
            planos: ficheroPerdido,
        });
    }

    if (incompletos.length) {
        problemas.push({
            nivel: 'aviso', clave: 'imagenes-incompletas',
            titulo: `${incompletos.length} plano${incompletos.length > 1 ? 's' : ''} con alguna imagen perdida`,
            detalle: `Se montara${incompletos.length > 1 ? 'n' : ''} con las que queden: ${lista(incompletos)}.`,
            consejo: 'El plano dura lo mismo, asi que cada imagen que queda estara mas rato en pantalla.',
            planos: incompletos,
        });
    }

    if (sinVoz.length) {
        problemas.push({
            nivel: 'grave', clave: 'sin-voz',
            titulo: `${sinVoz.length} plano${sinVoz.length > 1 ? 's' : ''} con texto pero sin locutar`,
            detalle: `Tiene${sinVoz.length > 1 ? 'n' : ''} narracion escrita y ningun audio: ${lista(sinVoz)}.`,
            consejo: 'Locuta esos planos (Editor -> 2 · Voz). Sin audio, el plano dura lo minimo y se pasa en un suspiro.',
            planos: sinVoz,
        });
    }

    if (vozPerdida.length) {
        problemas.push({
            nivel: 'aviso', clave: 'voz-perdida',
            titulo: `${vozPerdida.length} locucion${vozPerdida.length > 1 ? 'es' : ''} que el proyecto cree tener y no encuentra`,
            detalle: lista(vozPerdida) + '.',
            consejo: 'El montaje las volvera a generar solo, pero eso CUESTA dinero en el proveedor de voz.',
            planos: vozPerdida,
        });
    }

    if (mudos.length) {
        problemas.push({
            nivel: 'aviso', clave: 'audio-mudo',
            titulo: `${mudos.length} locucion${mudos.length > 1 ? 'es practicamente mudas' : ' practicamente muda'}`,
            detalle: `El audio existe pero casi no suena: ${lista(mudos)}.`,
            consejo: 'Escuchalos antes de montar. Suele ser una generacion que salio mal y hay que repetir.',
            planos: mudos,
        });
    }

    if (larguisimos.length) {
        problemas.push({
            nivel: 'aviso',
            clave: 'plano-largo',
            titulo: larguisimos.length + (larguisimos.length > 1 ? ' planos se van' : ' plano se va') + ' a hacer eterno',
            detalle: 'Mas de ' + PLANO_LARGO + ' segundos sobre UNA sola imagen fija: ' + lista(larguisimos) + '.',
            consejo: 'Ponle varias imagenes con Ctrl+clic en el Editor y se reparten el plano con fundidos. '
                + 'El Ken Burns tampoco ayuda ahi: pasados los ~107 s el zoom es tan lento que no se percibe.',
            planos: larguisimos,
        });
    }

    if (mudosAdrede.length) {
        problemas.push({
            nivel: 'nota', clave: 'sin-texto',
            titulo: `${mudosAdrede.length} plano${mudosAdrede.length > 1 ? 's' : ''} sin narracion`,
            detalle: `Ira${mudosAdrede.length > 1 ? 'n' : ''} sin voz, que suele ser lo correcto en cabeceras y transiciones: ${lista(mudosAdrede)}.`,
        });
    }

    const grave = problemas.filter((p) => p.nivel === 'grave').length;

    return {
        ok: grave === 0,
        grave,
        avisos: problemas.filter((p) => p.nivel === 'aviso').length,
        problemas,
        resumen: {
            duracion: shots.reduce((a, s) => a + (Number(s.voiceDuration) || Number(s.suggestedDuration) || 0), 0),
            planos: shots.length,
            conImagen: shots.length - sinNada.length - sinElegir.length - ficheroPerdido.length,
            conVoz: shots.length - sinVoz.length - vozPerdida.length - mudosAdrede.length,
            sinNada: sinNada.length,
            sinElegir: sinElegir.length,
            sinVoz: sinVoz.length,
        },
    };
}

/** Una linea por problema, para el log del montaje. */
function paraLog(rev) {
    return rev.problemas.map((p) => {
        const marca = p.nivel === 'grave' ? '!!' : p.nivel === 'aviso' ? ' !' : '  ';
        return `${marca} ${p.titulo}. ${p.detalle}${p.consejo ? ' ' + p.consejo : ''}`;
    });
}

module.exports = { revisar, paraLog, visualDe, textoDe, PLANO_LARGO };
