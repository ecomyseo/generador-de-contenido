/**
 * previo.js — ver como queda el episodio SIN montarlo.
 *
 * POR QUE EXISTE
 * Montar un episodio de 200 planos son horas de codificacion. Solo para ver si
 * una imagen pega con lo que se dice encima, o si el ritmo se sostiene, no
 * compensa ni de lejos. Pero hasta ahora era la unica forma de verlo.
 *
 * Aqui no se codifica NADA: es el navegador ensenando la imagen a pantalla
 * completa y reproduciendo el .mp3 de la locucion que ya esta en el disco. El
 * plano dura lo que dura su audio, que es exactamente el mismo criterio que
 * usa el montaje de verdad, asi que el ritmo que se ve aqui es el que va a
 * salir.
 *
 * QUE NO ENSENA
 * Ni Ken Burns, ni rotulos quemados, ni musica de fondo, ni el encaje al
 * lienzo final. Para eso hay que montar. Esto sirve para lo que sirve: ver si
 * la imagen acompana al texto y si el episodio se sigue.
 *
 * Se carga DESPUES de app.js y usa sus ayudantes globales (state, esc, get,
 * post, toast). Son `const` de nivel superior en un script clasico, asi que
 * estan visibles aqui.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

/* Cuanto dura un plano que NO tiene locucion. En el montaje real lo decide
   `suggestedDuration`; aqui se respeta lo mismo para que el ritmo cuadre. */
const PREVIO_SIN_VOZ = 4;

const previo = {
    abierto: false,
    planos: [],
    i: 0,
    pausado: false,
    audio: null,
    temporizador: null,
    ciclo: null,
};

/** Las imagenes de un plano, en el orden en que van a verse. */
function previoImagenes(shot) {
    if (Array.isArray(shot.selectedImages) && shot.selectedImages.length) {
        return shot.selectedImages;
    }
    return shot.selectedImage ? [shot.selectedImage] : [];
}

function previoHtml() {
    return `
<div id="previoCapa" class="previo-capa" hidden>
  <div class="previo-barra">
    <span id="previoTitulo">Previo</span>
    <span class="spacer"></span>
    <span id="previoContador" class="previo-contador"></span>
    <button id="previoAnterior" title="Plano anterior">◀</button>
    <button id="previoPausa" title="Pausa / continuar">⏸</button>
    <button id="previoSiguiente" title="Plano siguiente">▶</button>
    <button id="previoCerrar" title="Cerrar (Esc)">✕</button>
  </div>
  <div class="previo-lienzo">
    <div id="previoImagenes" class="previo-imagenes"></div>
    <div id="previoAviso" class="previo-aviso" hidden></div>
  </div>
  <div class="previo-pie">
    <div id="previoTexto" class="previo-texto"></div>
    <div class="previo-progreso"><div id="previoBarra"></div></div>
  </div>
</div>`;
}

function previoLimpiar() {
    if (previo.audio) {
        previo.audio.pause();
        previo.audio.src = '';
        previo.audio = null;
    }
    clearTimeout(previo.temporizador);
    clearInterval(previo.ciclo);
    previo.temporizador = null;
    previo.ciclo = null;
}

function previoCerrar() {
    previoLimpiar();
    previo.abierto = false;
    const capa = document.getElementById('previoCapa');
    if (capa) { capa.hidden = true; }
}

/** Pinta el plano actual y lo reproduce. */
function previoPintar() {
    previoLimpiar();

    const p = previo.planos[previo.i];
    if (!p) { return previoCerrar(); }

    document.getElementById('previoContador').textContent =
        `${previo.i + 1} / ${previo.planos.length}  ·  ${p.key}`;
    document.getElementById('previoTexto').textContent = p.texto || '(sin narracion)';

    const caja = document.getElementById('previoImagenes');
    const aviso = document.getElementById('previoAviso');

    if (!p.imagenes.length) {
        caja.innerHTML = '';
        aviso.hidden = false;
        aviso.textContent = 'Este plano no tiene imagen elegida: en el montaje saldria en NEGRO.';
    } else {
        aviso.hidden = true;
        /* Todas las imagenes se pintan superpuestas y se van encendiendo por
           turnos: asi el cambio es un fundido de CSS y no un parpadeo por
           recargar el src. */
        caja.innerHTML = p.imagenes.map((f, k) =>
            `<img src="/assets/${esc(f)}" class="${k === 0 ? 'visible' : ''}" alt="">`).join('');
    }

    const duracion = p.duracion || PREVIO_SIN_VOZ;

    /* Con varias imagenes se reparten el plano a partes iguales, igual que en
       el montaje. El fundido lo hace la transicion CSS. */
    if (p.imagenes.length > 1) {
        const cada = (duracion * 1000) / p.imagenes.length;
        let k = 0;
        previo.ciclo = setInterval(() => {
            if (previo.pausado) { return; }
            k += 1;
            if (k >= p.imagenes.length) { return clearInterval(previo.ciclo); }
            const fotos = caja.querySelectorAll('img');
            fotos.forEach((el, j) => el.classList.toggle('visible', j === k));
        }, cada);
    }

    const barra = document.getElementById('previoBarra');
    const empezo = Date.now();
    let pausadoDesde = 0;
    let pausadoTotal = 0;

    const avanzarBarra = setInterval(() => {
        if (previo.pausado) {
            if (!pausadoDesde) { pausadoDesde = Date.now(); }
            return;
        }
        if (pausadoDesde) { pausadoTotal += Date.now() - pausadoDesde; pausadoDesde = 0; }
        const va = (Date.now() - empezo - pausadoTotal) / 1000;
        barra.style.width = Math.min(100, (va / duracion) * 100) + '%';
    }, 100);
    previo.temporizador = avanzarBarra;   // se limpia con clearTimeout/clearInterval

    const siguiente = () => {
        clearInterval(avanzarBarra);
        if (previo.i < previo.planos.length - 1) {
            previo.i += 1;
            previoPintar();
        } else {
            toast('Fin del previo', 'ok');
            previoCerrar();
        }
    };

    if (p.voz) {
        const a = new Audio('/assets/' + p.voz);
        previo.audio = a;
        a.onended = siguiente;
        a.onerror = () => {
            /* El proyecto dice tener locucion y el fichero no esta. Se avisa en
               vez de saltar en silencio: es justo lo que la revision previa
               marca como problema. */
            aviso.hidden = false;
            aviso.textContent = 'No encuentro el audio de este plano.';
            previo.temporizador = setTimeout(siguiente, duracion * 1000);
        };
        if (!previo.pausado) { a.play().catch(() => { /* el navegador puede exigir un gesto */ }); }
    } else {
        previo.temporizador = setTimeout(siguiente, duracion * 1000);
    }
}

