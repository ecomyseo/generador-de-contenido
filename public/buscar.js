/**
 * buscar.js — buscar y reemplazar por el episodio, y atajos de teclado.
 *
 * POR QUE ESTA SEPARADO DE app.js
 * app.js pasa de tres mil lineas. Lo que se anade ahora vive aparte y solo usa
 * sus ayudantes globales (state, esc, get, post, toast), que son `const` de
 * nivel superior en un script clasico y estan visibles desde aqui.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const CAMPOS_BUSCAR = [
    ['narration', 'Narracion'],
    ['titles', 'Rotulos'],
    ['imagePrompt', 'Prompt de imagen'],
    ['videoPrompt', 'Prompt de video'],
    ['camera', 'Camara'],
    ['notes', 'Notas'],
];

function buscarHtml() {
    return `
<div id="buscarCapa" class="buscar-capa" hidden>
  <div class="buscar-caja">
    <div class="buscar-barra">
      <strong>Buscar en el episodio</strong>
      <span class="spacer"></span>
      <button id="buscarCerrar" title="Cerrar (Esc)">✕</button>
    </div>

    <div class="buscar-campos">
      <input type="text" id="buscarTexto" placeholder="Que buscas" autocomplete="off">
      <input type="text" id="buscarCambio" placeholder="Reemplazar por (opcional)" autocomplete="off">
    </div>

    <div class="buscar-opciones">
      ${CAMPOS_BUSCAR.map(([v, t]) => `
        <label><input type="checkbox" data-campo="${v}" checked> ${t}</label>`).join('')}
      <span class="sep"></span>
      <label title="Distinguir mayusculas de minusculas"><input type="checkbox" id="buscarSensible"> Aa</label>
      <label title="Solo palabras completas"><input type="checkbox" id="buscarPalabra"> palabra entera</label>
    </div>

    <div class="buscar-acciones">
      <button id="buscarIr" class="primary">Buscar</button>
      <button id="buscarProbar" title="Enseña que cambiaria SIN tocar nada">Probar el reemplazo</button>
      <button id="buscarAplicar" class="peligro" disabled>Reemplazar de verdad</button>
      <span class="spacer"></span>
      <span id="buscarCuenta" class="buscar-cuenta"></span>
    </div>

    <div id="buscarAviso" class="buscar-aviso" hidden></div>
    <div id="buscarResultados" class="buscar-resultados"></div>
  </div>
</div>`;
}

function camposElegidos() {
    return Array.from(document.querySelectorAll('#buscarCapa [data-campo]:checked'))
        .map((el) => el.dataset.campo);
}

function opcionesBusqueda() {
    return {
        campos: camposElegidos(),
        sensible: document.getElementById('buscarSensible').checked,
        palabraEntera: document.getElementById('buscarPalabra').checked,
    };
}

async function hacerBusqueda() {
    const q = document.getElementById('buscarTexto').value.trim();
    const caja = document.getElementById('buscarResultados');
    const cuenta = document.getElementById('buscarCuenta');
    if (!q) {
        caja.innerHTML = '';
        cuenta.textContent = '';
        return;
    }
    const o = opcionesBusqueda();
    const url = `/episode/${state.epN}/buscar?q=${encodeURIComponent(q)}`
        + `&campos=${o.campos.join(',')}`
        + `&sensible=${o.sensible ? 1 : 0}&palabra=${o.palabraEntera ? 1 : 0}`;
    try {
        const r = await get(url);
        cuenta.textContent = r.total
            ? `${r.total} coincidencia${r.total > 1 ? 's' : ''} en ${r.planos.length} plano${r.planos.length > 1 ? 's' : ''}`
            : 'sin coincidencias';
        document.getElementById('buscarAplicar').disabled = true;

        caja.innerHTML = r.planos.map((p) => `
      <div class="buscar-plano">
        <div class="buscar-plano-cab">
          <b>${esc(p.key)}</b>
          ${p.tieneVoz ? '<span class="chip ok">con voz</span>' : ''}
          <button class="small" data-ir="${esc(p.id)}">Ir al plano</button>
        </div>
        ${p.encontrado.map((e) => `
          <div class="buscar-linea">
            <span class="buscar-campo">${esc(e.etiqueta)}${e.indice !== null ? ' ' + (e.indice + 1) : ''}</span>
            ${e.trozos.map((t) => `<div class="buscar-trozo">${esc(t.antes)}<mark>${esc(t.coincide)}</mark>${esc(t.despues)}</div>`).join('')}
          </div>`).join('')}
      </div>`).join('') || '<div class="empty">Nada por aqui.</div>';

        caja.querySelectorAll('[data-ir]').forEach((b) => {
            b.onclick = () => {
                cerrarBuscar();
                const destino = document.querySelector(`[data-shot="${b.dataset.ir}"]`)
                    || document.getElementById('shot-' + b.dataset.ir);
                if (destino && destino.scrollIntoView) {
                    destino.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
            };
        });
    } catch (err) { fail(err); }
}

/**
 * Reemplazo. SIEMPRE se simula primero.
 *
 * Un reemplazo sobre 200 planos no tiene vuelta atras, asi que hay que ver que
 * va a pasar antes de que pase. Y sobre todo hay que saber a cuantos planos ya
 * locutados afecta: cambiar el texto NO cambia el audio, y ese plano seguiria
 * sonando como antes sin que nada avise.
 */
