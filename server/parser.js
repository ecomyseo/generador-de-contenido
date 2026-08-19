/**
 * parser.js — convierte los guiones .md del kit en una estructura de planos.
 *
 * Formato esperado (01_GUION_YOUTUBE.md):
 *   # EPISODIO 1 — TITULO
 *   **~15 min · Libro I · subtitulo**
 *   ### Bloque 1 — nombre — 1:30
 *   [MUSICA] ... / [IMAGEN IA] ... / [VOZ] ... / [ROTULO] ... / [ESCENA] ...
 *
 * Cada [IMAGEN IA] abre un PLANO. Todo lo que viene detras (voz, rotulos,
 * escena, musica) pertenece a ese plano hasta el siguiente [IMAGEN IA].
 * La duracion del plano la marcara despues el audio de la narracion.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');

const TAGS = {
    'IMAGEN IA': 'image',
    // En los videos de ayuda el plano NO se genera: es una captura real del
    // programa que el usuario tiene que hacer. Abre plano igual que [IMAGEN IA].
    'CAPTURA': 'capture',
    // Imagen REAL sacada de la pagina web de origen. Lleva el numero de la
    // imagen dentro del catalogo que se le enseno a la IA.
    'IMAGEN WEB': 'webimage',
    'PANTALLA': 'capture',
    'VOZ': 'voice',
    'RÓTULO': 'title',
    'ROTULO': 'title',
    'MÚSICA': 'music',
    'MUSICA': 'music',
    'ESCENA': 'scene',
    'ESCENA SONORA': 'scene',
    'SONIDO': 'sound',
    'DECIR FECHA': 'title',
    /* Podcast conversacional: la sintonia es la musica de cabecera y cierre;
       la cortinilla, el golpe corto que separa secciones. No son lo mismo que
       [MUSICA] (lecho de fondo) ni que [SONIDO] (efecto puntual). */
    'SINTONÍA': 'sintonia',
    'SINTONIA': 'sintonia',
    'CABECERA': 'sintonia',
    'CORTINILLA': 'cortinilla',
    'RÁFAGA': 'cortinilla',
    'RAFAGA': 'cortinilla',
};

/* Marcador con instrucciones detras de un guion: "[SINTONÍA — 15 s, baja]".
   Se admite el guion largo, el corto y los dos puntos. */
const TAG_LIBRE_RE = /^\[([A-ZÁÉÍÓÚÑ ]+)\s*[—–:-]?\s*([^\]]*)\]\s*(.*)$/;

/* Dialogo de podcast: "**BRUNO:** texto".
   Es como escriben los guiones conversacionales las demas IAs y como se leen
   en voz alta. Equivale a [VOZ:BRUNO], pero nadie escribe eso a mano. */
const DIALOGO_RE = /^\*\*\s*([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ0-9 _.-]{0,30}?)\s*:?\s*\*\*\s*:?\s*(.*)$/;

/* La etiqueta admite un hablante detras de dos puntos: [VOZ:ANA].
   El nombre va DENTRO del corchete y con su propio grupo, para que el resto de
   marcadores (que no llevan hablante) sigan casando igual que antes. */
const TAG_RE = /^\[([A-ZÁÉÍÓÚÑ ]+)(?::([A-Z0-9_\-]{1,24}))?\]\s*(.*)$/;

/* ------------------------------------------------------------------ utils -- */

