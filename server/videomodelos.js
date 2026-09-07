/**
 * videomodelos.js — catalogo de modelos de video: que cuesta cada segundo, que
 * duraciones y resoluciones admite cada uno, y cual es el mas barato.
 *
 * POR QUE EXISTE
 * El video generativo es, con diferencia, lo mas caro de todo el programa. Y
 * la diferencia entre modelos no es del 20 %: entre Veo 3.1 estandar
 * (0,40 €/s) y Veo 3.1 Lite (0,05 €/s) hay OCHO veces, para animar la misma
 * imagen fija con el mismo prompt. Un episodio de 60 planos a 8 s son 192 €
 * con uno y 24 € con el otro. Elegir mal el modelo es el mayor gasto evitable
 * que hay en toda la cadena.
 *
 * Hasta ahora el precio por segundo era UNO por proveedor (costes.js), y el
 * modelo, un campo de texto libre sin ninguna pista. Aqui esta la tabla de
 * verdad, por modelo y resolucion, y de aqui beben la estimacion de coste, la
 * pantalla de ajustes (que ensena el precio junto a cada modelo) y los
 * proveedores (que saben que duraciones acepta cada familia).
 *
 * SOBRE LOS PRECIOS — LEER ESTO
 * Son los precios publicos en el momento de escribirlos (septiembre 2026),
 * tomados como 1 $ = 1 € y redondeados HACIA ARRIBA. Cambian, y ademas hay
 * promociones de lanzamiento (fal tuvo H3 Max al 25 % la primera semana). No
 * son una factura: sirven para elegir modelo y para que la estimacion avise
 * antes de gastar. Lo que de verdad cobran lo dice la consola de cada servicio.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

/**
 * Cada entrada:
 *   id           lo que se escribe en Ajustes > Modelos
 *   proveedor    id del proveedor que lo sirve
 *   nombre       para la pantalla
 *   familia      como se le habla (que parametros entiende): veo · h3 · ltx ·
 *                kling · veofal · grok · generico
 *   precio       euros por segundo, por resolucion. La clave `*` vale para todas.
 *   resoluciones las que admite; la primera es la recomendada (la barata)
 *   duraciones   segundos que acepta: lista cerrada, o {min,max} si es libre
 *   audio        genera banda sonora propia y entiende dialogo literal
 *   nota         una frase para la pantalla
 */