async function reemplazar(simular) {
    const buscar = document.getElementById('buscarTexto').value.trim();
    const porQue = document.getElementById('buscarCambio').value;
    if (!buscar) { return toast('Escribe que buscar', 'err'); }

    const aviso = document.getElementById('buscarAviso');
    try {
        const r = await post(`/episode/${state.epN}/reemplazar`, Object.assign(
            { buscar, reemplazar: porQue, simular }, opcionesBusqueda()));

        if (!r.cambios) {
            aviso.hidden = false;
            aviso.className = 'buscar-aviso';
            aviso.textContent = 'No hay nada que reemplazar con esos criterios.';
            return;
        }

        if (simular) {
            aviso.hidden = false;
            aviso.className = 'buscar-aviso' + (r.vozDesfasada.length ? ' peligro' : '');
            aviso.innerHTML =
                `<b>Se cambiarian ${r.cambios} cosas en ${r.planos.length} planos.</b>`
                + (r.vozDesfasada.length
                    ? `<br><br><b>OJO:</b> ${r.vozDesfasada.length} de esos planos YA TIENEN LA VOZ GENERADA `
                      + `(${r.vozDesfasada.slice(0, 6).map((p) => esc(p.key)).join(', ')}`
                      + `${r.vozDesfasada.length > 6 ? ' y mas' : ''}). Cambiar el texto NO cambia el audio: `
                      + 'esos planos seguirian sonando como antes. Hay que volver a locutarlos.'
                    : '');
            document.getElementById('buscarAplicar').disabled = false;
            return;
        }

        aviso.hidden = false;
        aviso.className = 'buscar-aviso ok';
        aviso.innerHTML = `<b>Hechos ${r.cambios} cambios en ${r.planos.length} planos.</b>`
            + (r.vozDesfasada.length
                ? `<br>Vuelve a locutar estos, que siguen con el audio viejo: `
                  + r.vozDesfasada.map((p) => esc(p.key)).join(', ')
                : '');
        document.getElementById('buscarAplicar').disabled = true;
        await hacerBusqueda();
        if (typeof openEpisode === 'function') { openEpisode(state.epN); }
    } catch (err) { fail(err); }
}

function cerrarBuscar() {
    const c = document.getElementById('buscarCapa');
    if (c) { c.hidden = true; }
}

function abrirBuscar() {
    if (!state.epN) { return toast('Abre un episodio primero', 'err'); }
    if (!document.getElementById('buscarCapa')) {
        document.body.insertAdjacentHTML('beforeend', buscarHtml());
        document.getElementById('buscarCerrar').onclick = cerrarBuscar;
        document.getElementById('buscarIr').onclick = () => hacerBusqueda();
        document.getElementById('buscarProbar').onclick = () => reemplazar(true);
        document.getElementById('buscarAplicar').onclick = () => reemplazar(false);
        document.getElementById('buscarTexto').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { hacerBusqueda(); }
        });
        /* Cambiar cualquier criterio invalida el "probar" anterior: aplicar
           con otros filtros haria algo distinto de lo que se enseno. */
        document.querySelectorAll('#buscarCapa input').forEach((el) => {
            el.addEventListener('change', () => {
                document.getElementById('buscarAplicar').disabled = true;
            });
        });
    }
    document.getElementById('buscarCapa').hidden = false;
    document.getElementById('buscarTexto').focus();
    document.getElementById('buscarTexto').select();
}

/* ------------------------------------------------------------ atajos ---- */

/**
 * Atajos de teclado.
 *
 * Se ignoran mientras se escribe en un campo: si no, teclear "b" en un prompt
 * abriria el buscador, que es peor que no tener atajos.
 */
const ATAJOS = [
    { tecla: 'f', ctrl: true, que: 'Buscar y reemplazar', fn: () => abrirBuscar() },
    { tecla: 'p', ctrl: true, que: 'Previo del episodio', fn: () => abrirPrevio() },
    { tecla: '1', que: 'Ir a Crear', fn: () => showView('create') },
    { tecla: '2', que: 'Ir a Episodios', fn: () => showView('episodes') },
    { tecla: '3', que: 'Ir al Editor', fn: () => showView('editor') },
    { tecla: '4', que: 'Ir a Mi voz', fn: () => showView('voice') },
    { tecla: '5', que: 'Ir a Trabajos', fn: () => showView('jobs') },
    { tecla: '6', que: 'Ir a Entregas', fn: () => showView('output') },
    { tecla: '7', que: 'Ir a Ajustes', fn: () => showView('settings') },
    { tecla: '?', que: 'Ver esta lista', fn: () => verAtajos() },
];

function verAtajos() {
    const filas = ATAJOS.map((a) => {
        const combo = (a.ctrl ? 'Ctrl + ' : '') + a.tecla.toUpperCase();
        return `  ${combo.padEnd(12)} ${a.que}`;
    }).join('\n');
    window.alert('ATAJOS DE TECLADO\n\n' + filas
        + '\n\n  Esc          Cerrar lo que este abierto'
        + '\n\nDentro del previo:'
        + '\n  Espacio      Pausa'
        + '\n  ← →          Plano anterior y siguiente'
        + '\n\nSobre las miniaturas de un plano:'
        + '\n  Ctrl + clic  Anadir la imagen a la secuencia');
}

document.addEventListener('keydown', (e) => {
    /* Mientras se escribe, mandan las teclas normales. */
    const en = document.activeElement;
    const escribiendo = en && (en.tagName === 'INPUT' || en.tagName === 'TEXTAREA' || en.isContentEditable);

    if (e.key === 'Escape') {
        cerrarBuscar();
        return;
    }

    for (const a of ATAJOS) {
        const conCtrl = Boolean(a.ctrl);
        if (conCtrl !== (e.ctrlKey || e.metaKey)) { continue; }
        if (e.key.toLowerCase() !== a.tecla) { continue; }
        /* Los que NO llevan Ctrl solo valen fuera de un campo de texto. */
        if (!conCtrl && escribiendo) { continue; }
        e.preventDefault();
        try { a.fn(); } catch (err) { /* que un atajo falle no rompe nada */ }
        return;
    }
});