function readIfExists(file) {
    // `file` puede venir null cuando el kit no trae ese documento.
    return file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

function slug(text) {
    return String(text || '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/* --------------------------------------------------------------- guion md -- */

/**
 * Trocea el markdown de un guion en episodios -> secciones -> beats.
 */
function parseScript(markdown) {
    const episodes = [];
    const lines = markdown.split(/\r?\n/);

    let episode = null;
    let section = null;
    let lastBeat = null;

    const pushSection = (title) => {
        if (!episode) {
            return;
        }
        section = { title: title.trim(), beats: [] };
        episode.sections.push(section);
        lastBeat = null;
    };

    for (const rawLine of lines) {
        const line = rawLine.trimEnd();

        /* Uno, dos o tres almohadillas: los kits escritos con otras IAs usan
           "## EPISODIO" tan a menudo como "# EPISODIO", y exigir una sola hacia
           que el guion de podcast entero se leyera como vacio. */
        const epMatch = line.match(/^#{1,3}\s+EPISODIO\s+(\d+)\s*[—–:.-]\s*(.+)$/i);
        if (epMatch) {
            episode = {
                n: parseInt(epMatch[1], 10),
                title: epMatch[2].trim(),
                subtitle: '',
                sections: [],
            };
            episodes.push(episode);
            section = null;
            lastBeat = null;
            continue;
        }

        if (!episode) {
            continue;
        }

        const secMatch = line.match(/^###\s+(.+)$/);
        if (secMatch) {
            pushSection(secMatch[1]);
            continue;
        }

        // Subtitulo del episodio: **~15 min · Libro I · ...**
        const subMatch = line.match(/^\*\*(~?\d+\s*min.+)\*\*$/);
        if (subMatch && !episode.subtitle) {
            episode.subtitle = subMatch[1].replace(/\*/g, '').trim();
            continue;
        }

        /* "**BRUNO:** texto" -> beat de voz con hablante. Se prueba ANTES que
           los marcadores porque empieza por asterisco, no por corchete. */
        const dialogo = line.match(DIALOGO_RE);
        if (dialogo && dialogo[2].trim()) {
            if (!section) {
                pushSection('Conversacion');
            }
            lastBeat = {
                kind: 'voice',
                tag: 'VOZ',
                speaker: dialogo[1].trim().replace(/\s+/g, '_').toUpperCase(),
                text: dialogo[2].trim(),
            };
            section.beats.push(lastBeat);
            continue;
        }

        let tagMatch = line.match(TAG_RE);
        /* Si no casa el marcador estricto, se prueba el que admite
           instrucciones dentro: "[SINTONÍA — 15 s, baja y queda de fondo]". */
        if (!tagMatch) {
            const libre = line.match(TAG_LIBRE_RE);
            if (libre && TAGS[libre[1].trim()]) {
                tagMatch = [libre[0], libre[1], null,
                    [libre[2], libre[3]].filter(Boolean).join(' ').trim()];
            }
        }
        if (tagMatch) {
            const tagName = tagMatch[1].trim();
            const kind = TAGS[tagName];
            if (!kind) {
                continue;
            }
            if (!section) {
                pushSection('Intro');
            }
            lastBeat = {
                kind, tag: tagName,
                speaker: (tagMatch[2] || '').trim() || null,
                text: tagMatch[3].trim(),
            };
            section.beats.push(lastBeat);
            continue;
        }

        // Continuacion de un beat multilinea.
        if (lastBeat && line.trim() && !line.startsWith('#') && !line.startsWith('---') && !line.startsWith('**')) {
            lastBeat.text += ' ' + line.trim();
            continue;
        }
        if (!line.trim()) {
            lastBeat = null;
        }
    }

    return episodes;
}

/* ------------------------------------------------- prompts de imagen (03) -- */

function parseImagePrompts(markdown) {
    const map = {}; // "1.3" -> prompt
    if (!markdown) {
        return map;
    }
    const re = /^\*\*(\d+)\.(\d+)\*\*\s*\n```\s*\n([\s\S]*?)\n```/gm;
    let m;
    while ((m = re.exec(markdown)) !== null) {
        map[`${m[1]}.${m[2]}`] = m[3].trim();
    }
    return map;
}

/* -------------------------------------------------- prompts de video (04) -- */

function parseVideoPrompts(markdown) {
    const map = {}; // "1.3" -> {camera, duration, prompt}
    if (!markdown) {
        return map;
    }
    const re = /^\*\*Plano\s+(\d+)\.(\d+)\*\*\s*[—–-]\s*(.+?)\s*\n```\s*\n([\s\S]*?)\n```/gm;
    let m;
    while ((m = re.exec(markdown)) !== null) {
        const meta = m[3];
        const durMatch = meta.match(/(\d+(?:[.,]\d+)?)\s*s\b/);
        map[`${m[1]}.${m[2]}`] = {
            camera: meta.replace(/^cámara:\s*/i, '').trim(),
            duration: durMatch ? parseFloat(durMatch[1].replace(',', '.')) : null,
            prompt: m[4].trim(),
        };
    }
    return map;
}

/* -------------------------------------------------- titulos YouTube (05) -- */

function parseSeoTitles(markdown) {
    const out = {};
    if (!markdown) {
        return out;
    }
    const re = /^\s*(\d+)\.\s*«(.+?)»\s*$/gm;
    let m;
    while ((m = re.exec(markdown)) !== null) {
        out[parseInt(m[1], 10)] = m[2].trim();
    }
    return out;
}

/**
 * Sintonias y cortinillas de un podcast, con la posicion donde van.
 *
 * Se anota tras QUE bloque de voz aparece cada una: sin eso, al montar habria
 * que adivinar donde encaja la cabecera y donde el corte entre secciones, y una
 * cortinilla en mitad de una frase suena fatal.
 */
function marcasSonoras(episodio) {
    const salida = [];
    let indiceVoz = -1;
    for (const seccion of (episodio.sections || [])) {
        for (const beat of (seccion.beats || [])) {
            if (beat.kind === 'voice') {
                indiceVoz += 1;
            } else if (beat.kind === 'sintonia' || beat.kind === 'cortinilla') {
                salida.push({
                    tipo: beat.kind,
                    // -1 = antes de que hable nadie (la cabecera del programa).
                    trasVoz: indiceVoz,
                    indicacion: beat.text || '',
                });
            }
        }
    }
    return salida;
}

/* ------------------------------------------------------ construir planos -- */

/**
 * De los beats de un episodio saca la lista de planos (shots).
 */
function buildShots(episode, imagePrompts, videoPrompts) {
    const shots = [];
    let current = null;
    let ordinal = 0;
    // Beats que aparecen antes del primer [IMAGEN IA] del episodio (tipicamente
    // un [MUSICA] de arranque). Se vuelcan en el primer plano real; nunca crean
    // un plano fantasma sin imagen.
    const pending = [];

    /**
     * Trocea la peticion de captura. Se le pide a la IA que la escriba como
     *   Pantalla: … | Se debe ver: … | Como llegar: …
     * pero si no respeta el formato, todo el texto queda como descripcion.
     */
    const parseCapture = (text) => {
        const t = String(text || '').trim();
        const campo = (etiquetas) => {
            const re = new RegExp('(?:' + etiquetas + ')\s*:\s*([^|]+)', 'i');
            const m = t.match(re);
            return m ? m[1].trim() : '';
        };
        const pantalla = campo('pantalla|screen|donde');
        const verse = campo('se debe ver|debe verse|visible|que se ve');
        const llegar = campo('como llegar|ruta|navegacion|acceso');
        return {
            screen: pantalla || t.split('|')[0].trim(),
            mustShow: verse,
            howTo: llegar,
            full: t,
        };
    };

    const open = (sectionTitle, imagePrompt) => {
        ordinal += 1;
        const key = `${episode.n}.${ordinal}`;
        const vid = videoPrompts[key] || {};
        current = {
            id: `ep${String(episode.n).padStart(2, '0')}_s${String(ordinal).padStart(2, '0')}`,
            n: ordinal,
            key,
            section: sectionTitle,
            imagePrompt: imagePrompts[key] || imagePrompt || '',
            videoPrompt: vid.prompt || imagePrompts[key] || imagePrompt || '',
            camera: vid.camera || '',
            suggestedDuration: vid.duration || null,
            kind: 'ai-image',      // 'ai-image' | 'screenshot' | 'web-image'
            webImageIndex: null,   // numero de imagen de la pagina de origen
            capture: null,         // peticion de captura, si es de pantalla
            narration: [],
            speakers: [],          // quien dice cada bloque, en paralelo a narration
            titles: [],
            scene: '',
            music: '',
            sound: '',           // [SONIDO]: efecto que se genera y se mezcla
            soundFile: null,
            marcas: [],          // sintonias y cortinillas de este bloque (podcast)
            /* assets — se rellenan al generar */
            images: [],
            selectedImage: null,
            videos: [],
            selectedVideo: null,
            voiceFile: null,
            voiceDuration: 0,
            duration: null,
            locked: false,
            notes: '',
        };
        shots.push(current);
    };

    const apply = (shot, beat) => {
        if (beat.kind === 'voice') {
            shot.narration.push(beat.text);
            /* `speakers` va en paralelo a `narration`: mismo indice, mismo
               bloque. Se guarda siempre, aunque no haya reparto, para que el
               indice nunca se desalinee al anadir o quitar personajes. */
            shot.speakers.push(beat.speaker || null);
        } else if (beat.kind === 'title') {
            shot.titles.push(beat.text);
        } else if (beat.kind === 'scene') {
            shot.scene = shot.scene ? shot.scene + ' ' + beat.text : beat.text;
        } else if (beat.kind === 'music') {
            shot.music = beat.text;
        } else if (beat.kind === 'sound') {
            /* [SONIDO] NO es lo mismo que [MUSICA]: es un efecto concreto que
               se genera y se mezcla bajo la voz de ese plano. Antes los dos
               caian en `shot.music` y el efecto se perdia. */
            shot.sound = shot.sound ? shot.sound + '. ' + beat.text : beat.text;
        }
    };

    /* En un PODCAST CONVERSACIONAL no hay marcadores de imagen: el guion son
       intervenciones con nombre separadas por sintonias y cortinillas. Sin esto,
       las 142 intervenciones de un episodio caian TODAS en un unico plano de
       cinco mil palabras, imposible de editar y de locutar por partes.
       Aqui cada sintonia o cortinilla abre bloque, que es justo como esta
       estructurado el programa. */
    const todosLosBeats = episode.sections.flatMap((s) => s.beats);
    const esConversacion = !todosLosBeats.some(
        (b) => b.kind === 'image' || b.kind === 'capture' || b.kind === 'webimage')
        && todosLosBeats.some((b) => b.kind === 'sintonia' || b.kind === 'cortinilla');

    for (const section of episode.sections) {
        for (const beat of section.beats) {
            /* Bloque nuevo de podcast. La sintonia y la cortinilla se guardan
               en el plano para poder montarlas luego en su sitio. */
            if (esConversacion && (beat.kind === 'sintonia' || beat.kind === 'cortinilla')) {
                if (current && !current.narration.length) {
                    // Dos marcas seguidas (entrada + subida de sintonia): se
                    // anota en el bloque que ya hay en vez de abrir otro vacio.
                    current.marcas.push({ tipo: beat.kind, indicacion: beat.text });
                    continue;
                }
                open(section.title, '');
                current.kind = 'audio';
                current.marcas.push({ tipo: beat.kind, indicacion: beat.text });
                continue;
            }
            if (beat.kind === 'image' || beat.kind === 'capture' || beat.kind === 'webimage') {
                open(section.title, beat.text);
                if (beat.kind === 'webimage') {
                    /* La IA elige que imagen de la pagina va en cada plano y la
                       nombra por su numero. Aqui solo se anota: el fichero se
                       asigna despues, cuando ya estan descargadas. */
                    const n = parseInt(String(beat.text).match(/\d+/), 10);
                    current.kind = 'web-image';
                    current.webImageIndex = Number.isFinite(n) ? n : null;
                    current.webImageNota = String(beat.text).replace(/^\s*\d+\s*[-—:.]?\s*/, '').trim();
                    current.imagePrompt = '';
                    current.videoPrompt = '';
                }
                if (beat.kind === 'capture') {
                    // Plano de captura: no hay nada que generar con IA. Lo que
                    // hay es una PETICION para el usuario.
                    current.kind = 'screenshot';
                    current.capture = parseCapture(beat.text);
                    current.imagePrompt = '';
                    current.videoPrompt = '';
                    current.camera = '';
                }
                while (pending.length) {
                    apply(current, pending.shift());
                }
                continue;
            }
            if (!current) {
                pending.push(beat);
                continue;
            }
            apply(current, beat);
        }
    }

    // Si el episodio no tuviera ni un solo [IMAGEN IA], creamos un plano
    // contenedor para no perder la narracion.
    if (!shots.length && pending.length) {
        open(episode.sections[0] ? episode.sections[0].title : 'Intro', '');
        while (pending.length) {
            apply(current, pending.shift());
        }
    }

    return shots;
}

/* ---------------------------------------------------------------- import -- */

/**
 * Lee la carpeta del kit y devuelve el proyecto completo listo para producir.
 */
/**
 * Lista todos los .md de una carpeta, entrando en las subcarpetas.
 *
 * Hace falta porque los kits escritos con OTRAS IAs no vienen planos: llegan
 * en subcarpetas (01_YOUTUBE/, 02_PODCAST/...) y con sufijos de temporada
 * (01_GUION_YOUTUBE_T2.md). Buscar por nombre exacto fallaba con todos ellos.
 */
function listarMarkdown(dir, profundidad = 0) {
    const salida = [];
    if (profundidad > 3 || !fs.existsSync(dir)) {
        return salida;
    }
    for (const nombre of fs.readdirSync(dir)) {
        const completo = path.join(dir, nombre);
        let st;
        try {
            st = fs.statSync(completo);
        } catch (err) {
            continue;   // enlace roto o sin permisos
        }
        if (st.isDirectory()) {
            salida.push(...listarMarkdown(completo, profundidad + 1));
        } else if (/\.(md|markdown|txt)$/i.test(nombre)) {
            salida.push(completo);
        }
    }
    return salida;
}

/**
 * Localiza cada documento del kit por PATRON, no por nombre exacto.
 *
 * Se prefiere el fichero mas especifico: entre `01_GUION_YOUTUBE.md` y
 * `01_GUION_YOUTUBE_T2.md` gana el segundo si es mas nuevo, porque suele ser la
 * version corregida. Ante empate, el mas grande: un kit a medias es mas pequeno.
 */
function localizarKit(sourceDir) {
    const todos = listarMarkdown(sourceDir);
    const elegir = (re, excluir) => {
        const cand = todos.filter((f) => {
            const base = path.basename(f);
            return re.test(base) && (!excluir || !excluir.test(base));
        });
        if (!cand.length) { return null; }
        return cand.sort((a, b) => {
            const sa = fs.statSync(a);
            const sb = fs.statSync(b);
            return (sb.mtimeMs - sa.mtimeMs) || (sb.size - sa.size);
        })[0];
    };

    /* Un kit puede ser SOLO un podcast conversacional: un unico .md con
       "**NOMBRE:**" y [SINTONÍA]. Ahi no hay guion de video que buscar, y el
       propio podcast hace de documento principal. */
    const esConversacional = (f) => {
        try {
            const t = fs.readFileSync(f, 'utf8').slice(0, 20000);
            // Dos senales juntas: hablantes en negrita Y estructura sonora.
            // Una sola daria falsos positivos con cualquier markdown en negrita.
            return DIALOGO_RE.test(t.split(/\r?\n/).find((l) => DIALOGO_RE.test(l)) || '')
                && /\[(SINTON[ÍI]A|CORTINILLA|CABECERA)/i.test(t);
        } catch (err) {
            return false;
        }
    };
    const conversacional = todos.find(esConversacional);

    return {
        youtube: elegir(/^0?1[_-].*(guion|script).*(youtube|video)|^.*guion.*youtube/i)
            || elegir(/guion.*\.md$/i, /podcast/i)
            // Sin guion de video, manda el podcast conversacional.
            || conversacional,
        podcast: elegir(/podcast/i) || conversacional,
        conversacional: Boolean(conversacional),
        images: elegir(/prompts?.*(imagen|image)/i),
        videos: elegir(/prompts?.*(video|víde)/i),
        bible: elegir(/biblia|bible|produccion|producción/i),
    };
}

/* ------------------------------------------------------- varios episodios -- */

/** El fichero que marca "esta subcarpeta es un kit aparte". Lo escribe la importacion. */
const MARCA_KIT = '_kit.json';

/**
 * Adivina el numero de episodio a partir del NOMBRE de una carpeta o fichero.
 *
 * Hace falta porque los kits escritos con otras IAs casi nunca numeran bien la
 * cabecera: veinte kits distintos y los veinte empiezan por "# EPISODIO 1".
 * El numero de verdad esta en el nombre: LA_OTRA_LINEA_EP02, T2E05, capitulo-3.
 *
 * Devuelve null si no hay nada claro. Adivinar mal es peor que no adivinar: el
 * numero acaba decidiendolo quien importa.
 */
function numeroDesdeNombre(nombre) {
    const n = String(nombre || '');
    /* El separador se escribe a mano y NO con \b, porque el guion bajo cuenta
       como letra: en "LA_OTRA_LINEA_EP02" no hay ningun limite de palabra
       delante de "EP" y \bEP no encuentra nada. Es justo el nombre de carpeta
       que usan los kits reales. */
    const sep = '(?:^|[^A-Za-z0-9])';
    const fin = '(?![0-9])';
    const patrones = [
        new RegExp(`${sep}T\\d{1,2}[ _-]?E(\\d{1,3})${fin}`, 'i'),          // T2E05
        new RegExp(`${sep}EPISODIO[ _-]?(\\d{1,3})${fin}`, 'i'),
        new RegExp(`${sep}EP(?:IS)?[ _-]?(\\d{1,3})${fin}`, 'i'),           // EP02, EPIS_2
        new RegExp(`${sep}CAP(?:ITULO|[IÍ]TULO)?[ _-]?(\\d{1,3})${fin}`, 'i'),
        new RegExp(`${sep}PARTE[ _-]?(\\d{1,3})${fin}`, 'i'),
    ];
    for (const re of patrones) {
        const m = n.match(re);
        if (m) {
            const v = Number(m[1]);
            // Un "EP2026" es un ano, no un episodio.
            if (v >= 1 && v <= 300) {
                return v;
            }
        }
    }
    return null;
}

/**
 * Todas las carpetas de `sourceDir` marcadas como kit independiente.
 *
 * OJO: solo se parte en varios kits si hay MARCAS explicitas. Un kit normal
 * viene repartido en subcarpetas (01_YOUTUBE/, 02_PODCAST/) y trocearlo por
 * carpetas romperia todos los que ya funcionan. La marca la pone la propia
 * importacion cuando anades un episodio a un proyecto que ya existe.
 */
function kitsMarcados(sourceDir) {
    const salida = [];
    if (!fs.existsSync(sourceDir)) {
        return salida;
    }
    for (const nombre of fs.readdirSync(sourceDir).sort()) {
        const carpeta = path.join(sourceDir, nombre);
        try {
            if (!fs.statSync(carpeta).isDirectory()) { continue; }
        } catch (err) { continue; }
        const marca = path.join(carpeta, MARCA_KIT);
        if (!fs.existsSync(marca)) { continue; }
        let datos = {};
        try {
            datos = JSON.parse(fs.readFileSync(marca, 'utf8'));
        } catch (err) { /* marca ilegible: se usa lo que se pueda deducir */ }
        salida.push({
            carpeta,
            episodio: Number(datos.episodio) || numeroDesdeNombre(nombre) || null,
            nombre: datos.nombre || nombre,
        });
    }
    return salida;
}

function importProject(sourceDir) {
    /* Un proyecto puede tener VARIOS kits, uno por episodio, cada uno importado
       en un momento distinto desde una IA distinta. Se lee cada uno por su
       cuenta y se juntan los episodios. */
    const marcados = kitsMarcados(sourceDir);
    if (marcados.length) {
        return unirKits(marcados, sourceDir);
    }
    return leerUnKit(sourceDir);
}

/**
 * Junta los episodios de varios kits en un solo proyecto.
 *
 * El numero de episodio manda en este orden: el que se fijo al importar (esta
 * en `_kit.json`), el que se deduce del nombre de la carpeta, y por ultimo el
 * de la cabecera del guion. Si el numero ya esta cogido por OTRO episodio, se
 * pasa al primero libre: perder un episodio por un choque de numeracion es
 * mucho peor que verlo con un numero distinto al que traia.
 */
function unirKits(marcados, sourceDir) {
    const episodios = [];
    const usados = new Set();
    let nombre = '';

    for (const kit of marcados) {
        let leido;
        try {
            leido = leerUnKit(kit.carpeta);
        } catch (err) {
            // Un kit roto no puede tumbar los demas episodios ya importados.
            continue;
        }
        if (!nombre) { nombre = leido.name; }

        leido.episodes.forEach((ep, i) => {
            let n = kit.episodio ? kit.episodio + i : (numeroDesdeNombre(kit.nombre) || ep.n);
            while (usados.has(n)) { n += 1; }
            usados.add(n);
            if (n !== ep.n) {
                renumerar(ep, n);
            }
            ep.kit = path.basename(kit.carpeta);
            episodios.push(ep);
        });
    }

    if (!episodios.length) {
        throw new Error('Ninguno de los kits del proyecto se ha podido leer.');
    }
    episodios.sort((a, b) => a.n - b.n);

    return {
        name: nombre || path.basename(sourceDir),
        sourceDir,
        importedAt: new Date().toISOString(),
        episodes: episodios,
    };
}

/**
 * Cambia el numero de un episodio y, con el, el de sus planos.
 * El id del plano lleva el episodio dentro (`ep02_s07`) porque es lo que ata
 * cada imagen y cada locucion a su plano: si el numero cambia y el id no, los
 * ficheros ya generados dejan de encontrarse.
 */
function renumerar(ep, n) {
    const viejo = ep.n;
    ep.n = n;
    ep.slug = slug(`ep${n}-${ep.title}`);
    const pre = `ep${String(n).padStart(2, '0')}`;
    const preViejo = `ep${String(viejo).padStart(2, '0')}`;
    for (const s of (ep.shots || [])) {
        if (String(s.id).startsWith(preViejo)) {
            s.id = pre + String(s.id).slice(preViejo.length);
        }
        if (s.key) {
            s.key = String(s.key).replace(new RegExp(`^${viejo}\\.`), `${n}.`);
        }
    }
}

function leerUnKit(sourceDir) {
    /* Primero se prueba el formato canonico (ficheros planos con el nombre
       exacto); si no esta, se busca por patron en las subcarpetas. */
    const canonico = {
        youtube: path.join(sourceDir, '01_GUION_YOUTUBE.md'),
        podcast: path.join(sourceDir, '02_GUION_PODCAST.md'),
        images: path.join(sourceDir, '03_PROMPTS_IMAGENES.md'),
        videos: path.join(sourceDir, '04_PROMPTS_VIDEOS.md'),
        bible: path.join(sourceDir, '05_BIBLIA_PRODUCCION.md'),
    };
    const files = fs.existsSync(canonico.youtube) ? canonico : localizarKit(sourceDir);

    const youtubeMd = files.youtube ? readIfExists(files.youtube) : null;
    if (!youtubeMd) {
        const encontrados = listarMarkdown(sourceDir).map((f) => path.basename(f));
        throw new Error('No encuentro el guion de video en ' + sourceDir + '.\n\n'
            + 'Hace falta un .md con episodios marcados como "# EPISODIO 1 — TITULO".\n'
            + (encontrados.length
                ? 'He visto estos ficheros: ' + encontrados.slice(0, 12).join(', ')
                : 'No hay ningun .md en esa carpeta.'));
    }

    const imagePrompts = parseImagePrompts(readIfExists(files.images));
    const videoPrompts = parseVideoPrompts(readIfExists(files.videos));
    const seoTitles = parseSeoTitles(readIfExists(files.bible));
    const podcastEpisodes = readIfExists(files.podcast) ? parseScript(readIfExists(files.podcast)) : [];

    const parsed = parseScript(youtubeMd);
    const titleLine = (youtubeMd.match(/^#\s+(.+)$/m) || [null, 'Documental'])[1];

    const episodes = parsed.map((ep) => {
        const shots = buildShots(ep, imagePrompts, videoPrompts);
        const podcastEp = podcastEpisodes.find((p) => p.n === ep.n);
        return {
            n: ep.n,
            title: ep.title,
            subtitle: ep.subtitle,
            seoTitle: seoTitles[ep.n] || '',
            slug: slug(`ep${ep.n}-${ep.title}`),
            shots,
            music: { prompt: '', file: null },
            podcast: podcastEp
                ? {
                    narration: podcastEp.sections.flatMap((s) => s.beats.filter((b) => b.kind === 'voice').map((b) => b.text)),
                    /* Quien dice cada bloque, en paralelo a `narration`. Sin
                       esto un podcast a varias voces se locutaba entero con una
                       sola, aunque el reparto estuviera configurado. */
                    speakers: podcastEp.sections.flatMap((s) => s.beats.filter((b) => b.kind === 'voice').map((b) => b.speaker || null)),
                    sound: podcastEp.sections.flatMap((s) => s.beats.filter((b) => b.kind === 'sound' || b.kind === 'music').map((b) => b.text)),
                    /* Estructura sonora del podcast conversacional: la sintonia
                       de cabecera y cierre, y las cortinillas que separan
                       secciones. Se guarda el INDICE del bloque de voz tras el
                       que van, que es lo que hace falta para montarlas. */
                    marcas: marcasSonoras(podcastEp),
                    voiceFile: null,
                    outputFile: null,
                }
                : null,
            youtube: { title: '', description: '', tags: [] },
            outputFile: null,
            wordCount: shots.reduce((acc, s) => acc + s.narration.join(' ').split(/\s+/).filter(Boolean).length, 0),
        };
    });

    return {
        name: titleLine.replace(/^EL\s+/i, 'El ').trim(),
        sourceDir,
        importedAt: new Date().toISOString(),
        episodes,
    };
}

module.exports = {
    importProject,
    leerUnKit,
    numeroDesdeNombre,
    kitsMarcados,
    MARCA_KIT,
    parseScript,
    parseImagePrompts,
    parseVideoPrompts,
    parseSeoTitles,
    buildShots,
    slug,
};
