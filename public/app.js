/**
 * app.js — interfaz de Generador de Contenido.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const state = {
    project: null,
    episode: null,
    epN: null,
    settings: null,
    keys: null,
    caps: null,
    jobs: [],
    voices: [],
};

/* ------------------------------------------------------------------- red -- */

async function api(url, options = {}) {
    const res = await fetch('/api' + url, Object.assign({
        headers: { 'content-type': 'application/json' },
    }, options));
    const json = await res.json().catch(() => ({ ok: false, error: 'Respuesta ilegible del servidor' }));
    if (!json.ok) {
        throw new Error(json.error || 'Error desconocido');
    }
    return json.data;
}

const get = (url) => api(url);
const post = (url, body) => api(url, { method: 'POST', body: JSON.stringify(body || {}) });
const del = (url) => api(url, { method: 'DELETE' });

/* ---------------------------------------------------------------- nativo -- */

/* Cuando el programa corre como aplicacion de Windows, `window.appNativa` existe
   y se usan los dialogos NATIVOS del sistema (con su barra lateral, sus
   accesos directos y su ruta real) en vez de los del navegador. */
const NATIVE = typeof window !== 'undefined' && window.appNativa && window.appNativa.native;

async function askConfirm(message, detail) {
    if (NATIVE) {
        return window.appNativa.confirm({ title: 'Generador de Contenido', message, detail });
    }
    return confirm(message + (detail ? '\n\n' + detail : ''));
}

async function openFolder(target) {
    if (NATIVE) {
        return window.appNativa.openPath(target);
    }
    return post('/open-folder', { path: target });
}

function toast(message, kind = '') {
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.textContent = message;
    document.getElementById('toasts').appendChild(el);
    setTimeout(() => el.remove(), kind === 'err' ? 9000 : 4500);
}