const CATALOGO = [
    /* ------------------------------------------------------- Google Veo -- */
    {
        id: 'veo-3.1-lite-generate-preview', proveedor: 'gemini', familia: 'veo',
        nombre: 'Veo 3.1 Lite',
        precio: { '720p': 0.05, '1080p': 0.08 },
        resoluciones: ['720p', '1080p'],
        duraciones: [4, 6, 8],
        audio: true,
        nota: 'El mas barato de Google con diferencia. Para animar planos de documental sobra.',
    },
    {
        id: 'veo-3.1-fast-generate-preview', proveedor: 'gemini', familia: 'veo',
        nombre: 'Veo 3.1 Fast',
        precio: { '720p': 0.10, '1080p': 0.12, '4k': 0.30 },
        resoluciones: ['720p', '1080p', '4k'],
        duraciones: [4, 6, 8],
        audio: true,
        nota: 'El doble que Lite. Algo mas de detalle en caras y manos.',
    },
    {
        id: 'veo-3.1-generate-preview', proveedor: 'gemini', familia: 'veo',
        nombre: 'Veo 3.1',
        precio: { '720p': 0.40, '1080p': 0.40, '4k': 0.60 },
        resoluciones: ['720p', '1080p', '4k'],
        duraciones: [4, 6, 8],
        audio: true,
        nota: 'Ocho veces Lite. Solo para el plano estrella de un episodio.',
    },

    /* ------------------------------------------------ fal.ai: MiniMax H3 -- */
    {
        id: 'minimax/h3-max-turbo/image-to-video', proveedor: 'fal', familia: 'h3',
        nombre: 'MiniMax H3 Max Turbo',
        precio: { '480P': 0.025, '768P': 0.04 },
        resoluciones: ['768P', '480P'],
        duraciones: { min: 5, max: 15 },
        audio: true,
        nota: 'El mas barato de todos. Genera el clip en segundos. Hasta 15 s por clip.',
    },
    {
        id: 'minimax/h3-max/image-to-video', proveedor: 'fal', familia: 'h3',
        nombre: 'MiniMax H3 Max',
        precio: { '480P': 0.05, '768P': 0.08 },
        resoluciones: ['768P', '480P'],
        duraciones: { min: 5, max: 15 },
        audio: true,
        nota: 'El H3 afinado por fal: sigue mejor el prompt. Muy rapido.',
    },
    {
        id: 'minimax/h3/image-to-video', proveedor: 'fal', familia: 'h3',
        nombre: 'MiniMax H3 (2K)',
        precio: { '*': 0.26 },
        resoluciones: ['2K'],
        duraciones: { min: 5, max: 15 },
        audio: true,
        nota: 'Salida 2K. Caro para un plano corriente.',
    },

    /* --------------------------------------------------- fal.ai: LTX 2.3 -- */
    {
        id: 'fal-ai/ltx-2.3/image-to-video/fast', proveedor: 'fal', familia: 'ltx',
        nombre: 'LTX 2.3 Fast',
        precio: { '1080p': 0.04, '1440p': 0.08, '2160p': 0.16 },
        resoluciones: ['1080p', '1440p', '2160p'],
        duraciones: [6, 8, 10, 12, 14, 16, 18, 20],
        audio: true,
        nota: 'Barato y hasta 20 s en 1080p. Modelo abierto de Lightricks.',
    },
    {
        id: 'fal-ai/ltx-2.3/image-to-video', proveedor: 'fal', familia: 'ltx',
        nombre: 'LTX 2.3',
        precio: { '1080p': 0.06, '1440p': 0.12, '2160p': 0.24 },
        resoluciones: ['1080p', '1440p', '2160p'],
        duraciones: [6, 8, 10, 12, 14, 16, 18, 20],
        audio: true,
        nota: 'La version de calidad de LTX 2.3.',
    },

    /* ----------------------------------------------------- fal.ai: Kling -- */
    {
        id: 'fal-ai/kling-video/v3/standard/image-to-video', proveedor: 'fal', familia: 'kling',
        nombre: 'Kling 3.0 Standard',
        precio: { '*': 0.084 },
        resoluciones: ['*'],
        duraciones: [5, 10],
        audio: false,
        nota: 'Sin audio. Con audio activado sube a 0,126 €/s.',
    },
    {
        id: 'fal-ai/kling-video/v3/pro/image-to-video', proveedor: 'fal', familia: 'kling',
        nombre: 'Kling 3.0 Pro',
        precio: { '*': 0.112 },
        resoluciones: ['*'],
        duraciones: [5, 10],
        audio: false,
        nota: 'Movimiento mas fiel. Sin audio.',
    },
    {
        id: 'fal-ai/kling-video/v2/master/image-to-video', proveedor: 'fal', familia: 'kling',
        nombre: 'Kling 2 Master',
        precio: { '*': 0.28 },
        resoluciones: ['*'],
        duraciones: [5, 10],
        audio: false,
        nota: 'El que venia de fabrica hasta la version 0.5. Siete veces mas caro que H3 Max Turbo.',
    },

    /* ------------------------------------------------- fal.ai: Veo 3.1 -- */
    {
        id: 'fal-ai/veo3.1/image-to-video', proveedor: 'fal', familia: 'veofal',
        nombre: 'Veo 3.1 (via fal)',
        precio: { '*': 0.40 },
        resoluciones: ['720p', '1080p'],
        duraciones: [4, 6, 8],
        audio: true,
        nota: 'El mismo Veo, con la clave de fal. Sin audio baja a 0,20 €/s.',
    },

    /* ----------------------------------------------------------- Grok -- */
    {
        id: 'grok-imagine-video-1.5', proveedor: 'grok', familia: 'grok',
        nombre: 'Grok Imagine Video 1.5',
        precio: { '480p': 0.06, '720p': 0.10, '1080p': 0.15 },
        resoluciones: ['720p', '480p', '1080p'],
        duraciones: { min: 1, max: 15 },
        audio: true,
        nota: 'Lleva audio propio. Hasta 15 s.',
    },

    /* ------------------------------------------------------- Replicate -- */
    {
        id: 'kwaivgi/kling-v2.1', proveedor: 'replicate', familia: 'kling',
        nombre: 'Kling 2.1 (Replicate)',
        precio: { '*': 0.30 },
        resoluciones: ['*'],
        duraciones: [5, 10],
        audio: false,
        nota: 'Sin audio.',
    },
    {
        id: 'minimax/hailuo-02', proveedor: 'replicate', familia: 'generico',
        nombre: 'Hailuo 02 (Replicate)',
        precio: { '*': 0.08 },
        resoluciones: ['*'],
        duraciones: [6, 10],
        audio: false,
        nota: 'El MiniMax anterior. Barato, sin audio.',
    },

    /* --------------------------------------------------------- Freepik -- */
    {
        id: 'v1/ai/image-to-video/kling-v2-1-master', proveedor: 'freepik', familia: 'kling',
        nombre: 'Kling 2.1 Master (Freepik)',
        precio: { '*': 0.25 },
        resoluciones: ['*'],
        duraciones: [5, 10],
        audio: false,
        nota: 'Sin audio.',
    },
];

