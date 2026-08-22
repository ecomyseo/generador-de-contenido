/**
 * rotulos.js — disenos de rotulo y subtitulos con resalte.
 *
 * DOS COSAS QUE ANTES ESTABAN ESCRITAS A FUEGO
 *
 * 1. Los rotulos siempre salian igual: dorado, con remate, abajo. Vale para un
 *    documental y desentona en todo lo demas.
 *
 * 2. Los subtitulos eran un .srt plano. En TikTok, Reels y Shorts lo que
 *    funciona hoy es la palabra que se esta diciendo RESALTADA, y eso un .srt
 *    no sabe hacerlo: hace falta .ass.
 *
 * SOBRE LA SINCRONIA PALABRA A PALABRA — LEER ESTO
 * Aqui NO hay alineamiento forzado: nadie ha escuchado el audio para saber en
 * que milisegundo empieza cada palabra. Lo que se hace es repartir la duracion
 * del bloque entre sus palabras SEGUN LO QUE SE TARDA EN DECIRLAS, estimado
 * por numero de caracteres y con un extra por los signos de puntuacion, que es
 * donde se respira.
 *
 * Es una aproximacion. Cuadra bien en frases normales y se desvia en las que
 * llevan cifras, siglas o nombres largos, porque se leen mas despacio de lo que
 * su longitud sugiere. Para lo que sirve —que el ojo siga la frase— es
 * suficiente; para doblaje no lo seria.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

/* Colores en ASS: &HAABBGGRR. Van al reves que en HTML (azul-verde-rojo) y
   con la transparencia delante, donde 00 es opaco y FF invisible. Es la fuente
   de errores mas comun escribiendo .ass a mano, asi que se convierten aqui. */
function ass(hexRGB, alpha) {
    const h = String(hexRGB || '').replace('#', '').padStart(6, '0');
    const r = h.slice(0, 2);
    const g = h.slice(2, 4);
    const b = h.slice(4, 6);
    const a = (alpha === undefined ? 0 : Math.round(Math.max(0, Math.min(1, alpha)) * 255))
        .toString(16).padStart(2, '0').toUpperCase();
    return `&H${a}${b}${g}${r}`.toUpperCase();
}

/**
 * Disenos de rotulo.
 *
 *   alineacion  numpad de ASS: 2 abajo-centro, 8 arriba-centro, 1 abajo-izda...
 *   cuerpo      proporcion del ALTO del lienzo. Se escala solo con el formato.
 *   entrada     efecto de entrada y salida en centesimas de segundo
 */
const DISENOS = {
    documental: {
        nombre: 'Documental — dorado con remate, abajo',
        fuente: (r) => r.titleFont,
        conRemate: true,
        cuerpo: 0.048,
        color: 'D9B45B',
        borde: '000000',
        bordeAncho: 2,
        sombra: 2,
        alineacion: 2,
        negrita: 0,
        entrada: 'fad(400,400)',
        nota: 'El de siempre. Sobrio, cabe mucho texto.',
    },
    noticias: {
        nombre: 'Noticias — banda inferior',
        fuente: () => '',
        conRemate: false,
        cuerpo: 0.042,
        color: 'FFFFFF',
        borde: '000000',
        bordeAncho: 0,
        sombra: 0,
        alineacion: 1,
        negrita: -1,
        /* BorderStyle 3 pinta una CAJA detras del texto en vez de un contorno:
           es lo que da el aspecto de banda de informativo. */
        estiloBorde: 3,
        fondo: '0B0E14',
        fondoAlpha: 0.25,
        entrada: 'fad(250,250)',
        nota: 'Banda solida. Se lee sobre cualquier imagen.',
    },
    minimal: {
        nombre: 'Minimal — blanco fino, sin adornos',
        fuente: () => '',
        conRemate: false,
        cuerpo: 0.038,
        color: 'FFFFFF',
        borde: '000000',
        bordeAncho: 1,
        sombra: 0,
        alineacion: 2,
        negrita: 0,
        entrada: 'fad(500,500)',
        nota: 'Discreto. Para material que ya tiene mucha fuerza visual.',
    },
    impacto: {
        nombre: 'Impacto — grande y centrado',
        fuente: () => '',
        conRemate: false,
        cuerpo: 0.075,
        color: 'FFFFFF',
        borde: '000000',
        bordeAncho: 5,
        sombra: 0,
        alineacion: 5,
        negrita: -1,
        entrada: 'fad(180,180)',
        nota: 'Para videos cortos. Ocupa pantalla y se lee a tamano de movil.',
    },
    manuscrito: {
        nombre: 'Manuscrito — cursiva con remate',
        fuente: (r) => r.titleFont,
        conRemate: true,
        cuerpo: 0.050,
        color: 'F0E6D2',
        borde: '2A1F14',
        bordeAncho: 3,
        sombra: 1,
        alineacion: 2,
        negrita: 0,
        cursiva: -1,
        entrada: 'fad(600,600)',
        nota: 'Historia, literatura, epoca.',
    },
    tecnico: {
        nombre: 'Tecnico — monoespaciado arriba',
        fuente: () => 'Consolas',
        conRemate: false,
        cuerpo: 0.030,
        color: '9EE6A0',
        borde: '000000',
        bordeAncho: 2,
        sombra: 0,
        alineacion: 7,
        negrita: 0,
        entrada: 'fad(150,150)',
        nota: 'Manuales de software, tutoriales, datos.',
    },
};

