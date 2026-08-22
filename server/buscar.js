/**
 * buscar.js — buscar y reemplazar por todo el episodio.
 *
 * POR QUE HACE FALTA
 * Un episodio son 200 planos. Localizar donde se dice algo, o corregir un
 * nombre mal escrito que aparece en catorce sitios, era ir plano a plano
 * mirando. Y si se te escapa uno, la voz lo dice mal y no te enteras hasta
 * escuchar el episodio entero.
 *
 * QUE SE PUEDE TOCAR Y QUE NO
 * Se busca en el texto que se locuta, en los rotulos, en los prompts de imagen
 * y de video, en la camara y en las notas. El REEMPLAZO tambien llega a todos,
 * pero avisa aparte de los planos cuya voz YA ESTA GENERADA: cambiar el texto
 * no cambia el audio, y ese plano seguiria sonando como antes. Es el fallo mas
 * facil de cometer aqui, asi que se dice en la respuesta y no en una nota al
 * pie.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

/* Donde se puede buscar. `lista` marca los campos que son arrays de texto. */
const CAMPOS = {
    narration: { etiqueta: 'Narracion', lista: true, afectaVoz: true },
    titles: { etiqueta: 'Rotulos', lista: true, afectaVoz: false },
    imagePrompt: { etiqueta: 'Prompt de imagen', lista: false, afectaVoz: false },
    videoPrompt: { etiqueta: 'Prompt de video', lista: false, afectaVoz: false },
    camera: { etiqueta: 'Camara', lista: false, afectaVoz: false },
    notes: { etiqueta: 'Notas', lista: false, afectaVoz: false },
};

/** Escapa lo que en una expresion regular tiene significado propio. */
function escapar(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Construye la expresion de busqueda.
 *
 * Sin `regex`, lo tecleado se toma LITERAL: quien busca "1.2" espera encontrar
 * "1.2" y no "132", que es lo que pasaria dejando el punto suelto.
 */
function expresion(texto, { regex, sensible, palabraEntera }) {
    let patron = regex ? String(texto) : escapar(texto);
    if (palabraEntera && !regex) {
        patron = `\\b${patron}\\b`;
    }
    return new RegExp(patron, sensible ? 'g' : 'gi');
}

/** Un trozo de texto alrededor de cada coincidencia, para poder situarla. */
function contexto(texto, re, margen = 45) {
    const salida = [];
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(texto)) !== null) {
        const desde = Math.max(0, m.index - margen);
        const hasta = Math.min(texto.length, m.index + m[0].length + margen);
        salida.push({
            antes: (desde > 0 ? '…' : '') + texto.slice(desde, m.index),
            coincide: m[0],
            despues: texto.slice(m.index + m[0].length, hasta) + (hasta < texto.length ? '…' : ''),
        });
        if (m[0] === '') { re.lastIndex += 1; }   // evita el bucle infinito
        if (salida.length >= 5) { break; }
    }
    return salida;
}

/**
 * Busca por todos los planos de un episodio.
 *
 * @returns {{total:number, planos:Array}}
 */
function buscar(episode, texto, opciones = {}) {
    const t = String(texto || '').trim();
    if (!t) {
        return { total: 0, planos: [] };
    }
    const campos = (opciones.campos && opciones.campos.length)
        ? opciones.campos.filter((c) => CAMPOS[c])
        : Object.keys(CAMPOS);

    const planos = [];
    let total = 0;

    for (const shot of (episode.shots || [])) {
        const encontrado = [];
        for (const campo of campos) {
            const def = CAMPOS[campo];
            const valores = def.lista
                ? (Array.isArray(shot[campo]) ? shot[campo] : [])
                : [shot[campo]];

            valores.forEach((valor, i) => {
                if (!valor) { return; }
                const re = expresion(t, opciones);
                const trozos = contexto(String(valor), re);
                if (!trozos.length) { return; }
                /* Se cuenta cada coincidencia, no cada campo: quien busca
                   quiere saber cuantas veces aparece, no en cuantos sitios. */
                const re2 = expresion(t, opciones);
                total += (String(valor).match(re2) || []).length;
                encontrado.push({
                    campo,
                    etiqueta: def.etiqueta,
                    indice: def.lista ? i : null,
                    trozos,
                });
            });
        }
        if (encontrado.length) {
            planos.push({
                id: shot.id,
                key: shot.key,
                tieneVoz: Boolean(shot.voiceFile),
                encontrado,
            });
        }
    }

    return { total, planos };
}

/**
 * Reemplaza por todos los planos.
 *
 * @param {boolean} opciones.simular  no toca nada, solo cuenta que pasaria
 */
function reemplazar(episode, texto, porQue, opciones = {}) {
    const t = String(texto || '').trim();
    if (!t) {
        return { cambios: 0, planos: [], vozDesfasada: [] };
    }
    const nuevo = String(porQue === undefined || porQue === null ? '' : porQue);
    const campos = (opciones.campos && opciones.campos.length)
        ? opciones.campos.filter((c) => CAMPOS[c])
        : Object.keys(CAMPOS);
    const soloEstos = opciones.planos && opciones.planos.length
        ? new Set(opciones.planos)
        : null;

    let cambios = 0;
    const tocados = [];
    const vozDesfasada = [];

    for (const shot of (episode.shots || [])) {
        if (soloEstos && !soloEstos.has(shot.id)) { continue; }

        let cambioEnEste = 0;
        let cambioEnLaVoz = false;

        for (const campo of campos) {
            const def = CAMPOS[campo];

            if (def.lista) {
                const arr = Array.isArray(shot[campo]) ? shot[campo] : [];
                for (let i = 0; i < arr.length; i++) {
                    const re = expresion(t, opciones);
                    const antes = String(arr[i] || '');
                    const cuantas = (antes.match(expresion(t, opciones)) || []).length;
                    if (!cuantas) { continue; }
                    if (!opciones.simular) { arr[i] = antes.replace(re, nuevo); }
                    cambios += cuantas;
                    cambioEnEste += cuantas;
                    if (def.afectaVoz) { cambioEnLaVoz = true; }
                }
            } else {
                const antes = String(shot[campo] || '');
                if (!antes) { continue; }
                const cuantas = (antes.match(expresion(t, opciones)) || []).length;
                if (!cuantas) { continue; }
                if (!opciones.simular) { shot[campo] = antes.replace(expresion(t, opciones), nuevo); }
                cambios += cuantas;
                cambioEnEste += cuantas;
            }
        }

        if (cambioEnEste) {
            tocados.push({ id: shot.id, key: shot.key, cambios: cambioEnEste });
            /* AVISO IMPORTANTE: se ha cambiado lo que se dice, pero el audio ya
               grabado sigue diciendo lo de antes. Si no se avisa, el episodio
               sale con el texto corregido en los subtitulos y la voz diciendo
               lo viejo, y eso no se descubre hasta escucharlo entero. */
            if (cambioEnLaVoz && shot.voiceFile) {
                vozDesfasada.push({ id: shot.id, key: shot.key });
            }
        }
    }

    return { cambios, planos: tocados, vozDesfasada };
}

module.exports = { buscar, reemplazar, CAMPOS, expresion, escapar };