/* Que campo de Ajustes > Modelos guarda el modelo de video de cada proveedor,
   y cual su resolucion. Los proveedores sin campo de resolucion animan a la
   unica que tienen. */
const CAMPO_MODELO = {
    gemini: 'geminiVideo',
    fal: 'falVideo',
    replicate: 'replicateVideo',
    freepik: 'freepikVideo',
    grok: 'grokVideo',
};
const CAMPO_RESOLUCION = {
    gemini: 'geminiVideoResolution',
    fal: 'falVideoResolution',
    grok: 'grokVideoResolution',
};

/* Si un proveedor no esta en el catalogo, o el modelo es uno que no conocemos,
   se estima con esto. Por el lado alto a proposito. */
const PRECIO_DESCONOCIDO = {
    gemini: 0.40,
    fal: 0.28,
    replicate: 0.30,
    freepik: 0.25,
    grok: 0.10,
};

function limpiar(s) {
    return String(s || '').trim();
}

/** Ficha del modelo, o null si no esta en el catalogo. */
function ficha(modelo) {
    const id = limpiar(modelo);
    if (!id) {
        return null;
    }
    return CATALOGO.find((m) => m.id === id) || null;
}

/** Los modelos que sirve un proveedor, del mas barato al mas caro. */
function deProveedor(proveedor) {
    const p = limpiar(proveedor).toLowerCase();
    return CATALOGO
        .filter((m) => m.proveedor === p)
        .slice()
        .sort((a, b) => precioMinimo(a) - precioMinimo(b));
}

/** El precio por segundo mas bajo que ofrece un modelo (su resolucion barata). */
function precioMinimo(m) {
    return Math.min(...Object.values(m.precio));
}

/**
 * Euros por segundo de un modelo a una resolucion. Si la resolucion no esta
 * en la tabla se toma la mas cara de las que tiene: mejor asustar de mas.
 */
function precioSegundo(proveedor, modelo, resolucion) {
    const m = ficha(modelo);
    if (!m) {
        return PRECIO_DESCONOCIDO[limpiar(proveedor).toLowerCase()] || 0.30;
    }
    if (m.precio['*'] !== undefined) {
        return m.precio['*'];
    }
    const r = limpiar(resolucion);
    const exacto = Object.keys(m.precio).find((k) => k.toLowerCase() === r.toLowerCase());
    if (exacto) {
        return m.precio[exacto];
    }
    return Math.max(...Object.values(m.precio));
}