/**
 * ZONA SEGURA. Las plataformas tapan parte del video con su propia interfaz.
 * Un rotulo ahi no se lee, y no hay forma de saberlo hasta publicarlo.
 *
 * Son proporciones del alto del lienzo, medidas sobre lo que tapan las apps.
 * Se aplican SOLO en vertical: en horizontal no hay nada encima.
 */
const ZONA_SEGURA = {
    vertical: { arriba: 0.10, abajo: 0.20 },
    horizontal: { arriba: 0.05, abajo: 0.08 },
};

function margenSeguro(F, r) {
    if (r && r.zonaSegura === false) {
        return { arriba: 0, abajo: 0 };
    }
    const z = F.width < F.height ? ZONA_SEGURA.vertical : ZONA_SEGURA.horizontal;
    return {
        arriba: Math.round(F.height * z.arriba),
        abajo: Math.round(F.height * z.abajo),
    };
}

/** Cabecera comun de un fichero .ass. */
function cabecera(F, estilos) {
    return [
        '[Script Info]',
        'ScriptType: v4.00+',
        `PlayResX: ${F.width}`,
        `PlayResY: ${F.height}`,
        /* WrapStyle 0 = ajuste automatico con lineas equilibradas. Con 2 libass
           NO parte las lineas y el rotulo se sale del encuadre en vertical. */
        'WrapStyle: 0',
        'ScaledBorderAndShadow: yes',
        '',
        '[V4+ Styles]',
        'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ].concat(estilos).concat([
        '',
        '[Events]',
        'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ]);
}

/** Linea de estilo para un diseno de rotulo. */
function estiloRotulo(nombre, d, F, r, fuenteResuelta) {
    const cuerpo = Math.max(14, Math.round(F.height * d.cuerpo));
    const seguro = margenSeguro(F, r);
    const margenH = Math.round(F.width * 0.06);
    /* El margen vertical va segun donde este anclado el rotulo: si esta arriba
       manda el margen de arriba, y si esta abajo el de abajo. Con alineacion
       centrada (4,5,6) el margen no se usa. */
    const arriba = [7, 8, 9].includes(d.alineacion);
    const margenV = arriba ? seguro.arriba : seguro.abajo;

    return `Style: ${nombre},${fuenteResuelta},${cuerpo},`
        + `${ass(d.color)},${ass(d.color)},${ass(d.borde)},${ass(d.fondo || '000000', d.fondoAlpha === undefined ? 0.59 : d.fondoAlpha)},`
        + `${d.negrita || 0},${d.cursiva || 0},0,0,100,100,${d.espaciado || 0},0,`
        + `${d.estiloBorde || 1},${d.bordeAncho},${d.sombra},${d.alineacion},`
        + `${margenH},${margenH},${margenV},1`;
}

/* --------------------------------------------------------- palabras ------ */

/**
 * Reparte la duracion de un texto entre sus palabras.
 *
 * El peso de cada palabra son sus caracteres MAS un extra por la puntuacion
 * que lleve pegada: una coma o un punto son una pausa, y sin contarlos el
 * resalte se adelanta y termina la frase antes que la voz.
 */
function repartirPalabras(texto, inicio, duracion) {
    const palabras = String(texto).split(/\s+/).filter(Boolean);
    if (!palabras.length) {
        return [];
    }
    const peso = palabras.map((p) => {
        let w = p.replace(/[^\wáéíóúüñÁÉÍÓÚÜÑ]/gi, '').length || 1;
        if (/[,;:]$/.test(p)) { w += 3; }
        if (/[.!?…]$/.test(p)) { w += 6; }
        return w;
    });
    const total = peso.reduce((a, b) => a + b, 0);

    const salida = [];
    let t = inicio;
    for (let i = 0; i < palabras.length; i++) {
        const dur = (peso[i] / total) * duracion;
        salida.push({ palabra: palabras[i], inicio: t, fin: t + dur });
        t += dur;
    }
    return salida;
}

/** Trocea una lista de palabras en grupos que quepan en pantalla. */
function agrupar(palabras, maxPorGrupo) {
    const grupos = [];
    for (let i = 0; i < palabras.length; i += maxPorGrupo) {
        grupos.push(palabras.slice(i, i + maxPorGrupo));
    }
    return grupos;
}

/** Escapa lo que en .ass tiene significado propio. */
function limpio(texto) {
    return String(texto)
        .replace(/\\/g, ' ')
        .replace(/\{/g, '(')
        .replace(/\}/g, ')')
        .replace(/\r?\n/g, ' ')
        .trim();
}

module.exports = {
    DISENOS,
    ZONA_SEGURA,
    ass,
    margenSeguro,
    cabecera,
    estiloRotulo,
    repartirPalabras,
    agrupar,
    limpio,
};