/**
 * Abre el previo.
 * @param {string} [soloEste]  id de un plano, para ver solo ese
 */
function abrirPrevio(soloEste) {
    if (!state.episode || !state.episode.episode) {
        return toast('Abre un episodio primero', 'err');
    }
    if (!document.getElementById('previoCapa')) {
        document.body.insertAdjacentHTML('beforeend', previoHtml());
        previoEnganchar();
    }

    const ep = state.episode.episode;
    const linea = state.episode.timeline || [];

    previo.planos = ep.shots
        .filter((s) => !soloEste || s.id === soloEste)
        .map((s) => {
            const idx = ep.shots.indexOf(s);
            const v = typeof versionPlano === 'function' ? versionPlano(s) : s;
            const item = linea[idx] || {};
            return {
                key: s.key || `Plano ${idx + 1}`,
                imagenes: previoImagenes(s),
                voz: v.voiceFile || null,
                duracion: Number(v.voiceDuration) || Number(item.duration) || Number(s.suggestedDuration) || PREVIO_SIN_VOZ,
                texto: (v.narration || []).join(' ').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim(),
            };
        });

    if (!previo.planos.length) {
        return toast('No hay planos que ver', 'err');
    }

    previo.i = 0;
    previo.pausado = false;
    previo.abierto = true;
    document.getElementById('previoPausa').textContent = '⏸';
    document.getElementById('previoTitulo').textContent =
        soloEste ? 'Previo del plano' : `Previo — ${ep.title || 'episodio ' + state.epN}`;
    document.getElementById('previoCapa').hidden = false;
    previoPintar();
}

function previoEnganchar() {
    document.getElementById('previoCerrar').onclick = previoCerrar;
    document.getElementById('previoAnterior').onclick = () => {
        if (previo.i > 0) { previo.i -= 1; previoPintar(); }
    };
    document.getElementById('previoSiguiente').onclick = () => {
        if (previo.i < previo.planos.length - 1) { previo.i += 1; previoPintar(); }
    };
    document.getElementById('previoPausa').onclick = () => {
        previo.pausado = !previo.pausado;
        document.getElementById('previoPausa').textContent = previo.pausado ? '▶' : '⏸';
        if (previo.audio) {
            if (previo.pausado) { previo.audio.pause(); } else { previo.audio.play().catch(() => {}); }
        }
    };
}

/* Teclado: Esc cierra, espacio pausa, flechas mueven. Se engancha una sola vez
   y solo hace algo con el previo abierto, para no pisar el resto del programa. */
document.addEventListener('keydown', (e) => {
    if (!previo.abierto) { return; }
    if (e.key === 'Escape') { previoCerrar(); }
    else if (e.key === ' ') { e.preventDefault(); document.getElementById('previoPausa').click(); }
    else if (e.key === 'ArrowRight') { document.getElementById('previoSiguiente').click(); }
    else if (e.key === 'ArrowLeft') { document.getElementById('previoAnterior').click(); }
});

/* --------------------------------------------------- revision previa ----- */

/**
 * Pregunta al servidor si el episodio esta listo y, si no, lo cuenta y deja
 * decidir. Devuelve true si hay que seguir adelante.
 *
 * Es la diferencia entre enterarse ahora o despues de horas de codificacion.
 */
async function confirmarMontaje(epN, lang) {
    let rev;
    try {
        rev = await get(`/episode/${epN}/revision?lang=${encodeURIComponent(lang || '')}`);
    } catch (err) {
        return true;    // si la revision falla, no se bloquea el montaje
    }
    if (!rev || rev.ok) {
        return true;
    }
    const graves = (rev.problemas || []).filter((p) => p.nivel === 'grave');
    const texto = 'ESTE EPISODIO NO ESTA LISTO:\n\n'
        + graves.map((p) => '· ' + p.titulo + '\n  ' + p.detalle + (p.consejo ? '\n  ' + p.consejo : '')).join('\n\n')
        + '\n\nMontar de todas formas?';
    return window.confirm(texto);
}