/** Modelo y resolucion que hay guardados en Ajustes para un proveedor de video. */
function configurado(settings, proveedor) {
    const p = limpiar(proveedor).toLowerCase();
    const models = (settings && settings.models) || {};
    const modelo = limpiar(models[CAMPO_MODELO[p]]);
    const resolucion = limpiar(models[CAMPO_RESOLUCION[p]]);
    return { proveedor: p, modelo, resolucion };
}

/**
 * Lo que costara un clip con lo que hay elegido ahora mismo.
 *
 * @returns {{proveedor, modelo, resolucion, eurSegundo, eurClip, segundos, conocido, audio}}
 */
function coste(settings, segundos, proveedor) {
    const p = limpiar(proveedor || (settings && settings.providers && settings.providers.video)).toLowerCase();
    const c = configurado(settings, p);
    const m = ficha(c.modelo);
    const s = Number(segundos) || 8;
    const eurSegundo = precioSegundo(p, c.modelo, c.resolucion);
    return {
        proveedor: p,
        modelo: c.modelo,
        resolucion: c.resolucion,
        eurSegundo,
        segundos: s,
        eurClip: +(eurSegundo * s).toFixed(3),
        conocido: Boolean(m),
        audio: m ? m.audio : true,
        nombre: m ? m.nombre : c.modelo,
    };
}

/**
 * Ajusta la duracion pedida a una que el modelo acepte. Se redondea hacia
 * ARRIBA a la siguiente permitida: un plano de 7 s de locucion con un clip de
 * 6 s obliga al montaje a repetir el clip; con uno de 8 s, no.
 */
function duracion(modelo, segundos, porDefecto) {
    const m = ficha(modelo);
    const s = Math.max(1, Math.round(Number(segundos) || porDefecto || 6));
    if (!m) {
        return s;
    }
    if (Array.isArray(m.duraciones)) {
        const cabe = m.duraciones.find((d) => d >= s);
        return cabe !== undefined ? cabe : m.duraciones[m.duraciones.length - 1];
    }
    return Math.min(m.duraciones.max, Math.max(m.duraciones.min, s));
}

/** El modelo mas barato de un proveedor, o null si no tenemos ninguno suyo. */
function masBarato(proveedor) {
    const lista = deProveedor(proveedor);
    return lista.length ? enriquecer(lista[0]) : null;
}

/** El mas barato de TODO el catalogo, opcionalmente solo entre unos proveedores. */
function masBaratoDeTodos(proveedores) {
    const set = Array.isArray(proveedores) && proveedores.length
        ? new Set(proveedores.map((p) => limpiar(p).toLowerCase()))
        : null;
    const lista = CATALOGO.filter((m) => !set || set.has(m.proveedor))
        .slice().sort((a, b) => precioMinimo(a) - precioMinimo(b));
    return lista.length ? enriquecer(lista[0]) : null;
}

/**
 * Una entrada del catalogo con lo calculado ya puesto.
 *
 * Todo lo que sale de este modulo hacia la pantalla pasa por aqui. Antes
 * `masBarato()` devolvia la entrada CRUDA, sin `precioMinimo`, y la pantalla
 * de ajustes escribia "El mas barato es H3 Max Turbo (fal, undefined/s)".
 */
function enriquecer(m) {
    if (!m) {
        return null;
    }
    return Object.assign({}, m, {
        precioMinimo: precioMinimo(m),
        resolucionBarata: Object.keys(m.precio).sort((a, b) => m.precio[a] - m.precio[b])[0],
    });
}

/** El catalogo tal cual, para la pantalla de ajustes. */
function listar() {
    return CATALOGO.map(enriquecer);
}

module.exports = {
    CATALOGO, CAMPO_MODELO, CAMPO_RESOLUCION, PRECIO_DESCONOCIDO,
    ficha, deProveedor, precioSegundo, precioMinimo, configurado, coste, duracion, enriquecer,
    masBarato, masBaratoDeTodos, listar,
};