function fail(err) {
    console.error(err);
    toast(err.message || String(err), 'err');
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function hms(seconds) {
    const s = Math.max(0, Math.floor(seconds || 0));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function bytes(n) {
    if (n > 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n > 1024) return (n / 1024).toFixed(0) + ' KB';
    return n + ' B';
}

/* --------------------------------------------------------------- pestanas -- */

document.querySelectorAll('nav.tabs button').forEach((btn) => {
    btn.onclick = () => showView(btn.dataset.view);
});

function showView(name) {
    document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
    if (name === 'output') { loadOutput(); }
    if (name === 'create') { loadCreate(); }
    if (name === 'voice') { loadVoiceTraining(); }
}

/* ============================================================ CREAR SERIE == */

let sourceKind = 'topic';
let pickedFile = '';

document.querySelectorAll('.src-btn').forEach((btn) => {
    btn.onclick = () => {
        sourceKind = btn.dataset.src;
        document.querySelectorAll('.src-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.src-btn').forEach((b) => {
            b.style.borderColor = b === btn ? 'var(--gold-dim)' : '';
            b.style.color = b === btn ? 'var(--gold)' : '';
        });
        document.getElementById('srcTopic').style.display = sourceKind === 'topic' ? '' : 'none';
        document.getElementById('srcFile').style.display = sourceKind === 'file' ? '' : 'none';
        document.getElementById('srcText').style.display = sourceKind === 'text' ? '' : 'none';
        document.getElementById('srcModule').style.display = sourceKind === 'module' ? '' : 'none';
        document.getElementById('srcUrl').style.display = sourceKind === 'url' ? '' : 'none';
        /* Cada origen sugiere el formato que mejor le pega, y el formato
           arrastra su orientacion, su duracion y sus subtitulos. */
        const SUGERIDO = { module: 'tutorial', url: 'redes' };
        const sugerido = SUGERIDO[sourceKind];
        const sel = document.getElementById('cFormat');
        if (sugerido && sel.querySelector('option[value="' + sugerido + '"]')) {
            sel.value = sugerido;
            aplicarFormato(sugerido);
        }
    };
});

let formatosCache = [];

/* Duraciones que se ofrecen. Las cortas son las que mejor rinden en cada red;
   el limite tecnico de las plataformas es MUCHO mayor y no interesa. */
const DURACIONES = [
    { s: 15, nombre: '15 segundos', nota: 'Lo mas cortito. Maximo alcance en Reels y TikTok, pero solo cabe UNA idea.' },
    { s: 21, nombre: '21 segundos (recomendado en TikTok)', nota: 'La franja donde mas gente llega al final.' },
    { s: 30, nombre: '30 segundos', nota: 'Da para un gancho, una explicacion y un cierre. Va bien en Shorts.' },
    { s: 45, nombre: '45 segundos', nota: 'Para producto: problema, solucion y donde comprarlo.' },
    { s: 60, nombre: '1 minuto', nota: 'El techo de lo corto. A partir de aqui cae el porcentaje que lo termina.' },
    { s: 90, nombre: '1 minuto y medio', nota: 'Ya no es un Short: es un video corto de YouTube.' },
    { s: 180, nombre: '3 minutos', nota: 'Video corto de YouTube.' },
    { s: 300, nombre: '5 minutos', nota: 'Explicacion breve o manual corto.' },
    { s: 360, nombre: '6 minutos', nota: 'Un manual o tutorial completo.' },
    { s: 600, nombre: '10 minutos', nota: 'Divulgacion de YouTube.' },
    { s: 900, nombre: '15 minutos', nota: 'Episodio de documental.' },
    { s: 1200, nombre: '20 minutos', nota: 'Episodio de podcast.' },
    { s: 1800, nombre: '30 minutos', nota: 'Podcast largo.' },
    { s: 2700, nombre: '45 minutos', nota: 'Podcast de entrevista larga.' },
    { s: 3600, nombre: '1 hora', nota: 'Lo maximo razonable de una sola pieza.' },
];

/**
 * Que duraciones se ofrecen en cada formato.
 *
 * OJO: no es cosmetica. Si en "video corto vertical" se deja elegir 20 minutos,
 * alguien lo elige y se encuentra un TikTok de 20 minutos. Cada formato solo
 * ensena su franja, y `redes` ademas avisa en rojo a partir de los 60 s.
 */
const FRANJAS = {
    corto: [15, 300],        // redes y producto
    normal: [90, 1800],      // YouTube, curso, manual
    documental: [300, 3600], // documental, videoensayo, podcast, ficcion
};

/** Rango que de verdad rinde en redes cortas, para avisar al pasarse. */
const TOPE_REDES = 60;

function franjaDe(formato) {
    const ritmo = (formato && formato.salida && formato.salida.ritmo) || 'normal';
    return FRANJAS[ritmo] || FRANJAS.normal;
}

/**
 * Rellena el desplegable de duracion con las opciones del formato elegido y deja
 * marcada la que ese formato trae por defecto.
 */
function pintarDuraciones(formato) {
    const sel = document.getElementById('cDuracion');
    if (!sel) { return; }

    const [min, max] = franjaDe(formato);
    const porDefecto = (formato && formato.salida && formato.salida.segundos) || 600;
    const lista = DURACIONES.filter((d) => d.s >= min && d.s <= max);
    // La duracion propia del formato siempre esta, aunque se salga de la franja.
    if (!lista.some((d) => d.s === porDefecto)) {
        lista.push({ s: porDefecto, nombre: textoDuracion(porDefecto), nota: 'La duracion propia de este formato.' });
        lista.sort((a, b) => a.s - b.s);
    }

    sel.innerHTML = lista.map((d) =>
        `<option value="${d.s}" ${d.s === porDefecto ? 'selected' : ''}>${esc(d.nombre)}</option>`).join('');
    sel.value = String(porDefecto);

    const esRedes = (formato && formato.salida && formato.salida.ritmo) === 'corto';
    const pintarNota = () => {
        const nota = document.getElementById('duracionNota');
        if (!nota) { return; }
        const seg = Number(sel.value);
        const d = lista.find((x) => x.s === seg);
        nota.textContent = d ? d.nota : '';
        nota.style.color = '';
        if (esRedes && seg > TOPE_REDES) {
            nota.textContent = `${seg} segundos es LARGO para TikTok, Reels o Shorts: `
                + 'lo que mejor rinde son 15-34 s y a partir del minuto se desploma quien llega al final. '
                + 'Para algo mas largo usa el formato de YouTube.';
            nota.style.color = 'var(--warn, #e0a33e)';
        }
    };
    sel.onchange = pintarNota;
    pintarNota();
}

function textoDuracion(seg) {
    if (seg < 60) { return seg + ' segundos'; }
    const m = Math.round(seg / 60);
    return m === 1 ? '1 minuto' : m + ' minutos';
}

/**
 * Cada formato trae su configuracion de salida. Al elegirlo se rellenan solas la
 * DURACION, el numero de partes y —lo que mas se olvida— la ORIENTACION: un
 * TikTok es vertical, y el manual de un programa no lo es nunca.
 */
function aplicarFormato(id) {
    const f = formatosCache.find((x) => x.id === id);
    if (!f || !f.salida || !f.salida.orientation) { return; }
    const s = f.salida;
    document.getElementById('cEpisodes').value = s.episodes || 1;
    /* La duracion se repinta con la franja del formato nuevo. Sin esto, elegir
       "video corto vertical" dejaba puesta la duracion anterior y salia un
       TikTok de diez minutos. */
    pintarDuraciones(f);

    const NOMBRES = {
        horizontal: 'horizontal 16:9 (YouTube)',
        vertical: 'vertical 9:16 (TikTok, Reels, Shorts)',
        cuadrado: 'cuadrado 1:1 (Instagram)',
        both: 'horizontal Y vertical (dos ficheros)',
        todos: 'los tres formatos',
    };
    const aviso = document.getElementById('formatoNota');
    if (aviso) {
        aviso.innerHTML = '<b>Se montara en ' + esc(NOMBRES[s.orientation] || s.orientation) + '</b>'
            + (s.burnSubtitles ? ', con los subtitulos quemados porque en redes se ve sin sonido' : '')
            + (s.soloAudio ? '. Es formato de AUDIO: la imagen solo hace de portada' : '')
            + '. Puedes cambiarlo luego en Ajustes &rarr; Montaje.';
    }
}

async function loadCreate() {
    const select = document.getElementById('cFormat');
    if (!select.options.length) {
        try {
            const formats = await get('/formats');
            formatosCache = formats;
            select.innerHTML = formats.map((f) => `<option value="${esc(f.id)}" title="${esc(f.hint)}">${esc(f.name)}</option>`).join('');
            select.onchange = () => aplicarFormato(select.value);
            aplicarFormato(select.value);
        } catch (err) { fail(err); }
    }
    await pintarIdiomasCrear();
    await asegurarVoces();
    pintarPersonajesCrear();
    await loadProjectList();
    await loadExportList();
}

/**
 * Selector de idioma principal + casillas de idiomas adicionales en "Crear".
 * El principal se quita de las casillas: no tiene sentido marcarlo dos veces.
 */
async function pintarIdiomasCrear() {
    const sel = document.getElementById('cIdiomaPrincipal');
    const caja = document.getElementById('cIdiomasExtra');
    if (!sel || !caja) { return; }
    if (!state.languages || !state.languages.length) {
        try { state.languages = await get('/languages'); } catch (e) {
            state.languages = [{ code: 'es', name: 'Espanol (Espana)' }];
        }
    }
    if (!sel.options.length) {
        sel.innerHTML = state.languages
            .map((l) => `<option value="${esc(l.code)}" ${l.code === 'es' ? 'selected' : ''}>${esc(l.name)}</option>`)
            .join('');
    }
    const pintarExtras = () => {
        const principal = sel.value;
        const marcados = new Set(Array.from(caja.querySelectorAll('[data-idioma-extra]:checked'))
            .map((x) => x.dataset.idiomaExtra));
        caja.innerHTML = state.languages
            .filter((l) => l.code !== principal)
            .map((l) => `<label class="chip" style="cursor:pointer">
                <input type="checkbox" data-idioma-extra="${esc(l.code)}" style="width:auto"
                  ${marcados.has(l.code) ? 'checked' : ''}> ${esc(l.name)}</label>`)
            .join('');
    };
    sel.onchange = pintarExtras;
    pintarExtras();
}

/* ================================================== LLEVARSE LOS PROYECTOS == */

let modosExport = [];

async function loadExportList() {
    const caja = document.getElementById('exportList');
    if (!caja) { return; }
    try {
        const d = await get('/portable/projects');
        modosExport = d.modes || [];
        caja.innerHTML = d.projects.length ? `
      <div class="tag">Exportar</div>
      <table class="files">
        <tr><th>Serie</th><th>Contenido</th><th>Ocupa</th><th>Que te llevas</th><th></th></tr>
        ${d.projects.map((p) => `<tr>
          <td>${p.active ? '<span class="status-dot on"></span>' : ''}${esc(p.name || p.slug)}</td>
          <td class="mono" style="font-size:12px">${p.episodes} eps · ${p.files} ficheros</td>
          <td class="mono">${esc(p.size)}</td>
          <td><select data-modo="${esc(p.slug)}" style="min-width:230px">
            ${modosExport.map((m) => `<option value="${esc(m.id)}" ${m.id === 'trabajo' ? 'selected' : ''} title="${esc(m.hint)}">${esc(m.name)}</option>`).join('')}
          </select></td>
          <td><button class="primary small" data-export="${esc(p.slug)}">Exportar…</button></td>
        </tr>`).join('')}
      </table>
      <p class="hint" style="margin-top:8px">
        ${modosExport.map((m) => `<b>${esc(m.name)}:</b> ${esc(m.hint)}`).join('<br>')}
      </p>` : '<div class="empty">No hay proyectos que exportar todavia.</div>';

        caja.querySelectorAll('[data-export]').forEach((b) => {
            b.onclick = () => exportarProyecto(
                b.dataset.export,
                d.projects.find((x) => x.slug === b.dataset.export),
                caja.querySelector(`[data-modo="${CSS.escape(b.dataset.export)}"]`).value
            );
        });
    } catch (err) { fail(err); }
}

async function exportarProyecto(slug, info, modo) {
    let destino = null;
    if (NATIVE) {
        const sugerido = ((info && info.name) || slug || 'proyecto')
            .replace(/[^A-Za-z0-9._-]+/g, '_') + '.gcproj';
        destino = await window.appNativa.saveProject(sugerido);
        if (!destino) { return; }
    }
    try {
        await post('/portable/export', { slug, modo, destino });
        toast('Empaquetando el proyecto… mira la pestana Trabajos');
        showView('jobs');
    } catch (err) { fail(err); }
}

document.getElementById('btnImportProject').onclick = async () => {
    let file = null;
    if (NATIVE) {
        file = await window.appNativa.openProject();
    } else {
        file = prompt('Escribe la ruta completa del fichero .gcproj:', '');
    }
    if (!file) { return; }
    try {
        const m = await post('/portable/inspect', { path: file });
        const r = m.resumen || {};
        const detalle = [
            'Exportado el ' + new Date(m.exportadoEl).toLocaleString('es-ES') + ' (' + m.size + ').',
            '',
            (r.episodios || 0) + ' episodios · ' + (r.planos || 0) + ' planos',
            (r.planosConImagen || 0) + ' con imagen · ' + (r.planosLocutados || 0) + ' locutados',
            '',
            'Se anade como una serie nueva. No se pisa nada de lo que ya tengas.',
        ].join('\n');

        const ok = await askConfirm('Importar "' + (m.nombre || '') + '"?', detalle);
        if (!ok) { return; }
        await post('/portable/import', { path: file });
        toast('Importando el proyecto…');
        showView('jobs');
    } catch (err) { fail(err); }
};

async function loadProjectList() {
    try {
        const data = await get('/projects');
        document.getElementById('projectList').innerHTML = data.projects.length ? `
      <table class="files">
        <tr><th>Serie</th><th>Episodios</th><th>Creada</th><th></th></tr>
        ${data.projects.map((p) => `<tr>
          <td>${p.active ? '<span class="status-dot on"></span>' : ''}${esc(p.name || p.slug)}</td>
          <td>${p.episodes}</td>
          <td class="mono">${(p.importedAt || '').slice(0, 10)}</td>
          <td>
            ${p.active ? '<span class="chip ok">activa</span>' : `<button class="small" data-open="${esc(p.slug)}">Abrir</button>`}
            ${p.slug ? `<button class="small danger" data-del="${esc(p.slug)}">Borrar</button>` : ''}
          </td></tr>`).join('')}
      </table>` : '<div class="empty">Todavia no has creado ninguna serie.</div>';

        document.querySelectorAll('[data-open]').forEach((b) => {
            b.onclick = async () => {
                await post('/projects/select', { slug: b.dataset.open });
                await loadProject();
                await loadProjectList();
                toast('Serie abierta', 'ok');
                showView('episodes');
            };
        });
        document.querySelectorAll('[data-del]').forEach((b) => {
            b.onclick = async () => {
                const ok = await askConfirm('Borrar esta serie?',
                    'Se borra TODO el material generado (imagenes, clips, voces y montajes). Los guiones .md se conservan.');
                if (!ok) { return; }
                await post('/projects/delete', { slug: b.dataset.del });
                await loadProjectList();
                await loadProject(true);
                toast('Serie borrada');
            };
        });
    } catch (err) { fail(err); }
}

document.getElementById('btnPickSource').onclick = async () => {
    // Como aplicacion de Windows: dialogo nativo, que ya da la ruta real y no
    // hace falta copiar el fichero a ningun sitio.
    if (NATIVE) {
        try {
            const picked = await window.appNativa.pickFile();
            if (!picked) { return; }
            const res = await post('/check-source', { path: picked.path });
            pickedFile = picked.path;
            document.getElementById('srcFileName').textContent =
                picked.name + ' (' + bytes(picked.size) + (res.words ? ' · ' + res.words.toLocaleString('es') + ' palabras' : ' · PDF') + ')';
            toast('Fichero listo', 'ok');
        } catch (err) { fail(err); }
        return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,.docx,.epub,.txt,.md,.html,.htm,.rtf';
    input.onchange = async () => {
        const file = input.files[0];
        if (!file) { return; }
        // En el navegador no hay ruta real: se sube y se trabaja con la copia.
        toast('Subiendo ' + file.name + '…');
        try {
            const res = await fetch('/api/upload-source?name=' + encodeURIComponent(file.name), {
                method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: file,
            });
            const json = await res.json();
            if (!json.ok) { throw new Error(json.error); }
            pickedFile = json.data.path;
            document.getElementById('srcFileName').textContent = file.name + ' (' + bytes(file.size) + ')';
            toast('Fichero listo', 'ok');
        } catch (err) { fail(err); }
    };
    input.click();
};

let modulePath = '';

document.getElementById('btnPickModule').onclick = async () => {
    let dir = null;
    if (NATIVE) {
        dir = await window.appNativa.pickFolder();
    } else {
        dir = prompt('Escribe la ruta de la carpeta del modulo:', '');
    }
    if (!dir) { return; }
    const caja = document.getElementById('modInfo');
    caja.innerHTML = '<div class="empty">Leyendo el modulo…</div>';
    try {
        const d = await post('/inspect-module', { path: dir });
        modulePath = dir;
        document.getElementById('modPath').textContent = d.folder;
        caja.innerHTML = `
      <div class="tag">Esto es lo que he entendido</div>
      <table class="files">
        <tr><td>Modulo</td><td><b>${esc(d.meta.displayName || d.folder)}</b> ${d.meta.version ? 'v' + esc(d.meta.version) : ''}</td></tr>
        ${d.meta.description ? `<tr><td>Descripcion</td><td>${esc(d.meta.description)}</td></tr>` : ''}
        <tr><td>Documentacion</td><td>${d.docs.length} ficheros: <span class="mono" style="font-size:11px">${d.docs.map(esc).join(', ')}</span></td></tr>
        <tr><td>Pantallas de admin</td><td>${d.screens.length ? d.screens.map((x) => `<span class="chip">${esc(x.controller)}${x.hasForm ? ' (form)' : ''}${x.hasList ? ' (lista)' : ''}</span>`).join(' ') : 'ninguna'}</td></tr>
        <tr><td>Opciones de configuracion</td><td>${d.configCount}</td></tr>
        <tr><td>Hooks</td><td><span class="mono" style="font-size:11px">${d.hooks.map(esc).join(', ') || 'ninguno'}</span></td></tr>
        <tr><td>Ficheros leidos</td><td>${d.counts.files} · dossier de ${d.briefChars.toLocaleString('es')} caracteres</td></tr>
      </table>
      <p class="hint" style="margin-top:8px">Si falta algo importante, anadelo en <b>Instrucciones extra</b> mas abajo.</p>`;
        toast('Modulo analizado: ' + d.folder, 'ok');
    } catch (err) {
        modulePath = '';
        caja.innerHTML = '<div class="empty">' + esc(err.message) + '</div>';
        fail(err);
    }
};

let urlsLeidas = '';

document.getElementById('btnLeerUrl').onclick = async (e) => {
    const urls = document.getElementById('cUrls').value.split(/[\r\n,;]+/).map((x) => x.trim()).filter(Boolean);
    if (!urls.length) { return toast('Escribe al menos una direccion', 'err'); }
    const caja = document.getElementById('urlInfo');
    e.target.disabled = true;
    e.target.textContent = 'Leyendo…';
    caja.innerHTML = '<div class="empty">Leyendo ' + urls.length + ' pagina(s)…</div>';

    const leidas = [];
    const fallos = [];
    for (const u of urls) {
        try { leidas.push(await post('/read-url', { url: u })); }
        catch (err) { fallos.push({ url: u, error: err.message }); }
    }
    e.target.disabled = false;
    e.target.textContent = 'Leer y previsualizar';

    if (!leidas.length) {
        caja.innerHTML = '<div class="empty">No he podido leer ninguna:<br>'
            + fallos.map((f) => esc(f.url) + '<br><span class="hint">' + esc(f.error) + '</span>').join('<br>') + '</div>';
        return;
    }
    urlsLeidas = leidas.map((x) => x.url).join('\n');
    caja.innerHTML = leidas.map((d) => {
        const p = (d.structured && d.structured.producto) || null;
        return `
      <div class="panel" style="margin:12px 0 0;padding:12px">
        <div class="row" style="margin-bottom:6px">
          <span class="chip ok">leida</span>
          <b>${esc(d.title || d.url)}</b>
          <span class="spacer"></span>
          <span class="pill">${d.words.toLocaleString('es')} palabras</span>
        </div>
        ${d.siteName || d.author || d.published ? `<div class="hint">${[d.siteName, d.author, d.published ? d.published.slice(0, 10) : ''].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
        ${p ? `<div class="row" style="margin-top:8px">
            ${p.nombre ? `<span class="chip">${esc(p.nombre)}</span>` : ''}
            ${p.marca ? `<span class="chip">${esc(p.marca)}</span>` : ''}
            ${p.precio ? `<span class="chip ok">${esc(p.precio)} ${esc(p.moneda || '')}</span>` : ''}
            ${p.disponible ? `<span class="chip">${esc(p.disponible)}</span>` : ''}
            ${p.valoracion ? `<span class="chip">${esc(p.valoracion)}/5 (${esc(p.opiniones || '?')})</span>` : ''}
          </div>` : ''}
        <div class="narr" style="margin-top:8px;max-height:130px">${esc(d.preview)}</div>
      </div>`;
    }).join('')
        + (fallos.length ? '<p class="hint" style="color:var(--warn);margin-top:8px">No se han podido leer: '
            + fallos.map((f) => esc(f.url)).join(', ') + '</p>' : '');
    toast(leidas.length + ' pagina(s) leidas', 'ok');
};

document.getElementById('btnCreate').onclick = async (e) => {
    const body = {
        sourceKind,
        topic: document.getElementById('cTopic').value.trim(),
        text: document.getElementById('cText').value.trim(),
        filePath: pickedFile,
        modulePath,
        urls: document.getElementById('cUrls').value,
        format: document.getElementById('cFormat').value,
        episodes: Number(document.getElementById('cEpisodes').value),
        /* La duracion SIEMPRE sale del desplegable. Antes habia un respaldo a un
           campo oculto de minutos que se rellenaba con `salida.minutes`, un campo
           que ningun formato define: valia siempre 10, asi que todos los videos
           salian de diez minutos aunque eligieras 21 segundos. */
        segundos: Number(document.getElementById('cDuracion').value) || 600,
        /* El idioma va por CODIGO, no por texto libre. Antes habia un campo de
           texto aqui y unos ajustes con codigos por otro lado, y no se hablaban:
           cambiabas el idioma en Ajustes y seguia generando en castellano. */
        idiomaPrincipal: document.getElementById('cIdiomaPrincipal').value,
        idiomasAdicionales: Array.from(
            document.querySelectorAll('#cIdiomasExtra [data-idioma-extra]:checked')
        ).map((x) => x.dataset.idiomaExtra),
        siemprePodcast: document.getElementById('cSiemprePodcast').checked,
        personajes: personajesCrear.filter((p) => (p.nombre || '').trim()),
        detectarPersonajes: document.getElementById('cDetectarPersonajes').checked,
        investigar: document.getElementById('cInvestigar').checked,
        buscarImagenes: document.getElementById('cBuscarImagenes').checked,
        maxImagenes: Number(document.getElementById('cMaxImagenes').value) || 40,
        audience: document.getElementById('cAudience').value.trim(),
        tone: document.getElementById('cTone').value.trim(),
        notes: document.getElementById('cNotes').value.trim(),
        title: document.getElementById('cTitle').value.trim(),
    };
    if (sourceKind === 'file' && !pickedFile) { return toast('Elige primero un fichero', 'err'); }
    if (sourceKind === 'topic' && !body.topic) { return toast('Escribe el tema', 'err'); }
    if (sourceKind === 'text' && !body.text) { return toast('Pega el texto', 'err'); }
    if (sourceKind === 'module' && !modulePath) { return toast('Elige la carpeta del modulo', 'err'); }
    if (sourceKind === 'url' && !body.urls.trim()) { return toast('Escribe al menos una direccion web', 'err'); }

    e.target.disabled = true;
    try {
        await post('/projects/create', body);
        toast('Escribiendo los guiones… sigue el avance en Trabajos', 'ok');
        showView('jobs');
    } catch (err) { fail(err); }
    e.target.disabled = false;
};

/* ========================================================= APRENDER VOZ == */

let mediaRecorder = null;
let recordingFor = null;
let recordedChunks = [];

async function loadVoiceTraining() {
    try {
        const data = await get('/voice-training');
        renderVoiceTraining(data);
    } catch (err) {
        fail(err);
        document.getElementById('voiceScript').innerHTML =
            '<div class="empty">No he podido cargar los parrafos de lectura.<br><br>' +
            esc(err.message) +
            '<br><br>Si pone que la ruta no existe, hay una version ANTIGUA del programa ocupando el puerto:' +
            ' cierra todas las ventanas de Generador de Contenido y vuelve a abrirlo.</div>';
    }
}

function renderVoiceTraining(data) {
    const pct = Math.min(100, (data.totalDuration / data.recommended) * 100);
    document.getElementById('vTotal').textContent = Math.round(data.totalDuration) + ' s';
    document.getElementById('vBar').style.width = pct + '%';

    document.getElementById('voiceScript').innerHTML = data.script.map((item) => {
        const sample = data.samples.find((s) => s.id === item.id);
        return `
    <div class="shot">
      <div class="shot-head">
        <span class="key">${item.id}/5</span>
        <span class="sec">${esc(item.title)}</span>
        ${sample ? `<span class="chip ok">grabado · ${sample.duration.toFixed(1)}s</span>` : '<span class="chip warn">pendiente</span>'}
      </div>
      <div style="padding:14px">
        <div class="narr" style="max-height:none;font-size:15px;line-height:1.7">${esc(item.text)}</div>
        <div class="row" style="margin-top:10px">
          <button class="primary small" data-rec="${esc(item.id)}">Grabar</button>
          <button class="small danger" data-stop="${esc(item.id)}" style="display:none">Detener</button>
          ${sample ? `<audio controls src="/assets/voz/${sample.file}?t=${Date.now()}" style="height:32px;flex:1"></audio>
                      <button class="small danger" data-delrec="${esc(item.id)}">Borrar</button>` : ''}
        </div>
      </div>
    </div>`;
    }).join('');

    document.querySelectorAll('[data-rec]').forEach((b) => { b.onclick = () => startRecording(Number(b.dataset.rec)); });
    document.querySelectorAll('[data-stop]').forEach((b) => { b.onclick = () => stopRecording(); });
    document.querySelectorAll('[data-delrec]').forEach((b) => {
        b.onclick = async () => {
            renderVoiceTraining(await post('/voice-training/delete', { id: Number(b.dataset.delrec) }));
        };
    });

    document.getElementById('clonedList').innerHTML = (data.clonedVoices || []).length ? `
    <div class="tag">Voces que ya has creado</div>
    ${data.clonedVoices.map((v) => `<div class="row" style="margin-bottom:6px">
      <span class="chip ok">${esc(v.name)}</span>
      <span class="mono" style="color:var(--text-dim)">${esc(v.voiceId)} · ${v.seconds}s · ${v.samples} muestras</span>
    </div>`).join('')}` : '';
}

async function startRecording(id) {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
        return toast('Ya hay una grabacion en marcha', 'err');
    }
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        recordedChunks = [];
        recordingFor = id;
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = (e) => { if (e.data.size) { recordedChunks.push(e.data); } };
        mediaRecorder.onstop = async () => {
            stream.getTracks().forEach((t) => t.stop());
            const blob = new Blob(recordedChunks, { type: 'audio/webm' });
            toast('Procesando la grabacion…');
            try {
                const res = await fetch(`/api/voice-training/sample?id=${recordingFor}&ext=webm`, {
                    method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: blob,
                });
                const json = await res.json();
                if (!json.ok) { throw new Error(json.error); }
                renderVoiceTraining(json.data);
                toast('Grabado', 'ok');
            } catch (err) { fail(err); }
        };
        mediaRecorder.start();

        const card = document.querySelector(`[data-rec="${id}"]`);
        card.style.display = 'none';
        document.querySelector(`[data-stop="${id}"]`).style.display = '';
        toast('Grabando… lee el parrafo y pulsa Detener');
    } catch (err) {
        fail(new Error('No he podido acceder al microfono: ' + err.message));
    }
}

function stopRecording() {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
        mediaRecorder.stop();
    }
}

document.getElementById('btnClone').onclick = async (e) => {
    const name = document.getElementById('vName').value.trim() || 'Mi voz';
    e.target.disabled = true;
    try {
        await post('/voice-training/clone', { name });
        toast('Creando tu voz en ElevenLabs…');
        showView('jobs');
    } catch (err) { fail(err); }
    e.target.disabled = false;
};

/* -------------------------------------------------------------- episodios -- */

async function loadProject(silent) {
    try {
        state.project = await get('/project');
        document.getElementById('projName').textContent = '— ' + state.project.name;
        renderEpisodes();
        fillEpisodeSelect();
        pintarGasto();
    } catch (err) {
        if (!silent) {
            document.getElementById('epGrid').innerHTML =
                '<div class="empty">No hay ninguna serie cargada.<br><br>' +
                'Pulsa <b>Buscar contenido</b> si ya tienes guiones en el equipo,<br>' +
                'o ve a <b>Crear</b> para que la IA te los escriba.</div>';
        }
    }
}

function renderEpisodes() {
    const grid = document.getElementById('epGrid');
    grid.innerHTML = state.project.episodes.map((ep) => `
    <div class="ep-card" data-ep="${esc(ep.n)}">
      <div class="num">EPISODIO ${esc(String(ep.n).padStart(2, '0'))}</div>
      <h4>${esc(ep.title)}</h4>
      <div class="meta">${esc(ep.subtitle || '')}</div>
      <div class="bar"><i style="width:${ep.progress}%"></i></div>
      <div class="chips">
        <span class="chip ${ep.withImage === ep.shots ? 'ok' : 'warn'}">${ep.withImage}/${ep.shots} imagenes</span>
        <span class="chip ${ep.withVoice ? 'ok' : ''}">${ep.withVoice} voces · ${hms(ep.voiceSeconds)}</span>
        ${ep.withVideo ? `<span class="chip ok">${ep.withVideo} clips</span>` : ''}
        ${ep.hasMusic ? '<span class="chip ok">musica</span>' : ''}
        ${ep.outputFile ? '<span class="chip ok">MP4 listo</span>' : ''}
        ${ep.podcastFile ? '<span class="chip ok">podcast</span>' : ''}
      </div>
      <button class="ep-del" data-del="${esc(ep.n)}" title="Quitar este episodio del proyecto">✕</button>
    </div>`).join('');

    grid.querySelectorAll('.ep-card').forEach((card) => {
        card.onclick = (e) => {
            if (e.target.dataset.del) { return; }   // la X tiene lo suyo
            openEpisode(Number(card.dataset.ep));
        };
    });
    grid.querySelectorAll('[data-del]').forEach((btn) => {
        btn.onclick = (e) => {
            e.stopPropagation();
            borrarEpisodio(Number(btn.dataset.del));
        };
    });
}

/**
 * Quita un episodio del proyecto.
 *
 * Se pregunta por separado si hay que tirar tambien las imagenes y locuciones,
 * porque casi siempre se borra un episodio para volver a importarlo corregido,
 * y rehacer treinta imagenes cuesta dinero de verdad.
 */
async function borrarEpisodio(n) {
    const ep = (state.project.episodes || []).find((x) => x.n === n);
    if (!ep) { return; }
    if (!confirm(`Quitar el EPISODIO ${n} — "${ep.title}" del proyecto?\n\n`
        + 'Se borra tambien el guion importado de ese episodio, para que no vuelva a aparecer al recargar.')) {
        return;
    }
    const conAssets = confirm('Borro tambien sus imagenes, locuciones y montajes?\n\n'
        + 'Aceptar = se borra todo el material generado (no se puede deshacer).\n'
        + 'Cancelar = se conserva el material por si reimportas el episodio.');
    try {
        const r = await del(`/episode/${n}?assets=${conAssets ? 1 : 0}`);
        toast(`EP${n} quitado. Quedan ${r.quedan} episodios.`
            + (r.assetsBorrados ? ` Borrados ${r.assetsBorrados} ficheros.` : ''), 'ok');
        if (r.aviso) { toast(r.aviso, 'err'); }
        await loadProject();
    } catch (err) { fail(err); }
}

function fillEpisodeSelect() {
    const sel = document.getElementById('epSelect');
    sel.innerHTML = state.project.episodes
        .map((ep) => `<option value="${esc(ep.n)}">EP${esc(String(ep.n).padStart(2, '0'))} — ${esc(ep.title)}</option>`).join('');
    sel.onchange = () => openEpisode(Number(sel.value));
}

/* ----------------------------------------------------------------- editor -- */

async function openEpisode(n) {
    state.epN = n;
    showView('editor');
    document.getElementById('epSelect').value = n;
    document.getElementById('shots').innerHTML = '<div class="empty">Cargando…</div>';
    try {
        const data = await get('/episode/' + n);
        state.episode = data;
        try { state.idiomas = await get('/idiomas'); } catch (e) { state.idiomas = null; }
        renderEpisode();
    } catch (err) {
        fail(err);
    }
}

/* ============================================================== IDIOMAS == */

/**
 * El idioma que se esta VIENDO. Todo lo que se pinta del episodio (narracion,
 * rotulos, titulo, locucion) sale de la version de ese idioma.
 */
function idiomaViendo() {
    const c = state.idiomas && state.idiomas.proyecto;
    return (c && c.viendo) || (c && c.principal) || 'es';
}

function idiomaPrincipal() {
    const c = state.idiomas && state.idiomas.proyecto;
    return (c && c.principal) || 'es';
}

function nombreIdioma(code) {
    const l = (state.idiomas && state.idiomas.disponibles || state.languages || [])
        .find((x) => x.code === code);
    return l ? l.name : code;
}

function idiomasDelProyecto() {
    const c = state.idiomas && state.idiomas.proyecto;
    if (!c) { return ['es']; }
    return [c.principal].concat((c.adicionales || []).filter((l) => l !== c.principal));
}

/**
 * Version de un plano en el idioma que se esta viendo.
 *
 * El idioma principal vive en los campos de siempre del plano; los demas en
 * `shot.i18n[codigo]`. Asi un proyecto de un solo idioma no cambia en nada.
 */
function versionPlano(shot) {
    const lang = idiomaViendo();
    if (lang === idiomaPrincipal()) {
        return {
            narration: shot.narration || [],
            titles: shot.titles || [],
            voiceFile: shot.voiceFile || null,
            voiceDuration: shot.voiceDuration || 0,
        };
    }
    const v = (shot.i18n || {})[lang];
    return v || { narration: [], titles: [], voiceFile: null, voiceDuration: 0 };
}

function pintarBarraIdiomas() {
    const panel = document.getElementById('panelIdiomas');
    const barra = document.getElementById('barraIdiomas');
    if (!panel || !barra) { return; }
    const cfg = state.idiomas && state.idiomas.proyecto;
    if (!cfg) { panel.style.display = 'none'; return; }

    panel.style.display = '';
    const viendo = idiomaViendo();
    barra.innerHTML = idiomasDelProyecto().map((code) => {
        const activo = code === viendo;
        const esPrincipal = code === idiomaPrincipal();
        return `<button class="small ${activo ? 'primary' : ''}" data-ver-idioma="${esc(code)}"
                  title="${esPrincipal ? 'Idioma principal: es el que escribe la IA' : 'Traducido desde el principal'}">
                  ${esc(nombreIdioma(code))}${esPrincipal ? ' ★' : ''}</button>`;
    }).join('');

    const nota = document.getElementById('idiomasNota');
    if (nota) {
        const ep = state.episode && state.episode.episode;
        const sinTraducir = viendo !== idiomaPrincipal() && ep
            ? (ep.shots || []).filter((s) => !((s.i18n || {})[viendo] || {}).narration ||
                !(((s.i18n || {})[viendo] || {}).narration || []).length).length
            : 0;
        nota.innerHTML = viendo === idiomaPrincipal()
            ? 'Estas viendo el idioma <b>principal</b>: lo que escribas aqui es el original del que salen las traducciones.'
            : (sinTraducir
                ? `<b style="color:var(--warn,#e0a33e)">${sinTraducir} planos sin traducir a ${esc(nombreIdioma(viendo))}.</b> Pulsa "Traducir este episodio".`
                : `Viendo <b>${esc(nombreIdioma(viendo))}</b>. Lo que edites aqui NO cambia el original.`);
    }

    barra.querySelectorAll('[data-ver-idioma]').forEach((b) => {
        b.onclick = async () => {
            try {
                state.idiomas.proyecto = await post('/idiomas/ver', { lang: b.dataset.verIdioma });
                await openEpisode(state.epN);
            } catch (err) { fail(err); }
        };
    });
}

/** Panel para elegir el idioma principal y los adicionales del proyecto. */
function abrirGestionIdiomas() {
    const caja = document.getElementById('cajaIdiomas');
    const cfg = (state.idiomas && state.idiomas.proyecto) || {};
    const todos = (state.idiomas && state.idiomas.disponibles) || [];
    if (caja.style.display !== 'none') { caja.style.display = 'none'; return; }
    caja.style.display = '';
    caja.innerHTML = `
      <div class="grid-3">
        <label class="field"><span>Idioma principal</span>
          <select id="gIdPrincipal">${todos.map((l) =>
        `<option value="${esc(l.code)}" ${l.code === cfg.principal ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
          <span class="hint">Cambiarlo NO retraduce lo ya escrito: solo dice en que idioma escribira la IA a partir de ahora.</span>
        </label>
      </div>
      <div class="tag" style="margin-top:8px">Idiomas adicionales</div>
      <div class="row" style="flex-wrap:wrap;gap:6px">
        ${todos.map((l) => `<label class="chip" style="cursor:pointer">
          <input type="checkbox" data-id-extra="${esc(l.code)}" style="width:auto"
            ${(cfg.adicionales || []).includes(l.code) ? 'checked' : ''}> ${esc(l.name)}</label>`).join('')}
      </div>
      <div class="tag" style="margin-top:8px">Ademas del texto, generar en cada idioma:</div>
      <div class="row" style="flex-wrap:wrap;gap:14px">
        <div><div class="hint">Locucion (cuesta)</div>
          ${todos.map((l) => `<label class="chip" style="cursor:pointer;display:inline-block">
            <input type="checkbox" data-id-voz="${esc(l.code)}" style="width:auto"
              ${(cfg.conVoz || []).includes(l.code) ? 'checked' : ''}> ${esc(l.code)}</label>`).join('')}</div>
        <div><div class="hint">Subtitulos (gratis)</div>
          ${todos.map((l) => `<label class="chip" style="cursor:pointer;display:inline-block">
            <input type="checkbox" data-id-sub="${esc(l.code)}" style="width:auto"
              ${(cfg.conSubtitulos || []).includes(l.code) ? 'checked' : ''}> ${esc(l.code)}</label>`).join('')}</div>
      </div>
      <div class="row" style="margin-top:10px">
        <button class="primary" id="gIdGuardar">Guardar idiomas</button>
        <span class="hint">Al anadir un idioma nuevo se traduce el texto en cuanto pulses "Traducir a todos los idiomas".</span>
      </div>`;

    document.getElementById('gIdGuardar').onclick = async () => {
        const recoger = (attr) => Array.from(caja.querySelectorAll(`[data-${attr}]:checked`))
            .map((x) => x.dataset[attr.replace(/-(\w)/g, (m, c) => c.toUpperCase())]);
        try {
            state.idiomas.proyecto = await post('/idiomas', {
                principal: document.getElementById('gIdPrincipal').value,
                adicionales: recoger('id-extra'),
                conVoz: recoger('id-voz'),
                conSubtitulos: recoger('id-sub'),
            });
            toast('Idiomas guardados', 'ok');
            caja.style.display = 'none';
            await openEpisode(state.epN);
        } catch (err) { fail(err); }
    };
}

function renderEpisode() {
    const { episode, timeline, totalHuman, musicPromptSuggestion } = state.episode;

    document.getElementById('epTitle').textContent = `Episodio ${episode.n} — ${episode.title}`;
    document.getElementById('epSubtitle').textContent = episode.subtitle || '';
    document.getElementById('epDuration').textContent = 'Duracion estimada: ' + totalHuman;

    const voiced = episode.shots.filter((s) => s.voiceFile).length;
    const imaged = episode.shots.filter((s) => s.selectedImage).length;
    document.getElementById('epStats').textContent =
        `${episode.shots.length} planos · ${imaged} con imagen · ${voiced} locutados · ${episode.wordCount} palabras`;

    /* En que formato va a salir. Tiene que estar A LA VISTA: cuando no se veia,
       tres episodios de un documental salieron en 1080x1080 y no se noto hasta
       abrir el MP4. */
    pintarSalidaProyecto();
    pintarBarraIdiomas();

    /* Linea de tiempo */
    document.getElementById('timeline').innerHTML = timeline.map((t) => {
        const cls = t.hasVideo ? 'has-vid' : (t.hasImage ? 'has-img' : '');
        return `<div class="${cls} ${t.hasVoice ? '' : 'no-voice'}" style="flex-grow:${t.duration.toFixed(2)}"
                 title="${esc(t.key)} · ${esc(t.section)} · ${t.duration.toFixed(1)}s" data-goto="${esc(t.id)}">${esc(t.key)}</div>`;
    }).join('');
    document.querySelectorAll('#timeline [data-goto]').forEach((el) => {
        el.onclick = () => {
            const target = document.getElementById('shot-' + el.dataset.goto);
            if (target) {
                target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                target.classList.add('selected');
                setTimeout(() => target.classList.remove('selected'), 1600);
            }
        };
    });

    /* Musica */
    const music = episode.music || {};
    document.getElementById('musicBox').innerHTML = `
    <div class="tag">Lecho musical</div>
    <textarea id="musicPrompt" rows="2" placeholder="Descripcion de la musica">${esc(music.prompt || musicPromptSuggestion)}</textarea>
    ${music.file ? `<div class="row" style="margin-top:8px"><audio controls src="/assets/${esc(music.file)}" style="height:34px;flex:1"></audio>
        <button class="small danger" id="btnMusicClear">Quitar</button></div>` : ''}`;
    const clearBtn = document.getElementById('btnMusicClear');
    if (clearBtn) {
        clearBtn.onclick = async () => {
            await post(`/episode/${episode.n}/music/clear`);
            openEpisode(episode.n);
        };
    }

    /* Metadatos de YouTube */
    const yt = episode.youtube || {};
    document.getElementById('ytBox').innerHTML = yt.title ? `
    <div class="tag">YouTube</div>
    <label class="field"><span>Titulo</span><input type="text" id="ytTitle" value="${esc(yt.title)}"></label>
    <label class="field"><span>Descripcion</span><textarea id="ytDesc" rows="6">${esc(yt.description)}</textarea></label>
    <div class="row">${(yt.tags || []).map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>` : '';

    /* Planos */
    document.getElementById('shots').innerHTML = episode.shots.map((shot, i) => shotHtml(shot, timeline[i])).join('');
    episode.shots.forEach((shot) => bindShot(shot));
}

/** Etiqueta que indica si la imagen elegida ya pasó por Magnific. */
function enhancementBadge(shot) {
    if (!shot.selectedImage) {
        return '';
    }
    const current = (shot.images || []).find((i) => i.file === shot.selectedImage);
    if (!current || !current.enhancement) {
        return '';
    }
    const NAME = { upscale: 'ampliada', relight: 'reiluminada', style: 'estilo aplicado' };
    return `<span class="chip ok">${NAME[current.enhancement] || current.enhancement}</span>`;
}

/**
 * Panel de un plano de CAPTURA: en vez de un prompt, la peticion concreta de
 * que pantalla hay que fotografiar y como llegar a ella.
 */
function capturaHtml(shot) {
    const c = shot.capture || {};
    const hecha = Boolean(shot.selectedImage);
    return `
    <div class="panel" style="margin:0 0 12px;padding:12px;border-color:${hecha ? 'var(--ok)' : 'var(--gold-dim)'}">
      <div class="row" style="margin-bottom:8px">
        <span class="tag" style="margin:0">Captura que necesitas</span>
        ${hecha ? '<span class="chip ok">hecha</span>' : '<span class="chip warn">pendiente</span>'}
      </div>
      <table class="files" style="margin-bottom:8px">
        <tr><td style="width:96px;color:var(--text-dim)">Pantalla</td><td><b>${esc(c.screen || '(sin detallar)')}</b></td></tr>
        ${c.mustShow ? `<tr><td style="color:var(--text-dim)">Se debe ver</td><td>${esc(c.mustShow)}</td></tr>` : ''}
        ${c.howTo ? `<tr><td style="color:var(--text-dim)">Como llegar</td><td class="mono" style="font-size:12px">${esc(c.howTo)}</td></tr>` : ''}
      </table>
      <div class="row">
        <button class="primary small" data-upload="images" data-shot="${esc(shot.id)}">${hecha ? 'Cambiar captura' : 'Subir captura'}</button>
        ${hecha ? `<button class="small" data-check-shot="${esc(shot.id)}">Comprobar con IA</button>` : ''}
      </div>
      ${shot.captureCheck ? `<p class="hint" style="margin-top:8px;color:${shot.captureCheck.ok ? 'var(--ok)' : 'var(--warn)'}">${esc(shot.captureCheck.comment)}</p>` : ''}
    </div>`;
}

function shotHtml(shot, t) {
    const sel = shot.selectedVideo || shot.selectedImage;
    const isVideo = Boolean(shot.selectedVideo);
    const preview = sel
        ? (isVideo
            ? `<video src="/assets/${esc(sel)}" muted loop playsinline onmouseover="this.play()" onmouseout="this.pause()"></video><div class="badge">CLIP</div>`
            : `<img src="/assets/${esc(sel)}" loading="lazy"><div class="badge">IMAGEN</div>`)
        : 'sin material';

    /* Un plano puede llevar VARIAS imagenes que se funden entre si. Las
       elegidas van numeradas para que se vea en que orden van a aparecer. */
    const elegidas = Array.isArray(shot.selectedImages) && shot.selectedImages.length
        ? shot.selectedImages
        : (shot.selectedImage ? [shot.selectedImage] : []);

    const imgStrip = shot.images.map((img) => {
        const orden = elegidas.indexOf(img.file);
        return `
    <div class="thumb ${orden >= 0 ? 'on' : ''}" data-pick-image="${esc(img.file)}"
         ${orden >= 0 && elegidas.length > 1 ? 'draggable="true"' : ''}
         title="${esc(img.provider + ' · ' + img.model)}${orden >= 0 ? ` · ${orden + 1}ª de ${elegidas.length}` : ''} — clic para elegir, Ctrl+clic para anadirla a la secuencia">
      <img src="/assets/${esc(img.file)}" loading="lazy"><span class="x" data-del-image="${esc(img.file)}">x</span>
      ${orden >= 0 && elegidas.length > 1 ? `<span class="orden">${orden + 1}</span>` : ''}
    </div>`;
    }).join('');

    const vidStrip = shot.videos.map((v) => `
    <div class="thumb ${v.file === shot.selectedVideo ? 'on' : ''}" data-pick-video="${esc(v.file)}" title="${esc(v.provider + ' · ' + v.model)} · ${(v.duration || 0).toFixed(1)}s">
      <video src="/assets/${esc(v.file)}" muted onmouseover="this.play()" onmouseout="this.pause()"></video><span class="x" data-del-video="${esc(v.file)}">x</span>
    </div>`).join('');

    /* Texto del idioma que se esta viendo. El principal vive en los campos de
       siempre; los traducidos en shot.i18n. */
    const v = versionPlano(shot);
    const langActual = idiomaViendo();
    const otroIdioma = langActual !== idiomaPrincipal();

    return `
  <div class="shot" id="shot-${esc(shot.id)}">
    <div class="shot-head">
      <span class="key">${esc(shot.key)}</span>
      <span class="sec">${esc(shot.section)}</span>
      <span class="pill">${t.duration.toFixed(1)}s${shot.voiceDuration ? ' · voz ' + shot.voiceDuration.toFixed(1) + 's' : ' · sin voz'}</span>
      ${shot.kind === 'screenshot'
        ? (shot.selectedImage ? '<span class="chip ok">captura</span>' : '<span class="chip warn">falta captura</span>')
        : shot.kind === 'web-image'
          ? (shot.selectedImage ? '<span class="chip ok">foto de la web</span>' : '<span class="chip warn">falta la foto</span>')
          : (shot.selectedImage ? '<span class="chip ok">img</span>' : '<span class="chip warn">sin img</span>')}
      ${shot.selectedVideo ? '<span class="chip ok">clip</span>' : ''}
      ${shot.voiceFile ? '<span class="chip ok">voz</span>' : ''}
      <label style="font-size:11px;color:var(--text-dim)"><input type="checkbox" data-lock="${esc(shot.id)}" ${shot.locked ? 'checked' : ''} style="width:auto"> fijar</label>
    </div>
    <div class="shot-body">
      <div>
        <div class="preview">${preview}</div>
        ${imgStrip ? `<div class="tag">Variantes de imagen</div><div class="strip">${imgStrip}</div>` : ''}
        ${vidStrip ? `<div class="tag">Clips</div><div class="strip">${vidStrip}</div>` : ''}
        ${shot.voiceFile ? `<div class="tag">Locucion</div><audio controls src="/assets/${esc(shot.voiceFile)}" style="width:100%;height:32px"></audio>` : ''}
        <div class="row" style="margin-top:10px">
          <button class="small" data-upload="images" data-shot="${esc(shot.id)}">Subir imagen</button>
          <button class="small" data-upload="videos" data-shot="${esc(shot.id)}">Subir clip</button>
        </div>
      </div>

      <div>
        ${shot.kind === 'screenshot' ? capturaHtml(shot) : ''}
        ${shot.kind === 'web-image' ? `
        <div class="tag">Foto sacada de la pagina de origen</div>
        <div style="font-size:12px;color:var(--text-dim);line-height:1.5;margin-bottom:8px">
          Esta foto no la ha inventado la IA: estaba en la web. La IA la ha mirado
          y ha escrito la narracion sobre lo que se ve en ella.
          ${shot.webImageOrigen ? `<br><a href="${esc(shot.webImageOrigen)}" target="_blank" rel="noopener noreferrer" style="word-break:break-all">ver el original</a>` : ''}
          <br>Si no te convence, sube otra o genera una con IA aqui debajo.
        </div>` : ''}
        <div class="tag" ${shot.kind === 'screenshot' ? 'style="display:none"' : ''}>${shot.kind === 'web-image' ? 'Lo que la IA ve en la foto' : 'Prompt de imagen'}</div>
        <textarea rows="3" data-field="imagePrompt" data-shot="${esc(shot.id)}" ${shot.kind === 'screenshot' ? 'hidden' : ''}>${esc(shot.imagePrompt)}</textarea>
        <div class="row" style="margin-top:6px" ${shot.kind === 'screenshot' ? 'hidden' : ''}>
          <button class="primary small" data-gen-image="${esc(shot.id)}">Generar imagenes</button>
          <button class="small" data-mejorar="imagen" data-shot="${esc(shot.id)}">Mejorar prompt con IA</button>
          <button class="small" data-mejorar="imagen" data-nuevo="1" data-shot="${esc(shot.id)}">Proponer otro</button>
          <input type="number" min="1" max="4" value="3" data-count="${esc(shot.id)}" style="width:56px" title="Variantes">
        </div>
        <div class="row" style="margin-top:6px" ${shot.kind === 'screenshot' ? 'hidden' : ''}>
          <label style="font-size:11px;color:var(--text-dim);display:flex;align-items:center;gap:4px"
                 title="En vez de inventar la imagen de cero, la IA parte de una que ya existe y la modifica">
            <input type="checkbox" data-usar-base="${esc(shot.id)}" style="width:auto"
              ${shot.selectedImage ? '' : 'disabled'}> USAR como base la imagen actual
          </label>
          <button class="small" data-subir-base="${esc(shot.id)}">Subir imagen de base…</button>
          <input type="text" data-instruccion="${esc(shot.id)}" placeholder="Que hacerle: cambiar el estilo, anadir niebla, quitar el texto…"
                 style="flex:1;min-width:180px;font-size:11px">
        </div>
        <div class="row" style="margin-top:6px" ${shot.kind === 'screenshot' ? 'hidden' : ''}>
          <span class="tag" style="margin:0 4px 0 0">Magnific:</span>
          <button class="small" data-enhance="upscale" data-shot="${esc(shot.id)}" ${shot.selectedImage ? '' : 'disabled'} title="Sube la resolucion y anade detalle real. Muy recomendable antes de montar: el Ken Burns hace zoom sobre la imagen.">Ampliar</button>
          <button class="small" data-enhance="relight" data-shot="${esc(shot.id)}" ${shot.selectedImage ? '' : 'disabled'} title="Cambia la iluminacion del plano sin regenerarlo">Reiluminar</button>
          <button class="small" data-enhance="style" data-shot="${esc(shot.id)}" ${shot.selectedImage ? '' : 'disabled'} title="Impone el estilo de otro plano ya aprobado, para que toda la serie case">Igualar estilo</button>
          ${enhancementBadge(shot)}
        </div>

        <div class="tag" ${shot.kind === 'screenshot' ? 'style="display:none"' : ''}>Prompt de video · camara: <span style="color:var(--text-dim)">${esc(shot.camera || 'libre')}</span></div>
        <textarea rows="2" data-field="videoPrompt" data-shot="${esc(shot.id)}" ${shot.kind === 'screenshot' ? 'hidden' : ''}>${esc(shot.videoPrompt)}</textarea>
        <div class="row" style="margin-top:6px" ${shot.kind === 'screenshot' ? 'hidden' : ''}>
          <button class="small" data-gen-video="${esc(shot.id)}" ${shot.selectedImage ? '' : 'disabled title="Genera antes una imagen"'}>Animar (${shot.suggestedDuration || 6}s)</button>
          <button class="small" data-previo-plano="${esc(shot.id)}" title="Ver SOLO este plano: la imagen a pantalla completa con su locucion. No codifica nada.">👁 Ver este plano</button>
          <select class="small" data-fit-plano="${esc(shot.id)}" title="Como encajar la imagen en el lienzo SOLO en este plano. El global esta en Ajustes.">
            ${[['', 'Encaje: el de Ajustes'], ['cover', 'Encaje: recortar'], ['blur', 'Encaje: entera + fondo'], ['pad', 'Encaje: entera + barras']]
              .map(([v, txt]) => `<option value="${v}"${(shot.fit || '') === v ? ' selected' : ''}>${txt}</option>`).join('')}
          </select>
          <button class="small" data-improve-video="${esc(shot.id)}">Mejorar prompt con IA</button>
          ${shot.selectedVideo ? `<button class="small danger" data-unpick-video="${esc(shot.id)}">Usar solo la imagen</button>` : ''}
        </div>

        <div class="tag">Narracion [VOZ]${v.narration.length ? '' : ' — este plano no habla'}${
    otroIdioma ? ` · <span style="color:var(--gold)">${esc(nombreIdioma(langActual))}</span>` : ''}</div>
        <textarea rows="4" data-i18n-field="narration" data-shot="${esc(shot.id)}"
          placeholder="Lo que se oye mientras se ve este plano">${esc(v.narration.join('\n\n'))}</textarea>
        ${repartoHtml(shot, v)}
        <div class="row" style="margin-top:6px">
          <button class="small" data-gen-voice="${esc(shot.id)}">${v.voiceFile ? 'Regenerar voz' : 'Locutar'}</button>
          <button class="small" data-mejorar="narracion" data-shot="${esc(shot.id)}">Mejorar con IA</button>
          <button class="small" data-mejorar="narracion" data-nuevo="1" data-shot="${esc(shot.id)}"
            title="Ignora lo que hay y propone otra manera de contarlo">Proponer otra</button>
        </div>

        <div class="tag">Rotulos en pantalla</div>
        <textarea rows="2" data-i18n-field="titles" data-shot="${esc(shot.id)}"
          placeholder="Un rotulo por linea">${esc(v.titles.join('\n'))}</textarea>
        <div class="row" style="margin-top:6px">
          <button class="small" data-mejorar="rotulos" data-shot="${esc(shot.id)}">Mejorar con IA</button>
          <button class="small" data-mejorar="rotulos" data-nuevo="1" data-shot="${esc(shot.id)}">Proponer otros</button>
        </div>

        <div class="tag">Escena dramatizada</div>
        <textarea rows="2" data-field="scene" data-shot="${esc(shot.id)}"
          placeholder="Personaje, lugar, momento">${esc(shot.scene || '')}</textarea>
        <div class="row" style="margin-top:6px">
          <button class="small" data-mejorar="escena" data-shot="${esc(shot.id)}">Mejorar con IA</button>
        </div>
      </div>
    </div>
  </div>`;
}

/**
 * Quien dice cada bloque de narracion.
 *
 * Solo aparece cuando el proyecto tiene reparto: en una serie a una sola voz
 * seria ruido. El desplegable esta por bloque porque en un dialogo se alternan
 * dentro del mismo plano.
 */
function repartoHtml(shot, v) {
    const reparto = (state.project && state.project.personajes) || [];
    if (reparto.length < 2) {
        return '';
    }

    /* Quien SALE en el plano. Puede no coincidir con quien habla: el narrador
       cuenta algo y en pantalla se ve a otro. De esta lista salen las fotos de
       referencia que se le mandan a la IA al generar la imagen. */
    const conFoto = reparto.filter((p) => p.id !== 'NARRADOR' && (p.fotos || []).length);
    const enPlano = (shot.personajesEnPlano && shot.personajesEnPlano.length)
        ? shot.personajesEnPlano
        : (shot.speakers || []).filter((x) => x && x !== 'NARRADOR');
    const bloqueSale = conFoto.length ? `
      <div class="tag">Quien sale en el plano</div>
      <div class="row" style="flex-wrap:wrap;gap:6px">
        ${conFoto.map((p) => `<label class="chip" style="cursor:pointer;display:inline-flex;align-items:center;gap:5px">
          <input type="checkbox" data-sale="${esc(shot.id)}" value="${esc(p.id)}" style="width:auto"
            ${enPlano.includes(p.id) ? 'checked' : ''}>
          <img src="/assets/${esc(p.fotos[0])}" style="width:22px;height:22px;border-radius:50%;object-fit:cover">
          ${esc(p.nombre)}</label>`).join('')}
      </div>
      <p class="hint" style="margin:4px 0 8px">Al generar la imagen se manda su foto a la IA
        para que tenga la MISMA cara en todos los episodios.</p>` : '';

    if (!(v.narration || []).length) {
        return bloqueSale;
    }
    const speakers = shot.speakers || [];
    return bloqueSale + `<div class="tag">Quien habla en cada bloque</div>
      <div style="display:flex;flex-direction:column;gap:4px">
        ${v.narration.map((linea, i) => `
          <div class="row" style="gap:6px">
            <select data-hablante="${esc(shot.id)}" data-indice="${i}" style="max-width:150px;font-size:11px">
              ${reparto.map((p) => `<option value="${esc(p.id)}"
                ${(speakers[i] || 'NARRADOR') === p.id ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}
            </select>
            <span class="hint" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"
              title="${esc(linea)}">${esc(String(linea).slice(0, 90))}</span>
          </div>`).join('')}
      </div>`;
}

/**
 * Aplica el resultado de "Mejorar con IA" al campo correspondiente y lo guarda.
 * Se ensena antes para que el usuario pueda rechazarlo: la IA acierta a menudo,
 * pero no siempre, y perder un texto bueno por un boton es muy molesto.
 */
async function pedirMejora(btn) {
    const campo = btn.dataset.mejorar;
    const shotId = btn.dataset.shot || null;
    const usarActual = !btn.dataset.nuevo;
    const instruccion = prompt(
        usarActual
            ? 'Que quieres mejorar? (opcional, deja en blanco para una mejora general)'
            : 'Como quieres que sea la propuesta nueva? (opcional)',
        '');
    if (instruccion === null) { return; }

    const antes = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Pensando…';
    try {
        const r = await post('/ai/mejorar', {
            epN: state.epN, shotId, campo, instruccion,
            usarActual, idioma: idiomaViendo(),
        });
        if (!confirm('Propuesta de la IA:\n\n' + r.texto + '\n\n¿La aplico?')) { return; }

        if (campo === 'titulo') {
            await post(`/episode/${state.epN}/shot/__titulo__`, {}).catch(() => {});
            await guardarCampoI18n(null, 'title', r.texto);
        } else if (campo === 'narracion' || campo === 'rotulos') {
            await guardarCampoI18n(shotId, campo === 'narracion' ? 'narration' : 'titles', r.texto);
        } else {
            const destino = { imagen: 'imagePrompt', video: 'videoPrompt', escena: 'scene' }[campo];
            await post(`/episode/${state.epN}/shot/${shotId}`, { [destino]: r.texto });
        }
        toast('Aplicado', 'ok');
        await openEpisode(state.epN);
    } catch (err) {
        fail(err);
    } finally {
        btn.disabled = false;
        btn.textContent = antes;
    }
}

/** Guarda narracion o rotulos en el idioma que se esta viendo. */
async function guardarCampoI18n(shotId, campo, texto) {
    const lineas = campo === 'narration'
        ? String(texto).split(/\n{2,}/).map((x) => x.trim()).filter(Boolean)
        : String(texto).split(/\n/).map((x) => x.trim()).filter(Boolean);
    return post(`/episode/${state.epN}/i18n`, {
        lang: idiomaViendo(), shotId, campo, valor: lineas,
    });
}

function bindShot(shot) {
    const root = document.getElementById('shot-' + shot.id);
    if (!root) {
        return;
    }
    const ep = state.epN;

    // Guardado de prompts al salir del campo.
    root.querySelectorAll('[data-field]').forEach((el) => {
        el.onchange = async () => {
            try {
                await post(`/episode/${ep}/shot/${shot.id}`, { [el.dataset.field]: el.value });
                toast('Prompt guardado');
            } catch (err) { fail(err); }
        };
    });

    root.querySelector(`[data-lock="${esc(shot.id)}"]`).onchange = async (e) => {
        await post(`/episode/${ep}/shot/${shot.id}`, { locked: e.target.checked });
    };

    // Elegir / borrar variantes.
    root.querySelectorAll('[data-pick-image]').forEach((el) => {
        el.onclick = async (e) => {
            if (e.target.dataset.delImage) {
                await post(`/episode/${ep}/shot/${shot.id}/delete-asset`, { kind: 'image', file: e.target.dataset.delImage });
                openEpisode(ep);
                return;
            }
            const file = el.dataset.pickImage;

            /* Ctrl+clic (Cmd en Mac) SUMA la imagen a la secuencia del plano en
               vez de sustituir la eleccion. Clic normal deja solo esa, que es
               lo que hacia siempre y lo que espera quien no sepa que existe
               esto. */
            if (e.ctrlKey || e.metaKey) {
                const actuales = Array.isArray(shot.selectedImages) && shot.selectedImages.length
                    ? shot.selectedImages.slice()
                    : (shot.selectedImage ? [shot.selectedImage] : []);
                const i = actuales.indexOf(file);
                if (i >= 0) {
                    actuales.splice(i, 1);      // ya estaba: se quita
                } else {
                    actuales.push(file);        // se anade al final de la secuencia
                }
                if (!actuales.length) {
                    return toast('Un plano tiene que quedarse con al menos una imagen', 'err');
                }
                await post(`/episode/${ep}/shot/${shot.id}`, { selectedImages: actuales });
                toast(actuales.length > 1
                    ? `${actuales.length} imagenes en este plano, con fundido entre ellas`
                    : 'Una sola imagen en este plano', 'ok');
            } else {
                await post(`/episode/${ep}/shot/${shot.id}`, { selectedImages: [file], selectedImage: file });
            }
            openEpisode(ep);
        };
    });
    /* Previo de un solo plano. */
    root.querySelectorAll('[data-previo-plano]').forEach((el) => {
        el.onclick = () => abrirPrevio(el.dataset.previoPlano);
    });

    /* Encaje solo para este plano. */
    root.querySelectorAll('[data-fit-plano]').forEach((el) => {
        el.onchange = async () => {
            try {
                await post(`/episode/${ep}/shot/${shot.id}`, { fit: el.value || null });
                toast(el.value ? 'Encaje de este plano: ' + el.value : 'Este plano vuelve al encaje de Ajustes', 'ok');
            } catch (err) { fail(err); }
        };
    });

    /* Reordenar las imagenes del plano arrastrandolas.
       Solo se arrastran las ELEGIDAS, y solo cuando hay mas de una: es lo unico
       que tiene orden. Arrastrar una que no esta en la secuencia no significa
       nada, asi que esas ni llevan draggable. */
    let arrastrando = null;
    root.querySelectorAll('[data-pick-image][draggable="true"]').forEach((el) => {
        el.addEventListener('dragstart', (e) => {
            arrastrando = el.dataset.pickImage;
            el.classList.add('arrastrando');
            e.dataTransfer.effectAllowed = 'move';
            /* Firefox no inicia el arrastre sin datos puestos. */
            try { e.dataTransfer.setData('text/plain', arrastrando); } catch (err) { /* da igual */ }
        });
        el.addEventListener('dragend', () => {
            arrastrando = null;
            root.querySelectorAll('.thumb').forEach((x) => x.classList.remove('arrastrando', 'encima'));
        });
        el.addEventListener('dragover', (e) => {
            if (!arrastrando || el.dataset.pickImage === arrastrando) { return; }
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            el.classList.add('encima');
        });
        el.addEventListener('dragleave', () => el.classList.remove('encima'));
        el.addEventListener('drop', async (e) => {
            e.preventDefault();
            el.classList.remove('encima');
            const soltado = el.dataset.pickImage;
            if (!arrastrando || arrastrando === soltado) { return; }

            const orden = (Array.isArray(shot.selectedImages) && shot.selectedImages.length
                ? shot.selectedImages.slice()
                : (shot.selectedImage ? [shot.selectedImage] : []));
            const desde = orden.indexOf(arrastrando);
            const hasta = orden.indexOf(soltado);
            if (desde < 0 || hasta < 0) { return; }

            orden.splice(hasta, 0, orden.splice(desde, 1)[0]);
            try {
                await post(`/episode/${ep}/shot/${shot.id}`, { selectedImages: orden });
                toast('Orden cambiado', 'ok');
                openEpisode(ep);
            } catch (err) { fail(err); }
        });
    });

    root.querySelectorAll('[data-pick-video]').forEach((el) => {
        el.onclick = async (e) => {
            if (e.target.dataset.delVideo) {
                await post(`/episode/${ep}/shot/${shot.id}/delete-asset`, { kind: 'video', file: e.target.dataset.delVideo });
            } else {
                await post(`/episode/${ep}/shot/${shot.id}`, { selectedVideo: el.dataset.pickVideo });
            }
            openEpisode(ep);
        };
    });

    const unpick = root.querySelector('[data-unpick-video]');
    if (unpick) {
        unpick.onclick = async () => {
            await post(`/episode/${ep}/shot/${shot.id}`, { selectedVideo: null });
            openEpisode(ep);
        };
    }

    // Generaciones.
    const genImage = root.querySelector(`[data-gen-image="${esc(shot.id)}"]`);
    genImage.onclick = async () => {
        const prompt = root.querySelector('[data-field="imagePrompt"]').value;
        const count = Number(root.querySelector(`[data-count="${esc(shot.id)}"]`).value) || 3;
        const chkBase = root.querySelector(`[data-usar-base="${esc(shot.id)}"]`);
        const inst = root.querySelector(`[data-instruccion="${esc(shot.id)}"]`);
        /* `baseSubida` la deja el boton "Subir imagen de base". Si no hay
           ninguna, se usa la imagen elegida del plano cuando esta marcado. */
        const base = shot.__baseSubida || (chkBase && chkBase.checked ? 'seleccionada' : undefined);
        try {
            await post(`/episode/${ep}/shot/${shot.id}/images`, {
                prompt, count, base, instruccion: inst ? inst.value : '',
            });
            toast(base
                ? 'Generando a partir de la imagen adjunta…'
                : 'Generando imagenes de ' + shot.key + '…');
        } catch (err) { fail(err); }
    };

    /* Subir una imagen cualquiera para usarla de partida. Se guarda como
       variante del plano (asi queda en el proyecto y se puede reutilizar) pero
       no se selecciona: solo se apunta como base de la proxima generacion. */
    const subirBase = root.querySelector(`[data-subir-base="${esc(shot.id)}"]`);
    if (subirBase) {
        subirBase.onclick = () => {
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.accept = 'image/*';
            inp.onchange = async () => {
                const f = inp.files && inp.files[0];
                if (!f) { return; }
                try {
                    const dataUrl = await new Promise((res, rej) => {
                        const r = new FileReader();
                        r.onload = () => res(r.result);
                        r.onerror = rej;
                        r.readAsDataURL(f);
                    });
                    const r = await post(`/episode/${ep}/shot/${shot.id}/upload`, {
                        kind: 'images', name: f.name, dataUrl, seleccionar: false,
                    });
                    shot.__baseSubida = r.file;
                    subirBase.textContent = 'Base: ' + f.name.slice(0, 18);
                    subirBase.classList.add('primary');
                    toast('Imagen de base lista. Pulsa "Generar imagenes".', 'ok');
                } catch (err) { fail(err); }
            };
            inp.click();
        };
    }

    const genVideo = root.querySelector(`[data-gen-video="${esc(shot.id)}"]`);
    if (genVideo) {
        genVideo.onclick = async () => {
            const prompt = root.querySelector('[data-field="videoPrompt"]').value;
            try {
                await post(`/episode/${ep}/shot/${shot.id}/video`, { prompt, duration: shot.suggestedDuration });
                toast('Animando ' + shot.key + ' (tarda varios minutos)…');
            } catch (err) { fail(err); }
        };
    }

    const genVoice = root.querySelector(`[data-gen-voice="${esc(shot.id)}"]`);
    if (genVoice) {
        genVoice.onclick = async () => {
            try {
                await post(`/episode/${ep}/shot/${shot.id}/voice`, {});
                toast('Locutando ' + shot.key + '…');
            } catch (err) { fail(err); }
        };
    }

    /* "Mejorar con IA" de cualquier campo: narracion, rotulos, prompts, escena.
       Todos pasan por el mismo sitio para que se comporten igual. */
    root.querySelectorAll('[data-mejorar]').forEach((btn) => {
        btn.onclick = () => pedirMejora(btn);
    });

    /* Quien SALE en el plano: de aqui salen las fotos de referencia. */
    const casillasSale = root.querySelectorAll(`[data-sale="${esc(shot.id)}"]`);
    casillasSale.forEach((c) => {
        c.onchange = async () => {
            const ids = Array.from(casillasSale).filter((x) => x.checked).map((x) => x.value);
            try {
                await post(`/episode/${ep}/shot/${shot.id}/personajes`, { personajes: ids });
                toast(ids.length ? 'Se usaran sus fotos al generar la imagen' : 'Sin personajes en el plano');
            } catch (err) { fail(err); }
        };
    });

    /* Cambiar quien dice un bloque. Invalida la locucion: era de otra voz. */
    root.querySelectorAll('[data-hablante]').forEach((sel) => {
        sel.onchange = async () => {
            try {
                await post(`/episode/${ep}/shot/${shot.id}/hablante`, {
                    indice: Number(sel.dataset.indice), speaker: sel.value,
                });
                toast('Hablante cambiado. Vuelve a locutar el plano.');
            } catch (err) { fail(err); }
        };
    });

    /* Narracion y rotulos se guardan en el IDIOMA que se esta viendo. */
    root.querySelectorAll('[data-i18n-field]').forEach((el) => {
        el.onchange = async () => {
            try {
                await guardarCampoI18n(shot.id, el.dataset.i18nField, el.value);
                toast('Guardado en ' + nombreIdioma(idiomaViendo()));
            } catch (err) { fail(err); }
        };
    });

    // Comprobar con IA que la captura subida es la que se pedia.
    const comprobar = root.querySelector(`[data-check-shot="${esc(shot.id)}"]`);
    if (comprobar) {
        comprobar.onclick = async () => {
            comprobar.disabled = true;
            comprobar.textContent = 'Mirando…';
            try {
                await post(`/episode/${ep}/shot/${shot.id}/check-capture`, {});
                toast('Revisando la captura de ' + shot.key + '…');
            } catch (err) { fail(err); }
            comprobar.disabled = false;
            comprobar.textContent = 'Comprobar con IA';
        };
    }

    // Retoques de Magnific sobre la imagen ya elegida.
    root.querySelectorAll('[data-enhance]').forEach((btn) => {
        btn.onclick = async () => {
            const what = btn.dataset.enhance;
            const body = { what };
            if (what === 'relight') {
                const light = prompt('Como quieres iluminar el plano?', 'dramatic cinematic lighting, warm golden hour, deep shadows');
                if (light === null) { return; }
                body.prompt = light;
            }
            try {
                await post(`/episode/${ep}/shot/${shot.id}/enhance`, body);
                toast('Magnific trabajando en ' + shot.key + '…');
            } catch (err) { fail(err); }
        };
    });

    // Subida de material propio.
    root.querySelectorAll('[data-upload]').forEach((btn) => {
        btn.onclick = () => pickAndUpload(ep, btn.dataset.upload, shot.id);
    });
}

async function pickAndUpload(ep, kind, shotId) {
    if (NATIVE) {
        try {
            const picked = await window.appNativa.pickMedia(kind);
            if (!picked) { return; }
            await post('/import-local', { ep, kind, shotId, path: picked.path });
            toast('Anadido', 'ok');
            openEpisode(ep);
        } catch (err) { fail(err); }
        return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = kind === 'images' ? 'image/*' : (kind === 'videos' ? 'video/*' : 'audio/*');
    input.onchange = async () => {
        const file = input.files[0];
        if (!file) { return; }
        toast('Subiendo ' + file.name + '…');
        try {
            const qs = new URLSearchParams({ ep, kind, name: file.name });
            if (shotId) { qs.set('shotId', shotId); }
            const res = await fetch('/api/upload?' + qs.toString(), {
                method: 'PUT',
                headers: { 'content-type': 'application/octet-stream' },
                body: file,
            });
            const json = await res.json();
            if (!json.ok) { throw new Error(json.error); }
            toast('Subido', 'ok');
            openEpisode(ep);
        } catch (err) { fail(err); }
    };
    input.click();
}

/* -------------------------------------------------------- acciones globales -- */

/* ======================================================= BUSCAR CONTENIDO == */

document.getElementById('btnFindContent').onclick = () => {
    const panel = document.getElementById('findPanel');
    const abierto = panel.style.display !== 'none';
    panel.style.display = abierto ? 'none' : '';
    if (!abierto) {
        document.getElementById('currentSource').textContent =
            (state.settings && state.settings.sourceDir) || 'ninguna';
    }
};

document.getElementById('btnCloseFind').onclick = () => {
    document.getElementById('findPanel').style.display = 'none';
};

async function runScan(dir, boton) {
    const caja = document.getElementById('scanResults');
    const textoOriginal = boton.textContent;
    boton.disabled = true;
    boton.textContent = 'Buscando…';
    caja.innerHTML = '<div class="empty">Buscando guiones…</div>';
    try {
        const data = await post('/scan-content', dir ? { dir } : {});
        renderScanResults(data);
    } catch (err) {
        fail(err);
        caja.innerHTML = '<div class="empty">' + esc(err.message) + '</div>';
    }
    boton.disabled = false;
    boton.textContent = textoOriginal;
}

function renderScanResults(data) {
    const caja = document.getElementById('scanResults');
    if (!data.results.length) {
        caja.innerHTML = `<div class="empty">No he encontrado ningun guion.<br><br>
      He mirado en:<br><span class="mono">${data.roots.map(esc).join('<br>')}</span><br><br>
      Usa <b>Buscar en una carpeta concreta</b> si tus guiones estan en otro sitio (otro disco, una unidad de red…).</div>`;
        return;
    }
    caja.innerHTML = `
    <div class="tag">${data.results.length} encontrado(s)${data.truncated ? ' — busqueda cortada, hay mas' : ''}</div>
    <table class="files">
      <tr><th>Serie</th><th>Contenido</th><th>Carpeta</th><th></th></tr>
      ${data.results.map((r, i) => `<tr>
        <td>${esc(r.title.slice(0, 50))}</td>
        <td class="mono">${r.episodes} eps · ${r.shots} planos · ${r.voice} voz
          ${r.hasImagePrompts ? '<span class="chip ok">img</span>' : ''}
          ${r.hasVideoPrompts ? '<span class="chip ok">video</span>' : ''}
          ${r.hasPodcast ? '<span class="chip ok">podcast</span>' : ''}</td>
        <td class="mono" style="font-size:11px;color:var(--text-dim)" title="${esc(r.dir)}">${esc(r.dir.length > 46 ? '…' + r.dir.slice(-45) : r.dir)}</td>
        <td><button class="primary small" data-use="${i}">Usar</button></td>
      </tr>`).join('')}
    </table>`;

    caja.querySelectorAll('[data-use]').forEach((b) => {
        b.onclick = async () => {
            const elegido = data.results[Number(b.dataset.use)];
            b.disabled = true;
            b.textContent = 'Importando…';
            try {
                await post('/use-content', { dir: elegido.dir });
                await loadSettings();
                await loadProject();
                document.getElementById('findPanel').style.display = 'none';
                toast('Contenido importado: ' + elegido.episodes + ' episodios', 'ok');
            } catch (err) {
                fail(err);
                b.disabled = false;
                b.textContent = 'Usar';
            }
        };
    });
}

document.getElementById('btnScanAuto').onclick = (e) => runScan(null, e.target);

document.getElementById('btnScanFolder').onclick = async (e) => {
    let dir = null;
    if (NATIVE) {
        dir = await window.appNativa.pickFolder();
    } else {
        dir = prompt('Escribe la ruta de la carpeta donde buscar:',
            (state.settings && state.settings.sourceDir) || 'C:\\');
    }
    if (!dir) { return; }
    runScan(dir, e.target);
};

/* ================ CERRAR PROYECTO · IMPORTAR KIT · SERIE ENTERA ========= */

document.getElementById('btnCerrarProyecto').onclick = async () => {
    if (!confirm('Se cierra el proyecto abierto.\n\nNO se borra nada: sigue en la lista de Crear.\n¿Sigo?')) {
        return;
    }
    try {
        await post('/projects/cerrar', {});
        state.project = null;
        state.episode = null;
        state.epN = null;
        document.getElementById('projName').textContent = '— sin proyecto';
        document.getElementById('epGrid').innerHTML =
            '<div class="empty">Proyecto cerrado.<br><br>Abre otro desde <b>Crear</b>, '
            + 'o importa un kit ya escrito con <b>Importar kit de otra IA</b>.</div>';
        document.getElementById('shots').innerHTML = '';
        toast('Proyecto cerrado', 'ok');
    } catch (err) { fail(err); }
};

/* --- Importar un kit escrito fuera, sin pasar por la IA --- */
let kitCarpeta = '';

document.getElementById('btnImportarKit').onclick = () => {
    const p = document.getElementById('kitPanel');
    p.style.display = p.style.display === 'none' ? '' : 'none';
    if (p.style.display === '') { ajustarModoKit(); }
};

/**
 * Sin proyecto abierto no hay nada a lo que anadir: la unica opcion posible es
 * empezar uno nuevo. Dejar elegible "anadir" ahi solo sirve para confundir.
 */
function ajustarModoKit() {
    const sel = document.getElementById('kitModo');
    const hayProyecto = Boolean(state.project && (state.project.episodes || []).length);
    sel.options[0].disabled = !hayProyecto;
    sel.value = hayProyecto ? 'anadir' : 'nuevo';
    document.getElementById('kitModoAyuda').style.opacity = hayProyecto ? '1' : '.55';
}
document.getElementById('btnKitCerrar').onclick = () => {
    document.getElementById('kitPanel').style.display = 'none';
};

document.getElementById('btnKitCarpeta').onclick = async () => {
    let dir = '';
    if (NATIVE) {
        dir = await window.appNativa.pickFolder();
    } else {
        dir = prompt('Escribe la ruta de la carpeta del kit:', 'C:\\Users\\');
    }
    if (!dir) { return; }
    kitCarpeta = dir;
    document.getElementById('kitRuta').textContent = dir;
    document.getElementById('btnKitImportar').disabled = false;
    document.getElementById('btnKitVer').click();
};

for (const id of ['kitModo', 'kitEpisodio']) {
    document.getElementById(id).onchange = () => {
        if (kitCarpeta) { document.getElementById('btnKitVer').click(); }
    };
}

document.getElementById('btnKitVer').onclick = async () => {
    if (!kitCarpeta) { return toast('Elige primero la carpeta', 'err'); }
    const caja = document.getElementById('kitInfo');
    caja.innerHTML = '<p class="hint">Leyendo…</p>';
    try {
        const r = await post('/projects/inspeccionar-kit', { carpeta: kitCarpeta });
        if (!r.ok) {
            caja.innerHTML = '<p class="hint" style="color:var(--warn,#e0a33e)">' + esc(r.error) + '</p>';
            document.getElementById('btnKitImportar').disabled = true;
            return;
        }
        const tot = r.episodios.reduce((a, e) => a + e.planos, 0);
        /* Se dice a que numero va a ir ANTES de importar. La cabecera del guion
           casi nunca lo trae bien (todos los kits de IA dicen "EPISODIO 1"), asi
           que el numero de verdad sale del nombre de la carpeta. */
        const modo = document.getElementById('kitModo').value;
        const manual = Number(document.getElementById('kitEpisodio').value) || null;
        let destino = '';
        if (modo === 'anadir' && r.proyectoAbierto) {
            const ocupados = r.proyectoAbierto.episodios;
            let n = manual || r.numeroDeducido;
            if (!n || ocupados.includes(n)) { n = Math.max(0, ...ocupados) + 1; }
            destino = `<div class="tag" style="background:rgba(200,160,60,.14)">Se añadirá a
              <b>${esc(r.proyectoAbierto.nombre)}</b> como <b>EPISODIO ${n}</b>
              ${manual ? '(el que has escrito)' : (r.numeroDeducido ? '(deducido del nombre de la carpeta)' : '(detrás del último)')}
              — el proyecto ya tiene ${ocupados.length}: ${ocupados.map((x) => 'EP' + x).join(', ')}</div>`;
        } else {
            destino = '<div class="tag">Se creará un proyecto nuevo</div>';
        }
        caja.innerHTML = destino + `
          <div class="tag">${esc(r.nombre)} — ${r.episodios.length} episodios, ${tot} planos</div>
          <table style="width:100%;font-size:12px">
            <tr style="color:var(--text-dim)"><th align="left">Ep</th><th align="left">Título</th>
              <th align="left">Planos</th><th align="left">Palabras</th><th align="left">Podcast</th></tr>
            ${r.episodios.map((e) => `<tr><td class="mono">${e.n}</td><td>${esc(e.titulo)}</td>
              <td class="mono">${e.planos}</td><td class="mono">${e.palabras}</td>
              <td class="mono">${e.podcast || '—'}</td></tr>`).join('')}
          </table>`;
        document.getElementById('btnKitImportar').disabled = false;
    } catch (err) { fail(err); caja.innerHTML = ''; }
};

document.getElementById('btnKitImportar').onclick = async (e) => {
    if (!kitCarpeta) { return; }
    e.target.disabled = true;
    e.target.textContent = 'Importando…';
    try {
        const r = await post('/projects/importar-kit', {
            carpeta: kitCarpeta,
            nombre: document.getElementById('kitNombre').value.trim(),
            modo: document.getElementById('kitModo').value,
            episodio: Number(document.getElementById('kitEpisodio').value) || null,
        });
        const nuevos = (r.anadidos || []).map((x) => `EP${x.n}`).join(', ');
        toast(r.modo === 'anadir'
            ? `Añadido ${nuevos || 'el kit'} — el proyecto tiene ya ${r.episodios} episodios`
            : `Importado: ${r.episodios} episodios, ${r.planos} planos`, 'ok');
        document.getElementById('kitEpisodio').value = '';
        document.getElementById('kitPanel').style.display = 'none';
        await loadProject();
        await loadProjectList();
    } catch (err) { fail(err); }
    e.target.disabled = false;
    e.target.textContent = 'Importar';
};

/* --- Producir la serie entera --- */
document.getElementById('btnProducirSerie').onclick = async () => {
    const p = document.getElementById('seriePanel');
    if (p.style.display !== 'none') { p.style.display = 'none'; return; }
    p.style.display = '';
    try {
        const pres = await get('/presupuesto?video=0');
        document.getElementById('seriePresupuesto').innerHTML =
            `Pendiente en toda la serie: <b>${pres.total.min.toFixed(2)} € – ${pres.total.max.toFixed(2)} €</b> `
            + `estimados (${pres.pendiente.sinImagen} planos sin imagen, ${pres.pendiente.sinVoz} sin voz).`;
    } catch (err) { /* sin proyecto: no pasa nada */ }
};
document.getElementById('btnSerieCerrar').onclick = () => {
    document.getElementById('seriePanel').style.display = 'none';
};
document.getElementById('btnSerieGo').onclick = async (e) => {
    const partes = Array.from(document.querySelectorAll('[data-serie]:checked')).map((x) => x.dataset.serie);
    if (!partes.length) { return toast('Marca al menos una parte', 'err'); }
    if (!confirm('Se va a producir TODA la serie: ' + partes.join(', ')
        + '.\n\nEsto gasta API por cada episodio. ¿Sigo?')) { return; }
    e.target.disabled = true;
    try {
        await post('/serie/producir', { partes });
        toast('Produciendo la serie… mira Trabajos', 'ok');
        showView('jobs');
    } catch (err) { fail(err); }
    e.target.disabled = false;
};

/** Gasto de hoy en la barra de episodios. */
async function pintarGasto() {
    const el = document.getElementById('gastoHoy');
    if (!el) { return; }
    try {
        const g = await get('/gasto');
        el.textContent = g.activo
            ? `Hoy: ${g.hoy.toFixed(2)} € de ${g.tope.toFixed(2)} €`
            : `Hoy: ~${g.hoy.toFixed(2)} €`;
        el.style.color = g.activo && g.hoy > g.tope * 0.8 ? 'var(--warn,#e0a33e)' : 'var(--text-dim)';
        el.title = g.nota;
    } catch (err) { el.textContent = ''; }
    pintarCacheVoz();
}

/**
 * Lo que se lleva ahorrado en locucion. Se ensena porque si no, no hay forma de
 * saber que la cache existe ni de vaciarla cuando se ha cambiado una voz y hay
 * que rehacer los audios de verdad.
 */
async function pintarCacheVoz() {
    const el = document.getElementById('cacheVoz');
    if (!el) { return; }
    try {
        const c = await get('/voz/cache');
        if (!c.ficheros) { el.textContent = ''; el.onclick = null; return; }
        el.textContent = `${c.ficheros} locuciones guardadas (${c.mb} MB)`;
        el.title = 'La misma frase con la misma voz no se locuta dos veces: al montar el podcast se '
            + 'reusa lo del video. Pulsa para vaciar y volver a locutar todo.';
        el.style.cursor = 'pointer';
        el.onclick = async () => {
            if (!confirm('Vaciar las locuciones guardadas?\n\n'
                + 'La proxima vez se volveran a pedir a la API, y eso cuesta dinero. '
                + 'Solo hace falta si has cambiado una voz y quieres rehacer los audios.')) { return; }
            try {
                const r = await post('/voz/cache/vaciar');
                toast(`Vaciadas ${r.borradas} locuciones`, 'ok');
                pintarCacheVoz();
            } catch (err) { fail(err); }
        };
    } catch (err) { el.textContent = ''; }
}

document.getElementById('btnBack').onclick = () => showView('episodes');

document.getElementById('btnImport').onclick = async (e) => {
    e.target.disabled = true;
    try {
        await post('/project/import', {});
        await loadProject();
        toast('Guion importado', 'ok');
    } catch (err) { fail(err); }
    e.target.disabled = false;
};

document.querySelectorAll('[data-batch]').forEach((btn) => {
    btn.onclick = async () => {
        const what = btn.dataset.batch;
        const episodio = state.episode && state.episode.episode;
        if (episodio && ['images', 'upscale', 'video'].includes(what)
            && episodio.shots.every((x) => x.kind === 'screenshot')) {
            return toast('Este episodio se monta con CAPTURAS de pantalla: no hay imagenes que generar. Sube cada captura en su plano.', 'err');
        }
        const onlyMissing = document.getElementById('chkOnlyMissing').checked;
        try {
            // La voz se graba en el idioma que se esta viendo.
            const res = await post(`/episode/${state.epN}/batch`, {
                what, onlyMissing, lang: idiomaViendo(),
            });
            toast(res.message || 'Trabajo encolado. Mira la pestana Trabajos.');
        } catch (err) { fail(err); }
    };
});

document.getElementById('btnMusic').onclick = async () => {
    const el = document.getElementById('musicPrompt');
    try {
        await post(`/episode/${state.epN}/music`, { prompt: el ? el.value : '' });
        toast('Componiendo musica…');
    } catch (err) { fail(err); }
};

const NOMBRES_ORIENTACION = {
    horizontal: 'horizontal 16:9',
    vertical: 'vertical 9:16',
    cuadrado: 'cuadrado 1:1',
    both: 'horizontal + vertical',
    todos: 'los tres formatos',
};

/**
 * Escribe en la opcion "(el de esta serie)" el formato que de verdad tiene el
 * proyecto, para que se lea sin abrir Ajustes ni el MP4.
 */
function pintarSalidaProyecto() {
    const sel = document.getElementById('selOrientacion');
    if (!sel || !sel.options.length) { return; }
    const salida = (state.project && state.project.salida) || null;
    const o = salida && salida.orientation;
    sel.options[0].textContent = o
        ? '(el de esta serie: ' + (NOMBRES_ORIENTACION[o] || o) + ')'
        : '(el de Ajustes > Montaje)';
}

/* ============================ PANELES DEL EPISODIO COMPLETO ============= */

/** Abre (o cierra) el panel de acciones bajo la fila de botones. */
function panelEpisodio(html, alAbrir) {
    const caja = document.getElementById('cajaEpisodio');
    if (!caja) { return; }
    if (caja.dataset.abierto === html.slice(0, 40)) {
        caja.style.display = 'none';
        caja.dataset.abierto = '';
        return;
    }
    caja.style.display = '';
    caja.dataset.abierto = html.slice(0, 40);
    caja.innerHTML = html;
    if (alAbrir) { alAbrir(caja); }
}

document.getElementById('btnAmpliar').onclick = () => panelEpisodio(`
  <div class="tag">Ampliar el episodio</div>
  <p class="hint">La IA lee el episodio entero, la escaleta original, lo que cuentan los demas
    episodios y el material que le adjuntes; averigua <b>que falta</b>; se documenta sobre eso; y
    escribe los planos nuevos <b>insertandolos donde toca</b>, no al final. Ampliar un capitulo casi
    nunca es alargarlo por el final: es dar profundidad donde se paso de puntillas.</p>

  <div class="row" style="margin-top:10px">
    <button class="primary" id="ampAuto" style="font-size:14px;padding:10px 20px">
      Ampliar automaticamente</button>
    <button id="ampVer">Solo ver que falta</button>
    <span class="hint" style="flex:1">"Solo ver que falta" no escribe nada: te dice por donde iria.</span>
  </div>

  <div class="row" style="margin-top:12px;border-top:1px solid var(--line);padding-top:12px">
    <label class="field" style="max-width:150px"><span>Maximo de planos</span>
      <input type="number" id="ampMax" min="1" max="30" value="8"></label>
    <label class="field" style="flex:1"><span>Peticion concreta (opcional)</span>
      <input type="text" id="ampInstr" placeholder="Ej.: profundizar en las consecuencias economicas"></label>
  </div>
  <div class="row" style="margin-top:8px">
    <label style="font-size:12px;color:var(--text-dim)">
      <input type="checkbox" id="ampInvestigar" checked style="width:auto">
      Documentarse sobre lo que falta antes de escribir</label>
    <span class="spacer"></span>
    <button id="ampDoc">Adjuntar documento (PDF, EPUB, DOCX)…</button>
    <span id="ampDocNombre" class="mono" style="color:var(--gold);font-size:11px"></span>
  </div>
  <div id="ampResultado" style="margin-top:12px"></div>`,
(caja) => {
    const docs = [];

    caja.querySelector('#ampDoc').onclick = () => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.pdf,.docx,.epub,.txt,.md,.html,.rtf';
        inp.multiple = true;
        inp.onchange = async () => {
            const files = Array.from(inp.files || []);
            if (!files.length) { return; }
            const et = caja.querySelector('#ampDocNombre');
            et.textContent = 'subiendo…';
            try {
                for (const f of files) {
                    const dataUrl = await new Promise((res, rej) => {
                        const r = new FileReader();
                        r.onload = () => res(r.result);
                        r.onerror = rej;
                        r.readAsDataURL(f);
                    });
                    const r = await post('/docs/upload', { nombre: f.name, dataUrl });
                    docs.push(r.file);
                }
                et.textContent = docs.length + ' documento(s) listos';
            } catch (err) { fail(err); et.textContent = ''; }
        };
        inp.click();
    };

    const opciones = () => ({
        instruccion: caja.querySelector('#ampInstr').value,
        maxPlanos: Number(caja.querySelector('#ampMax').value) || 8,
        investigarWeb: caja.querySelector('#ampInvestigar').checked,
        documentos: docs,
    });

    caja.querySelector('#ampAuto').onclick = async (e) => {
        e.target.disabled = true;
        try {
            await post(`/episode/${state.epN}/ampliar`, opciones());
            toast('Ampliando el episodio… mira Trabajos', 'ok');
            showView('jobs');
        } catch (err) { fail(err); e.target.disabled = false; }
    };

    /* Ver que falta SIN escribir: es barato y evita gastar en una ampliacion
       que igual no hacia falta. */
    caja.querySelector('#ampVer').onclick = async (e) => {
        e.target.disabled = true;
        e.target.textContent = 'Leyendo…';
        const salida = caja.querySelector('#ampResultado');
        salida.innerHTML = '<p class="hint">La IA esta leyendo el episodio…</p>';
        try {
            const job = await post(`/episode/${state.epN}/ampliar/analizar`, opciones());
            const r = await esperarTrabajo(job.id);
            salida.innerHTML = `
              <div class="tag">Resumen actual</div>
              <p class="hint">${esc(r.resumen || '')}</p>
              ${(r.avisos || []).length ? `<div class="tag" style="color:var(--warn,#e0a33e)">Avisos</div>
                <ul class="hint">${r.avisos.map((a) => '<li>' + esc(a) + '</li>').join('')}</ul>` : ''}
              <div class="tag">Lo que falta (${(r.huecos || []).length})</div>
              ${(r.huecos || []).length ? `<ul class="hint">${r.huecos.map((h) =>
        `<li><b>${esc(h.que)}</b> — ${esc(h.porQue || '')}
           <span class="mono" style="color:var(--gold)">(${h.planos || 2} planos, tras ${esc(h.despuesDe || 'final')})</span></li>`).join('')}</ul>`
        : '<p class="hint">Nada: el episodio ya cubre lo que tenia que cubrir.</p>'}`;
        } catch (err) { fail(err); salida.innerHTML = ''; }
        e.target.disabled = false;
        e.target.textContent = 'Solo ver que falta';
    };
});

/**
 * Espera a que termine un trabajo y devuelve su resultado.
 * Sondea en vez de bloquear: los trabajos van por la cola y pueden tardar.
 */
async function esperarTrabajo(id, segundos = 300) {
    for (let i = 0; i < segundos / 2; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const j = (await get('/jobs')).find((x) => x.id === id);
        if (!j) { continue; }
        if (j.status === 'error') { throw new Error(j.error || 'El trabajo ha fallado'); }
        if (j.status === 'done') { return j.result; }
    }
    throw new Error('El trabajo esta tardando demasiado. Mira la pestana Trabajos.');
}

document.getElementById('btnRegenerar').onclick = () => panelEpisodio(`
  <div class="tag">Rehacer el episodio entero</div>
  <p class="hint">Vuelve a generar de una pasada lo que marques. Es la opcion de "no me gusta como ha quedado".</p>
  <div class="row" style="flex-wrap:wrap;gap:14px">
    <label class="chip" style="cursor:pointer"><input type="checkbox" id="regImg" checked style="width:auto"> Imagenes</label>
    <label class="chip" style="cursor:pointer"><input type="checkbox" id="regVoz" checked style="width:auto"> Locucion</label>
    <label class="chip" style="cursor:pointer"><input type="checkbox" id="regMon" checked style="width:auto"> Montaje</label>
    <label class="chip" style="cursor:pointer"><input type="checkbox" id="regLock" checked style="width:auto"> Respetar los planos fijados</label>
  </div>
  <div class="row" style="margin-top:8px">
    <button class="primary danger" id="regGo">Rehacer ahora</button>
    <span class="hint">Gasta API por cada plano. Fija (candado) los planos que ya te valgan.</span>
  </div>`,
(caja) => {
    caja.querySelector('#regGo').onclick = async () => {
        const partes = [];
        if (caja.querySelector('#regImg').checked) { partes.push('images'); }
        if (caja.querySelector('#regVoz').checked) { partes.push('voice'); }
        if (caja.querySelector('#regMon').checked) { partes.push('render'); }
        if (!partes.length) { return toast('Marca al menos una parte', 'err'); }
        if (!confirm('Se van a rehacer: ' + partes.join(', ') + '. Esto gasta API. ¿Sigo?')) { return; }
        try {
            await post(`/episode/${state.epN}/regenerar`, {
                partes, respetarBloqueados: caja.querySelector('#regLock').checked,
            });
            toast('Rehaciendo el episodio…', 'ok');
            showView('jobs');
        } catch (err) { fail(err); }
    };
});

document.getElementById('btnMarcaAgua').onclick = async () => {
    let actual = null;
    try { actual = (await get('/watermark')).proyecto; } catch (e) { /* sin proyecto */ }
    const ep = state.episode && state.episode.episode;
    const dEp = ep && ep.watermark;
    const m = dEp || actual || {};
    panelEpisodio(`
      <div class="tag">Marca de agua / logotipo</div>
      <p class="hint">Se quema en el video al montar. Un PNG con fondo transparente es lo que mejor queda.
        La del EPISODIO manda sobre la del proyecto.</p>
      ${m.file ? `<div class="row"><img src="/assets/${esc(m.file)}" style="max-height:60px;background:#222;padding:6px;border-radius:6px"></div>` : '<p class="hint">Todavia no hay ningun logotipo subido.</p>'}
      <div class="grid-3" style="margin-top:8px">
        <label class="field"><span>Posicion</span><select id="wmPos">
          ${['abajo-derecha', 'abajo-izquierda', 'arriba-derecha', 'arriba-izquierda', 'centro']
        .map((p) => `<option value="${p}" ${m.posicion === p ? 'selected' : ''}>${p.replace('-', ' ')}</option>`).join('')}
        </select></label>
        <label class="field"><span>Tamano (% del ancho)</span>
          <input type="number" id="wmEsc" min="2" max="60" value="${Math.round((m.escala || 0.12) * 100)}"></label>
        <label class="field"><span>Opacidad (%)</span>
          <input type="number" id="wmOp" min="5" max="100" value="${Math.round((m.opacidad || 0.85) * 100)}"></label>
      </div>
      <div class="row" style="margin-top:8px">
        <button id="wmSubir">Subir logotipo…</button>
        <button class="primary" id="wmProy">Guardar para TODO el proyecto</button>
        <button id="wmEp">Guardar solo para este episodio</button>
        <button class="danger" id="wmQuitar">Quitar</button>
      </div>`, (caja) => {
        const opciones = () => ({
            posicion: caja.querySelector('#wmPos').value,
            escala: Number(caja.querySelector('#wmEsc').value) / 100,
            opacidad: Number(caja.querySelector('#wmOp').value) / 100,
        });
        let subida = null;
        caja.querySelector('#wmSubir').onclick = () => {
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.accept = 'image/png,image/jpeg,image/webp';
            inp.onchange = () => {
                const f = inp.files && inp.files[0];
                if (!f) { return; }
                const r = new FileReader();
                r.onload = () => {
                    subida = r.result;
                    caja.querySelector('#wmSubir').textContent = 'Listo: ' + f.name.slice(0, 20);
                    toast('Ahora pulsa donde quieres aplicarlo', 'ok');
                };
                r.readAsDataURL(f);
            };
            inp.click();
        };
        const guardar = async (epN) => {
            try {
                await post('/watermark', Object.assign(opciones(), { dataUrl: subida, epN }));
                toast(epN ? 'Marca de agua del episodio guardada' : 'Marca de agua del proyecto guardada', 'ok');
            } catch (err) { fail(err); }
        };
        caja.querySelector('#wmProy').onclick = () => guardar(null);
        caja.querySelector('#wmEp').onclick = () => guardar(state.epN);
        caja.querySelector('#wmQuitar').onclick = async () => {
            try {
                await post('/watermark', { quitar: true, epN: state.epN });
                await post('/watermark', { quitar: true });
                toast('Marca de agua quitada', 'ok');
            } catch (err) { fail(err); }
        };
    });
};

document.getElementById('btnPodcastDoc').onclick = () => panelEpisodio(`
  <div class="tag">Guion de podcast desde un documento</div>
  <p class="hint">La IA NO lee el documento tal cual: lo reescribe para que suene bien dicho en voz alta
    (frases mas cortas, siglas deletreadas, cifras escritas como se dicen), respetando el contenido.</p>
  <div class="row">
    <button id="pdDoc">Elegir documento (PDF, DOCX, EPUB, TXT)…</button>
    <span id="pdNombre" class="mono" style="color:var(--gold)"></span>
  </div>
  <label class="field" style="margin-top:8px"><span>…o pega el texto aqui</span>
    <textarea id="pdTexto" rows="6" placeholder="Pega el texto que quieres convertir en podcast"></textarea>
  </label>
  <div class="row" style="margin-top:8px"><button class="primary" id="pdGo">Generar guion de podcast</button></div>`,
(caja) => {
    let subido = null;
    caja.querySelector('#pdDoc').onclick = () => {
        const inp = document.createElement('input');
        inp.type = 'file';
        inp.accept = '.pdf,.docx,.epub,.txt,.md,.html,.rtf';
        inp.onchange = async () => {
            const f = inp.files && inp.files[0];
            if (!f) { return; }
            try {
                const dataUrl = await new Promise((res, rej) => {
                    const r = new FileReader();
                    r.onload = () => res(r.result);
                    r.onerror = rej;
                    r.readAsDataURL(f);
                });
                const r = await post('/docs/upload', { nombre: f.name, dataUrl });
                subido = r.file;
                caja.querySelector('#pdNombre').textContent =
                    f.name + (r.palabras ? ` · ${r.palabras} palabras` : '');
            } catch (err) { fail(err); }
        };
        inp.click();
    };
    caja.querySelector('#pdGo').onclick = async () => {
        const texto = caja.querySelector('#pdTexto').value.trim();
        if (!texto && !subido) { return toast('Elige un documento o pega el texto', 'err'); }
        try {
            await post(`/episode/${state.epN}/podcast/desde-texto`, { texto, file: subido });
            toast('Escribiendo el guion de podcast…', 'ok');
            showView('jobs');
        } catch (err) { fail(err); }
    };
});

document.getElementById('btnGestionIdiomas').onclick = abrirGestionIdiomas;

/* ============================== REPARTO DE VOCES ======================== */

/** Filas de personajes en "Crear". Devuelven lo escrito al enviar el formulario. */
let personajesCrear = [];

/* Roles del reparto. El rol cambia COMO escribe la IA a ese personaje y COMO
   suena su voz: un entrevistado que cuenta algo suyo no puede sonar igual que
   un narrador de documental. */
const ROLES_UI = [
    ['presentador', 'Presentador / anfitrion'],
    ['entrevistador', 'Entrevistador'],
    ['entrevistado', 'Entrevistado'],
    ['invitado', 'Invitado / contertulio'],
    ['experto', 'Experto'],
    ['personaje', 'Personaje (ficcion)'],
    ['narrador', 'Narrador'],
];

function pintarPersonajesCrear() {
    const caja = document.getElementById('cPersonajes');
    if (!caja) { return; }
    if (!personajesCrear.length) {
        caja.innerHTML = '<p class="hint">Sin personajes: se escribe todo a una sola voz de narrador.</p>';
        return;
    }
    const voces = state.voices || [];
    const opcionesVoz = (sel) => '<option value="">(voz por asignar)</option>'
        + voces.map((v) => `<option value="${esc(v.id)}" ${sel === v.id ? 'selected' : ''}>`
            + `${esc(v.name)}${v.mine ? ' ★' : ''}${v.spanish ? ' · es' : ''}</option>`).join('');

    caja.innerHTML = personajesCrear.map((p, i) => `
      <div style="border:1px solid var(--line);border-radius:6px;padding:8px;margin-bottom:8px" data-fila-personaje="${i}">
        <div class="row">
          <input type="text" data-p-nombre="${i}" value="${esc(p.nombre || '')}"
            placeholder="Nombre (ej.: Ana)" style="max-width:150px">
          <select data-p-rol="${i}" style="max-width:180px" title="Cambia como escribe la IA y como suena">
            ${ROLES_UI.map(([id, et]) =>
        `<option value="${id}" ${(p.rol || 'invitado') === id ? 'selected' : ''}>${esc(et)}</option>`).join('')}
          </select>
          <select data-p-genero="${i}" style="max-width:120px">
            ${['', 'hombre', 'mujer', 'indeterminado'].map((g) =>
        `<option value="${g}" ${p.genero === g ? 'selected' : ''}>${g || '(genero)'}</option>`).join('')}
          </select>
          <select data-p-voz="${i}" style="max-width:200px">${opcionesVoz(p.voiceId)}</select>
          <button class="small danger" data-p-quitar="${i}">x</button>
        </div>
        <div class="row" style="margin-top:6px">
          <input type="text" data-p-desc="${i}" value="${esc(p.descripcion || '')}"
            placeholder="Quien es y como habla" style="flex:1;min-width:200px">
          <input type="text" data-p-acento="${i}" value="${esc(p.acento || '')}"
            placeholder="Acento (opcional)" style="max-width:140px">
          <input type="text" data-p-muletillas="${i}" value="${esc(p.muletillas || '')}"
            placeholder="Muletillas: a ver, o sea…" style="max-width:180px"
            title="Se usan de vez en cuando, no en cada frase: es lo que da naturalidad sin cansar">
        </div>
        <p class="hint" style="margin-top:6px">Las FOTOS de referencia se anaden despues, en
          <b>Episodios &rarr; Reparto de voces</b>: valen para todos los episodios de la serie.</p>
      </div>`).join('');

    caja.querySelectorAll('[data-p-quitar]').forEach((b) => {
        b.onclick = () => {
            personajesCrear.splice(Number(b.dataset.pQuitar), 1);
            pintarPersonajesCrear();
        };
    });
    const leer = () => {
        caja.querySelectorAll('[data-fila-personaje]').forEach((fila) => {
            const i = Number(fila.dataset.filaPersonaje);
            const v = (attr) => {
                const el = fila.querySelector(`[data-p-${attr}="${i}"]`);
                return el ? el.value : '';
            };
            personajesCrear[i] = {
                nombre: v('nombre'), rol: v('rol'), genero: v('genero'),
                voiceId: v('voz'), provider: v('voz') ? 'elevenlabs' : '',
                descripcion: v('desc'), acento: v('acento'), muletillas: v('muletillas'),
            };
        });
    };
    caja.querySelectorAll('input,select').forEach((el) => { el.onchange = leer; });
}

/** Carga las voces una vez, para poder elegirlas al definir el reparto. */
async function asegurarVoces() {
    if (state.voices && state.voices.length) { return; }
    try { state.voices = (await get('/voices')).voices || []; } catch (e) { state.voices = []; }
}

document.getElementById('btnAddPersonaje').onclick = async () => {
    await asegurarVoces();
    personajesCrear.push({ nombre: '', rol: 'invitado', genero: '', descripcion: '' });
    pintarPersonajesCrear();
};

document.getElementById('btnPlantillaEntrevista').onclick = async () => {
    await asegurarVoces();
    personajesCrear = [
        { nombre: 'Entrevistador', rol: 'entrevistador', genero: '',
            descripcion: 'Conduce la entrevista. Pregunta corto y repregunta sobre lo que acaba de oir.' },
        { nombre: 'Invitado', rol: 'entrevistado', genero: '',
            descripcion: 'Responde con lo que sabe y lo que ha vivido. Se explaya y a veces duda.' },
    ];
    pintarPersonajesCrear();
    toast('Plantilla de entrevista puesta. Ponles nombre y voz.', 'ok');
};

document.getElementById('btnPlantillaTertulia').onclick = async () => {
    await asegurarVoces();
    personajesCrear = [
        { nombre: 'Presentador', rol: 'presentador', genero: '',
            descripcion: 'Abre, encadena temas y cierra. Intervenciones cortas.' },
        { nombre: 'Invitado 1', rol: 'invitado', genero: '',
            descripcion: 'Defiende una postura y discrepa cuando toca.' },
        { nombre: 'Invitado 2', rol: 'invitado', genero: '',
            descripcion: 'Aporta el contrapunto. No esta de acuerdo en todo.' },
    ];
    pintarPersonajesCrear();
    toast('Plantilla de tertulia puesta. Ponles nombre y voz.', 'ok');
};

/** Panel de reparto del episodio: personajes, voces y prueba. */
async function abrirReparto() {
    let datos;
    try { datos = await get('/personajes'); } catch (err) { return fail(err); }
    if (!state.voices || !state.voices.length) {
        try { state.voices = (await get('/voices')).voices || []; } catch (e) { state.voices = []; }
    }

    const opcionesVoz = (sel) => '<option value="">(la voz general de Ajustes)</option>'
        + state.voices.map((v) => `<option value="${esc(v.id)}" ${sel === v.id ? 'selected' : ''}>`
            + `${esc(v.name)}${v.mine ? ' ★' : ''}${v.spanish ? ' · es' : ''}</option>`).join('');

    panelEpisodio(`
      <div class="tag">Reparto de voces</div>
      <p class="hint">Quien habla y con que voz. En el guion cada bloque lleva su hablante
        (<span class="mono">[VOZ:ANA]</span>); al locutar, cada uno suena con la suya y los bloques se
        unen en un solo audio. El <b>Narrador</b> siempre existe.</p>
      <div id="repartoFilas">${datos.personajes.map((p, i) => `
        <div style="border:1px solid var(--line);border-radius:8px;padding:10px;margin-bottom:10px" data-rep="${i}">
        <div class="row">
          <span class="mono" style="min-width:110px;color:var(--gold)">${esc(p.id)}</span>
          <input type="text" data-r-nombre="${i}" value="${esc(p.nombre || '')}" style="max-width:130px"
            ${p.id === 'NARRADOR' ? 'readonly' : ''}>
          <select data-r-rol="${i}" style="max-width:160px">
            ${ROLES_UI.map(([rid, ret]) => `<option value="${rid}" ${(p.rol || 'invitado') === rid ? 'selected' : ''}>${esc(ret)}</option>`).join('')}
          </select>
          <select data-r-voz="${i}" style="max-width:230px">${opcionesVoz(p.voiceId)}</select>
          <input type="text" data-r-desc="${i}" value="${esc(p.descripcion || '')}"
            placeholder="Como habla" style="flex:1;min-width:150px">
          ${p.id === 'NARRADOR' ? '' : `<button class="small danger" data-r-quitar="${i}">x</button>`}
        </div>
        ${p.id === 'NARRADOR' ? '' : `
        <div class="row" style="margin-top:8px;align-items:flex-start">
          <div>
            <div class="tag" style="margin:0 0 4px">Fotos de referencia</div>
            <div class="strip" style="min-height:52px">
              ${(p.fotos || []).map((f) => `
                <div class="thumb" style="width:52px;height:52px" title="Quitar esta foto">
                  <img src="/assets/${esc(f)}" loading="lazy">
                  <span class="x" data-r-foto-quitar="${esc(p.id)}" data-file="${esc(f)}">x</span>
                </div>`).join('') || '<span class="hint">Sin fotos</span>'}
            </div>
          </div>
          <div style="flex:1;min-width:200px">
            <input type="text" data-r-aspecto="${i}" value="${esc(p.aspecto || '')}"
              placeholder="Como es fisicamente: pelo, edad, rasgos, ropa habitual"
              style="width:100%;font-size:11px">
            <div class="row" style="margin-top:6px">
              <button class="small" data-r-subir-foto="${esc(p.id)}">Subir foto…</button>
              <button class="small" data-r-generar-foto="${esc(p.id)}"
                title="Para personajes de ficcion: la IA crea el retrato desde la descripcion">Crear con IA</button>
            </div>
          </div>
        </div>`}
        </div>`).join('')}</div>
      <div class="row" style="margin-top:8px">
        <button class="small" id="repAdd">+ Anadir personaje</button>
        <button class="small" id="repDetectar" title="Lee el guion y propone los personajes que hablan">Detectar del guion</button>
        <button class="small" id="repVoces" title="Asigna una voz distinta a cada uno, emparejando por genero">Repartir voces automaticamente</button>
        <span class="spacer"></span>
        <button class="primary" id="repGuardar">Guardar reparto</button>
      </div>
      <p class="hint" style="margin-top:6px">Si dos personajes comparten voz no se distinguen al oirlos:
        el reparto automatico evita repetir y empareja por genero cuando puede.</p>`,
    (caja) => {
        const leer = () => Array.from(caja.querySelectorAll('[data-rep]')).map((fila) => {
            const i = Number(fila.dataset.rep);
            const orig = datos.personajes[i] || {};
            return {
                id: orig.id,
                nombre: fila.querySelector(`[data-r-nombre="${i}"]`).value,
                voiceId: fila.querySelector(`[data-r-voz="${i}"]`).value,
                provider: fila.querySelector(`[data-r-voz="${i}"]`).value ? 'elevenlabs' : '',
                descripcion: fila.querySelector(`[data-r-desc="${i}"]`).value,
                rol: (fila.querySelector(`[data-r-rol="${i}"]`) || {}).value || orig.rol,
                acento: orig.acento || '',
                muletillas: orig.muletillas || '',
                fotos: orig.fotos || [],
                aspecto: (fila.querySelector(`[data-r-aspecto="${i}"]`) || {}).value || orig.aspecto || '',
                genero: orig.genero || '',
                edad: orig.edad || '',
            };
        });

        caja.querySelectorAll('[data-r-quitar]').forEach((b) => {
            b.onclick = async () => {
                const lista = leer();
                lista.splice(Number(b.dataset.rQuitar), 1);
                try {
                    await post('/personajes', { personajes: lista });
                    abrirReparto();
                } catch (err) { fail(err); }
            };
        });

        caja.querySelector('#repAdd').onclick = async () => {
            const nombre = prompt('Nombre del personaje:', '');
            if (!nombre) { return; }
            try {
                await post('/personajes', { personajes: leer().concat([{ nombre, id: nombre }]) });
                abrirReparto();
            } catch (err) { fail(err); }
        };

        caja.querySelector('#repDetectar').onclick = async (e) => {
            e.target.disabled = true;
            e.target.textContent = 'Leyendo…';
            try {
                await post('/personajes/detectar', {});
                toast('Buscando personajes… mira la pestana Trabajos', 'ok');
            } catch (err) { fail(err); }
            e.target.disabled = false;
            e.target.textContent = 'Detectar del guion';
        };

        caja.querySelector('#repVoces').onclick = async (e) => {
            e.target.disabled = true;
            try {
                await post('/personajes/repartir-voces', { personajes: leer() });
                toast('Voces repartidas', 'ok');
                abrirReparto();
            } catch (err) { fail(err); }
            e.target.disabled = false;
        };

        /* Fotos de referencia: son del PROYECTO, asi que valen para todos los
           episodios, los ya hechos y los que se anadan despues. */
        caja.querySelectorAll('[data-r-subir-foto]').forEach((b) => {
            b.onclick = () => {
                const inp = document.createElement('input');
                inp.type = 'file';
                inp.accept = 'image/png,image/jpeg,image/webp';
                inp.multiple = true;
                inp.onchange = async () => {
                    const files = Array.from(inp.files || []);
                    if (!files.length) { return; }
                    b.disabled = true;
                    b.textContent = 'Subiendo…';
                    try {
                        for (const f of files) {
                            const dataUrl = await new Promise((res, rej) => {
                                const r = new FileReader();
                                r.onload = () => res(r.result);
                                r.onerror = rej;
                                r.readAsDataURL(f);
                            });
                            await post(`/personajes/${encodeURIComponent(b.dataset.rSubirFoto)}/foto`, { dataUrl });
                        }
                        toast('Foto(s) guardadas', 'ok');
                        abrirReparto();
                    } catch (err) { fail(err); b.disabled = false; b.textContent = 'Subir foto…'; }
                };
                inp.click();
            };
        });

        caja.querySelectorAll('[data-r-foto-quitar]').forEach((x) => {
            x.onclick = async (e) => {
                e.stopPropagation();
                try {
                    await post(`/personajes/${encodeURIComponent(x.dataset.rFotoQuitar)}/foto/quitar`,
                        { file: x.dataset.file });
                    abrirReparto();
                } catch (err) { fail(err); }
            };
        });

        /* Generar personaje: se ensena el prompt YA PREPARADO para que se pueda
           retocar antes de gastar. Corregir una palabra aqui cuesta cero;
           tirar tres imagenes y volver a empezar, no. */
        caja.querySelectorAll('[data-r-generar-foto]').forEach((b) => {
            b.onclick = async () => {
                const id = b.dataset.rGenerarFoto;
                b.disabled = true;
                try {
                    await post('/personajes', { personajes: leer() });   // guardar la descripcion primero
                    const p = await get(`/personajes/${encodeURIComponent(id)}/foto/prompt`);
                    abrirGenerarPersonaje(id, p);
                } catch (err) { fail(err); }
                b.disabled = false;
            };
        });

        caja.querySelector('#repGuardar').onclick = async () => {
            try {
                await post('/personajes', { personajes: leer() });
                toast('Reparto guardado', 'ok');
            } catch (err) { fail(err); }
        };
    });
}

/**
 * Panel de "Generar personaje": ensena el prompt preparado, deja retocarlo y
 * elegir cuantos retratos se quieren antes de lanzar la generacion.
 */
function abrirGenerarPersonaje(id, datos) {
    let caja = document.getElementById('genPersonaje');
    if (!caja) {
        caja = document.createElement('div');
        caja.id = 'genPersonaje';
        caja.style.cssText = 'position:fixed;inset:0;z-index:300;background:rgba(0,0,0,.8);'
            + 'display:flex;align-items:center;justify-content:center;padding:20px';
        document.body.appendChild(caja);
    }
    caja.innerHTML = `
      <div class="panel" style="max-width:640px;width:100%;max-height:88vh;overflow:auto">
        <h3 style="margin-top:0">Generar personaje — ${esc(datos.nombre)}</h3>
        <p class="hint">${esc(datos.nota)}</p>
        <div class="tag" style="margin-top:10px">Prompt preparado (puedes retocarlo)</div>
        <textarea id="gpPrompt" rows="7">${esc(datos.prompt)}</textarea>
        <div class="row" style="margin-top:10px">
          <label class="field" style="max-width:120px"><span>Cuantos</span>
            <input type="number" id="gpCuantos" min="1" max="4" value="3"></label>
          <span class="hint" style="flex:1">Con 3 o 4 puedes quedarte con la cara que mejor
            funcione. Despues, esa foto se usara en TODOS los episodios.</span>
        </div>
        <div class="row" style="margin-top:12px">
          <button class="primary" id="gpGo">Generar retratos</button>
          <button id="gpCancelar">Cancelar</button>
        </div>
      </div>`;
    const cerrar = () => { caja.remove(); };
    caja.querySelector('#gpCancelar').onclick = cerrar;
    caja.onclick = (e) => { if (e.target === caja) { cerrar(); } };
    caja.querySelector('#gpGo').onclick = async () => {
        try {
            await post(`/personajes/${encodeURIComponent(id)}/foto/generar`, {
                prompt: caja.querySelector('#gpPrompt').value,
                count: Number(caja.querySelector('#gpCuantos').value) || 3,
            });
            toast('Creando los retratos… mira Trabajos', 'ok');
            cerrar();
        } catch (err) { fail(err); }
    };
}

document.getElementById('btnReparto').onclick = abrirReparto;

/* =========================== EXTRAS DE PRODUCCION ====================== */

document.getElementById('btnPresupuesto').onclick = async () => {
    let p;
    try { p = await get(`/presupuesto?epN=${state.epN}&video=0`); } catch (err) { return fail(err); }
    const fila = (l) => `<tr><td>${esc(l.concepto)}</td><td class="mono">${l.cantidad} ${esc(l.unidad)}</td>
        <td class="mono">${l.min.toFixed(2)} € – ${l.max.toFixed(2)} €</td></tr>`;
    panelEpisodio(`
      <div class="tag">Presupuesto de lo que falta</div>
      <p class="hint">Solo cuenta lo PENDIENTE: lo ya generado esta pagado y volver a sumarlo daria una cifra falsa.</p>
      ${p.lineas.length ? `<table style="width:100%;font-size:12px">
        <tr style="color:var(--text-dim)"><th align="left">Concepto</th><th align="left">Cantidad</th><th align="left">Coste</th></tr>
        ${p.lineas.map(fila).join('')}
        <tr style="border-top:1px solid var(--line)"><td><b>TOTAL</b></td><td></td>
          <td class="mono"><b>${p.total.min.toFixed(2)} € – ${p.total.max.toFixed(2)} €</b></td></tr>
      </table>` : '<p class="hint"><b>No queda nada por generar en este episodio.</b></p>'}
      <div class="row" style="margin-top:8px">
        <button class="small" id="presVideo">Ver tambien con video generativo</button>
      </div>
      <p class="hint" style="margin-top:8px">${esc(p.nota)}</p>`,
    (caja) => {
        caja.querySelector('#presVideo').onclick = async () => {
            try {
                const v = await get(`/presupuesto?epN=${state.epN}&video=1`);
                alert('Con video generativo:\n\n'
                    + v.lineas.map((l) => `${l.concepto}: ${l.cantidad} ${l.unidad} → ${l.min.toFixed(2)}–${l.max.toFixed(2)} €`).join('\n')
                    + `\n\nTOTAL: ${v.total.min.toFixed(2)} – ${v.total.max.toFixed(2)} €\n\n${v.aviso}`);
            } catch (err) { fail(err); }
        };
    });
};

document.getElementById('btnMiniatura').onclick = () => {
    const ep = state.episode && state.episode.episode;
    const previas = (ep && ep.thumbnails) || [];
    const claves = (ep && ep.palabrasClave) || [];
    panelEpisodio(`
      <div class="tag">Miniatura de YouTube</div>
      <p class="hint">La IA propone varias miniaturas con <b>angulos distintos</b> — no tres versiones
        de la misma idea: el rostro con emocion, el dato impactante, la escena en tension. Probar
        miniaturas es la palanca mas barata que hay en YouTube.<br>
        El <b>texto NO lo escribe el modelo de imagen</b> a proposito: sigue cometiendo faltas y una
        falta en la miniatura hunde el video. Se quema despues con ffmpeg, nitido y con contorno.</p>

      ${claves.length ? `<div class="tag">Palabras clave para el SEO</div>
        <div class="row" style="flex-wrap:wrap;gap:6px">${claves.map((k) =>
        `<span class="chip">${esc(k)}</span>`).join('')}</div>` : ''}

      <div class="row" style="margin-top:10px">
        <label class="field" style="max-width:130px"><span>Cuantas</span>
          <input type="number" id="miniN" min="1" max="4" value="3"></label>
        <button class="primary" id="miniGo" style="align-self:flex-end">Proponer miniaturas</button>
      </div>

      ${previas.length ? `<div class="tag" style="margin-top:14px">Miniaturas propuestas</div>
        <div id="miniLista">${previas.slice(-8).map((t, i) => `
          <div style="border:1px solid var(--line);border-radius:8px;padding:10px;margin-bottom:10px">
            <div class="row" style="align-items:flex-start">
              <img src="/assets/${esc(t.file)}" style="width:200px;border-radius:6px">
              <div style="flex:1;min-width:200px">
                ${t.angulo ? `<b style="font-size:12px">${esc(t.angulo)}</b>` : ''}
                ${t.porQue ? `<p class="hint" style="margin:4px 0">${esc(t.porQue)}</p>` : ''}
                <input type="text" data-mini-texto="${i}" value="${esc(t.texto || '')}"
                  placeholder="TEXTO QUE VA ENCIMA (3-5 palabras)" style="width:100%;text-transform:uppercase">
                <div class="row" style="margin-top:6px">
                  <select data-mini-pos="${i}" style="max-width:130px">
                    <option value="izquierda">Texto a la izquierda</option>
                    <option value="derecha">Texto a la derecha</option>
                  </select>
                  <button class="small primary" data-mini-quemar="${i}"
                    data-file="${esc(t.file)}">Quemar texto y preparar</button>
                </div>
              </div>
            </div>
          </div>`).join('')}</div>` : ''}

      ${ep && ep.thumbnailFinal ? `<div class="tag">Lista para subir</div>
        <img src="/assets/${esc(ep.thumbnailFinal)}" style="max-width:340px;border-radius:8px;border:2px solid var(--gold)">
        <p class="hint">1280x720, por debajo de 2 MB. Ya cumple lo que pide YouTube.</p>` : ''}`,
    (caja) => {
        caja.querySelector('#miniGo').onclick = async (e) => {
            e.target.disabled = true;
            try {
                await post(`/episode/${state.epN}/miniatura`, {
                    variantes: Number(caja.querySelector('#miniN').value) || 3,
                });
                toast('Proponiendo miniaturas… mira Trabajos', 'ok');
                showView('jobs');
            } catch (err) { fail(err); e.target.disabled = false; }
        };

        caja.querySelectorAll('[data-mini-quemar]').forEach((b) => {
            b.onclick = async () => {
                const i = b.dataset.miniQuemar;
                const texto = caja.querySelector(`[data-mini-texto="${i}"]`).value;
                const posicion = caja.querySelector(`[data-mini-pos="${i}"]`).value;
                b.disabled = true;
                b.textContent = 'Quemando…';
                try {
                    await post(`/episode/${state.epN}/miniatura/texto`,
                        { file: b.dataset.file, texto, posicion });
                    toast('Preparando la miniatura… mira Trabajos', 'ok');
                } catch (err) { fail(err); }
                b.disabled = false;
                b.textContent = 'Quemar texto y preparar';
            };
        });
    });
};

document.getElementById('btnSocial').onclick = () => {
    const ep = state.episode && state.episode.episode;
    const s = (ep && ep.social) || null;
    const bloque = (red, d) => {
        if (!d) { return ''; }
        const cuerpo = [d.titulo, d.texto, d.descripcion].filter(Boolean).join('\n\n');
        const tags = (d.etiquetas || d.hashtags || []).join(' ');
        return `<div class="tag" style="margin-top:10px">${esc(red)}</div>
          <textarea rows="4" readonly>${esc(cuerpo + (tags ? '\n\n' + tags : ''))}</textarea>`;
    };
    panelEpisodio(`
      <div class="tag">Textos de publicacion por red</div>
      <p class="hint">Cada red tiene su lenguaje: YouTube premia la descripcion larga con palabras clave,
        TikTok los hashtags cortos, LinkedIn el tono profesional. Copiar el mismo texto en todas rinde peor.</p>
      <div class="row" style="flex-wrap:wrap;gap:6px">
        ${['youtube', 'tiktok', 'instagram_feed', 'facebook', 'linkedin'].map((r) =>
        `<label class="chip" style="cursor:pointer"><input type="checkbox" data-red="${r}" checked style="width:auto"> ${r}</label>`).join('')}
      </div>
      <div class="row" style="margin-top:8px"><button class="primary" id="socGo">Escribir los textos</button></div>
      <div id="socRes">${s ? Object.entries(s).map(([k, v]) => bloque(k, v)).join('') : ''}</div>`,
    (caja) => {
        caja.querySelector('#socGo').onclick = async () => {
            const redes = Array.from(caja.querySelectorAll('[data-red]:checked')).map((x) => x.dataset.red);
            try {
                await post(`/episode/${state.epN}/social`, { redes });
                toast('Escribiendo los textos…', 'ok');
                showView('jobs');
            } catch (err) { fail(err); }
        };
    });
};

document.getElementById('btnGanchos').onclick = () => panelEpisodio(`
  <div class="tag">Ganchos alternativos</div>
  <p class="hint">La primera frase decide si el video se ve o no. Probar tres y quedarse con el que funciona
    es la diferencia entre 500 y 50.000 visualizaciones, y no cuesta casi nada: solo se reescribe el primer bloque.</p>
  <div class="row">
    <label class="field" style="max-width:120px"><span>Cuantos</span>
      <input type="number" id="ganCuantos" min="2" max="6" value="3"></label>
  </div>
  <div class="row" style="margin-top:8px"><button class="primary" id="ganGo">Proponer ganchos</button></div>
  <p class="hint" style="margin-top:8px">Aparecen en <b>Trabajos</b> cuando esten. Desde ahi eliges cual aplicar.</p>`,
(caja) => {
    caja.querySelector('#ganGo').onclick = async () => {
        try {
            await post(`/episode/${state.epN}/ganchos`, {
                cuantos: Number(caja.querySelector('#ganCuantos').value) || 3,
            });
            toast('Escribiendo ganchos…', 'ok');
            showView('jobs');
        } catch (err) { fail(err); }
    };
});

document.getElementById('btnTranscripcion').onclick = async () => {
    let t;
    try { t = await get(`/episode/${state.epN}/transcripcion?formato=md`); } catch (err) { return fail(err); }
    panelEpisodio(`
      <div class="tag">Transcripcion — ${t.palabras} palabras</div>
      <p class="hint">Para las notas del programa, un articulo de blog o accesibilidad. Con marcas de tiempo.</p>
      <textarea rows="14" id="transTexto">${esc(t.texto)}</textarea>
      <div class="row" style="margin-top:8px">
        <button class="primary" id="transCopiar">Copiar al portapapeles</button>
        <button id="transDescargar">Descargar .md</button>
      </div>`,
    (caja) => {
        caja.querySelector('#transCopiar').onclick = async () => {
            try {
                await navigator.clipboard.writeText(caja.querySelector('#transTexto').value);
                toast('Copiado', 'ok');
            } catch (err) { toast('No he podido copiar: seleccionalo a mano', 'err'); }
        };
        caja.querySelector('#transDescargar').onclick = () => {
            const blob = new Blob([caja.querySelector('#transTexto').value], { type: 'text/markdown' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `transcripcion_ep${state.epN}.md`;
            a.click();
            URL.revokeObjectURL(a.href);
        };
    });
};

/* ------------------------------------------------------- mantenimiento -- */

document.getElementById('btnRecargarDatos').onclick = async (e) => {
    e.target.disabled = true;
    try {
        await post('/reiniciar', { soloDatos: true });
        await loadProjectList();
        await loadProject(true);
        toast('Proyectos recargados', 'ok');
    } catch (err) { fail(err); }
    e.target.disabled = false;
};

document.getElementById('btnReiniciar').onclick = async (e) => {
    if (!confirm('Se va a reiniciar el motor del programa.\n\nNo se pierde nada: todo esta guardado.\n¿Sigo?')) {
        return;
    }
    e.target.disabled = true;
    e.target.textContent = 'Reiniciando…';

    /* En la aplicacion de escritorio el servidor vive DENTRO de Electron: hay
       que relanzar Electron. Matar el proceso solo cerraria el programa. */
    if (window.appNativa && window.appNativa.reiniciar) {
        try { await window.appNativa.reiniciar(); } catch (err) { fail(err); }
        return;
    }

    try {
        await post('/reiniciar', {});
    } catch (err) { /* al morir el proceso la peticion puede cortarse: es normal */ }

    /* Se espera a que vuelva a responder y se recarga. Sondear es mejor que un
       tiempo fijo: si tarda mas de lo previsto, se sigue esperando en vez de
       recargar contra un servidor que aun no esta. */
    const esperar = async (intento = 0) => {
        if (intento > 40) {
            e.target.disabled = false;
            e.target.textContent = 'Reiniciar el programa';
            return toast('No ha vuelto a arrancar. Cierra y abre la aplicacion.', 'err');
        }
        try {
            const r = await fetch('/api/health', { cache: 'no-store' });
            if (r.ok) { return location.reload(); }
        } catch (err) { /* todavia no esta */ }
        setTimeout(() => esperar(intento + 1), 500);
    };
    setTimeout(() => esperar(), 1200);
};

document.getElementById('btnTraducirEp').onclick = async () => {
    try {
        await post(`/episode/${state.epN}/traducir`, { lang: idiomaViendo() });
        toast('Traduciendo a ' + nombreIdioma(idiomaViendo()) + '…', 'ok');
        showView('jobs');
    } catch (err) { fail(err); }
};

document.getElementById('btnTraducirTodos').onclick = async () => {
    try {
        await post(`/episode/${state.epN}/traducir`, {});
        toast('Traduciendo a todos los idiomas…', 'ok');
        showView('jobs');
    } catch (err) { fail(err); }
};

/* BORRADOR. Monta de verdad, pero a un tercio de lado y con el codificador a
   toda pastilla: para comprobar si el ritmo se sostiene o si una imagen
   desentona no hace falta 1080p ni media hora de espera. */
document.getElementById('btnBuscar').onclick = () => abrirBuscar();

/* CUANTO COSTARIA. Ya hay control de gasto y tope diario, pero uno se
   entera DESPUES. Esto lo dice antes: 600 imagenes son 600 imagenes. */
document.getElementById('btnCoste').onclick = async () => {
    if (!state.epN) { return toast('Abre un episodio primero', 'err'); }
    try {
        const falta = await get(`/episode/${state.epN}/coste`);
        const todo = await get(`/episode/${state.epN}/coste?todo=1`);
        const linea = (p) => `  ${p.operacion.padEnd(10)} ${p.texto.padEnd(24)} ${p.detalle}`;
        const partes = [
            'COSTE ESTIMADO DE ESTE EPISODIO',
            '',
            'LO QUE FALTA POR GENERAR: ' + falta.texto,
        ].concat(falta.partes.map(linea)).concat([
            '',
            'SI SE REHICIERA TODO: ' + todo.texto,
        ]).concat(todo.partes.map(linea)).concat([
            '',
            'Son ordenes de magnitud, no una factura: los precios cambian y',
            'dependen de tu plan, y estan redondeados HACIA ARRIBA a proposito.',
            'Lo que de verdad gastas lo dice la consola de cada proveedor, y el',
            'tope diario de Ajustes es la unica red de seguridad real.',
        ]);
        window.alert(partes.join(String.fromCharCode(10)));
    } catch (err) { fail(err); }
};

document.getElementById('btnBorrador').onclick = async () => {
    try {
        const lang = idiomaViendo();
        const seguir = await confirmarMontaje(state.epN, lang);
        if (!seguir) {
            return toast('Cancelado.', 'err');
        }
        await post(`/episode/${state.epN}/render`, {
            lang,
            forzar: true,
            borrador: true,
            /* En borrador NO se queman rotulos ni subtitulos: eso obliga a
               recodificar el episodio entero una segunda vez, que es justo lo
               que se quiere evitar aqui. */
            burnTitles: false,
            burnSubtitles: false,
        });
        toast('Borrador encolado. Sale en una fraccion del tiempo del montaje bueno.', 'ok');
        showView('jobs');
    } catch (err) { fail(err); }
};

/* Montar TODOS los episodios en una sola tanda. */
document.getElementById('btnRenderTodos').onclick = async () => {
    const cuantos = (state.project && state.project.episodes ? state.project.episodes.length : 0);
    if (!window.confirm(
        `Se van a montar ${cuantos || 'todos los'} episodios, uno detras de otro.\n\n`
        + 'Puede llevar horas. Si alguno falla, se sigue con los demas.\n\nSeguir?')) {
        return;
    }
    try {
        await post('/render-todos', {
            lang: idiomaViendo(),
            forzar: true,
            burnTitles: document.getElementById('chkBurnTitles').checked,
            burnSubtitles: document.getElementById('chkBurnSubs').checked,
            orientation: document.getElementById('selOrientacion').value || undefined,
        });
        toast('Tanda encolada. Mira la pestana Trabajos.', 'ok');
        showView('jobs');
    } catch (err) { fail(err); }
};

document.getElementById('btnPrevio').onclick = () => {
    try {
        abrirPrevio();
    } catch (err) { fail(err); }
};

document.getElementById('btnRender').onclick = async () => {
    try {
        /* La orientacion es de ESTE montaje. Sirve para sacar el mismo episodio
           en vertical para TikTok sin tener que ir a Ajustes y volver. En blanco
           se usa la de Ajustes > Montaje, que es lo que hacia antes. */
        const orientation = document.getElementById('selOrientacion').value;
        /* Se monta en el idioma que se esta VIENDO: si has cambiado a ingles y
           le das a montar, esperas el video en ingles. El fichero lleva el
           codigo en el nombre salvo el principal (EP01.en.mp4). */
        const lang = idiomaViendo();

        /* REVISION ANTES DE GASTAR HORAS. Si faltan imagenes elegidas o
           locuciones, se dice AQUI y no despues de toda una tarde de
           codificacion para acabar viendo planos en negro. Quien quiera montar
           a medias, confirma y sigue: es legitimo para ver como va. */
        const seguir = await confirmarMontaje(state.epN, lang);
        if (!seguir) {
            return toast('Montaje cancelado. Arregla lo que falta y vuelve a darle.', 'err');
        }

        await post(`/episode/${state.epN}/render`, {
            burnTitles: document.getElementById('chkBurnTitles').checked,
            burnSubtitles: document.getElementById('chkBurnSubs').checked,
            orientation: orientation || undefined,
            lang,
            forzar: true,   // ya se ha confirmado arriba; el servidor no vuelve a preguntar
        });
        toast('Montaje encolado en ' + nombreIdioma(lang)
            + (orientation ? ' · ' + orientation : '') + '. Mira la pestana Trabajos.', 'ok');
        showView('jobs');
    } catch (err) { fail(err); }
};

document.getElementById('btnPodcast').onclick = async () => {
    try {
        await post(`/episode/${state.epN}/podcast`, {});
        toast('Exportando podcast…');
        showView('jobs');
    } catch (err) { fail(err); }
};

document.getElementById('btnYtMeta').onclick = async (e) => {
    e.target.disabled = true;
    try {
        await post('/ai/youtube-meta', { epN: state.epN });
        toast('Titulo y descripcion generados', 'ok');
        openEpisode(state.epN);
    } catch (err) { fail(err); }
    e.target.disabled = false;
};

document.getElementById('btnOpenAssets').onclick = () => openFolder('assets').catch(fail);
document.getElementById('btnOpenOutput').onclick = () => openFolder('output').catch(fail);
document.getElementById('btnRefreshOutput').onclick = loadOutput;

/* --------------------------------------------------------------- trabajos -- */

/* Los errores explicados ocupan varios parrafos: en la lista se ensena solo la
   primera linea, y el resto en el tooltip y en el aviso emergente. */
function primeraLinea(texto) {
    return String(texto || '').split('\n')[0];
}

function renderJobs() {
    const active = state.jobs.filter((j) => ['queued', 'running'].includes(j.status)).length;
    document.getElementById('jobCount').textContent = active;
    document.getElementById('jobList').innerHTML = state.jobs.length ? state.jobs.map((j) => `
    <div class="job ${j.status}">
      <span class="st">${j.status}</span>
      <span class="lbl">${esc(j.label)}</span>
      <span class="pb"><i style="width:${j.progress}%"></i></span>
      <span class="msg" title="${esc(j.error || j.message)}">${esc(primeraLinea(j.error || j.message))}</span>
      ${['queued', 'running'].includes(j.status) ? `<button class="small danger" data-cancel="${esc(j.id)}">Cancelar</button>` : ''}
      ${j.canRetry ? `<button class="primary small" data-retry="${esc(j.id)}">Reintentar</button>` : ''}
      ${j.attempts > 1 ? `<span class="pill">intento ${j.attempts}</span>` : ''}
    </div>`).join('') : '<div class="empty">Sin trabajos.</div>';

    document.querySelectorAll('[data-cancel]').forEach((btn) => {
        btn.onclick = () => post(`/jobs/${btn.dataset.cancel}/cancel`).then(loadJobs).catch(fail);
    });
    document.querySelectorAll('[data-retry]').forEach((btn) => {
        btn.onclick = async () => {
            btn.disabled = true;
            btn.textContent = 'Reintentando…';
            try {
                await post(`/jobs/${btn.dataset.retry}/retry`);
                toast('Reintentando: continua donde lo dejo', 'ok');
                await loadJobs();
            } catch (err) {
                fail(err);
                btn.disabled = false;
                btn.textContent = 'Reintentar';
            }
        };
    });
}

async function loadJobs() {
    try {
        state.jobs = await get('/jobs');
        renderJobs();
    } catch (err) { /* servidor arrancando */ }
}

document.getElementById('btnClearJobs').onclick = async () => {
    state.jobs = await post('/jobs/clear');
    renderJobs();
};

function connectEvents() {
    const es = new EventSource('/api/events');
    const label = document.getElementById('sseState');
    es.onopen = () => { label.textContent = 'conectado'; label.style.color = 'var(--ok)'; };
    es.onerror = () => { label.textContent = 'reconectando…'; label.style.color = 'var(--warn)'; };
    es.onmessage = (e) => {
        const job = JSON.parse(e.data);
        const i = state.jobs.findIndex((j) => j.id === job.id);
        if (i >= 0) { state.jobs[i] = job; } else { state.jobs.unshift(job); }
        renderJobs();

        if (job.status === 'done') {
            toast('Listo: ' + job.label, 'ok');
            if (job.kind === 'import') {
                loadProject(true);
                loadProjectList();
                loadExportList();
                if (job.result && job.result.perdidos) {
                    toast(`Importado. ${job.result.perdidos} planos se quedaron sin imagen porque se exporto solo el guion.`, 'err');
                }
            }
            if (job.kind === 'export' && job.result) {
                toast('Guardado en: ' + job.result.file, 'ok');
            }
            if (job.meta && Number(job.meta.epN) === Number(state.epN) && document.getElementById('view-editor').classList.contains('active')) {
                openEpisode(state.epN);
            }
            loadProject(true);
        }
        if (job.status === 'error') {
            toast(job.label + ' — ' + job.error, 'err');
        }
    };
}

/* --------------------------------------------------------------- entregas -- */

async function loadOutput() {
    try {
        const files = await get('/output');
        document.getElementById('outputList').innerHTML = files.length ? `
      <table class="files">
        <tr><th>Fichero</th><th>Tamano</th><th></th></tr>
        ${files.map((f) => `<tr>
          <td class="mono">${esc(f.name)}</td>
          <td>${bytes(f.size)}</td>
          <td><a href="/output/${encodeURIComponent(f.name)}" target="_blank">abrir</a></td>
        </tr>`).join('')}
      </table>` : '<div class="empty">Todavia no has montado nada.</div>';
    } catch (err) { fail(err); }
}

/* ---------------------------------------------------------------- ajustes -- */

const KEY_INFO = {
    /* Las principales */
    gemini: ['Google Gemini / Imagen / Veo', 'https://aistudio.google.com/apikey'],
    claude: ['Anthropic Claude', 'https://console.anthropic.com'],
    openai: ['OpenAI', 'https://platform.openai.com/api-keys'],
    elevenlabs: ['ElevenLabs (voz)', 'https://elevenlabs.io/app/settings/api-keys'],
    freepik: ['Freepik / Magnific', 'https://www.freepik.com/api'],
    replicate: ['Replicate', 'https://replicate.com/account/api-tokens'],
    fal: ['fal.ai', 'https://fal.ai/dashboard/keys'],
    /* Alternativas. Utiles cuando la principal esta saturada o para gastar menos.
       Las IAs LOCALES no salen aqui: no llevan clave. */
    openrouter: ['OpenRouter — una clave, cientos de modelos', 'https://openrouter.ai/keys'],
    groq: ['Groq — muy rapido y barato', 'https://console.groq.com/keys'],
    deepseek: ['DeepSeek — muy barato', 'https://platform.deepseek.com/api_keys'],
    mistral: ['Mistral — europeo', 'https://console.mistral.ai/api-keys'],
    xai: ['xAI (Grok) — texto, y tambien imagen y video con Grok Imagine', 'https://console.x.ai'],
    together: ['Together AI — modelos abiertos', 'https://api.together.ai/settings/api-keys'],
    custom: ['Otro servicio compatible con OpenAI', 'https://platform.openai.com/docs/api-reference'],
};

/* Catalogo de modelos de video (id, precio por segundo, resoluciones). Se pide
   una vez y se reutiliza mientras la pantalla siga abierta. */
let catalogoVideo = null;

function eurosCorto(n) {
    if (!(n > 0)) { return 'gratis'; }
    return n < 1 ? (n * 100).toFixed(0) + ' cent.' : n.toFixed(2).replace('.', ',') + ' €';
}

/**
 * Pinta, junto al selector de proveedor de video, lo que va a costar un clip
 * de 8 s con el modelo y la resolucion que hay puestos AHORA en los campos
 * (sin guardar), y rellena las listas desplegables con el catalogo y el precio
 * de cada modelo. Si hay clave de Google, dice ademas que Veo tiene esa clave
 * y a cual resuelve "auto".
 */
async function pintarModelosVideo(s) {
    const caja = document.getElementById('videoCosteBox');
    try {
        if (!catalogoVideo) {
            catalogoVideo = await get('/video/modelos');
        }
    } catch (err) {
        if (caja) { caja.innerHTML = ''; }
        return;
    }
    const cat = catalogoVideo;

    /* Listas desplegables por proveedor, del mas barato al mas caro. */
    const porProveedor = {};
    (cat.catalogo || []).forEach((m) => { (porProveedor[m.proveedor] = porProveedor[m.proveedor] || []).push(m); });
    Object.entries(porProveedor).forEach(([p, lista]) => {
        const dl = document.getElementById('dl-video-' + p);
        if (!dl) { return; }
        lista.sort((a, b) => a.precioMinimo - b.precioMinimo);
        const extra = p === 'gemini' ? '<option value="auto">auto — el Veo mas barato que tenga tu clave</option>' : '';
        dl.innerHTML = extra + lista.map((m) => `<option value="${esc(m.id)}">${esc(m.nombre)} — desde ${eurosCorto(m.precioMinimo)}/s${m.audio ? ' · audio' : ''}</option>`).join('');
    });

    if (!caja) { return; }

    const calcular = () => {
        const provSel = document.querySelector('[data-provider="video"]');
        const prov = provSel ? provSel.value : (s.providers.video || '');
        const campoM = (cat.campos.modelo || {})[prov];
        const campoR = (cat.campos.resolucion || {})[prov];
        const inM = campoM ? document.querySelector(`[data-model="${campoM}"]`) : null;
        const inR = campoR ? document.querySelector(`[data-model="${campoR}"]`) : null;
        let modelo = inM ? inM.value.trim() : '';
        const res = inR ? inR.value.trim() : '';
        let nota = '';
        if (prov === 'gemini' && (!modelo || modelo.toLowerCase() === 'auto')) {
            modelo = cat.veo.resuelto || 'veo-3.1-lite-generate-preview';
            nota = cat.veo.disponibles.length
                ? ` "auto" resuelve a <b>${esc(modelo)}</b> (tu clave tiene: ${cat.veo.disponibles.map(esc).join(', ')}).`
                : ' "auto" elegira el Veo mas barato que tenga tu clave (ahora mismo no se ha podido consultar).';
        }
        const ficha = (cat.catalogo || []).find((m) => m.id === modelo);
        let eurS;
        if (ficha) {
            const clave = Object.keys(ficha.precio).find((k) => k.toLowerCase() === res.toLowerCase());
            eurS = ficha.precio['*'] !== undefined ? ficha.precio['*'] : (clave ? ficha.precio[clave] : Math.max(...Object.values(ficha.precio)));
        }
        const barato = cat.masBarato;
        const clip = eurS !== undefined ? eurS * 8 : null;
        caja.innerHTML = `
      <div class="hint" style="margin:6px 0 10px">
        <b>Video:</b> ${prov ? esc(prov) : 'sin proveedor'} · ${modelo ? esc(ficha ? ficha.nombre : modelo) : 'sin modelo'}${res && ficha && ficha.precio['*'] === undefined ? ' a ' + esc(res) : ''}
        → ${clip !== null ? `<b>~${eurosCorto(clip)} por clip de 8 s</b> (${eurS.toFixed(3).replace('.', ',')} €/s)` : '<b>precio desconocido</b>: el modelo no esta en el catalogo, se estimara por el lado alto'}.
        ${ficha && ficha.audio === false ? ' Este modelo no genera audio ni mueve los labios con el dialogo.' : ''}
        ${barato && ficha && barato.id !== ficha.id && barato.precioMinimo < eurS ? ` El mas barato del catalogo es <b>${esc(barato.nombre)}</b> (${esc(barato.proveedor)}, ${eurosCorto(barato.precioMinimo)}/s).` : ''}
        ${nota}
      </div>`;
    };
    calcular();
    /* Se recalcula al cambiar el proveedor o cualquier campo de modelo. */
    document.querySelectorAll('[data-provider="video"], [data-model]').forEach((el) => {
        el.addEventListener('input', calcular);
        el.addEventListener('change', calcular);
    });
}

/** Aviso de version nueva en Ajustes. Si GitHub no contesta, no se pinta nada. */
async function pintarActualizacion() {
    const caja = document.getElementById('actualizacionBox');
    if (!caja) { return; }
    try {
        const a = await get('/actualizaciones');
        if (a.hayNueva) {
            caja.innerHTML = `<div class="hint" style="padding:10px 12px;border:1px solid var(--warn);border-radius:8px;margin-bottom:12px">
              <b>Hay una version nueva: ${esc(a.ultima)}</b> (tienes la ${esc(a.actual)}).
              <a href="${esc(a.url)}" target="_blank">Descargarla de GitHub</a>. Tus ajustes, claves y proyectos se conservan al actualizar.
            </div>`;
        } else {
            caja.innerHTML = `<p class="hint" style="margin-bottom:12px">Version ${esc(a.actual)}${a.comprobado ? ' — es la ultima publicada' : ''}. <a href="${esc(a.url)}" target="_blank">Ver versiones en GitHub</a>.</p>`;
        }
    } catch (err) {
        caja.innerHTML = '';
    }
}

async function loadSettings() {
    const data = await get('/settings');
    state.settings = data.settings;
    state.keys = data.keys;
    state.caps = data.byCapability;
    try {
        renderSettings();
    } catch (err) {
        console.error(err);
        document.getElementById('keysBox').innerHTML =
            '<div class="empty">No he podido pintar los ajustes: ' + esc(err.message) +
            '<br><br>Suele significar que hay una version ANTIGUA del programa abierta ocupando el puerto.' +
            '<br>Cierra todas las ventanas de Generador de Contenido y vuelve a abrirlo.</div>';
    }
    const ready = Object.entries(data.keys).filter(([, v]) => v.present).map(([k]) => k);
    document.getElementById('envStatus').innerHTML = ready.length
        ? `<span class="status-dot on"></span>Conectado: ${ready.join(', ')}`
        : '<span class="status-dot"></span>Sin claves de API — ve a Ajustes';
}

/**
 * Rellena el selector de codificador con los que FUNCIONAN en esta maquina.
 *
 * No se listan los que ffmpeg trae compilados: trae NVENC, Quick Sync y AMF
 * siempre, esten o no la tarjeta y el driver. Elegir uno que no existe hace
 * que el montaje falle a mitad, cuando ya se han invertido horas.
 */
/** Disenos de rotulo disponibles, con su descripcion. */
async function pintarDisenos(s) {
    const sel = document.getElementById('selDiseno');
    if (!sel) { return; }
    try {
        const lista = await get('/rotulos/disenos');
        sel.innerHTML = lista.map((d) => `<option value="${esc(d.id)}"${(s.render.rotuloDiseno || 'documental') === d.id ? ' selected' : ''}>${esc(d.nombre)}</option>`).join('');
        const nota = () => {
            const d = lista.find((x) => x.id === sel.value);
            document.getElementById('hintDiseno').textContent = d ? d.nota : '';
        };
        sel.addEventListener('change', nota);
        nota();
    } catch (err) { /* si falla, queda el desplegable con el de por defecto */ }
}

/**
 * PLANTILLAS. Guardan el look de una serie para reutilizarlo.
 * NO guardan claves ni rutas del disco: eso es de la maquina, no de la serie.
 */
async function pintarPlantillas() {
    const caja = document.getElementById('plantillasBox');
    if (!caja) { return; }
    try {
        const lista = await get('/plantillas');
        caja.innerHTML = `
      <div class="row">
        <input type="text" id="plantillaNombre" placeholder="Nombre de la plantilla" style="max-width:280px">
        <button class="small" id="plantillaGuardar">Guardar los ajustes de ahora</button>
      </div>
      ${lista.length ? lista.map((p) => `
        <div class="row" style="margin-top:6px">
          <b style="min-width:220px">${esc(p.nombre)}</b>
          <span class="hint" style="flex:1">${esc((p.que || []).join(', '))}</span>
          <button class="small" data-plantilla-aplicar="${esc(p.nombre)}">Aplicar</button>
          <button class="small" data-plantilla-borrar="${esc(p.nombre)}">Borrar</button>
        </div>`).join('')
            : '<div class="hint" style="margin-top:8px">Todavia no has guardado ninguna.</div>'}`;

        document.getElementById('plantillaGuardar').onclick = async () => {
            const nombre = document.getElementById('plantillaNombre').value.trim();
            if (!nombre) { return toast('Ponle un nombre', 'err'); }
            try {
                await post('/plantillas', { nombre });
                toast('Plantilla "' + nombre + '" guardada', 'ok');
                pintarPlantillas();
            } catch (err) { fail(err); }
        };
        caja.querySelectorAll('[data-plantilla-aplicar]').forEach((b) => {
            b.onclick = async () => {
                const n = b.dataset.plantillaAplicar;
                if (!window.confirm(`Aplicar la plantilla "${n}"?\n\nSustituye estilo, voz, montaje y proveedores por los suyos. Las claves de API no se tocan.`)) { return; }
                try {
                    await post('/plantillas/aplicar', { nombre: n });
                    toast('Plantilla aplicada', 'ok');
                    loadSettings();
                } catch (err) { fail(err); }
            };
        });
        caja.querySelectorAll('[data-plantilla-borrar]').forEach((b) => {
            b.onclick = async () => {
                try {
                    await post('/plantillas/borrar', { nombre: b.dataset.plantillaBorrar });
                    pintarPlantillas();
                } catch (err) { fail(err); }
            };
        });
    } catch (err) { caja.innerHTML = '<div class="hint">No he podido cargar las plantillas.</div>'; }
}

async function pintarCodecs(s) {
    const sel = document.getElementById('selEncoder');
    const hint = document.getElementById('hintEncoder');
    if (!sel) { return; }
    try {
        const info = await get('/codecs');
        state.codecs = info;

        const hay = info.codecs.filter((c) => c.disponible);
        sel.innerHTML = `<option value="auto"${(s.render.encoder || 'auto') === 'auto' ? ' selected' : ''}>`
            + `Automatico — ahora mismo: ${esc(info.automatico.nombre)}</option>`
            + hay.map((c) => `<option value="${esc(c.id)}"${s.render.encoder === c.id ? ' selected' : ''}>`
                + `${esc(c.nombre)}${c.tipo === 'gpu' ? ' · por hardware' : ' · por CPU'}</option>`).join('');

        const noHay = info.codecs.filter((c) => !c.disponible).map((c) => c.id);
        hint.innerHTML =
            `<b>${info.nucleos} nucleos.</b> `
            + (info.hayGpu
                ? `Hay aceleracion por hardware: <b>${esc(info.automatico.nombre)}</b>. Codificar por GPU va varias veces mas rapido que por CPU y ademas deja la CPU libre para los filtros.`
                : 'No he encontrado aceleracion por hardware en esta maquina: se codifica por CPU.')
            + `<br>Disponibles: ${hay.map((c) => esc(c.id)).join(', ')}.`
            + (noHay.length ? ` No estan (falta la tarjeta o el driver): ${noHay.map(esc).join(', ')}.` : '')
            + '<br>Para medir cual conviene con TU material: <span class="mono">node scripts/bench-codec.js tu-video.mp4</span>';
    } catch (err) {
        hint.textContent = 'No he podido comprobar los codificadores: ' + err.message;
    }
}

function renderSettings() {
    const s = state.settings || {};
    // Si el servidor es de otra version y no manda algun bloque, se rellena con
    // valores vacios: mas vale una seccion coja que la pantalla entera en blanco.
    s.providers = s.providers || {};
    s.models = s.models || {};
    s.style = s.style || {};
    s.render = s.render || {};
    s.voice = s.voice || {};
    s.freepik = s.freepik || {};
    state.caps = state.caps || {};
    state.keys = state.keys || {};

    /* Claves */
    document.getElementById('keysBox').innerHTML = Object.entries(KEY_INFO).map(([id, [name, url]]) => `
    <label class="field">
      <span><span class="status-dot ${(state.keys[id] || {}).present ? 'on' : ''}"></span>${esc(name)} — <a href="${url}" target="_blank">darse de alta</a></span>
      <div class="row">
        <input type="password" data-key="${id}" placeholder="${(state.keys[id] || {}).present ? '•••••• (ya guardada, escribe para cambiarla)' : 'pega aqui la clave'}">
        <button class="small" data-savekey="${id}">Guardar</button>
      </div>
    </label>`).join('');

    document.querySelectorAll('[data-savekey]').forEach((btn) => {
        btn.onclick = async () => {
            const id = btn.dataset.savekey;
            const value = document.querySelector(`[data-key="${id}"]`).value.trim();
            if (!value) { return toast('Escribe la clave primero', 'err'); }
            try {
                state.keys = await post('/keys', { provider: id, value });
                toast('Clave de ' + id + ' guardada', 'ok');
                if (id === 'elevenlabs') {
                    state.voices = [];   // forzar recarga con la clave nueva
                }
                renderSettings();
            } catch (err) { fail(err); }
        };
    });

    /* Proveedor por capacidad. Se salta cualquier capacidad que el servidor no
       declare, en vez de tumbar toda la pantalla de ajustes. */
    const capNames = {
        image: 'Imagenes', video: 'Video', voice: 'Voz en off', music: 'Musica', text: 'Texto / prompts',
        upscale: 'Ampliar imagen', relight: 'Reiluminar', style: 'Igualar estilo',
        vision: 'Leer capturas (vision)',
    };
    document.getElementById('providerBox').innerHTML = Object.entries(capNames)
        .filter(([cap]) => Array.isArray(state.caps[cap]) && state.caps[cap].length)
        .map(([cap, name]) => `
    <label class="field"><span>${name}</span>
      <select data-provider="${cap}">
        ${state.caps[cap].map((p) => `<option value="${p.id}" ${s.providers[cap] === p.id ? 'selected' : ''}>${esc(p.name)}${p.ready ? '' : '  (sin clave)'}</option>`).join('')}
      </select>
    </label>`).join('');

    /* Tope de gasto */
    const cajaGasto = document.getElementById('gastoBox');
    if (cajaGasto) {
        s.gasto = s.gasto || { topeDiario: 0 };
        cajaGasto.innerHTML = `
      <div class="grid-3">
        <label class="field"><span>Tope de gasto al dia (EUR)</span>
          <input type="number" step="0.5" min="0" data-gasto="topeDiario" value="${s.gasto.topeDiario || 0}">
          <span class="hint">0 = sin tope. Al llegar, el programa CORTA antes de gastar mas.</span></label>
        <label class="field" style="grid-column:span 2"><span>&nbsp;</span>
          <span class="hint" id="gastoResumen">Cargando…</span>
          <div class="row" style="margin-top:6px"><button class="small" id="btnGastoReset">Poner el contador de hoy a cero</button></div>
        </label>
      </div>
      <p class="hint" style="margin-top:8px">Es una <b>estimacion local</b>: se cuentan las llamadas que
        hace el programa y se multiplican por un precio de referencia (por el lado alto, para que avise
        antes de tiempo y no despues). No sustituye al panel de facturacion de tu proveedor, pero es lo
        que evita que "rehacer todo el episodio" se lleve treinta euros sin avisar.</p>`;
        get('/gasto').then((g) => {
            const el = document.getElementById('gastoResumen');
            if (!el) { return; }
            el.innerHTML = `Hoy llevas <b>${g.hoy.toFixed(2)} EUR</b> estimados en ${g.llamadas} llamadas.`
                + (g.activo ? ` Quedan <b>${g.restante.toFixed(2)} EUR</b> del tope.` : ' Sin tope configurado.');
        }).catch(() => {});
        const btn = document.getElementById('btnGastoReset');
        if (btn) {
            btn.onclick = async () => {
                try { await post('/gasto/reiniciar', {}); toast('Contador a cero', 'ok'); renderSettings(); }
                catch (err) { fail(err); }
            };
        }
    }

    /* Idiomas */
    const L = s.languages || { source: 'es', audio: 'es', subtitles: ['es'] };
    const cajaIdiomas = document.getElementById('langBox');
    if (cajaIdiomas) {
        const opciones = (sel) => (state.languages || []).map((l) =>
            `<option value="${l.code}" ${sel === l.code ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
        const cfgProy = (state.idiomas && state.idiomas.proyecto) || null;
        cajaIdiomas.innerHTML = `
      ${cfgProy ? `<div class="panel" style="background:var(--panel2,#141922);margin-bottom:10px">
        <b>Los idiomas los manda cada PROYECTO, no estos ajustes.</b>
        <p class="hint" style="margin:6px 0 0">
          El proyecto abierto escribe en <b>${esc(nombreIdioma(cfgProy.principal))}</b>${
    (cfgProy.adicionales || []).length
        ? ' y se traduce a <b>' + esc((cfgProy.adicionales || []).map(nombreIdioma).join(', ')) + '</b>'
        : ''}.
          Se cambia en <b>Episodios &rarr; Idiomas del proyecto</b>, o al crear la serie.
          Antes esto se configuraba aqui y no servia de nada: el generador miraba otro sitio.
        </p>
      </div>` : ''}
      <div class="grid-3">
        <label class="field"><span>Idioma por defecto de las series nuevas</span><select data-lang="source">${opciones(L.source)}</select>
          <span class="hint">Solo es el valor que aparece marcado al crear un proyecto.</span></label>
        <label class="field"><span>Idioma del audio (proyectos antiguos)</span><select data-lang="audio">${opciones(L.audio)}</select>
          <span class="hint">Solo se usa en series creadas antes del sistema multiidioma.</span></label>
        <label class="field"><span>&nbsp;</span><span class="hint">
          Los subtitulos se entregan como <span class="mono">.srt</span> por idioma, con el codigo en el nombre
          (<span class="mono">EP01.en.srt</span>), que es lo que YouTube usa para asignar la pista.</span></label>
      </div>
      <div class="tag">Subtitulos por defecto — marca todos los que quieras</div>
      <div class="row">
        ${(state.languages || []).map((l) => `<label class="chip" style="cursor:pointer">
          <input type="checkbox" data-sub="${esc(l.code)}" ${(L.subtitles || []).includes(l.code) ? 'checked' : ''} style="width:auto;margin-right:4px">
          ${esc(l.name)}</label>`).join('')}
      </div>`;
    }

    /* Voz */
    document.getElementById('voiceParams').innerHTML = `
    <label class="field"><span>Estabilidad (0-1)</span><input type="number" step="0.05" min="0" max="1" data-voice="stability" value="${s.voice.stability}"></label>
    <label class="field"><span>Similitud (0-1)</span><input type="number" step="0.05" min="0" max="1" data-voice="similarity" value="${s.voice.similarity}"></label>
    <label class="field"><span>Estilo (0-1)</span><input type="number" step="0.05" min="0" max="1" data-voice="style" value="${s.voice.style}"></label>
    <label class="field"><span>Velocidad (0.8-1.2)</span><input type="number" step="0.01" min="0.7" max="1.2" data-voice="speed" value="${s.voice.speed}"></label>
    <label class="field"><span>Voz OpenAI</span><input type="text" data-voice="openaiVoice" value="${esc(s.voice.openaiVoice)}"><span class="hint">alloy, echo, onyx, nova, sage…</span></label>
    <label class="field"><span>Voz Gemini</span><input type="text" data-voice="geminiVoice" value="${esc(s.voice.geminiVoice)}"><span class="hint">Charon, Kore, Puck…</span></label>`;

    /* Modelos */
    const modelLabels = {
        geminiImage: 'Gemini · imagen', geminiVideo: 'Gemini · video (Veo) — "auto" = el mas barato que tenga tu clave', geminiText: 'Gemini · texto', geminiTts: 'Gemini · voz',
        geminiVideoResolution: 'Gemini · resolucion de video (720p barato / 1080p / 4k)',
        geminiVideoAudio: 'Gemini · audio en los clips (no / si) — el montaje lo descarta igual',
        openaiImage: 'OpenAI · imagen', openaiTts: 'OpenAI · voz', openaiText: 'OpenAI · texto',
        claudeText: 'Claude · texto', elevenVoiceModel: 'ElevenLabs · voz', elevenMusicModel: 'ElevenLabs · musica',
        replicateImage: 'Replicate · imagen', replicateVideo: 'Replicate · video', replicateMusic: 'Replicate · musica',
        falImage: 'fal · imagen', falVideo: 'fal · video (MiniMax H3 / LTX / Kling)', falMusic: 'fal · musica',
        falVideoResolution: 'fal · resolucion de video (480P / 768P en H3 · 1080p / 1440p / 2160p en LTX)',
        grokImage: 'Grok Imagine · imagen', grokVideo: 'Grok Imagine · video (lleva audio propio)',
        grokImageResolution: 'Grok Imagine · resolucion de imagen (1k / 2k)',
        grokVideoResolution: 'Grok Imagine · resolucion de video (480p / 720p / 1080p)',
    };
    /* Los modelos de VIDEO llevan una lista desplegable con el catalogo y su
       precio por segundo (videomodelos.js): es el campo donde una mala eleccion
       multiplica la factura por ocho. Se puede seguir escribiendo a mano. */
    const camposVideo = { geminiVideo: 'gemini', falVideo: 'fal', replicateVideo: 'replicate', freepikVideo: 'freepik', grokVideo: 'grok' };
    document.getElementById('modelBox').innerHTML = Object.entries(modelLabels).map(([k, label]) => `
    <label class="field"><span>${label}</span><input type="text" data-model="${k}" value="${esc(s.models[k] || '')}" ${camposVideo[k] ? `list="dl-video-${camposVideo[k]}" autocomplete="off"` : ''}></label>`).join('')
    + Object.values(camposVideo).map((p) => `<datalist id="dl-video-${p}"></datalist>`).join('');
    pintarModelosVideo(s);

    /* Codificadores. Va aparte y sin esperar porque la PRIMERA vez tarda unos
       segundos: se prueba cada uno de verdad, ya que estar compilado en ffmpeg
       no significa que la maquina lo tenga. Despues sale de una cache. */
    pintarCodecs(s);
    pintarDisenos(s);
    pintarPlantillas();
    pintarActualizacion();

    /* IA en tu ordenador y otros servicios */
    pintarIaLocal();

    /* Magnific / Freepik */
    const f = s.freepik || {};
    const magnific = document.getElementById('magnificBox');
    if (magnific) {
        magnific.innerHTML = `
    <p class="hint" style="margin-bottom:14px">Magnific es de Freepik: una sola clave. El <b>Upscaler</b> es lo que mas se nota aqui — el efecto Ken Burns hace zoom sobre la imagen fija, y sin resolucion de sobra ese zoom se ve blando.</p>
    <div class="grid-3">
      <label class="field"><span>Ampliacion</span><select data-fp="upscaleScale">
        ${['2x', '4x', '8x', '16x'].map((v) => `<option ${f.upscaleScale === v ? 'selected' : ''}>${v}</option>`).join('')}
      </select><span class="hint">2x sobra para 1080p. 4x para 4K.</span></label>
      <label class="field"><span>Creatividad (-10 a 10)</span><input type="number" min="-10" max="10" data-fp="upscaleCreativity" value="${f.upscaleCreativity}"><span class="hint">Alto = se inventa mas detalle. 0 es fiel.</span></label>
      <label class="field"><span>Parecido al original</span><input type="number" min="-10" max="10" data-fp="upscaleResemblance" value="${f.upscaleResemblance}"></label>
      <label class="field"><span>HDR</span><input type="number" min="-10" max="10" data-fp="upscaleHdr" value="${f.upscaleHdr}"></label>
      <label class="field"><span>Fractalidad</span><input type="number" min="-10" max="10" data-fp="upscaleFractality" value="${f.upscaleFractality}"></label>
      <label class="field"><span>Motor</span><input type="text" data-fp="upscaleEngine" value="${esc(f.upscaleEngine)}"></label>
      <label class="field"><span>Fuerza de reiluminado</span><input type="number" min="0" max="100" data-fp="relightStrength" value="${f.relightStrength}"></label>
      <label class="field"><span>Fuerza del estilo</span><input type="number" min="0" max="100" data-fp="styleStrength" value="${f.styleStrength}"></label>
      <label class="field"><span>Conservar estructura</span><input type="number" min="0" max="100" data-fp="structureStrength" value="${f.structureStrength}"></label>
      <label class="field"><span>Resolucion (Mystic)</span><input type="text" data-fp="imageResolution" value="${esc(f.imageResolution)}"></label>
      <label class="field"><span>Modelo Mystic</span><input type="text" data-fp="mysticModel" value="${esc(f.mysticModel)}"><span class="hint">realism, fluid, zen…</span></label>
      <label class="field"><span>Detalle creativo</span><input type="number" min="0" max="100" data-fp="creativeDetailing" value="${f.creativeDetailing}"></label>
    </div>
    <h3>Rutas de la API</h3>
    <p class="hint" style="margin-bottom:10px">Freepik reorganiza sus endpoints cada cierto tiempo. Si algo devuelve <b>404</b>, corrige la ruta aqui — no hace falta tocar el programa. Referencia: <a href="https://docs.freepik.com" target="_blank">docs.freepik.com</a></p>
    <div class="grid-3">
      ${[['upscalePath', 'Upscaler'], ['relightPath', 'Relight'], ['stylePath', 'Style transfer'], ['imagePath', 'Generar imagen'], ['videoPath', 'Imagen a video']]
        .map(([k, label]) => `<label class="field"><span>${label}</span><input type="text" data-fp="${k}" value="${esc(f[k] || '')}"></label>`).join('')}
    </div>`;
    }

    /* Estilo */
    document.getElementById('styleBox').innerHTML = `
    <label class="field"><span>Sufijo de estilo para TODAS las imagenes</span><textarea rows="2" data-style="imageSuffix">${esc(s.style.imageSuffix)}</textarea></label>
    <label class="field"><span>Prompt negativo</span><textarea rows="2" data-style="imageNegative">${esc(s.style.imageNegative)}</textarea>
      <span class="hint">Solo lo usan Flux (fal.ai / Replicate). Google Imagen 4 ya no admite prompt negativo y lo ignora.</span></label>
    <label class="field"><span>Sufijo de movimiento para los clips</span><textarea rows="2" data-style="videoSuffix">${esc(s.style.videoSuffix)}</textarea></label>
    <label class="field"><span>Movimiento de labios en los clips</span>
      <select data-style="lipSync">
        <option value="auto"${(s.style.lipSync || 'auto') === 'auto' ? ' selected' : ''}>Automatico — bocas quietas en voz en off, sincronizadas cuando un personaje habla</option>
        <option value="siempre"${s.style.lipSync === 'siempre' ? ' selected' : ''}>Siempre — avisa tambien en planos sin gente</option>
        <option value="nunca"${s.style.lipSync === 'nunca' ? ' selected' : ''}>Nunca — no anadir nada al prompt</option>
      </select>
      <span class="hint">Los modelos de video, si ven una cara, la hacen hablar. En un documental la voz es de un narrador que no esta en pantalla, asi que se les dice expresamente que no muevan la boca. Y cuando quien habla SI es un personaje del plano, se les pasa su frase literal para que los labios cuadren con lo que se va a oir.</span></label>
    <div class="grid-3">
      <label class="field"><span>Relacion de aspecto</span><input type="text" data-style="aspect" value="${esc(s.style.aspect)}"></label>
      <label class="field"><span>Variantes por plano</span><input type="number" min="1" max="4" data-style="variantsPerShot" value="${s.style.variantsPerShot}"></label>
      <label class="field"><span>Carpeta del guion</span>
        <div class="row"><input type="text" data-root="sourceDir" value="${esc(s.sourceDir)}">
        ${NATIVE ? '<button class="small" id="btnPickFolder">Examinar…</button>' : ''}</div></label>
    </div>`;

    /* Montaje */
    const renderLabels = {
        width: 'Ancho', height: 'Alto', fps: 'FPS', crf: 'Calidad CRF (menor = mejor)',
        padStart: 'Silencio antes de la voz (s)', padEnd: 'Silencio despues (s)',
        minShotDuration: 'Duracion minima de plano (s)', transitionDuration: 'Duracion del fundido (s)',
        kenBurnsZoom: 'Zoom de Ken Burns', musicVolume: 'Volumen de la musica (0-1)',
        soundVolume: 'Volumen de los efectos [SONIDO] (0-1)',
        imageFade: 'Fundido entre imagenes del mismo plano (s)',
        paralelo: 'Planos a la vez (0 = automatico)',
    };
    document.getElementById('renderBox').innerHTML = Object.entries(renderLabels).map(([k, label]) => `
    <label class="field"><span>${label}</span><input type="number" step="any" data-render="${k}" value="${s.render[k]}"></label>`).join('') + `
    <label class="field"><span>Formato de salida</span><select data-render="orientation">
      <option value="horizontal" ${s.render.orientation === 'horizontal' ? 'selected' : ''}>Horizontal 16:9 — YouTube</option>
      <option value="vertical" ${s.render.orientation === 'vertical' ? 'selected' : ''}>Vertical 9:16 — Shorts, TikTok, Reels</option>
      <option value="cuadrado" ${s.render.orientation === 'cuadrado' ? 'selected' : ''}>Cuadrado 1:1 — Instagram</option>
      <option value="both" ${s.render.orientation === 'both' ? 'selected' : ''}>Los dos: horizontal + vertical</option>
      <option value="todos" ${s.render.orientation === 'todos' ? 'selected' : ''}>Los tres formatos</option>
    </select><span class="hint">Con varios formatos se entrega un MP4 por cada uno.</span></label>
    <label class="field"><span>Como encajar la imagen</span><select data-render="fit">
      <option value="auto" ${s.render.fit === 'auto' ? 'selected' : ''}>Automatico (recomendado)</option>
      <option value="cover" ${s.render.fit === 'cover' ? 'selected' : ''}>Llenar SIEMPRE recortando</option>
      <option value="blur" ${s.render.fit === 'blur' ? 'selected' : ''}>Entera SIEMPRE + fondo desenfocado</option>
      <option value="pad" ${s.render.fit === 'pad' ? 'selected' : ''}>Entera SIEMPRE + barras lisas</option>
    </select><span class="hint"><b>Automatico</b> hace lo que conviene en cada caso: si el material es
      <b>vertical y el video horizontal, lo RECORTA</b> para que llene la pantalla (rellenar dejaria el
      contenido en una franja central con dos tercios de fondo borroso). Al reves —material horizontal en
      un video vertical— lo deja entero con fondo desenfocado, porque recortando un 16:9 solo queda el 32%
      del ancho y se parte el encuadre. Las capturas de pantalla no se recortan nunca, elijas lo que elijas.</span></label>
    <label class="field"><span>Ritmo</span><select data-render="ritmo">
      ${[['agil', 'Agil — encadenado, para redes y videos cortos'],
         ['normal', 'Normal'],
         ['pausado', 'Pausado — deja respirar, para documental narrado'],
         ['solemne', 'Solemne — mucho aire entre frases']]
        .map(([v, txt]) => `<option value="${v}"${(s.render.ritmo || 'normal') === v ? ' selected' : ''}>${txt}</option>`).join('')}
      </select><span class="hint">Multiplica los silencios que rodean la voz en todos los planos. Es lo que mas
      cambia la sensacion del episodio. Un plano concreto puede llevar los suyos y manda sobre esto.</span></label>
    <label class="field"><span>Transicion</span><select data-render="transition">
      <option value="fade" ${s.render.transition === 'fade' ? 'selected' : ''}>Fundido a negro</option>
      <option value="cut" ${s.render.transition === 'cut' ? 'selected' : ''}>Corte seco</option>
    </select></label>
    <label class="field"><span>Preset x264</span><select data-render="preset">
      ${['veryfast', 'fast', 'medium', 'slow'].map((p) => `<option ${s.render.preset === p ? 'selected' : ''}>${p}</option>`).join('')}
      </select><span class="hint">Solo lo usa libx264. Los codificadores por GPU tienen su propia escala y lo ignoran.</span></label>
    <label class="field"><span>Codificador de video</span>
      <select data-render="encoder" id="selEncoder">
        <option value="auto"${(s.render.encoder || 'auto') === 'auto' ? ' selected' : ''}>Automatico — el mas rapido que mantenga la calidad</option>
      </select>
      <span class="hint" id="hintEncoder">Comprobando que sabe hacer esta maquina…</span></label>
    <label class="field"><span>Efecto Ken Burns</span><select data-render="kenBurns">
      <option value="true" ${s.render.kenBurns ? 'selected' : ''}>Activado</option>
      <option value="false" ${s.render.kenBurns ? '' : 'selected'}>Desactivado</option>
    </select></label>
    <label class="field"><span>Atenuar musica al hablar</span><select data-render="musicDuck">
      <option value="true" ${s.render.musicDuck ? 'selected' : ''}>Si</option>
      <option value="false" ${s.render.musicDuck ? '' : 'selected'}>No</option>
    </select></label>
    <label class="field"><span>Diseno de los rotulos</span>
      <select data-render="rotuloDiseno" id="selDiseno">
        <option value="documental">Documental — dorado con remate, abajo</option>
      </select>
      <span class="hint" id="hintDiseno">El diseno cambia fuente, color, tamano, posicion y efecto de entrada.</span></label>
    <label class="field"><span>Subtitulos con la palabra resaltada</span>
      <select data-render="subResalte">
        <option value="true"${s.render.subResalte !== false ? ' selected' : ''}>Si — la palabra que se dice, marcada</option>
        <option value="false"${s.render.subResalte === false ? ' selected' : ''}>No — subtitulo plano de siempre</option>
      </select>
      <span class="hint">Es lo que funciona en vertical. <b>La sincronia es aproximada</b>: se calcula por la longitud
      de cada palabra, no escuchando el audio, asi que con cifras y siglas se desvia un poco.
      El <span class="mono">.srt</span> normal sigue saliendo aparte para subirlo a YouTube.</span></label>
    <div class="grid-3">
      <label class="field"><span>Color del subtitulo</span><input type="text" data-render="subColor" value="${esc(s.render.subColor || 'FFFFFF')}"></label>
      <label class="field"><span>Color de la palabra activa</span><input type="text" data-render="subColorActivo" value="${esc(s.render.subColorActivo || 'FFD84D')}"></label>
      <label class="field"><span>Palabras a la vez (0 = auto)</span><input type="number" min="0" max="14" data-render="subPalabras" value="${s.render.subPalabras || 0}"></label>
    </div>
    <label class="field"><span>Respetar la zona segura</span>
      <select data-render="zonaSegura">
        <option value="true"${s.render.zonaSegura !== false ? ' selected' : ''}>Si (recomendado)</option>
        <option value="false"${s.render.zonaSegura === false ? ' selected' : ''}>No, pegado al borde</option>
      </select>
      <span class="hint">Las apps tapan parte del video con su interfaz: en vertical, TikTok se come el 20% de abajo
      y YouTube el 10% de arriba. Los rotulos y los subtitulos se apartan de ahi para que se lean.</span></label>
    <label class="field"><span>Transicion entre las imagenes de un mismo plano</span>
      <select data-render="imageTransition">
        ${[['fade','Fundido'],['dissolve','Disolucion'],['fadeblack','Por negro'],['fadewhite','Por blanco'],
           ['wipeleft','Barrido a la izquierda'],['wiperight','Barrido a la derecha'],
           ['slideleft','Deslizar izquierda'],['slideright','Deslizar derecha'],
           ['circleopen','Circulo que abre'],['circleclose','Circulo que cierra'],
           ['smoothleft','Suave izquierda'],['smoothright','Suave derecha'],['pixelize','Pixelado']]
          .map(([v,t])=>`<option value="${v}"${(s.render.imageTransition||'fade')===v?' selected':''}>${t}</option>`).join('')}
      </select></label>
    <div class="grid-3">
      <label class="field"><span>Careta de cabecera (opcional)</span><input type="text" data-render="careta" value="${esc(s.render.careta || '')}" placeholder="ruta al mp4, o vacio"></label>
      <label class="field"><span>Careta de cierre (opcional)</span><input type="text" data-render="cierre" value="${esc(s.render.cierre || '')}" placeholder="ruta al mp4, o vacio"></label>
      <label class="field"><span>Sonoridad objetivo (LUFS)</span><input type="number" step="1" min="-30" max="-6" data-render="loudnormI" value="${s.render.loudnormI || -14}"></label>
    </div>
    <span class="hint">Las caretas se pegan <b>al final del todo</b>, cuando el episodio ya esta montado con sus
    rotulos y subtitulos: asi no hay que desplazar ningun tiempo. Se adaptan solas a la resolucion y a los fps,
    y si no traen audio se les pone silencio. Son <b>opcionales</b>: en blanco, todo funciona como antes.</span>
    <label class="field"><span>Fuente de los rotulos</span><input type="text" data-render="titleFont" value="${esc(s.render.titleFont)}"></label>
    <label class="field"><span>Fuente de los subtitulos</span><input type="text" data-render="subtitleFont" value="${esc(s.render.subtitleFont)}"></label>`;

    // Si hay clave de ElevenLabs, las voces se cargan solas: obligar a pulsar un
    // boton para ver un desplegable que ya podia estar lleno es una trampa.
    if (state.keys && state.keys.elevenlabs && state.keys.elevenlabs.present && !state.voices.length && !cargandoVoces) {
        cargarVoces(true);
    } else {
        renderVoiceList();
    }

    const pickFolder = document.getElementById('btnPickFolder');
    if (pickFolder) {
        pickFolder.onclick = async () => {
            const dir = await window.appNativa.pickFolder();
            if (dir) {
                document.querySelector('[data-root="sourceDir"]').value = dir;
            }
        };
    }

    if (state.voices.length) {
        renderVoiceList();
    }
}

let cargandoVoces = false;

async function cargarVoces(silencioso) {
    const boton = document.getElementById('btnLoadVoices');
    if (cargandoVoces) { return; }
    cargandoVoces = true;
    boton.disabled = true;
    const textoOriginal = boton.textContent;
    boton.textContent = 'Cargando…';
    try {
        const data = await get('/voices');
        state.voices = data.voices || [];
        state.voiceCounts = data.counts || null;
        renderVoiceList();
        if (!state.voices.length && !silencioso) {
            toast(data.warning || 'ElevenLabs no ha devuelto ninguna voz.', 'err');
        } else if (state.voices.length && !silencioso) {
            toast(state.voices.length + ' voces cargadas', 'ok');
        }
    } catch (err) {
        renderVoiceList();
        if (!silencioso) { fail(err); }
    }
    boton.disabled = false;
    boton.textContent = textoOriginal;
    cargandoVoces = false;
}

document.getElementById('btnLoadVoices').onclick = () => cargarVoces(false);

function renderVoiceList() {
    const sel = document.getElementById('voiceSelect');
    if (!state.voices.length) {
        // Un desplegable vacio no dice nada. Se explica por que lo esta.
        const hayClave = state.keys && state.keys.elevenlabs && state.keys.elevenlabs.present;
        sel.innerHTML = '<option value="">'
            + (hayClave
                ? '— pulsa "Cargar voces de ElevenLabs" —'
                : '— primero pon tu clave de ElevenLabs arriba —')
            + '</option>';
        return;
    }
    sel.innerHTML = '<option value="">— elige la voz del narrador —</option>' + state.voices.map((v) => {
        const tags = Object.values(v.labels || {}).join(', ');
        const marca = v.mine ? '★ MIA · ' : (v.spanish ? '[ES] ' : '');
        return `<option value="${v.id}" ${state.settings.voice.elevenVoiceId === v.id ? 'selected' : ''}>${marca}${esc(v.name)}${tags ? ' — ' + esc(tags) : ''}</option>`;
    }).join('');
    const nota = document.getElementById('voiceNote');
    if (nota) {
        const c = state.voiceCounts;
        nota.innerHTML = c
            ? `${c.total} voces · ${c.mine} tuyas · ${c.spanish} marcadas como espanol. `
              + 'Ordenadas: primero las tuyas, luego las de espanol, luego las de narracion.<br>'
              + '<b>Cualquier voz habla espanol</b> con el modelo multilingue, pero las marcadas [ES] suenan mas nativas.'
            : '';
    }

    sel.onchange = () => {
        state.settings.voice.elevenVoiceId = sel.value;
        const voice = state.voices.find((v) => v.id === sel.value);
        if (voice && voice.preview) {
            document.getElementById('voicePreview').src = voice.preview;
        }
    };
}

/* ================================================ IA LOCAL Y ALTERNATIVAS == */

let iaLocalCache = null;

async function pintarIaLocal() {
    const caja = document.getElementById('localAiBox');
    if (!caja) { return; }
    caja.innerHTML = '<div class="empty">Buscando servicios en tu ordenador…</div>';
    try {
        const d = await get('/local-ai');
        iaLocalCache = d;
        const compat = (state.settings && state.settings.compat) || {};
        const estado = {};
        (d.servicios || []).forEach((s) => { estado[s.id] = s; });

        const fila = (c) => {
            const st = estado[c.id];
            const marca = c.local
                ? (st && st.ok ? '<span class="chip ok">funcionando</span>' : '<span class="chip warn">parado</span>')
                : (state.keys && state.keys[c.id] && state.keys[c.id].present
                    ? '<span class="chip ok">con clave</span>' : '<span class="chip">sin clave</span>');
            const g = compat[c.id] || {};
            return `
        <div class="panel" style="margin:0 0 10px;padding:12px">
          <div class="row" style="margin-bottom:8px">
            <b>${esc(c.name)}</b> ${marca}
            ${c.vision ? '<span class="chip">ve imagenes</span>' : ''}
            <span class="spacer"></span>
            ${st && st.ok && st.modelos && st.modelos.length ? `<span class="pill">${st.modelos.length} modelos</span>` : ''}
            <button class="small" data-modelos="${esc(c.id)}">Ver modelos</button>
          </div>
          <div class="grid-2">
            <label class="field"><span>Direccion</span>
              <input type="text" data-compat="${esc(c.id)}|baseUrl" value="${esc(g.baseUrl || c.baseUrl || '')}"></label>
            <label class="field"><span>Modelo</span>
              <input type="text" data-compat="${esc(c.id)}|model" value="${esc(g.model || c.model || '')}" placeholder="${esc(c.model || 'el que tengas cargado')}"></label>
          </div>
          ${c.nota ? `<p class="hint">${esc(c.nota)}</p>` : ''}
          ${st && !st.ok && c.local ? `<p class="hint" style="color:var(--warn)">${esc(st.motivo || '')}. ${esc(c.alta || '')}</p>` : ''}
          <div id="modelos-${esc(c.id)}"></div>
        </div>`;
        };

        const locales = (d.catalogo || []).filter((c) => c.local);
        const nube = (d.catalogo || []).filter((c) => !c.local);
        const medios = (d.servicios || []).filter((s) => ['automatic1111', 'comfyui', 'piper'].includes(s.id));

        caja.innerHTML = `
      <p class="hint" style="margin-bottom:14px">
        Lo que corre en <b>tu ordenador</b> es gratis, funciona sin internet y no manda nada a nadie.
        A cambio va mas lento y la calidad depende del modelo que cargues.
        Sirve de sobra para maquetar y ver como queda antes de gastar en la nube.
      </p>
      <div class="tag">En tu ordenador — texto y vision</div>
      ${locales.map(fila).join('')}
      <div class="tag">En tu ordenador — imagen y voz</div>
      ${medios.map((m) => `<div class="row" style="margin-bottom:6px">
        ${m.ok ? '<span class="chip ok">funcionando</span>' : '<span class="chip warn">parado</span>'}
        <b>${esc(m.name)}</b>
        <span class="hint">${esc(m.ok ? (m.baseUrl || '') : (m.motivo || ''))}</span>
      </div>`).join('')}
      <div class="grid-2" style="margin-top:10px">
        <label class="field"><span>Stable Diffusion WebUI — direccion</span>
          <input type="text" data-lm="a1111Url" value="${esc((state.settings.localMedia || {}).a1111Url || '')}"></label>
        <label class="field"><span>ComfyUI — direccion</span>
          <input type="text" data-lm="comfyUrl" value="${esc((state.settings.localMedia || {}).comfyUrl || '')}"></label>
        <label class="field"><span>Piper — ruta de piper.exe</span>
          <input type="text" data-lm="piperExe" value="${esc((state.settings.localMedia || {}).piperExe || '')}"></label>
        <label class="field"><span>Piper — fichero de voz (.onnx)</span>
          <input type="text" data-lm="piperVoice" value="${esc((state.settings.localMedia || {}).piperVoice || '')}"></label>
      </div>
      <div class="tag" style="margin-top:16px">Alternativas en la nube</div>
      ${nube.map(fila).join('')}`;

        caja.querySelectorAll('[data-modelos]').forEach((b) => {
            b.onclick = async () => {
                const id = b.dataset.modelos;
                const destino = document.getElementById('modelos-' + id);
                b.disabled = true;
                destino.innerHTML = '<div class="hint">Preguntando…</div>';
                try {
                    const r = await post('/local-ai/models', { id });
                    destino.innerHTML = r.modelos.length
                        ? '<div class="tag">Disponibles (pulsa para usar)</div><div class="row">'
                          + r.modelos.map((m) => `<button class="small" data-usar="${esc(id)}|${esc(m)}">${esc(m)}</button>`).join('')
                          + '</div>'
                        : '<div class="hint">Ese servicio no ha devuelto ningun modelo.</div>';
                    destino.querySelectorAll('[data-usar]').forEach((x) => {
                        x.onclick = () => {
                            const [sid, modelo] = x.dataset.usar.split('|');
                            const campo = caja.querySelector('[data-compat="' + CSS.escape(sid + '|model') + '"]');
                            if (campo) { campo.value = modelo; }
                            toast('Modelo elegido: ' + modelo + ' (guarda los ajustes)', 'ok');
                        };
                    });
                } catch (err) {
                    destino.innerHTML = '<div class="hint" style="color:var(--warn)">' + esc(err.message.split('\n')[0]) + '</div>';
                }
                b.disabled = false;
            };
        });
    } catch (err) {
        caja.innerHTML = '<div class="empty">' + esc(err.message) + '</div>';
    }
}

document.getElementById('btnSaveSettings').onclick = async () => {
    const patch = { providers: {}, models: {}, style: {}, render: {}, freepik: {}, languages: {}, gasto: {}, voice: { elevenVoiceId: state.settings.voice.elevenVoiceId } };

    document.querySelectorAll('[data-lang]').forEach((el) => { patch.languages[el.dataset.lang] = el.value; });
    document.querySelectorAll('[data-gasto]').forEach((el) => { patch.gasto[el.dataset.gasto] = Number(el.value) || 0; });
    const subs = Array.from(document.querySelectorAll('[data-sub]:checked')).map((el) => el.dataset.sub);
    patch.languages.subtitles = subs.length ? subs : [patch.languages.audio || 'es'];

    document.querySelectorAll('[data-provider]').forEach((el) => { patch.providers[el.dataset.provider] = el.value; });
    patch.compat = {};
    document.querySelectorAll('[data-compat]').forEach((el) => {
        const [id, campo] = el.dataset.compat.split('|');
        patch.compat[id] = patch.compat[id] || {};
        patch.compat[id][campo] = el.value.trim();
    });
    patch.localMedia = {};
    document.querySelectorAll('[data-lm]').forEach((el) => {
        patch.localMedia[el.dataset.lm] = el.value.trim();
    });

    document.querySelectorAll('[data-fp]').forEach((el) => {
        patch.freepik[el.dataset.fp] = el.type === 'number' ? Number(el.value) : el.value.trim();
    });
    document.querySelectorAll('[data-model]').forEach((el) => { patch.models[el.dataset.model] = el.value.trim(); });
    document.querySelectorAll('[data-style]').forEach((el) => {
        patch.style[el.dataset.style] = el.type === 'number' ? Number(el.value) : el.value;
    });
    document.querySelectorAll('[data-voice]').forEach((el) => {
        patch.voice[el.dataset.voice] = el.type === 'number' ? Number(el.value) : el.value;
    });
    document.querySelectorAll('[data-render]').forEach((el) => {
        let value = el.value;
        if (el.type === 'number') { value = Number(value); }
        else if (value === 'true' || value === 'false') { value = value === 'true'; }
        patch.render[el.dataset.render] = value;
    });
    const root = document.querySelector('[data-root="sourceDir"]');
    if (root) { patch.sourceDir = root.value.trim(); }

    try {
        state.settings = await post('/settings', patch);
        document.getElementById('saveHint').textContent = 'Guardado a las ' + new Date().toLocaleTimeString();
        toast('Ajustes guardados', 'ok');
    } catch (err) { fail(err); }
};

/* ---------------------------------------------------------------- arranque -- */

(async function boot() {
    try {
        state.languages = await get('/languages');
    } catch (err) { state.languages = [{ code: 'es', name: 'Espanol (Espana)' }]; }
    try {
        const health = await get('/health');
        if (!health.features || !health.features.includes('voice-training')) {
            toast('ATENCION: hay una version antigua del programa ocupando el puerto. Cierra todas las ventanas de Generador de Contenido y vuelve a abrirlo.', 'err');
        }
    } catch (err) { /* servidor muy antiguo o arrancando */ }
    try {
        await loadSettings();
    } catch (err) { fail(err); }
    await loadProject(false);
    await loadJobs();
    connectEvents();
})();
