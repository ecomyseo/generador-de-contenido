/**
 * routes.js — API HTTP del estudio.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');

const config = require('./config');
const project = require('./project');
const providers = require('./providers');
const studio = require('./studio');
const jobs = require('./jobs');
const ff = require('./ffmpeg');
const generator = require('./generator');
const extract = require('./extract');
const voices = require('./voices');
const scan = require('./scan');
const translate = require('./translate');
const moduleScan = require('./module-scan');
const portable = require('./portable');
const webRead = require('./web-read');
const plataformas = require('./plataformas');
const idiomas = require('./idiomas');
const personajes = require('./personajes');
const extras = require('./extras');
const investigar = require('./investigar');
const gasto = require('./gasto');
const ampliar = require('./ampliar');

const router = express.Router();

/* --------------------------------------------------------------- helpers -- */

function ok(res, data) {
    res.json({ ok: true, data });
}

/**
 * Traduce los errores del sistema de ficheros a algo accionable. El caso
 * tipico: el programa instalado en "Archivos de programa", que Windows protege.
 */
function explainError(err) {
    const message = err && err.message ? err.message : String(err);
    if (/EPERM|EACCES/i.test(message)) {
        return 'Windows no me deja escribir en la carpeta del programa (' + config.ROOT + ').'
            + ' Cierra Generador de Contenido y vuelve a abrirlo: se pasara solo a tu carpeta de Documentos.'
            + ' Si sigue fallando, desinstalalo y usa la version PORTABLE en una carpeta tuya'
            + ' (por ejemplo C:\\Generador de Contenido). Detalle tecnico: ' + message;
    }
    if (/ENOSPC/i.test(message)) {
        return 'No queda espacio en el disco. Libera sitio y vuelve a intentarlo.';
    }
    if (/EBUSY/i.test(message)) {
        return 'Hay un fichero en uso por otro programa. Cierra el reproductor de video o el explorador y reintenta.';
    }
    return message;
}

function wrap(handler) {
    return async (req, res) => {
        try {
            const data = await handler(req, res);
            if (!res.headersSent) {
                ok(res, data === undefined ? null : data);
            }
        } catch (err) {
            console.error('[api] ' + require('./errors').sinSecretos(err && err.stack ? err.stack : String(err)));
            if (!res.headersSent) {
                res.status(400).json({ ok: false, error: explainError(err) });
            }
        }
    };
}

/* ---------------------------------------------------------------- sistema -- */

router.get('/health', wrap(async () => ({
    node: process.version,
    tools: await ff.checkTools(),
    keys: config.keyStatus(),
    hasProject: project.exists(),
    root: config.ROOT,
    // La interfaz compara esta lista con lo que necesita: si el servidor es de
    // una version anterior (por ejemplo, una ventana antigua que sigue abierta
    // ocupando el puerto), lo detecta y avisa en vez de quedarse en blanco.
    features: ['voice-training', 'generator', 'projects', 'magnific', 'native-dialogs'],
})));

router.get('/settings', wrap(async () => ({
    settings: config.getSettings(),
    keys: config.keyStatus(),
    providers: providers.list(),
    byCapability: {
        image: providers.byCapability('image'),
        video: providers.byCapability('video'),
        voice: providers.byCapability('voice'),
        music: providers.byCapability('music'),
        text: providers.byCapability('text'),
        upscale: providers.byCapability('upscale'),
        relight: providers.byCapability('relight'),
        style: providers.byCapability('style'),
        vision: providers.byCapability('vision'),
    },
})));

router.post('/settings', wrap(async (req) => {
    const saved = config.saveSettings(req.body || {});
    if (req.body && req.body.parallel) {
        jobs.setParallel(req.body.parallel);
    }
    return saved;
}));

router.post('/keys', wrap(async (req) => {
    const { provider, value } = req.body || {};
    if (!provider) {
        throw new Error('Falta el proveedor');
    }
    config.setKey(provider, String(value || '').trim());
    return config.keyStatus();
}));

/* ------------------------------------------------------- crear proyectos -- */

router.get('/languages', wrap(async () => translate.IDIOMAS));

router.get('/plataformas', wrap(async () => plataformas.PLATAFORMAS));

router.get('/formats', wrap(async () => Object.entries(generator.FORMATS)
    .map(([id, f]) => ({
        id,
        name: f.name,
        hint: f.hint,
        usesScreenshots: Boolean(f.usesScreenshots),
        // Con esto la interfaz se autoconfigura al elegir el formato: pone la
        // orientacion, la duracion y los subtitulos que le corresponden.
        salida: f.salida || {},
    }))));

router.get('/projects', wrap(async () => ({
    projects: project.listProjects(),
    current: project.getCurrentSlug(),
})));

router.post('/projects/select', wrap(async (req) => {
    project.setCurrent(req.body.slug || '');
    return project.summary();
}));

router.post('/projects/delete', wrap(async (req) => {
    project.deleteProject(req.body.slug);
    return { projects: project.listProjects() };
}));

/**
 * CERRAR el proyecto abierto. No borra nada: deja el programa sin proyecto
 * activo, que es lo que hace falta para empezar otro sin arrastrar el anterior.
 */
router.post('/projects/cerrar', wrap(async () => {
    project.setCurrent('');
    return { cerrado: true, projects: project.listProjects() };
}));

/**
 * IMPORTAR un kit de guiones YA ESCRITO, sin pasar por la IA.
 *
 * Es para los kits que vienen de fuera: escritos con otra IA, a mano, o de una
 * temporada anterior. No genera nada ni gasta un centimo — solo lee los .md y
 * crea el proyecto.
 *
 * El lector es tolerante: acepta los ficheros planos con el nombre canonico, y
 * tambien kits repartidos en subcarpetas (01_YOUTUBE/, 02_PODCAST/...) y con
 * sufijos de temporada (01_GUION_YOUTUBE_T2.md), que es como los escupen las
 * demas IAs.
 */
router.post('/projects/importar-kit', wrap(async (req) => {
    const b = req.body || {};
    const dir = String(b.carpeta || '').trim();
    if (!dir) {
        throw new Error('Dime la carpeta donde esta el kit de guiones.');
    }
    if (!fs.existsSync(dir)) {
        throw new Error('No encuentro la carpeta: ' + dir);
    }

    /* Se comprueba ANTES de crear nada: si el kit no se puede leer, mejor
       decirlo que dejar un proyecto vacio en la lista. */
    const parser = require('./parser');
    let previa;
    try {
        previa = parser.leerUnKit(dir);
    } catch (err) {
        throw new Error('No he podido leer el kit.\n\n' + err.message);
    }
    if (!previa.episodes.length) {
        throw new Error('El guion no tiene ningun episodio. '
            + 'Cada uno tiene que empezar por una linea "# EPISODIO 1 — TITULO".');
    }

    /* ANADIR O EMPEZAR DE CERO.
       Por defecto se ANADE al proyecto abierto: importar el episodio 2 de una
       serie tiene que dejarte con dos episodios, no borrarte el primero. Solo
       se crea un proyecto nuevo si no hay ninguno abierto (o sea, despues de
       "cerrar proyecto") o si se pide expresamente. */
    const abierto = project.getCurrentSlug();
    const yaHay = abierto ? project.load() : null;
    const modo = b.modo === 'nuevo' || !yaHay ? 'nuevo' : 'anadir';

    const nombre = String(b.nombre || previa.name || path.basename(dir)).trim();

    /* NUMERO DE EPISODIO.
       Manda lo que diga quien importa. Si no dice nada, se deduce del nombre de
       la carpeta (EP02, T2E05, capitulo-3), que es donde esta de verdad: casi
       todos los kits generados por IA traen la cabecera como "EPISODIO 1"
       aunque sean el septimo. Y si tampoco hay pista, va detras del ultimo. */
    let episodio = Number(b.episodio) || null;
    const deducido = parser.numeroDesdeNombre(path.basename(dir))
        || parser.numeroDesdeNombre(previa.episodes[0] && previa.episodes[0].title);
    if (!episodio && modo === 'anadir') {
        const ocupados = new Set((yaHay.episodes || []).map((e) => e.n));
        episodio = deducido;
        if (!episodio || ocupados.has(episodio)) {
            episodio = Math.max(0, ...ocupados) + 1;
        }
    }

    const slug = modo === 'nuevo'
        ? generator.slugify(nombre) + '-' + Date.now().toString(36).slice(-4)
        : abierto;

    /* El kit se COPIA dentro del proyecto, en SU PROPIA subcarpeta con una
       marca `_kit.json`. Antes se aplanaba todo en `guion/`, y al importar un
       segundo episodio sus ficheros se mezclaban con los del primero: el
       localizador elegia uno de los dos guiones y el otro desaparecia. */
    const raizGuion = path.join(project.PROJECTS_DIR, slug, 'guion');
    const carpetaKit = modo === 'nuevo' && !fs.existsSync(raizGuion)
        ? raizGuion
        : path.join(raizGuion, carpetaLibre(raizGuion, `ep${String(episodio || 1).padStart(2, '0')}`));
    fs.mkdirSync(carpetaKit, { recursive: true });

    let copiados = 0;
    const copiarMd = (origen, prof = 0) => {
        if (prof > 3) { return; }
        for (const nombreFichero of fs.readdirSync(origen)) {
            const completo = path.join(origen, nombreFichero);
            const st = fs.statSync(completo);
            if (st.isDirectory()) {
                copiarMd(completo, prof + 1);
            } else if (/\.(md|markdown|txt|json)$/i.test(nombreFichero) && st.size < 20 * 1024 * 1024) {
                // Se aplana dentro del kit: ahi si sobran las subcarpetas.
                let final = path.join(carpetaKit, nombreFichero);
                let n = 2;
                while (fs.existsSync(final)) {
                    final = path.join(carpetaKit, `${path.parse(nombreFichero).name}_${n++}${path.extname(nombreFichero)}`);
                }
                fs.copyFileSync(completo, final);
                copiados += 1;
            }
        }
    };
    copiarMd(dir);

    /* Si el proyecto ya tenia un kit suelto en la raiz de `guion/`, se mete en
       su propia carpeta ahora: a partir de aqui todos los kits van marcados y
       el lector puede juntarlos. */
    if (carpetaKit !== raizGuion) {
        recogerKitSuelto(raizGuion, yaHay);
        fs.writeFileSync(path.join(carpetaKit, parser.MARCA_KIT), JSON.stringify({
            episodio: episodio || null,
            nombre,
            origen: dir,
            importado: new Date().toISOString(),
        }, null, 2), 'utf8');
    }

    project.setCurrent(slug);
    const datos = project.importFromSource(raizGuion);
    if (modo === 'nuevo' && b.nombre) {
        datos.name = nombre;
        project.save(true);
    }

    /* Los hablantes del guion entran solos en el reparto. Sin esto, al importar
       un podcast conversacional el reparto se quedaba con el narrador y habia
       que volver a escribir a mano nombres que ya estaban en el texto. */
    const reparto = personajes.altaDesdeGuion();

    const nuevos = datos.episodes.filter((e) => !yaHay
        || !(yaHay.episodes || []).some((v) => v.n === e.n));

    return {
        slug,
        modo,
        nombre: datos.name,
        episodios: datos.episodes.length,
        anadidos: nuevos.map((e) => ({ n: e.n, titulo: e.title, planos: (e.shots || []).length })),
        numeroUsado: episodio || (nuevos[0] && nuevos[0].n) || null,
        numeroDeducido: deducido,
        planos: datos.episodes.reduce((a, e) => a + (e.shots || []).length, 0),
        conPodcast: datos.episodes.filter((e) => e.podcast && (e.podcast.narration || []).length).length,
        personajes: reparto.filter((p) => p.id !== personajes.NARRADOR).map((p) => p.nombre),
        ficheros: copiados,
        origen: dir,
    };
}));

/** Nombre de carpeta libre dentro de `raiz`, partiendo de `base`. */
function carpetaLibre(raiz, base) {
    let nombre = base;
    let n = 2;
    while (fs.existsSync(path.join(raiz, nombre))) {
        nombre = `${base}_${n++}`;
    }
    return nombre;
}

/**
 * Mete en su propia carpeta el kit que estuviera suelto en la raiz de `guion/`.
 *
 * Los proyectos importados antes de que existieran los kits multiples tienen
 * los .md sueltos ahi. En cuanto se anade un segundo episodio hay que ordenarlo,
 * o el lector no sabria cual es cual.
 */
function recogerKitSuelto(raizGuion, datosPrevios) {
    const parser = require('./parser');
    const sueltos = fs.existsSync(raizGuion)
        ? fs.readdirSync(raizGuion).filter((f) => {
            try {
                return fs.statSync(path.join(raizGuion, f)).isFile() && /\.(md|markdown|txt|json)$/i.test(f);
            } catch (err) { return false; }
        })
        : [];
    if (!sueltos.length) { return; }

    const primero = datosPrevios && (datosPrevios.episodes || [])[0];
    const destino = path.join(raizGuion, carpetaLibre(raizGuion, `ep${String((primero && primero.n) || 1).padStart(2, '0')}`));
    fs.mkdirSync(destino, { recursive: true });
    for (const f of sueltos) {
        fs.renameSync(path.join(raizGuion, f), path.join(destino, f));
    }
    fs.writeFileSync(path.join(destino, parser.MARCA_KIT), JSON.stringify({
        // Se respeta la numeracion que ya tenia: cambiarla romperia los assets.
        episodio: (primero && primero.n) || null,
        nombre: (datosPrevios && datosPrevios.name) || '',
        recogido: new Date().toISOString(),
    }, null, 2), 'utf8');
}

/**
 * Mira una carpeta y dice QUE tiene, sin importar nada.
 * Para poder comprobar antes de crear el proyecto.
 */
router.post('/projects/inspeccionar-kit', wrap(async (req) => {
    const dir = String((req.body || {}).carpeta || '').trim();
    if (!fs.existsSync(dir)) {
        throw new Error('No encuentro la carpeta: ' + dir);
    }
    try {
        const parser = require('./parser');
        const p = parser.leerUnKit(dir);
        const abierto = project.getCurrentSlug();
        const yaHay = abierto ? project.load() : null;
        return {
            ok: true,
            nombre: p.name,
            /* Que numero se le va a poner y de donde sale, para que se vea ANTES
               de importar: la cabecera del guion casi nunca lo trae bien. */
            numeroDeducido: parser.numeroDesdeNombre(path.basename(dir)),
            proyectoAbierto: yaHay ? { nombre: yaHay.name, episodios: (yaHay.episodes || []).map((e) => e.n) } : null,
            episodios: p.episodes.map((e) => ({
                n: e.n,
                titulo: e.title,
                planos: (e.shots || []).length,
                palabras: e.wordCount,
                conImagen: (e.shots || []).filter((s) => s.imagePrompt).length,
                conVideo: (e.shots || []).filter((s) => s.videoPrompt).length,
                podcast: e.podcast ? (e.podcast.narration || []).length : 0,
            })),
        };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}));

/**
 * Mete las fotos descargadas de la pagina en los planos que las han pedido.
 *
 * La IA escribe `[IMAGEN WEB 3]`, y el parser guarda ese 3 en `webImageIndex`.
 * Aqui se traduce el numero al fichero real. Un plano que se quede sin foto
 * (numero inventado o fuera de rango) coge la siguiente que no se haya usado,
 * antes que quedarse en blanco.
 *
 * @param {Array} fotos imagenes ya descargadas, en el mismo orden del catalogo
 * @returns {number} planos que han acabado con foto
 */
function colocarFotosWeb(fotos) {
    const datos = project.load();
    if (!datos) {
        return 0;
    }
    const guardadas = new Map();    // "ep:indice" -> ruta relativa
    const usadas = new Set();
    let puestos = 0;

    const guardar = (epN, i) => {
        const clave = epN + ':' + i;
        if (!guardadas.has(clave)) {
            const foto = fotos[i];
            const nombre = `web_${String(i + 1).padStart(2, '0')}_${project.stamp()}.${foto.ext || 'jpg'}`;
            guardadas.set(clave, project.saveAsset(epN, 'images', nombre, foto.buffer));
        }
        return guardadas.get(clave);
    };

    for (const ep of datos.episodes || []) {
        for (const shot of ep.shots || []) {
            if (shot.kind !== 'web-image' || shot.selectedImage) {
                continue;
            }
            let i = Number(shot.webImageIndex) - 1;
            if (!Number.isInteger(i) || i < 0 || i >= fotos.length) {
                i = fotos.findIndex((_, k) => !usadas.has(k));
            }
            if (i < 0) {
                continue;   // ya no quedan fotos: el plano se queda para rellenar a mano
            }
            usadas.add(i);
            const relPath = guardar(ep.n, i);
            const foto = fotos[i];
            shot.images.unshift({
                file: relPath,
                provider: 'web',
                model: 'pagina de origen',
                prompt: foto.vista || foto.alt || '',
                origen: foto.url,
                createdAt: new Date().toISOString(),
            });
            shot.selectedImage = relPath;
            // Lo que se ve en la foto queda escrito, para que se entienda en el editor.
            shot.imagePrompt = foto.vista || foto.alt || shot.imagePrompt || '';
            shot.webImageOrigen = foto.url;
            puestos += 1;
        }
    }

    project.save(true);
    return puestos;
}

/**
 * Genera un kit de guiones nuevo desde una fuente (fichero, texto o tema) y lo
 * deja como proyecto activo.
 */
router.post('/projects/create', wrap(async (req) => {
    const b = req.body || {};
    const formatoElegido = generator.FORMATS[b.format] || generator.FORMATS.documental;
    /* La duracion se maneja en SEGUNDOS: un TikTok dura 15-30 s y en minutos no
       se puede expresar. Si no viene, se coge la del formato. */
    const segundos = Math.max(5, Math.min(43200,
        Number(b.segundos) || Number(b.minutes) * 60 || (formatoElegido.salida || {}).segundos || 600));

    /* IDIOMAS. Antes habia dos cosas que no se hablaban: un campo de texto libre
       en "Crear" ("espanol de Espana") y unos ajustes con codigos ("es"). Se
       elegia el idioma en Ajustes y la generacion seguia yendo en castellano,
       porque el generador solo miraba el campo de texto. Ahora manda UN codigo:
       el idioma principal del proyecto, y de ahi sale el texto del prompt. */
    const codigoPrincipal = String(b.idiomaPrincipal || b.language || 'es').trim();
    const principal = translate.IDIOMAS.some((l) => l.code === codigoPrincipal)
        ? codigoPrincipal
        : 'es';
    const adicionales = (Array.isArray(b.idiomasAdicionales) ? b.idiomasAdicionales : [])
        .map(String)
        .filter((l) => l !== principal && translate.IDIOMAS.some((x) => x.code === l));

    const brief = {
        format: b.format || 'documental',
        episodes: Math.max(1, Math.min(30, Number(b.episodes) || 6)),
        segundos,
        minutes: Math.max(1, Math.round(segundos / 60)),
        // El generador escribe en el idioma PRINCIPAL; el resto se traduce luego.
        language: translate.idioma(principal).prompt,
        idiomaPrincipal: principal,
        idiomasAdicionales: adicionales,
        tone: b.tone || '',
        audience: b.audience || '',
        notes: b.notes || '',
        topic: b.topic || '',
        sourceKind: b.sourceKind || 'topic',
        sourceLabel: b.sourceLabel || (b.sourceKind === 'topic' ? 'un tema propuesto' : 'un documento'),
        /* Podcast: si se marca, se genera SIEMPRE el guion sonoro ademas del de
           video, aunque el formato elegido sea de imagen. */
        siemprePodcast: Boolean(b.siemprePodcast),
        /* Reparto de voces. Los personajes pueden venir escritos a mano desde
           "Crear", o detectarse solos leyendo el material si es un libro. */
        personajes: Array.isArray(b.personajes) ? b.personajes : [],
        detectarPersonajes: b.detectarPersonajes !== false,
        /* Documentarse antes de escribir: la IA reune hechos, fechas y cifras
           del tema, y sobre todo lo que NO se sabe, para no afirmarlo. */
        investigar: Boolean(b.investigar),
        /* Buscar imagenes reales con licencia para llenar el episodio. */
        buscarImagenes: Boolean(b.buscarImagenes),
        maxImagenes: Math.max(5, Math.min(120, Number(b.maxImagenes) || 40)),
    };

    let sourceText = '';
    let sourceDocument = null;
    /* Fotos que trae la propia pagina. En una ficha de producto o en un articulo
       son EL material del video: una imagen inventada del producto no sirve. Se
       descargan y se miran dentro del trabajo, no aqui, que tarda. */
    let imagenesCandidatas = [];

    if (brief.sourceKind === 'text') {
        sourceText = String(b.text || '').trim();
        if (!sourceText) {
            throw new Error('No has pegado ningun texto.');
        }
    } else if (brief.sourceKind === 'file') {
        const file = String(b.filePath || '').trim();
        if (!fs.existsSync(file)) {
            throw new Error('No encuentro el fichero: ' + file);
        }
        const result = extract.extract(file);
        brief.sourceLabel = path.basename(file);
        if (result.kind === 'pdf') {
            sourceDocument = { buffer: result.buffer, mime: result.mime };
        } else {
            sourceText = result.text;
            if (extract.wordCount(sourceText) < 50) {
                throw new Error('Del fichero solo he sacado ' + extract.wordCount(sourceText) + ' palabras. Puede estar escaneado como imagen: prueba con el PDF original o guardalo como DOCX.');
            }
        }
    } else if (brief.sourceKind === 'url') {
        // Una o varias direcciones: una por linea, o separadas por comas.
        const urls = String(b.urls || b.url || '')
            .split(/[\r\n,;]+/).map((x) => x.trim()).filter(Boolean);
        if (!urls.length) {
            throw new Error('Escribe al menos una direccion web.');
        }
        const { paginas, fallos } = await webRead.leerVarias(urls);
        if (!paginas.length) {
            throw new Error('No he podido leer ninguna de esas paginas.\n\n'
                + fallos.map((f) => '- ' + f.url + ': ' + f.error).join('\n'));
        }
        sourceText = paginas.map((p) => p.markdown).join('\n\n\n=====\n\n\n');
        brief.sourceLabel = paginas.length === 1
            ? (paginas[0].meta.title || paginas[0].url)
            : paginas.length + ' paginas web';
        brief.fuentes = paginas.map((p) => ({ url: p.url, title: p.meta.title }));

        // Candidatas de todas las paginas, sin repetir y con la mejor primero.
        const vistas = new Set();
        imagenesCandidatas = paginas
            .flatMap((p) => p.imagenes || [])
            .filter((img) => !vistas.has(img.url) && vistas.add(img.url))
            .sort((a, b) => (b.peso || 0) - (a.peso || 0));
    } else if (brief.sourceKind === 'module') {
        // Carpeta de un modulo de codigo: se lee su documentacion, sus
        // pantallas y sus opciones, y con eso se escribe el video de ayuda.
        const dir = String(b.modulePath || '').trim();
        if (!fs.existsSync(dir)) {
            throw new Error('No encuentro la carpeta del modulo: ' + dir);
        }
        const dossier = moduleScan.scanModule(dir);
        sourceText = moduleScan.toBrief(dossier);
        brief.sourceLabel = 'el modulo ' + dossier.folder;
        brief.moduleFolder = dossier.folder;
        if (!brief.format || brief.format === 'documental') {
            brief.format = 'tutorial';
        }
    } else if (!brief.topic) {
        throw new Error('Escribe el tema sobre el que quieres la serie.');
    }

    /* Cada formato sabe como debe entregarse: orientacion, relacion de aspecto
       de las imagenes, subtitulos y ritmo de corte. Esto se guarda DENTRO del
       proyecto (mas abajo, tras importarlo), no en los ajustes globales.

       Antes se escribia en settings.json, que es unico para todo el programa:
       crear un TikTok dejaba en vertical el documental que tenias a medias, y
       mandaba siempre el ultimo proyecto creado. Asi salieron tres episodios de
       un documental en 1080x1080 sin que nadie lo pidiera. */
    const salidaFormato = (generator.FORMATS[brief.format] || {}).salida || {};

    const workingTitle = b.title || brief.topic || brief.sourceLabel;

    /* La carpeta se decide AQUI, no dentro del trabajo: si el trabajo falla y se
       reintenta, tiene que caer en el MISMO sitio para poder reanudar. */
    const slug = generator.slugify(workingTitle) + '-' + Date.now().toString(36).slice(-4);
    const dir = path.join(project.PROJECTS_DIR, slug, 'guion');

    return jobs.enqueue({
        kind: 'generate',
        label: 'Guiones: ' + String(workingTitle).slice(0, 40),
        meta: { create: true, slug },
        priority: true,
        fn: async (ctx) => {
            /* Antes de escribir nada: bajar las fotos de la pagina y MIRARLAS.
               Que la IA vea lo que hay en cada una es lo que le permite elegir
               la foto que toca en cada plano y narrar lo que se esta viendo,
               en vez de escribir a ciegas sobre un texto alternativo vacio. */
            let fotos = [];
            if (imagenesCandidatas.length) {
                ctx.log('Bajando las fotos de la pagina...');
                fotos = await webRead.descargarImagenes(imagenesCandidatas, {
                    max: 14,
                    onProgress: (n, max) => ctx.log(`  foto ${n} de como mucho ${max}`),
                });
                if (fotos.length) {
                    ctx.log(`Mirando las ${fotos.length} fotos para entender que sale en cada una...`);
                    fotos = await webRead.describirImagenes(fotos, {
                        onProgress: (n, total, vista) => ctx.log(`  [${n}/${total}] ${String(vista).slice(0, 70)}`),
                    });
                    // Lo que la vista ha reconocido como logo o banner se cae aqui.
                    fotos = fotos.filter((f) => f.sirve !== false);
                    ctx.log(fotos.length
                        ? `${fotos.length} fotos utiles. El guion se escribira sobre ellas.`
                        : 'Ninguna foto de la pagina sirve para el video: se generaran con IA.');
                }
                brief.imagenesWeb = fotos.map((f) => ({
                    alt: f.alt, vista: f.vista, tipo: f.tipo, url: f.url,
                }));
            }

            /* DOCUMENTARSE, antes de nada. El dossier entra en el guion como
               material de origen, asi que tiene que existir antes de escribir. */
            if (brief.investigar) {
                try {
                    const dossier = await investigar.documentar({
                        tema: brief.topic || brief.sourceLabel,
                        idioma: brief.language,
                        profundidad: brief.segundos > 600 ? 'profunda' : 'normal',
                        providerId: b.provider, ctx,
                    });
                    brief.dossier = dossier;
                    const texto = investigar.dossierATexto(dossier);
                    // Se ANTEPONE: son datos verificados y mandan sobre el resto.
                    sourceText = texto
                        + (sourceText ? '\n\n--- MATERIAL APORTADO ---\n' + sourceText : '');
                    if (!brief.imagenesBusqueda && (dossier.busquedasImagen || []).length) {
                        brief.imagenesBusqueda = dossier.busquedasImagen;
                    }
                } catch (err) {
                    ctx.log('No he podido documentar el tema: ' + err.message);
                }
            }

            /* REPARTO DE VOCES, antes de escribir el guion.
               Tiene que ir antes porque las reglas del guion incluyen quien
               habla: si el reparto llega despues, el guion ya esta escrito a
               una sola voz y habria que rehacerlo entero. */
            let reparto = personajes.porDefecto();
            if (brief.personajes.length) {
                reparto = reparto.concat(brief.personajes);
            }

            /* Deteccion automatica: si el material es un libro con dialogo, la
               IA saca los personajes sola. Es donde mas se agradece — descubrir
               a mano quien habla en una novela es un trabajo tedioso. */
            const formatoCreado = generator.FORMATS[brief.format] || {};
            const admiteDialogo = !formatoCreado.usesScreenshots;
            if (brief.detectarPersonajes && admiteDialogo && !brief.personajes.length && sourceText) {
                try {
                    const hallazgo = await personajes.detectar({
                        texto: sourceText, providerId: b.provider, ctx,
                    });
                    if (hallazgo.tieneDialogo && hallazgo.personajes.length) {
                        ctx.log(`Es una obra con dialogo: ${hallazgo.personajes.length} personajes.`);
                        reparto = reparto.concat(hallazgo.personajes);
                    }
                } catch (err) {
                    // Detectar personajes es una ayuda, no un requisito.
                    ctx.log('No he podido detectar personajes: ' + err.message);
                }
            }

            /* El reparto se guarda en un proyecto TEMPORAL para que
               `scriptRules` lo lea al escribir el guion. El proyecto definitivo
               todavia no existe (se crea al importar), asi que se activa antes. */
            if (reparto.length > 1) {
                project.setCurrent(slug);
                const previo = project.load() || { name: workingTitle, episodes: [] };
                previo.personajes = reparto;
                fs.mkdirSync(project.projectRoot(), { recursive: true });
                fs.writeFileSync(project.projectFile(), JSON.stringify(previo, null, 2), 'utf8');
                project.setCurrent(slug);
                personajes.guardar(reparto);
            }

            const result = await generator.generateKit({
                brief, sourceText, sourceDocument, targetDir: dir,
                providerId: b.provider, ctx,
            });

            // Se activa el proyecto nuevo y se importa el kit recien escrito.
            project.setCurrent(slug);
            project.importFromSource(dir);
            if (reparto.length > 1) {
                personajes.guardar(reparto);   // importar reescribe el JSON
            }
            // Y se le graba SU configuracion de salida, que ya no se toca nunca
            // desde otro proyecto.
            if (salidaFormato.orientation) {
                project.setSalida({
                    orientation: salidaFormato.orientation,
                    aspect: salidaFormato.aspect || null,
                    ritmo: salidaFormato.ritmo || 'normal',
                    burnSubtitles: Boolean(salidaFormato.burnSubtitles),
                    formato: brief.format,
                });
            }
            // Los idiomas tambien son del proyecto, por el mismo motivo.
            idiomas.guardar({
                principal: brief.idiomaPrincipal,
                adicionales: brief.idiomasAdicionales,
                conVoz: [brief.idiomaPrincipal],
                conVideo: [brief.idiomaPrincipal],
                conSubtitulos: [brief.idiomaPrincipal].concat(brief.idiomasAdicionales),
                viendo: brief.idiomaPrincipal,
            });

            /* El TEXTO va primero: se traduce el guion a todos los idiomas
               adicionales nada mas crearlo, para que el proyecto nazca completo
               y no haya que acordarse de hacerlo despues. */
            if (brief.idiomasAdicionales.length) {
                for (const ep of (project.load().episodes || [])) {
                    for (const lang of brief.idiomasAdicionales) {
                        if (ctx.isCancelled()) { break; }
                        try {
                            await idiomas.traducirEpisodio({
                                epN: ep.n, lang, providerId: b.provider, ctx,
                            });
                        } catch (err) {
                            ctx.log(`No he podido traducir EP${ep.n} a ${lang}: ${err.message}`);
                        }
                    }
                }
            }
            if (fotos.length) {
                const puestas = colocarFotosWeb(fotos);
                ctx.log(`Fotos de la pagina colocadas en ${puestas} planos.`);
            }

            /* IMAGENES REALES. Va al final, cuando ya existen los planos: asi se
               reparten entre los que se han quedado sin imagen. */
            if (brief.buscarImagenes) {
                const consultas = brief.imagenesBusqueda
                    || [{ consulta: brief.topic || brief.sourceLabel }];
                try {
                    const r = await investigar.reunirImagenes({
                        consultas, max: brief.maxImagenes, ctx,
                    });
                    let n = 0;
                    for (const ep of (project.load().episodes || [])) {
                        for (const shot of (ep.shots || [])) {
                            if (shot.selectedImage || shot.kind === 'screenshot') { continue; }
                            const img = r.imagenes[n];
                            if (!img) { break; }
                            const nombre = `busq_${String(n + 1).padStart(3, '0')}_${project.stamp()}.${img.ext || 'jpg'}`;
                            const rel = project.saveAsset(ep.n, 'images', nombre, img.buffer);
                            shot.images.unshift({
                                file: rel, provider: 'busqueda', model: img.fuente || 'web',
                                prompt: img.vista || img.titulo || '', origen: img.pagina || img.url,
                                autor: img.autor || '', licencia: img.licencia || '',
                                createdAt: new Date().toISOString(),
                            });
                            shot.selectedImage = rel;
                            if (!shot.imagePrompt) { shot.imagePrompt = img.vista || ''; }
                            n += 1;
                        }
                    }
                    project.save(true);
                    ctx.log(`${n} planos ilustrados con imagenes reales (${r.imagenes.length} encontradas).`);
                } catch (err) {
                    ctx.log('No he podido buscar imagenes: ' + err.message);
                }
            }
            ctx.log('Proyecto listo: ' + result.title);
            return { slug, title: result.title, episodes: result.episodes, dir };
        },
    });
}));

/* --------------------------------------------- llevarse los proyectos -- */

router.get('/portable/projects', wrap(async () => ({
    projects: portable.proyectosExportables(),
    modes: Object.values(portable.MODOS),
    ext: portable.EXT,
})));

/** Exporta un proyecto a un solo fichero para llevartelo a otro ordenador. */
router.post('/portable/export', wrap(async (req) => {
    const slug = String((req.body && req.body.slug) || '');
    const modo = (req.body && req.body.modo) || 'trabajo';
    if (!portable.MODOS[modo]) {
        throw new Error('Modo de exportacion desconocido: ' + modo);
    }
    const destino = (req.body && req.body.destino) || null;
    return jobs.enqueue({
        kind: 'export',
        label: 'Exportar proyecto',
        priority: true,
        fn: (ctx) => portable.exportarProyecto({ slug, modo, destino, ctx }),
    });
}));

/** Lee el manifiesto de un fichero exportado, sin importarlo. */
router.post('/portable/inspect', wrap(async (req) => {
    const file = String((req.body && req.body.path) || '').trim();
    if (!fs.existsSync(file)) {
        throw new Error('No encuentro el fichero: ' + file);
    }
    const m = portable.leerManifiesto(file);
    return Object.assign({}, m, { bytes: fs.statSync(file).size, size: portable.tamano(fs.statSync(file).size) });
}));

router.post('/portable/import', wrap(async (req) => {
    const file = String((req.body && req.body.path) || '').trim();
    if (!fs.existsSync(file)) {
        throw new Error('No encuentro el fichero: ' + file);
    }
    return jobs.enqueue({
        kind: 'import',
        label: 'Importar proyecto',
        priority: true,
        fn: (ctx) => portable.importarProyecto({
            zipFile: file,
            aplicarAjustes: req.body.aplicarAjustes === true,
            ctx,
        }),
    });
}));

/** Lee una pagina web y la convierte a Markdown, para verla antes de generar. */
router.post('/read-url', wrap(async (req) => {
    const url = String((req.body && req.body.url) || '').trim();
    if (!url) {
        throw new Error('Escribe la direccion de la pagina.');
    }
    const r = await webRead.leerUrl(url);
    return {
        url: r.url,
        title: r.meta.title,
        siteName: r.meta.siteName,
        author: r.meta.author,
        published: r.meta.published,
        description: r.meta.description,
        words: r.words,
        chars: r.chars,
        structured: r.structured,
        preview: r.markdown.slice(0, 1200),
    };
}));

/** Servicios de IA que corren en tu ordenador: cuales responden ahora mismo. */
router.get('/local-ai', wrap(async () => ({
    servicios: await providers.probeLocal(),
    catalogo: Object.entries(providers.SERVICIOS_COMPAT).map(([id, s]) => ({
        id,
        name: s.name,
        local: Boolean(s.local),
        baseUrl: s.baseUrl,
        model: s.model,
        keyEnv: s.keyEnv || null,
        alta: s.alta || '',
        nota: s.nota || '',
        vision: Boolean(s.vision),
    })),
})));

/** Modelos disponibles en un servicio compatible con OpenAI. */
router.post('/local-ai/models', wrap(async (req) => {
    const id = String((req.body && req.body.id) || '').trim();
    const p = providers.get(id);
    if (!p || typeof p.listModels !== 'function') {
        throw new Error('Ese servicio no sabe listar modelos.');
    }
    return { id, modelos: await p.listModels() };
}));

/** Analiza una carpeta de modulo y devuelve lo que ha entendido, sin generar nada. */
router.post('/inspect-module', wrap(async (req) => {
    const dir = String((req.body && req.body.path) || '').trim();
    const d = moduleScan.scanModule(dir);
    return {
        folder: d.folder,
        meta: {
            displayName: d.meta.displayName || '',
            version: d.meta.version || '',
            description: d.meta.description || '',
            author: d.meta.author || '',
        },
        counts: d.counts,
        configCount: (d.meta.configKeys || []).length,
        hooks: d.meta.hooks || [],
        screens: d.screens.map((s) => ({ controller: s.controller, title: s.title, hasList: s.hasList, hasForm: s.hasForm })),
        docs: d.docsIncluded,
        briefChars: moduleScan.toBrief(d).length,
    };
}));

/* ------------------------------------------------------ buscar contenido -- */

/**
 * Busca kits de guiones ya existentes. Sin `dir` mira en las carpetas del
 * usuario; con `dir` busca solo ahi y mas hondo.
 */
router.post('/scan-content', wrap(async (req) => {
    const dir = (req.body && req.body.dir) ? String(req.body.dir).trim() : null;
    if (dir && !fs.existsSync(dir)) {
        throw new Error('Esa carpeta no existe: ' + dir);
    }
    return scan.search({ dir, timeoutMs: dir ? 20000 : 12000 });
}));

/** Fija la carpeta del guion y lo importa de una vez. */
router.post('/use-content', wrap(async (req) => {
    const dir = String((req.body && req.body.dir) || '').trim();
    if (!fs.existsSync(dir)) {
        throw new Error('Esa carpeta no existe: ' + dir);
    }
    if (!fs.existsSync(path.join(dir, '01_GUION_YOUTUBE.md'))) {
        // Puede llamarse de otra forma: se busca el guion principal.
        const guion = fs.readdirSync(dir).find((f) => /guion.*\.md$/i.test(f) && scan.looksLikeScript(path.join(dir, f)));
        if (!guion) {
            throw new Error('En esa carpeta no hay ningun guion con los marcadores del programa.');
        }
        // El parser espera 01_GUION_YOUTUBE.md: se deja una copia con ese nombre.
        fs.copyFileSync(path.join(dir, guion), path.join(dir, '01_GUION_YOUTUBE.md'));
    }
    config.saveSettings({ sourceDir: dir });
    project.setCurrent('');
    project.importFromSource(dir);
    return project.summary();
}));

/* --------------------------------------------------------------- proyecto -- */

router.post('/project/import', wrap(async (req) => {
    const sourceDir = (req.body && req.body.sourceDir) || config.getSettings().sourceDir;
    if (!fs.existsSync(sourceDir)) {
        throw new Error('La carpeta no existe: ' + sourceDir);
    }
    config.saveSettings({ sourceDir });
    project.importFromSource(sourceDir);
    return project.summary();
}));

router.get('/project', wrap(async () => {
    const summary = project.summary();
    if (!summary) {
        throw new Error('No hay proyecto importado. Pulsa "Importar guion".');
    }
    return summary;
}));

router.post('/project/reset', wrap(async () => {
    project.reset();
    return { reset: true };
}));

router.get('/episode/:n', wrap(async (req) => {
    const episode = project.getEpisode(req.params.n);
    const cfg = idiomas.del();
    // La duracion sale de la locucion, y la locucion cambia con el idioma: la
    // linea de tiempo se calcula en el idioma que se esta viendo.
    const lang = String(req.query.lang || cfg.viendo || cfg.principal);
    const { timeline, total } = studio.buildTimeline(episode, lang);
    return {
        episode,
        timeline,
        lang,
        idiomas: cfg,
        totalDuration: total,
        totalHuman: studio.hms(total),
        musicPromptSuggestion: studio.defaultMusicPrompt(episode),
    };
}));

/**
 * Borra un episodio entero.
 *
 * Se lleva por delante TRES cosas, y las tres hacen falta:
 *  - el episodio del proyecto,
 *  - la carpeta del kit que lo genero (si no, la siguiente reimportacion lo
 *    resucita y parece que el borrado no ha funcionado),
 *  - sus imagenes, locuciones y montajes.
 *
 * Los assets solo se borran si se pide (`assets`). Por defecto se conservan:
 * lo normal es borrar un episodio para volver a importarlo corregido, y tirar
 * de golpe todas las imagenes generadas seria muy caro de rehacer.
 */
router.delete('/episode/:n', wrap(async (req) => {
    const epN = Number(req.params.n);
    const datos = project.load();
    if (!datos) {
        throw new Error('No hay ningun proyecto abierto.');
    }
    const i = (datos.episodes || []).findIndex((e) => e.n === epN);
    if (i < 0) {
        throw new Error(`El proyecto no tiene ningun episodio ${epN}.`);
    }
    const ep = datos.episodes[i];
    const borrarAssets = String(req.query.assets || '') === '1';

    datos.episodes.splice(i, 1);
    project.save(true);

    /* La carpeta del kit. Si el episodio venia de un kit marcado, se sabe cual
       es; si no (kit suelto de un proyecto de un solo episodio), no se toca
       nada: borrarlo dejaria el proyecto sin guion. */
    let kitBorrado = null;
    if (ep.kit) {
        const carpeta = path.join(project.projectRoot(), 'guion', ep.kit);
        try {
            if (fs.existsSync(carpeta)) {
                fs.rmSync(carpeta, { recursive: true, force: true });
                kitBorrado = ep.kit;
            }
        } catch (err) { /* el episodio ya no esta; la carpeta es lo de menos */ }
    }

    let assetsBorrados = 0;
    if (borrarAssets) {
        for (const sub of ['images', 'voice', 'video', 'podcast', 'music']) {
            try {
                const d = project.assetDir(epN, sub);
                if (fs.existsSync(d)) {
                    assetsBorrados += fs.readdirSync(d).length;
                    fs.rmSync(d, { recursive: true, force: true });
                }
            } catch (err) { /* siguiente */ }
        }
    }

    return {
        borrado: epN,
        titulo: ep.title,
        quedan: datos.episodes.length,
        kitBorrado,
        assetsBorrados,
        aviso: !ep.kit && !kitBorrado
            ? 'El guion de origen sigue en la carpeta del proyecto: si reimportas, el episodio volvera.'
            : null,
    };
}));

router.post('/episode/:n/shot/:shotId', wrap(async (req) => {
    const { shot } = project.getShot(req.params.n, req.params.shotId);
    const allowed = ['imagePrompt', 'videoPrompt', 'camera', 'narration', 'titles', 'notes', 'locked', 'suggestedDuration', 'selectedImage', 'selectedVideo', 'selectedImages', 'pausaAntes', 'pausaDespues', 'fit'];
    for (const field of allowed) {
        if (req.body[field] !== undefined) {
            shot[field] = req.body[field];
        }
    }
    if (req.body.selectedVideo === null) {
        shot.selectedVideo = null;
    }

    /* Varias imagenes en un mismo plano. Se saneala lista aqui y no en el
       cliente: llega de fuera y podria traer cualquier cosa.

       `selectedImage` se mantiene apuntando a la PRIMERA. No es redundante:
       es lo que miran la miniatura del episodio, el "usar como base" y todo lo
       escrito antes de que un plano pudiera tener varias. */
    if (req.body.selectedImages !== undefined) {
        const validas = new Set((shot.images || []).map((i) => i.file));
        const limpia = (Array.isArray(req.body.selectedImages) ? req.body.selectedImages : [])
            .filter((f) => typeof f === 'string' && validas.has(f));
        // Sin duplicados, y como mucho 8: mas imagenes que eso en un plano
        // significa que cada una sale medio segundo y no se ve nada.
        shot.selectedImages = Array.from(new Set(limpia)).slice(0, 8);
        shot.selectedImage = shot.selectedImages[0] || shot.selectedImage || null;
    }

    project.save();
    return shot;
}));

router.post('/episode/:n/shot/:shotId/delete-asset', wrap(async (req) => {
    const { shot } = project.getShot(req.params.n, req.params.shotId);
    const { kind, file } = req.body || {};
    const list = kind === 'video' ? shot.videos : shot.images;
    const index = list.findIndex((x) => x.file === file);
    if (index >= 0) {
        const absPath = project.abs(list[index].file);
        list.splice(index, 1);
        try {
            fs.unlinkSync(absPath);
        } catch (err) { /* ya no existe */ }
    }
    if (kind === 'video' && shot.selectedVideo === file) {
        shot.selectedVideo = shot.videos[0] ? shot.videos[0].file : null;
    }
    if (kind === 'image' && shot.selectedImage === file) {
        shot.selectedImage = shot.images[0] ? shot.images[0].file : null;
    }
    project.save();
    return shot;
}));

/* ------------------------------------------------------------ generacion -- */

router.post('/episode/:n/shot/:shotId/images', wrap(async (req) => {
    const epN = Number(req.params.n);
    const shotId = req.params.shotId;
    return jobs.enqueue({
        kind: 'image',
        label: `Imagenes ${shotId}`,
        meta: { epN, shotId },
        priority: true,
        fn: (ctx) => studio.generateShotImages({
            epN, shotId,
            count: req.body.count,
            providerId: req.body.provider,
            promptOverride: req.body.prompt,
            /* 'seleccionada' o una ruta de material: la IA parte de esa imagen
               en vez de inventarla de cero. */
            base: req.body.base,
            instruccion: req.body.instruccion,
            ctx,
        }),
    });
}));

/** Comprueba con IA que la captura subida es la que se pedia. */
router.post('/episode/:n/shot/:shotId/check-capture', wrap(async (req) => {
    const epN = Number(req.params.n);
    const shotId = req.params.shotId;
    return jobs.enqueue({
        kind: 'check-capture',
        label: `Revisar captura ${shotId}`,
        meta: { epN, shotId },
        priority: true,
        fn: (ctx) => studio.checkShotCapture({
            epN, shotId, providerId: req.body.provider,
            rewrite: req.body.rewrite !== false, ctx,
        }),
    });
}));

/** Retoque con Magnific: what = upscale | relight | style */
router.post('/episode/:n/shot/:shotId/enhance', wrap(async (req) => {
    const epN = Number(req.params.n);
    const shotId = req.params.shotId;
    const what = req.body.what || 'upscale';
    if (!['upscale', 'relight', 'style'].includes(what)) {
        throw new Error('Retoque desconocido: ' + what);
    }
    const NAME = { upscale: 'Ampliar', relight: 'Reiluminar', style: 'Estilo' };
    return jobs.enqueue({
        kind: 'enhance',
        label: `${NAME[what]} ${shotId}`,
        meta: { epN, shotId, what },
        priority: true,
        fn: (ctx) => studio.enhanceShotImage({
            epN, shotId, what,
            providerId: req.body.provider,
            prompt: req.body.prompt,
            referenceShotId: req.body.referenceShotId,
            ctx,
        }),
    });
}));

router.post('/episode/:n/shot/:shotId/video', wrap(async (req) => {
    const epN = Number(req.params.n);
    const shotId = req.params.shotId;
    return jobs.enqueue({
        kind: 'video',
        label: `Video ${shotId}`,
        meta: { epN, shotId },
        fn: (ctx) => studio.generateShotVideo({
            epN, shotId,
            providerId: req.body.provider,
            promptOverride: req.body.prompt,
            durationSec: req.body.duration,
            ctx,
        }),
    });
}));

router.post('/episode/:n/shot/:shotId/voice', wrap(async (req) => {
    const epN = Number(req.params.n);
    const shotId = req.params.shotId;
    return jobs.enqueue({
        kind: 'voice',
        label: `Voz ${shotId}`,
        meta: { epN, shotId },
        priority: true,
        fn: (ctx) => studio.generateShotVoice({
            epN, shotId,
            providerId: req.body.provider,
            voiceId: req.body.voiceId,
            textOverride: req.body.text,
            ctx,
        }),
    });
}));

/* ------------------------------------------------------------- por lotes -- */

router.post('/episode/:n/batch', wrap(async (req) => {
    const epN = Number(req.params.n);
    const episode = project.getEpisode(epN);
    const what = req.body.what; // 'images' | 'voice' | 'video' | 'upscale'
    const onlyMissing = req.body.onlyMissing !== false;

    const targets = episode.shots.filter((shot) => {
        if (shot.locked) {
            return false;
        }
        // Ampliar exige que ya haya imagen elegida, siempre.
        if (what === 'upscale') {
            if (!shot.selectedImage) {
                return false;
            }
            if (!onlyMissing) {
                return true;
            }
            // "Solo lo que falte" = las que aun no se han ampliado.
            const current = shot.images.find((i) => i.file === shot.selectedImage);
            return !current || current.enhancement !== 'upscale';
        }
        if (!onlyMissing) {
            return true;
        }
        if (what === 'images') return !shot.selectedImage;
        if (what === 'voice') {
            /* La voz es POR IDIOMA: "lo que falte" es lo que falte en el idioma
               que se esta viendo, no en el principal. Sin esto, al pasar a otro
               idioma el lote decia que ya estaba todo locutado. */
            const cfg = idiomas.del();
            const v = idiomas.versionPlano(shot, cfg.viendo || cfg.principal, cfg.principal);
            const hayTexto = (v.narration || []).length || studio.narrationText(shot);
            return !v.voiceFile && hayTexto;
        }
        if (what === 'video') return !shot.selectedVideo && shot.selectedImage;
        return false;
    });

    if (!targets.length) {
        return { queued: 0, message: 'No hay planos pendientes para esa tarea.' };
    }

    return jobs.enqueue({
        kind: 'batch-' + what,
        label: `EP${epN}: ${what} x${targets.length}`,
        meta: { epN, what, count: targets.length },
        fn: async (ctx) => {
            // Un plano que falla no tumba el lote: se registra y se sigue. Pero si
            // fallan TODOS (tipicamente falta la clave o el modelo no existe), el
            // trabajo se marca como error para que el usuario no crea que fue bien.
            let done = 0;
            const errors = [];
            for (let i = 0; i < targets.length; i++) {
                if (ctx.isCancelled()) {
                    break;
                }
                const shot = targets[i];
                ctx.progress((i / targets.length) * 100, `${what} — plano ${shot.key} (${i + 1}/${targets.length})`);
                try {
                    if (what === 'images') {
                        await studio.generateShotImages({ epN, shotId: shot.id, count: req.body.count, providerId: req.body.provider, ctx });
                    } else if (what === 'voice') {
                        await studio.generateShotVoice({ epN, shotId: shot.id, providerId: req.body.provider, voiceId: req.body.voiceId, lang: req.body.lang, ctx });
                    } else if (what === 'video') {
                        await studio.generateShotVideo({ epN, shotId: shot.id, providerId: req.body.provider, ctx });
                    } else if (what === 'upscale') {
                        await studio.enhanceShotImage({ epN, shotId: shot.id, what: 'upscale', providerId: req.body.provider, ctx });
                    }
                    done += 1;
                } catch (err) {
                    ctx.log(`FALLO en ${shot.key}: ${err.message}`);
                    errors.push(`${shot.key}: ${err.message}`);
                }
            }
            if (!done && errors.length) {
                throw new Error(`Fallaron los ${errors.length} planos. Primero: ${errors[0]}`);
            }
            if (errors.length) {
                ctx.log(`Terminado con ${errors.length} fallo(s) de ${targets.length}`);
            }
            return { done, failed: errors.length, errors };
        },
    });
}));

/* ---------------------------------------------------------------- musica -- */

router.post('/episode/:n/music', wrap(async (req) => {
    const epN = Number(req.params.n);
    return jobs.enqueue({
        kind: 'music',
        label: `Musica EP${epN}`,
        meta: { epN },
        fn: (ctx) => studio.generateEpisodeMusic({
            epN,
            providerId: req.body.provider,
            promptOverride: req.body.prompt,
            durationSec: req.body.duration,
            ctx,
        }),
    });
}));

router.post('/episode/:n/music/clear', wrap(async (req) => {
    const episode = project.getEpisode(req.params.n);
    episode.music = { prompt: episode.music ? episode.music.prompt : '', file: null };
    project.save();
    return episode.music;
}));

/* ---------------------------------------------------------------- render -- */

/* Orientaciones que se aceptan al montar. `formatosDe()` cae a horizontal ante
   cualquier cosa rara, y montar 20 minutos en la orientacion equivocada sin
   decir nada es peor que fallar: aqui se rechaza y se explica. */
const ORIENTACIONES = new Set(['horizontal', 'vertical', 'cuadrado', 'both', 'todos']);

/**
 * Esta listo este episodio para montarse?
 *
 * La interfaz lo consulta ANTES de encolar el montaje, para poder avisar en el
 * momento en vez de despues de horas de codificacion.
 */
router.get('/episode/:n/revision', wrap(async (req) => {
    const epN = Number(req.params.n);
    const episode = project.getEpisode(epN);
    const cfg = require('./idiomas').del();
    const lang = req.query.lang || cfg.viendo || cfg.principal;
    const rev = require('./revision').revisar(episode, lang);

    /* Y CUANTO VA A TARDAR. Se estima aqui y no en el cliente porque solo el
       servidor sabe que codificador hay, cuantos planos caben en paralelo y
       cuantos segmentos siguen valiendo de un montaje anterior. */
    try {
        const { getSettings } = require('./config');
        const s = getSettings();
        const codecs = require('./codecs');
        const codec = codecs.elegir(s, false);
        const formatos = require('./ffmpeg').formatosDe(s.render.orientation || 'horizontal');
        const conQuemado = Boolean(s.render.burnTitles) || Boolean(s.render.burnSubtitles);

        /* Lo que ya esta montado y sin cambios no se va a volver a hacer. */
        let yaHechos = 0;
        try {
            const cache = require('./cachemontaje');
            const m = cache.leer(project.buildDir(epN));
            const cuantos = Object.keys(m.video || {}).length;
            if (cuantos && rev.resumen.planos) {
                yaHechos = rev.resumen.duracion * Math.min(1, cuantos / rev.resumen.planos);
            }
        } catch (err) { /* sin cache, se estima el episodio entero */ }

        rev.estimacion = require('./estimar').estimar({
            codec,
            formato: formatos[0],
            conQuemado,
            segundosVideo: rev.resumen.duracion * formatos.length,
            paralelo: codecs.paralelismo(s, codec),
            yaHechos: yaHechos * formatos.length,
        });
        rev.estimacion.codec = codec.nombre;
        rev.estimacion.formatos = formatos.length;
    } catch (err) {
        rev.estimacion = null;
    }
    return rev;
}));

/**
 * Que sabe codificar esta maquina.
 *
 * La primera llamada tarda unos segundos: prueba cada codificador de verdad,
 * porque que ffmpeg lo traiga compilado no significa que la maquina lo tenga.
 * Despues va de una cache en disco.
 */
/* ------------------------------------------ buscar y reemplazar -------- */

router.get('/episode/:n/buscar', wrap(async (req) => {
    const episode = project.getEpisode(Number(req.params.n));
    return require('./buscar').buscar(episode, req.query.q, {
        campos: req.query.campos ? String(req.query.campos).split(',') : null,
        sensible: req.query.sensible === '1',
        palabraEntera: req.query.palabra === '1',
        regex: req.query.regex === '1',
    });
}));

/**
 * Reemplazar. Con `simular` no toca nada y solo cuenta que pasaria, que es lo
 * que se ensena antes de confirmar: un reemplazo mal hecho sobre 200 planos no
 * tiene vuelta atras.
 */
router.post('/episode/:n/reemplazar', wrap(async (req) => {
    const epN = Number(req.params.n);
    const episode = project.getEpisode(epN);
    const b = req.body || {};
    const r = require('./buscar').reemplazar(episode, b.buscar, b.reemplazar, {
        campos: b.campos,
        planos: b.planos,
        sensible: Boolean(b.sensible),
        palabraEntera: Boolean(b.palabraEntera),
        regex: Boolean(b.regex),
        simular: Boolean(b.simular),
    });
    if (!b.simular && r.cambios) {
        project.save();
    }
    return r;
}));

/* --------------------------------------------------- coste estimado ---- */

router.get('/episode/:n/coste', wrap(async (req) => {
    const episode = project.getEpisode(Number(req.params.n));
    const settings = require('./config').getSettings();
    const soloFaltantes = req.query.todo !== '1';
    if (req.query.op) {
        return require('./costes').estimar({ operacion: String(req.query.op), episode, settings, soloFaltantes });
    }
    return require('./costes').estimarTodo({ episode, settings, soloFaltantes });
}));

/* ------------------------------------------------------- plantillas ---- */

/**
 * PLANTILLAS. Guardan el "look" de una serie —estilo, voz, ritmo, montaje,
 * proveedores— para reutilizarlo en el siguiente proyecto sin volver a
 * configurarlo todo.
 *
 * NO guardan claves de API ni rutas del disco: eso es de la maquina, no de la
 * serie, y meterlo haria que una plantilla compartida apuntara a carpetas que
 * no existen en el otro ordenador.
 */
const PLANTILLA_CAMPOS = ['providers', 'models', 'style', 'voice', 'render', 'freepik', 'localMedia'];

function ficheroPlantillas() {
    return require('path').join(require('./config').DATA_DIR, 'plantillas.json');
}

function leerPlantillas() {
    try {
        return JSON.parse(fs.readFileSync(ficheroPlantillas(), 'utf8'));
    } catch (err) {
        return {};
    }
}

router.get('/plantillas', wrap(async () => {
    const p = leerPlantillas();
    return Object.keys(p).map((nombre) => ({
        nombre,
        cuando: p[nombre].cuando,
        que: PLANTILLA_CAMPOS.filter((c) => p[nombre].ajustes && p[nombre].ajustes[c]),
    }));
}));

router.post('/plantillas', wrap(async (req) => {
    const nombre = String((req.body || {}).nombre || '').trim().slice(0, 60);
    if (!nombre) {
        throw new Error('Ponle un nombre a la plantilla.');
    }
    const s = require('./config').getSettings();
    const ajustes = {};
    for (const c of PLANTILLA_CAMPOS) {
        if (s[c] !== undefined) { ajustes[c] = JSON.parse(JSON.stringify(s[c])); }
    }
    /* La carpeta del guion NO va: es de este proyecto, no del estilo. */
    delete ajustes.sourceDir;

    const todas = leerPlantillas();
    todas[nombre] = { cuando: new Date().toISOString(), ajustes };
    fs.mkdirSync(require('path').dirname(ficheroPlantillas()), { recursive: true });
    fs.writeFileSync(ficheroPlantillas(), JSON.stringify(todas, null, 2));
    return { nombre, guardada: true };
}));

router.post('/plantillas/aplicar', wrap(async (req) => {
    const nombre = String((req.body || {}).nombre || '');
    const todas = leerPlantillas();
    if (!todas[nombre]) {
        throw new Error('No existe la plantilla "' + nombre + '".');
    }
    /* Se aplica SOBRE lo que hay, no se sustituye: asi una plantilla antigua a
       la que le falten ajustes nuevos no los borra. */
    return require('./config').saveSettings(todas[nombre].ajustes);
}));

router.post('/plantillas/borrar', wrap(async (req) => {
    const nombre = String((req.body || {}).nombre || '');
    const todas = leerPlantillas();
    delete todas[nombre];
    fs.writeFileSync(ficheroPlantillas(), JSON.stringify(todas, null, 2));
    return { borrada: nombre };
}));

router.get('/rotulos/disenos', wrap(async () => {
    const d = require('./rotulos').DISENOS;
    return Object.keys(d).map((id) => ({ id, nombre: d[id].nombre, nota: d[id].nota }));
}));

router.get('/codecs', wrap(async (req) => {
    if (req.query.rehacer === '1') {
        await require('./codecs').detectarAsync(true);
    }
    return require('./codecs').resumenAsync();
}));

/**
 * Montar TODOS los episodios, uno detras de otro.
 *
 * Va como UN SOLO trabajo en la cola, no como uno por episodio: encolar diez
 * montajes por separado los lanzaria a la vez o dejaria la cola imposible de
 * seguir, y ademas no habria forma de cancelar la tanda entera.
 *
 * Si un episodio falla, se apunta y se SIGUE con los demas. Que el cuatro este
 * a medias no es razon para no entregar los otros nueve.
 */
router.post('/render-todos', wrap(async (req) => {
    const cuerpo = req.body || {};
    const pedida = cuerpo.orientation;
    if (pedida && !ORIENTACIONES.has(String(pedida))) {
        throw new Error(`Formato de episodio no valido: "${pedida}".`);
    }
    const lang = cuerpo.lang;
    if (lang && !translate.IDIOMAS.some((l) => l.code === lang)) {
        throw new Error('Idioma de montaje desconocido: ' + lang);
    }

    const datos = project.load();
    const numeros = (datos && datos.episodes ? datos.episodes : []).map((e) => e.n);
    if (!numeros.length) {
        throw new Error('No hay episodios que montar.');
    }

    return jobs.enqueue({
        kind: 'render',
        label: `Montaje de ${numeros.length} episodios` + (lang ? ` [${lang}]` : ''),
        meta: { epN: null, orientation: pedida || null, lang: lang || null, todos: numeros.length },
        fn: async (ctx) => {
            const entregas = [];
            const fallos = [];
            for (let i = 0; i < numeros.length; i++) {
                if (ctx.isCancelled()) {
                    throw new Error('Cancelado por el usuario');
                }
                const n = numeros[i];
                ctx.progress((i / numeros.length) * 100, `Episodio ${n} (${i + 1} de ${numeros.length})`);
                ctx.log(`--- EPISODIO ${n} ---`);
                try {
                    const r = await studio.renderEpisode({ epN: n, ctx, options: cuerpo });
                    entregas.push({ epN: n, resultado: r });
                } catch (err) {
                    /* Uno roto no puede llevarse por delante los otros nueve. */
                    ctx.log(`!! El episodio ${n} ha fallado: ${err.message}`);
                    fallos.push({ epN: n, error: err.message });
                }
            }
            ctx.progress(100, `${entregas.length} montados` + (fallos.length ? `, ${fallos.length} con problemas` : ''));
            if (!entregas.length) {
                throw new Error('No se ha podido montar ningun episodio:\n'
                    + fallos.map((f) => `  EP${f.epN}: ${f.error}`).join('\n'));
            }
            return { entregas, fallos };
        },
    });
}));

router.post('/episode/:n/render', wrap(async (req) => {
    const epN = Number(req.params.n);
    const pedida = (req.body || {}).orientation;
    if (pedida && !ORIENTACIONES.has(String(pedida))) {
        throw new Error(`Formato de episodio no valido: "${pedida}". `
            + 'Los validos son: ' + Array.from(ORIENTACIONES).join(', ') + '.');
    }
    const lang = (req.body || {}).lang;
    if (lang && !translate.IDIOMAS.some((l) => l.code === lang)) {
        throw new Error('Idioma de montaje desconocido: ' + lang);
    }
    return jobs.enqueue({
        kind: 'render',
        // La orientacion va en la etiqueta: con varios montajes del mismo
        // episodio en la cola, si no se distingue cual es cual no sirve de nada.
        label: `Montaje EP${epN}` + (lang ? ` [${lang}]` : '') + (pedida ? ` (${pedida})` : ''),
        meta: { epN, orientation: pedida || null, lang: lang || null },
        fn: (ctx) => studio.renderEpisode({ epN, ctx, options: req.body || {} }),
    });
}));

router.post('/episode/:n/podcast', wrap(async (req) => {
    const epN = Number(req.params.n);
    return jobs.enqueue({
        kind: 'podcast',
        label: `Podcast EP${epN}`,
        meta: { epN },
        fn: (ctx) => studio.renderPodcast({ epN, ctx }),
    });
}));

/* -------------------------------------------------------------- ayuda IA -- */

router.post('/ai/improve-image-prompt', wrap(async (req) => ({
    prompt: await studio.improveImagePrompt({
        epN: req.body.epN, shotId: req.body.shotId, instruction: req.body.instruction, providerId: req.body.provider,
    }),
})));

router.post('/ai/improve-video-prompt', wrap(async (req) => ({
    prompt: await studio.improveVideoPrompt({
        epN: req.body.epN, shotId: req.body.shotId, instruction: req.body.instruction, providerId: req.body.provider,
    }),
})));

router.post('/ai/youtube-meta', wrap(async (req) => studio.generateYoutubeMeta({
    epN: req.body.epN, providerId: req.body.provider,
})));

/**
 * Mejorar con IA CUALQUIER campo de texto: narracion, rotulos, prompt de
 * imagen, prompt de video, escena o titulo del episodio.
 *
 * `usarActual: false` = "propon otra cosa desde cero" en vez de pulir lo que hay.
 * No guarda nada: devuelve la propuesta y el usuario decide si la aplica.
 */
router.post('/ai/mejorar', wrap(async (req) => {
    const b = req.body || {};
    return {
        campo: b.campo,
        texto: await studio.mejorarConIA({
            epN: Number(b.epN),
            shotId: b.shotId,
            campo: b.campo,
            instruccion: b.instruccion,
            usarActual: b.usarActual !== false,
            idioma: b.idioma,
            providerId: b.provider,
        }),
    };
}));

/** Que campos se pueden mejorar, para que la interfaz los pinte sola. */
router.get('/ai/mejoras', wrap(async () => Object.entries(studio.MEJORAS)
    .map(([id, m]) => ({ id, etiqueta: m.etiqueta }))));

/* --------------------------------------------------------------- idiomas -- */

/** Configuracion de idiomas del proyecto abierto. */
router.get('/idiomas', wrap(async () => ({
    disponibles: translate.IDIOMAS,
    proyecto: idiomas.del(),
})));

router.post('/idiomas', wrap(async (req) => {
    const b = req.body || {};
    const cfg = {};
    if (b.principal) { cfg.principal = String(b.principal); }
    if (Array.isArray(b.adicionales)) { cfg.adicionales = b.adicionales.map(String); }
    if (Array.isArray(b.conVoz)) { cfg.conVoz = b.conVoz.map(String); }
    if (Array.isArray(b.conVideo)) { cfg.conVideo = b.conVideo.map(String); }
    if (Array.isArray(b.conSubtitulos)) { cfg.conSubtitulos = b.conSubtitulos.map(String); }
    if (b.viendo) { cfg.viendo = String(b.viendo); }
    return idiomas.guardar(cfg);
}));

/** Cambia solo el idioma que se esta VIENDO en el editor. */
router.post('/idiomas/ver', wrap(async (req) => idiomas.guardar({
    viendo: String((req.body || {}).lang || ''),
})));

/**
 * Guarda narracion o rotulos EN UN IDIOMA concreto.
 *
 * El idioma principal escribe en los campos de siempre del plano; los demas en
 * `shot.i18n[codigo]`. Editar una traduccion nunca toca el original.
 */
router.post('/episode/:n/i18n', wrap(async (req) => {
    const epN = Number(req.params.n);
    const b = req.body || {};
    const cfg = idiomas.del();
    const lang = String(b.lang || cfg.principal);
    const campo = String(b.campo || '');
    if (!['narration', 'titles', 'title', 'subtitle'].includes(campo)) {
        throw new Error('Campo no editable por idioma: ' + campo);
    }
    const valor = Array.isArray(b.valor) ? b.valor.map(String) : String(b.valor || '');

    if (campo === 'title' || campo === 'subtitle') {
        const ep = project.getEpisode(epN);
        idiomas.ponerVersionEpisodio(ep, lang, cfg.principal,
            { [campo]: Array.isArray(valor) ? valor.join(' ') : valor });
        project.save(true);
        return { ok: true, lang, campo };
    }

    const { shot } = project.getShot(epN, String(b.shotId || ''));
    idiomas.ponerVersionPlano(shot, lang, cfg.principal, { [campo]: valor });
    /* Si cambia la narracion, la locucion que habia ya no corresponde a este
       texto: se invalida para que no se monte un audio que dice otra cosa. */
    if (campo === 'narration') {
        const v = idiomas.versionPlano(shot, lang, cfg.principal);
        v.voiceFile = null;
        v.voiceDuration = 0;
        if (lang === cfg.principal) {
            shot.voiceFile = null;
            shot.voiceDuration = 0;
        }
    }
    project.save(true);
    return { ok: true, lang, campo };
}));

/**
 * Sube un fichero a un plano (imagen o clip) desde el navegador, en base64.
 * `seleccionar: false` lo deja como variante sin activarlo, que es lo que hace
 * falta para usarlo como imagen de PARTIDA sin cambiar el plano.
 */
router.post('/episode/:n/shot/:shotId/upload', wrap(async (req) => {
    const epN = Number(req.params.n);
    const shotId = req.params.shotId;
    const b = req.body || {};
    const kind = b.kind === 'videos' ? 'videos' : 'images';
    const m = String(b.dataUrl || '').match(/^data:([^;]+);base64,(.+)$/);
    if (!m) {
        throw new Error('No he recibido el fichero.');
    }
    const buffer = Buffer.from(m[2], 'base64');
    if (buffer.length > 200 * 1024 * 1024) {
        throw new Error('El fichero pasa de 200 MB.');
    }
    const limpio = String(b.name || 'archivo').replace(/[\\/]/g, '_');
    const rel = project.saveAsset(epN, kind, `${project.stamp()}_${limpio}`, buffer);

    const { shot } = project.getShot(epN, shotId);
    const entry = {
        file: rel, provider: 'subida', model: 'fichero propio',
        prompt: '', createdAt: new Date().toISOString(),
    };
    if (kind === 'videos') {
        shot.videos.unshift(entry);
        if (b.seleccionar !== false) { shot.selectedVideo = rel; }
    } else {
        shot.images.unshift(entry);
        if (b.seleccionar !== false) { shot.selectedImage = rel; }
    }
    project.save(true);
    return { file: rel, kind };
}));

/** Traduce un episodio a un idioma (o a todos los adicionales). */
router.post('/episode/:n/traducir', wrap(async (req) => {
    const epN = Number(req.params.n);
    const lang = (req.body || {}).lang;
    const forzar = Boolean((req.body || {}).forzar);
    return jobs.enqueue({
        kind: 'translate',
        label: `Traducir EP${epN}` + (lang ? ` a ${lang}` : ' a todos'),
        meta: { epN, lang },
        fn: (ctx) => (lang
            ? idiomas.traducirEpisodio({ epN, lang, providerId: req.body.provider, ctx, forzar })
            : idiomas.traducirTodos({ epN, providerId: req.body.provider, ctx, forzar })),
    });
}));

/* -------------------------------------------------------------- investigar -- */

/**
 * La IA se documenta sobre un tema y propone por donde buscar imagenes.
 * No guarda nada: devuelve el dossier para que se use al crear o al ampliar.
 */
router.post('/investigar', wrap(async (req) => {
    const b = req.body || {};
    const tema = String(b.tema || '').trim();
    if (!tema) {
        throw new Error('Escribe el tema sobre el que quieres que se documente.');
    }
    return jobs.enqueue({
        kind: 'research',
        label: 'Documentar: ' + tema.slice(0, 40),
        priority: true,
        fn: (ctx) => investigar.documentar({
            tema, idioma: b.idioma, profundidad: b.profundidad, providerId: b.provider, ctx,
        }),
    });
}));

/**
 * Busca, descarga y mira imagenes REALES para llenar un episodio.
 * Es lo que salva un podcast largo: veinte minutos con cuatro imagenes
 * generadas se ven pobrisimos.
 */
router.post('/episode/:n/ilustrar', wrap(async (req) => {
    const epN = Number(req.params.n);
    const b = req.body || {};
    const consultas = Array.isArray(b.consultas) && b.consultas.length
        ? b.consultas
        : (b.tema ? [String(b.tema)] : []);
    if (!consultas.length) {
        throw new Error('No hay consultas de imagen. Documenta el tema primero o escribe una busqueda.');
    }
    return jobs.enqueue({
        kind: 'illustrate',
        label: `Buscar imagenes EP${epN}`,
        fn: async (ctx) => {
            const r = await investigar.reunirImagenes({
                consultas,
                max: Math.max(5, Math.min(120, Number(b.max) || 40)),
                describir: b.describir !== false,
                ctx,
            });
            if (!r.imagenes.length) {
                return r;
            }

            /* Se guardan como material del episodio y se reparten entre los
               planos que no tienen imagen. Lo que sobra queda en la reserva:
               un podcast largo agradece tener de donde elegir. */
            ctx.log(`Guardando ${r.imagenes.length} imagenes...`);
            const episode = project.getEpisode(epN);
            const guardadas = [];
            for (let i = 0; i < r.imagenes.length; i++) {
                const img = r.imagenes[i];
                const nombre = `busq_${String(i + 1).padStart(3, '0')}_${project.stamp()}.${img.ext || 'jpg'}`;
                guardadas.push({
                    file: project.saveAsset(epN, 'images', nombre, img.buffer),
                    vista: img.vista || img.titulo || '',
                    autor: img.autor || '',
                    licencia: img.licencia || '',
                    fuente: img.fuente || '',
                    origen: img.pagina || img.url,
                });
            }

            episode.biblioteca = (episode.biblioteca || []).concat(guardadas);

            let colocadas = 0;
            if (b.rellenarPlanos !== false) {
                for (const shot of (episode.shots || [])) {
                    if (shot.selectedImage || shot.kind === 'screenshot') { continue; }
                    const img = guardadas[colocadas];
                    if (!img) { break; }
                    shot.images.unshift({
                        file: img.file, provider: 'busqueda', model: img.fuente,
                        prompt: img.vista, origen: img.origen,
                        autor: img.autor, licencia: img.licencia,
                        createdAt: new Date().toISOString(),
                    });
                    shot.selectedImage = img.file;
                    if (!shot.imagePrompt) { shot.imagePrompt = img.vista; }
                    colocadas += 1;
                }
            }
            project.save(true);
            ctx.log(`${guardadas.length} imagenes guardadas, ${colocadas} colocadas en planos.`);
            return {
                guardadas: guardadas.length,
                colocadas,
                enReserva: guardadas.length - colocadas,
                creditos: r.creditos,
            };
        },
    });
}));

/** Creditos de las imagenes usadas, para publicar el video en regla. */
router.get('/episode/:n/creditos', wrap(async (req) => {
    const episode = project.getEpisode(Number(req.params.n));
    const lineas = [];
    for (const shot of (episode.shots || [])) {
        const img = (shot.images || []).find((i) => i.file === shot.selectedImage);
        if (img && (img.autor || img.licencia)) {
            lineas.push(`${shot.key} — ${img.prompt || 'imagen'} · ${img.autor || 'autor desconocido'}`
                + ` (${img.licencia || 'sin licencia especificada'})${img.origen ? ' · ' + img.origen : ''}`);
        }
    }
    return {
        creditos: lineas,
        texto: lineas.length
            ? 'CREDITOS DE IMAGEN\n\n' + lineas.join('\n')
            : 'Ninguna imagen de este episodio viene de una fuente externa con licencia: no hacen falta creditos.',
    };
}));

/* ------------------------------------------------- modelos de video -- */

/**
 * El catalogo de modelos de video con su precio por segundo, lo que cuesta un
 * clip con lo que hay elegido ahora, y —si hay clave de Google— que modelos
 * Veo puede usar esa clave segun la propia API. Es lo que pinta la pantalla
 * de Ajustes junto a cada modelo.
 */
router.get('/video/modelos', wrap(async (req) => {
    const videomodelos = require('./videomodelos');
    const settings = config.getSettings();
    const salida = {
        catalogo: videomodelos.listar(),
        campos: { modelo: videomodelos.CAMPO_MODELO, resolucion: videomodelos.CAMPO_RESOLUCION },
        elegido: videomodelos.coste(settings, 8),
        masBarato: videomodelos.masBaratoDeTodos(),
        veo: { disponibles: [], resuelto: '', error: '' },
    };
    if (config.getKey('gemini') && req.query.veo !== '0') {
        try {
            const gemini = providers.get('gemini');
            salida.veo.disponibles = await gemini.listVideoModels();
            salida.veo.resuelto = await gemini.resolverVeo(settings.models.geminiVideo);
        } catch (err) {
            salida.veo.error = err.message;
        }
    }
    return salida;
}));

/* ------------------------------------------------- actualizaciones -- */

router.get('/actualizaciones', wrap(async (req) => require('./actualizaciones').comprobar({
    forzar: req.query.forzar === '1',
})));

/* ----------------------------------------------------- gasto y control -- */

router.get('/gasto', wrap(async () => gasto.resumen()));

router.post('/gasto/reiniciar', wrap(async () => gasto.reiniciarHoy()));

/* ------------------------------------------------------- cache de voces -- */

/**
 * La misma frase con la misma voz no se paga dos veces: se guarda el audio y
 * se reusa al montar el video, el podcast y cada reintento.
 * Aqui se ve cuanto ocupa y se puede vaciar si se ha cambiado algo de la voz
 * y se quiere volver a locutar todo de verdad.
 */
router.get('/voz/cache', wrap(async () => require('./cachevoz').estado()));

router.post('/voz/cache/vaciar', wrap(async () => ({
    borradas: require('./cachevoz').vaciar(),
})));

/* -------------------------------------------- producir la serie entera -- */

/**
 * Produce TODOS los episodios de una pasada.
 *
 * Un documental de 6 episodios eran 18 rondas a mano (imagenes, voz y montaje
 * por episodio). Aqui se encola una sola vez y va.
 *
 * Un episodio que falla NO tumba la serie: se anota y se sigue con el
 * siguiente. Perder cinco episodios porque el tercero se quedo sin cuota seria
 * absurdo.
 */
router.post('/serie/producir', wrap(async (req) => {
    const b = req.body || {};
    const VALIDAS = ['images', 'voice', 'music', 'render', 'podcast'];
    const partes = (Array.isArray(b.partes) && b.partes.length ? b.partes : ['images', 'voice', 'render'])
        .filter((p) => VALIDAS.includes(p));
    if (!partes.length) {
        throw new Error('Elige al menos una parte: ' + VALIDAS.join(', '));
    }
    const datos = project.load();
    if (!datos) {
        throw new Error('No hay ningun proyecto abierto.');
    }
    const episodios = (Array.isArray(b.episodios) && b.episodios.length)
        ? (datos.episodes || []).filter((e) => b.episodios.includes(e.n))
        : (datos.episodes || []);
    if (!episodios.length) {
        throw new Error('El proyecto no tiene episodios.');
    }

    return jobs.enqueue({
        kind: 'serie',
        label: `Producir la serie (${episodios.length} episodios)`,
        meta: { episodios: episodios.length, partes },
        fn: async (ctx) => {
            const hechos = [];
            const fallos = [];
            const total = episodios.length * partes.length;
            let paso = 0;

            for (const ep of episodios) {
                if (ctx.isCancelled()) { break; }
                ctx.log(`--- EPISODIO ${ep.n}: ${ep.title} ---`);
                const resultado = { n: ep.n, titulo: ep.title, hecho: [] };

                for (const parte of partes) {
                    if (ctx.isCancelled()) { break; }
                    paso += 1;
                    ctx.progress((paso / total) * 100, `EP${ep.n} · ${parte}`);
                    try {
                        if (parte === 'images') {
                            for (const shot of (ep.shots || [])) {
                                if (ctx.isCancelled()) { break; }
                                if (shot.selectedImage || shot.kind === 'screenshot' || shot.locked) { continue; }
                                await studio.generateShotImages({
                                    epN: ep.n, shotId: shot.id, providerId: b.provider, ctx,
                                });
                            }
                        } else if (parte === 'voice') {
                            for (const shot of (ep.shots || [])) {
                                if (ctx.isCancelled()) { break; }
                                if (shot.voiceFile || shot.locked || !studio.narrationText(shot)) { continue; }
                                await studio.generateShotVoice({
                                    epN: ep.n, shotId: shot.id, providerId: b.provider, ctx,
                                });
                            }
                        } else if (parte === 'music') {
                            if (!(ep.music && ep.music.file)) {
                                await studio.generateEpisodeMusic({ epN: ep.n, providerId: b.provider, ctx });
                            }
                        } else if (parte === 'render') {
                            await studio.renderEpisode({ epN: ep.n, ctx, options: b.opciones || {} });
                        } else if (parte === 'podcast') {
                            await studio.renderPodcast({ epN: ep.n, ctx });
                        }
                        resultado.hecho.push(parte);
                    } catch (err) {
                        /* Un episodio que falla no tumba la serie. Si es el tope
                           de gasto, se para TODO: seguir seria pedir mas de lo
                           que el usuario ha autorizado. */
                        if (/TOPE DE GASTO/.test(err.message)) {
                            ctx.log('PARADO: ' + err.message.split('\n')[0]);
                            fallos.push({ n: ep.n, parte, error: err.message });
                            hechos.push(resultado);
                            return { hechos, fallos, parado: 'tope de gasto' };
                        }
                        ctx.log(`  EP${ep.n} · ${parte}: ${err.message}`);
                        fallos.push({ n: ep.n, parte, error: err.message });
                    }
                }
                hechos.push(resultado);
            }

            ctx.log(`Serie terminada: ${hechos.length} episodios, ${fallos.length} fallos.`);
            return { hechos, fallos };
        },
    });
}));

/* -------------------------------------------- biblia visual (elementos) -- */

/** Lugares, objetos y vehiculos recurrentes con su imagen de referencia. */
router.get('/elementos', wrap(async () => ({
    elementos: personajes.elementos(),
    tipos: ['lugar', 'objeto', 'vehiculo', 'criatura', 'otro'],
})));

router.post('/elementos', wrap(async (req) => ({
    elementos: personajes.guardarElementos((req.body || {}).elementos),
})));

/** Sube la foto de referencia de un elemento. */
router.post('/elementos/:id/foto', wrap(async (req) => {
    const id = personajes.normalizar(req.params.id);
    const lista = personajes.elementos();
    const el = personajes.buscarElemento(id, lista);
    if (!el) {
        throw new Error('No existe el elemento: ' + id);
    }
    const m = String((req.body || {}).dataUrl || '').match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/i);
    if (!m) {
        throw new Error('La imagen tiene que ser PNG, JPG o WEBP.');
    }
    const buffer = Buffer.from(m[2], 'base64');
    if (buffer.length > 12 * 1024 * 1024) {
        throw new Error('La imagen pasa de 12 MB.');
    }
    const ext = /jpe?g/i.test(m[1]) ? 'jpg' : m[1].toLowerCase();
    el.fotos = (el.fotos || []).concat([
        project.saveAsset(1, 'images', `elemento_${id}_${project.stamp()}.${ext}`, buffer),
    ]).slice(-6);
    return { elementos: personajes.guardarElementos(lista) };
}));

/** Genera con IA la imagen de referencia de un elemento. */
router.post('/elementos/:id/foto/generar', wrap(async (req) => {
    const id = personajes.normalizar(req.params.id);
    const el = personajes.buscarElemento(id);
    if (!el) {
        throw new Error('No existe el elemento: ' + id);
    }
    return jobs.enqueue({
        kind: 'elem-photo',
        label: `Imagen de ${el.nombre}`,
        priority: true,
        fn: async (ctx) => {
            ctx.log(`Generando la referencia de ${el.nombre}...`);
            const res = await providers.call('image', {
                prompt: String((req.body || {}).prompt || '').trim()
                    || `Reference image of ${el.nombre}. ${el.descripcion || ''}. `
                       + `Establishing wide view, neutral daylight, photorealistic, sharp focus, no people, no text.`,
                aspect: '16:9',
                count: Math.max(1, Math.min(3, Number((req.body || {}).count) || 2)),
            }, (req.body || {}).provider);

            const lista = personajes.elementos();
            const e = personajes.buscarElemento(id, lista);
            const nuevas = [];
            for (const img of res) {
                if (!img.buffer || !img.buffer.length) { continue; }
                nuevas.push(project.saveAsset(1, 'images',
                    `elemento_${id}_ia_${project.stamp()}.${img.ext || 'png'}`, img.buffer));
            }
            if (!nuevas.length) {
                throw new Error('El proveedor no ha devuelto ninguna imagen.');
            }
            e.fotos = (e.fotos || []).concat(nuevas).slice(-6);
            personajes.guardarElementos(lista);
            return { fotos: nuevas };
        },
    });
}));

/* ---------------------------------------------------- efectos de sonido -- */

/** Genera el efecto [SONIDO] de un plano. */
router.post('/episode/:n/shot/:shotId/sonido', wrap(async (req) => {
    const epN = Number(req.params.n);
    const shotId = req.params.shotId;
    return jobs.enqueue({
        kind: 'sfx',
        label: `Sonido ${shotId}`,
        priority: true,
        fn: (ctx) => studio.generateShotSound({
            epN, shotId,
            providerId: (req.body || {}).provider,
            promptOverride: (req.body || {}).prompt,
            ctx,
        }),
    });
}));

/* ------------------------------------------------------------------ extras -- */

/** Cuanto cuesta terminar lo que falta. No gasta nada: solo cuenta. */
router.get('/presupuesto', wrap(async (req) => extras.presupuesto({
    epN: req.query.epN ? Number(req.query.epN) : null,
    incluirVideo: req.query.video === '1',
    variantesPorPlano: Number(req.query.variantes) || 3,
})));

/** Miniatura de YouTube generada con IA. */
router.post('/episode/:n/miniatura', wrap(async (req) => {
    const epN = Number(req.params.n);
    return jobs.enqueue({
        kind: 'thumbnail',
        label: `Miniatura EP${epN}`,
        priority: true,
        fn: (ctx) => extras.generarMiniatura({
            epN,
            texto: (req.body || {}).texto,
            variantes: (req.body || {}).variantes,
            providerId: (req.body || {}).provider,
            ctx,
        }),
    });
}));

/** Quema el texto sobre una miniatura y la deja lista para subir a YouTube. */
router.post('/episode/:n/miniatura/texto', wrap(async (req) => {
    const b = req.body || {};
    if (!b.file) {
        throw new Error('Elige primero cual de las miniaturas.');
    }
    return jobs.enqueue({
        kind: 'thumb-text',
        label: `Miniatura final EP${req.params.n}`,
        priority: true,
        fn: (ctx) => extras.quemarTextoMiniatura({
            epN: Number(req.params.n),
            file: b.file,
            texto: b.texto,
            posicion: b.posicion === 'derecha' ? 'derecha' : 'izquierda',
            ctx,
        }),
    });
}));

/** Titulo, descripcion y hashtags adaptados a cada red social. */
router.post('/episode/:n/social', wrap(async (req) => {
    const epN = Number(req.params.n);
    return jobs.enqueue({
        kind: 'social',
        label: `Textos de publicacion EP${epN}`,
        priority: true,
        fn: (ctx) => extras.metadatosPorPlataforma({
            epN, redes: (req.body || {}).redes, providerId: (req.body || {}).provider, ctx,
        }),
    });
}));

/** Transcripcion completa del episodio. */
router.get('/episode/:n/transcripcion', wrap(async (req) => extras.transcripcion({
    epN: Number(req.params.n),
    conTiempos: req.query.tiempos !== '0',
    formato: req.query.formato === 'md' ? 'md' : 'txt',
})));

/** Ganchos alternativos para probar cual funciona mejor. */
router.post('/episode/:n/ganchos', wrap(async (req) => {
    const epN = Number(req.params.n);
    return jobs.enqueue({
        kind: 'hooks',
        label: `Ganchos EP${epN}`,
        priority: true,
        fn: (ctx) => extras.ganchosAlternativos({
            epN, cuantos: (req.body || {}).cuantos, providerId: (req.body || {}).provider, ctx,
        }),
    });
}));

/** Aplica uno de los ganchos propuestos al primer plano. */
router.post('/episode/:n/ganchos/aplicar', wrap(async (req) => {
    const epN = Number(req.params.n);
    const texto = String((req.body || {}).texto || '').trim();
    if (!texto) {
        throw new Error('No has elegido ningun gancho.');
    }
    const episode = project.getEpisode(epN);
    const primero = (episode.shots || [])[0];
    if (!primero) {
        throw new Error('El episodio no tiene planos.');
    }
    primero.narration = [texto];
    // El audio anterior decia otra cosa: se invalida.
    primero.voiceFile = null;
    primero.voiceDuration = 0;
    project.save(true);
    return { aplicado: true };
}));

/** Duplica un proyecto entero con otro nombre. */
router.post('/projects/duplicar', wrap(async (req) => {
    const b = req.body || {};
    return extras.duplicarProyecto({
        slug: b.slug || project.getCurrentSlug(),
        nombreNuevo: b.nombre,
    });
}));

/* ---------------------------------------------- biblioteca de voces -- */

/**
 * Voces de la biblioteca compartida de ElevenLabs: acentos, edades y registros
 * que no estan en el catalogo por defecto. Es lo que hace que un reparto suene
 * a personas distintas y no a un locutor haciendo voces.
 */
router.get('/voices/biblioteca', wrap(async (req) => {
    if (!config.getKey('elevenlabs')) {
        throw new Error('Necesitas la clave de ElevenLabs para ver la biblioteca de voces.');
    }
    const eleven = providers.get('elevenlabs');
    return {
        voces: await eleven.listSharedVoices({
            idioma: req.query.idioma,
            genero: req.query.genero,
            edad: req.query.edad,
            busqueda: req.query.q,
            pagina: Number(req.query.pagina) || 0,
        }),
        nota: 'Son voces con licencia de uso. NO hay voces de personas famosas: '
            + 'clonar la voz de alguien real sin su permiso es suplantacion y ElevenLabs las retira.',
    };
}));

/** Anade una voz de la biblioteca a tu cuenta para poder usarla. */
router.post('/voices/biblioteca/anadir', wrap(async (req) => {
    const b = req.body || {};
    if (!b.publicOwnerId || !b.voiceId) {
        throw new Error('Falta la voz que quieres anadir.');
    }
    const eleven = providers.get('elevenlabs');
    return eleven.addSharedVoice({
        publicOwnerId: b.publicOwnerId, voiceId: b.voiceId, nombre: b.nombre,
    });
}));

/* ------------------------------------------------------------- personajes -- */

/** Reparto del proyecto: quien habla y con que voz. */
router.get('/personajes', wrap(async () => ({
    personajes: personajes.del(),
    narrador: personajes.NARRADOR,
})));

router.post('/personajes', wrap(async (req) => ({
    personajes: personajes.guardar((req.body || {}).personajes),
})));

/**
 * Detecta personajes en el material de origen (libro, EPUB, DOCX...).
 * Devuelve la propuesta SIN guardarla: el reparto lo decide el usuario.
 */
router.post('/personajes/detectar', wrap(async (req) => {
    const b = req.body || {};
    let texto = String(b.texto || '');

    if (!texto && b.file) {
        const abs = project.abs(b.file);
        if (!fs.existsSync(abs)) {
            throw new Error('No encuentro el documento: ' + b.file);
        }
        const r = extract.extract(abs);
        if (r.kind === 'pdf') {
            throw new Error('Ese PDF no tiene texto extraible (puede estar escaneado). '
                + 'Prueba con el EPUB o el DOCX, o pega un fragmento con dialogo.');
        }
        texto = r.text || '';
    }

    /* Sin fuente concreta se usa el guion que ya hay: sirve para repartir voces
       en un proyecto que ya existe. */
    if (!texto && project.exists()) {
        const d = project.load();
        texto = (d.episodes || [])
            .flatMap((e) => (e.shots || []).flatMap((s) => s.narration || []))
            .join('\n');
    }

    return jobs.enqueue({
        kind: 'personajes',
        label: 'Detectar personajes',
        priority: true,
        fn: async (ctx) => {
            /* Primero, gratis: los hablantes que YA estan marcados en el guion
               ("**BRUNO:**" o "[VOZ:ANA]"). Preguntarle a la IA quien habla en
               un texto donde los nombres ya estan escritos es tirar dinero. */
            const delGuion = personajes.altaDesdeGuion();
            const nuevos = delGuion.filter((p) => p.id !== personajes.NARRADOR);
            if (nuevos.length) {
                ctx.log(`Hablantes ya marcados en el guion: ${nuevos.map((p) => p.nombre).join(', ')}`);
                return { esLibro: false, tieneDialogo: true, personajes: nuevos, delGuion: true };
            }
            // Sin marcas: hay que leerlo con la IA.
            return personajes.detectar({ texto, providerId: b.provider, ctx });
        },
    });
}));

/**
 * Asigna voces automaticamente a los personajes que no tengan.
 * Empareja por genero y no repite voz: dos personajes con la misma voz en un
 * dialogo son indistinguibles, que es justo lo que hay que evitar.
 */
router.post('/personajes/repartir-voces', wrap(async (req) => {
    const lista = (req.body || {}).personajes || personajes.del();
    let voces = [];
    if (config.getKey('elevenlabs')) {
        try {
            voces = await providers.get('elevenlabs').listVoices();
        } catch (err) {
            throw new Error('No he podido leer las voces de ElevenLabs: ' + err.message);
        }
    }
    if (!voces.length) {
        throw new Error('No hay voces disponibles. Pon la clave de ElevenLabs en Ajustes.');
    }
    return { personajes: personajes.guardar(personajes.repartirVoces(lista, voces)) };
}));

/**
 * Sube una FOTO DE REFERENCIA de un personaje.
 *
 * Es lo que hace que el personaje tenga la misma cara en todos los episodios,
 * los de antes y los de despues: las fotos son del proyecto, no del episodio.
 * Con dos o tres fotos desde angulos distintos el parecido mejora bastante.
 */
router.post('/personajes/:id/foto', wrap(async (req) => {
    const id = personajes.normalizar(req.params.id);
    const b = req.body || {};
    const lista = personajes.del();
    const quien = personajes.buscar(id, lista);
    if (!quien) {
        throw new Error('No existe el personaje: ' + id);
    }

    const m = String(b.dataUrl || '').match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/i);
    if (!m) {
        throw new Error('La foto tiene que ser PNG, JPG o WEBP.');
    }
    const buffer = Buffer.from(m[2], 'base64');
    if (buffer.length > 12 * 1024 * 1024) {
        throw new Error('La foto pasa de 12 MB. Reducela antes de subirla.');
    }
    const ext = /jpe?g/i.test(m[1]) ? 'jpg' : m[1].toLowerCase();

    /* Se guardan en el episodio 1 aunque sean del proyecto: `images` es una
       carpeta de material como cualquier otra y asi viajan en la exportacion. */
    const rel = project.saveAsset(1, 'images', `personaje_${id}_${project.stamp()}.${ext}`, buffer);
    quien.fotos = (quien.fotos || []).concat([rel]).slice(-6);
    if (b.aspecto) { quien.aspecto = String(b.aspecto).slice(0, 400); }

    return { personajes: personajes.guardar(lista), foto: rel };
}));

/** Quita una foto de referencia. */
router.post('/personajes/:id/foto/quitar', wrap(async (req) => {
    const id = personajes.normalizar(req.params.id);
    const file = String((req.body || {}).file || '');
    const lista = personajes.del();
    const quien = personajes.buscar(id, lista);
    if (!quien) {
        throw new Error('No existe el personaje: ' + id);
    }
    quien.fotos = (quien.fotos || []).filter((f) => f !== file);
    return { personajes: personajes.guardar(lista) };
}));

/**
 * Prompt PREPARADO para el retrato de un personaje.
 *
 * Se devuelve para que el usuario lo vea y lo pueda retocar ANTES de gastar
 * una generacion: es mucho mas barato corregir una palabra aqui que tirar tres
 * imagenes y volver a empezar.
 *
 * El retrato es NEUTRO a proposito —fondo liso, luz plana, mirada al frente—
 * porque es una ficha de referencia, no un plano de la serie. Si lleva ambiente
 * o luz dramatica, esa luz se cuela luego en todas las escenas donde se use.
 */
function promptDePersonaje(quien) {
    const rasgos = [quien.aspecto, quien.genero, quien.edad, quien.descripcion]
        .filter(Boolean).join(', ');
    return `Neutral reference portrait photograph of a character for a film production bible. `
        + `${rasgos || 'an adult person'}. Head and shoulders, facing camera, neutral expression, `
        + `plain light grey seamless background, even soft frontal lighting, no shadows on the background, `
        + `sharp focus on the face, photorealistic, no text, no watermark.`;
}

/** Devuelve el prompt preparado, sin generar nada ni gastar. */
router.get('/personajes/:id/foto/prompt', wrap(async (req) => {
    const quien = personajes.buscar(personajes.normalizar(req.params.id));
    if (!quien) {
        throw new Error('No existe el personaje: ' + req.params.id);
    }
    return {
        prompt: promptDePersonaje(quien),
        nombre: quien.nombre,
        nota: 'Retrato neutro a proposito: es una ficha de referencia, no un plano. '
            + 'Si le pones luz dramatica, esa luz se colara en todas las escenas donde se use.',
    };
}));

/**
 * Genera con IA una foto de referencia a partir de la descripcion.
 * Para personajes de ficcion, donde no hay ninguna foto real que subir.
 */
router.post('/personajes/:id/foto/generar', wrap(async (req) => {
    const id = personajes.normalizar(req.params.id);
    const lista = personajes.del();
    const quien = personajes.buscar(id, lista);
    if (!quien) {
        throw new Error('No existe el personaje: ' + id);
    }
    // El usuario puede haber retocado el prompt preparado; si lo manda, manda el suyo.
    const promptFinal = String((req.body || {}).prompt || '').trim() || promptDePersonaje(quien);
    return jobs.enqueue({
        kind: 'char-photo',
        label: `Foto de ${quien.nombre}`,
        priority: true,
        fn: async (ctx) => {
            ctx.log(`Generando la ficha de ${quien.nombre}...`);
            const res = await providers.call('image', {
                prompt: promptFinal,
                aspect: '1:1',
                count: Math.max(1, Math.min(4, Number((req.body || {}).count) || 3)),
            }, (req.body || {}).provider);

            const guardadas = [];
            for (const img of res) {
                if (!img.buffer || !img.buffer.length) { continue; }
                guardadas.push(project.saveAsset(1, 'images',
                    `personaje_${id}_ia_${project.stamp()}.${img.ext || 'png'}`, img.buffer));
            }
            if (!guardadas.length) {
                throw new Error('El proveedor no ha devuelto ninguna imagen.');
            }
            const actual = personajes.del();
            const p = personajes.buscar(id, actual);
            p.fotos = (p.fotos || []).concat(guardadas).slice(-6);
            personajes.guardar(actual);
            ctx.log(`${guardadas.length} fotos de referencia para ${quien.nombre}.`);
            return { fotos: guardadas };
        },
    });
}));

/** Marca quien SALE en un plano (puede no coincidir con quien habla). */
router.post('/episode/:n/shot/:shotId/personajes', wrap(async (req) => {
    const epN = Number(req.params.n);
    const { shot } = project.getShot(epN, req.params.shotId);
    const ids = Array.isArray((req.body || {}).personajes) ? (req.body || {}).personajes : [];
    shot.personajesEnPlano = ids.map((x) => personajes.normalizar(x)).filter(Boolean);
    project.save(true);
    return { personajesEnPlano: shot.personajesEnPlano };
}));

/** Cambia quien dice un bloque concreto de un plano. */
router.post('/episode/:n/shot/:shotId/hablante', wrap(async (req) => {
    const epN = Number(req.params.n);
    const b = req.body || {};
    const indice = Number(b.indice);
    const { shot } = project.getShot(epN, req.params.shotId);
    if (!Number.isInteger(indice) || indice < 0 || indice >= (shot.narration || []).length) {
        throw new Error('Ese bloque de narracion no existe.');
    }
    if (!Array.isArray(shot.speakers)) {
        shot.speakers = [];
    }
    // `speakers` va en paralelo a `narration`: se rellena hasta el indice para
    // que no queden huecos que desalineen los indices.
    while (shot.speakers.length < shot.narration.length) {
        shot.speakers.push(null);
    }
    shot.speakers[indice] = b.speaker ? personajes.normalizar(b.speaker) : null;
    // La locucion que habia era de otra voz: se invalida.
    shot.voiceFile = null;
    shot.voiceDuration = 0;
    project.save(true);
    return { speakers: shot.speakers };
}));

/* ------------------------------------------ ampliar / rehacer episodios -- */

/**
 * Amplia un episodio con contenido NUEVO y documentado.
 *
 * En automatico: lee el episodio, la escaleta original, los demas episodios y
 * los documentos que se adjunten; averigua que falta; se documenta sobre eso;
 * y escribe los planos INSERTANDOLOS donde toca, no al final.
 */
router.post('/episode/:n/ampliar', wrap(async (req) => {
    const epN = Number(req.params.n);
    const b = req.body || {};
    return jobs.enqueue({
        kind: 'expand',
        label: `Ampliar EP${epN}`,
        meta: { epN },
        fn: (ctx) => ampliar.ampliarEpisodio({
            epN,
            instruccion: b.instruccion,
            documentos: Array.isArray(b.documentos) ? b.documentos : [],
            investigarWeb: b.investigarWeb !== false,
            maxPlanos: b.maxPlanos,
            providerId: b.provider,
            ctx,
        }),
    });
}));

/**
 * Solo el ANALISIS: que le falta al episodio, sin escribir nada.
 * Sirve para ver por donde iria la ampliacion antes de gastar en escribirla.
 */
router.post('/episode/:n/ampliar/analizar', wrap(async (req) => {
    const epN = Number(req.params.n);
    const b = req.body || {};
    return jobs.enqueue({
        kind: 'expand-check',
        label: `Que le falta a EP${epN}`,
        priority: true,
        fn: async (ctx) => {
            const contexto = ampliar.reunirContexto(epN);
            return ampliar.analizar({
                epN,
                contexto: ampliar.contextoATexto(contexto),
                instruccion: b.instruccion,
                providerId: b.provider,
                ctx,
            });
        },
    });
}));

/** Rehace el episodio entero: imagenes, voz y montaje de una pasada. */
router.post('/episode/:n/regenerar', wrap(async (req) => {
    const epN = Number(req.params.n);
    const b = req.body || {};
    const VALIDAS = ['images', 'voice', 'render'];
    const partes = (Array.isArray(b.partes) && b.partes.length ? b.partes : VALIDAS)
        .filter((p) => VALIDAS.includes(p));
    if (!partes.length) {
        throw new Error('Elige al menos una parte a rehacer: ' + VALIDAS.join(', '));
    }
    return jobs.enqueue({
        kind: 'regen',
        label: `Rehacer EP${epN} (${partes.join(', ')})`,
        meta: { epN },
        fn: (ctx) => studio.regenerarEpisodio({
            epN, partes,
            respetarBloqueados: b.respetarBloqueados !== false,
            providerId: b.provider, ctx,
        }),
    });
}));

/* --------------------------------------------------- logo / marca de agua -- */

/**
 * Sube un logotipo y lo deja como marca de agua del proyecto o de un episodio.
 * Llega en base64 dentro del JSON, como el resto de subidas del programa.
 */
router.post('/watermark', wrap(async (req) => {
    const b = req.body || {};
    const epN = b.epN ? Number(b.epN) : null;

    if (b.quitar) {
        if (epN) {
            const ep = project.getEpisode(epN);
            ep.watermark = null;
            project.save(true);
            return { ambito: 'episodio', watermark: null };
        }
        project.setWatermark(null);
        return { ambito: 'proyecto', watermark: null };
    }

    const marca = {
        posicion: b.posicion || 'abajo-derecha',
        escala: Math.min(0.6, Math.max(0.02, Number(b.escala) || 0.12)),
        opacidad: Math.min(1, Math.max(0.05, Number(b.opacidad) || 0.85)),
    };

    if (b.dataUrl) {
        const m = String(b.dataUrl).match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/i);
        if (!m) {
            throw new Error('El logotipo tiene que ser PNG, JPG o WEBP. Un PNG con transparencia es lo que mejor queda.');
        }
        const buffer = Buffer.from(m[2], 'base64');
        if (buffer.length > 8 * 1024 * 1024) {
            throw new Error('El logotipo pesa mas de 8 MB. Reducelo antes de subirlo.');
        }
        const ext = /jpe?g/i.test(m[1]) ? 'jpg' : m[1].toLowerCase();
        // Se guarda en el episodio 1 aunque sea del proyecto: `logos` es una
        // carpeta de material como cualquier otra y asi viaja en la exportacion.
        marca.file = project.saveAsset(epN || 1, 'logos', `logo_${project.stamp()}.${ext}`, buffer);
    } else {
        const previa = epN ? (project.getEpisode(epN).watermark || {}) : (project.getWatermark() || {});
        if (!previa.file) {
            throw new Error('No hay ningun logotipo subido todavia.');
        }
        marca.file = previa.file;
    }

    if (epN) {
        const ep = project.getEpisode(epN);
        ep.watermark = marca;
        project.save(true);
        return { ambito: 'episodio', watermark: marca };
    }
    project.setWatermark(marca);
    return { ambito: 'proyecto', watermark: marca };
}));

router.get('/watermark', wrap(async () => ({
    proyecto: project.getWatermark(),
    posiciones: ['arriba-izquierda', 'arriba-derecha', 'abajo-izquierda', 'abajo-derecha', 'centro'],
})));

/* ------------------------------------------------- documentos y podcast -- */

/**
 * Sube un documento (PDF, DOCX, EPUB, TXT...) al proyecto y devuelve su texto.
 * Se guarda dentro del proyecto para que viaje en la exportacion y para poder
 * volver a generar a partir de el sin tener que buscar el fichero original.
 */
router.post('/docs/upload', wrap(async (req) => {
    const b = req.body || {};
    const nombre = String(b.nombre || 'documento').replace(/[\\/]/g, '_');
    const m = String(b.dataUrl || '').match(/^data:([^;]+);base64,(.+)$/);
    if (!m) {
        throw new Error('No he recibido el fichero. Vuelve a elegirlo.');
    }
    const buffer = Buffer.from(m[2], 'base64');
    if (buffer.length > 60 * 1024 * 1024) {
        throw new Error('El documento pesa mas de 60 MB. Parte el fichero o sube solo el capitulo que te interesa.');
    }
    const rel = project.saveAsset(1, 'docs', `${project.stamp()}_${nombre}`, buffer);
    const abs = project.abs(rel);

    let texto = '';
    let esPdf = false;
    try {
        const r = extract.extract(abs);
        if (r.kind === 'pdf') {
            esPdf = true;               // los PDF se mandan enteros al modelo
        } else {
            texto = r.text || '';
        }
    } catch (err) {
        throw new Error('No he podido leer el documento: ' + err.message);
    }

    return {
        file: rel,
        nombre,
        bytes: buffer.length,
        esPdf,
        palabras: texto ? extract.wordCount(texto) : null,
        muestra: texto.slice(0, 1200),
    };
}));

/** Documentos ya subidos al proyecto. */
router.get('/docs', wrap(async () => {
    const dir = path.join(project.projectRoot(), 'assets', 'ep01', 'docs');
    if (!fs.existsSync(dir)) {
        return { docs: [] };
    }
    return {
        docs: fs.readdirSync(dir).map((f) => {
            const st = fs.statSync(path.join(dir, f));
            return { nombre: f, bytes: st.size, file: project.rel(path.join(dir, f)) };
        }),
    };
}));

/**
 * Convierte con IA un texto cualquiera en un guion de PODCAST bien locutable.
 *
 * Es lo que pasa cuando se adjunta un fichero de podcast: no se usa tal cual
 * —un documento escrito para leer suena fatal dicho en voz alta— sino que la IA
 * lo reescribe respetando el contenido pero arreglando el ritmo, las frases
 * kilometricas y las siglas que hay que deletrear.
 */
router.post('/episode/:n/podcast/desde-texto', wrap(async (req) => {
    const epN = Number(req.params.n);
    const b = req.body || {};
    let texto = String(b.texto || '').trim();

    if (!texto && b.file) {
        const abs = project.abs(b.file);
        if (!fs.existsSync(abs)) {
            throw new Error('No encuentro el documento: ' + b.file);
        }
        const r = extract.extract(abs);
        texto = r.text || '';
    }
    if (!texto) {
        throw new Error('No hay texto del que sacar el podcast. Pega el texto o elige un documento.');
    }

    return jobs.enqueue({
        kind: 'podcast-text',
        label: `Guion de podcast EP${epN}`,
        priority: true,
        fn: async (ctx) => {
            const episode = project.getEpisode(epN);
            const cfg = idiomas.del();
            ctx.log('Reescribiendo el texto como guion de podcast...');

            const trozos = extract.chunk(texto, 24000);
            const partes = [];
            for (let i = 0; i < trozos.length; i++) {
                ctx.progress((i / trozos.length) * 90, `Parte ${i + 1}/${trozos.length}`);
                const out = await providers.call('text', {
                    system: `Conviertes texto escrito en guion de PODCAST para locutar.

REGLAS:
- Se respeta el CONTENIDO: no se anade nada que no este, no se quita informacion.
- Se arregla como SUENA: frases mas cortas, sin incisos kilometricos, sin parentesis.
- Las siglas, cifras y simbolos se escriben como se dicen ("25%" -> "veinticinco por ciento").
- Nada de "como decia el texto anterior" ni referencias a que esto era un documento.
- Se marca cada bloque hablado con [VOZ] al principio de la linea. Nada mas.
- Idioma: ${translate.idioma(cfg.principal).prompt}.
- No escribas comentarios ni titulos: solo lineas [VOZ].`,
                    prompt: trozos[i],
                    maxTokens: 12000,
                }, b.provider);
                partes.push(String(out).trim());
            }

            const lineas = partes.join('\n').split(/\r?\n/)
                .filter((l) => /^\[VOZ\]/i.test(l))
                .map((l) => l.replace(/^\[VOZ\]\s*/i, '').trim())
                .filter(Boolean);

            if (!lineas.length) {
                throw new Error('La IA no devolvio ninguna linea [VOZ] utilizable.');
            }

            episode.podcast = Object.assign({}, episode.podcast || {}, {
                narration: lineas,
                origen: b.file || 'texto pegado',
                // Se invalida la locucion anterior: el texto ya no es el mismo.
                voiceFile: null,
                outputFile: null,
            });
            project.save(true);
            ctx.log(`Guion de podcast listo: ${lineas.length} bloques.`);
            return { bloques: lineas.length };
        },
    });
}));

/* ------------------------------------------------- reiniciar el programa -- */

/**
 * Reinicia el servidor. Sirve cuando se han copiado proyectos a mano en la
 * carpeta de datos, o cuando algo se ha quedado en un estado raro y no apetece
 * cerrar y abrir la aplicacion.
 *
 * La respuesta se manda ANTES de salir: si se sale primero, el navegador ve la
 * conexion cortada y ensena un error en vez del aviso.
 */
router.post('/reiniciar', wrap(async (req, res) => {
    const soloDatos = Boolean((req.body || {}).soloDatos);
    ok(res, {
        reiniciando: !soloDatos,
        mensaje: soloDatos
            ? 'Datos recargados.'
            : 'Reiniciando. La ventana se recargara sola en unos segundos.',
    });
    if (soloDatos) {
        // Solo se vacia el cache en memoria: no hace falta tirar el proceso.
        project.setCurrent(project.getCurrentSlug());
        return;
    }
    setTimeout(() => {
        // El lanzador (Electron o ARRANCAR.bat) vuelve a levantarlo. Codigo 0
        // para que no se lea como una caida.
        process.exit(0);
    }, 400);
}));

/* ----------------------------------------------------------------- voces -- */

router.get('/voices', wrap(async () => {
    const eleven = providers.get('elevenlabs');
    if (!config.getKey('elevenlabs')) {
        return { provider: 'elevenlabs', voices: [], warning: 'Sin ELEVENLABS_API_KEY.' };
    }
    const list = await eleven.listVoices();
    const cloned = new Set((voices.status().clonedVoices || []).map((v) => v.voiceId));

    list.forEach((v) => {
        v.mine = cloned.has(v.id) || v.category === 'cloned';
        const etiquetas = JSON.stringify(v.labels || {}).toLowerCase();
        v.spanish = /"es"|spanish|castilian|español|espanol/.test(etiquetas) || /espa|castell/i.test(v.name);
        // Para documental interesa una voz narradora, no una de personaje.
        v.narrator = /narrat|documentar|storytell|informative|calm|professional|mature/.test(etiquetas);
    });

    // Orden: primero las tuyas, luego las que suenan a espanol, luego las de
    // narracion. El resto detras.
    list.sort((a, b) =>
        (b.mine ? 4 : 0) + (b.spanish ? 2 : 0) + (b.narrator ? 1 : 0)
        - ((a.mine ? 4 : 0) + (a.spanish ? 2 : 0) + (a.narrator ? 1 : 0)));

    return {
        provider: 'elevenlabs',
        voices: list,
        counts: {
            total: list.length,
            mine: list.filter((v) => v.mine).length,
            spanish: list.filter((v) => v.spanish).length,
        },
    };
}));

/* ------------------------------------------------- aprendizaje de voz -- */

router.get('/voice-training', wrap(async () => voices.status()));

/** Sube una grabacion del navegador (cuerpo binario crudo). */
router.put('/voice-training/sample', express.raw({ type: '*/*', limit: '80mb' }), wrap(async (req) => {
    const id = Number(req.query.id);
    if (!id) {
        throw new Error('Falta el numero de parrafo.');
    }
    if (!req.body || !req.body.length) {
        throw new Error('La grabacion ha llegado vacia.');
    }
    const ext = String(req.query.ext || 'webm').replace(/[^a-z0-9]/gi, '');
    await voices.saveSample({ id, buffer: req.body, ext });
    return voices.status();
}));

router.post('/voice-training/delete', wrap(async (req) => voices.deleteSample(req.body.id)));

router.post('/voice-training/clone', wrap(async (req) => jobs.enqueue({
    kind: 'clone-voice',
    label: 'Clonar voz: ' + (req.body.name || 'Mi voz'),
    priority: true,
    fn: async (ctx) => {
        const result = await voices.cloneVoice({ name: req.body.name, description: req.body.description, ctx });
        // La voz recien creada pasa a ser la del narrador.
        config.saveSettings({ voice: { elevenVoiceId: result.voiceId }, providers: { voice: 'elevenlabs' } });
        return result;
    },
})));

/* --------------------------------------------------------------- trabajos -- */

router.get('/jobs', wrap(async () => jobs.list()));
router.post('/jobs/:id/cancel', wrap(async (req) => ({ cancelled: jobs.cancel(req.params.id) })));
router.post('/jobs/:id/retry', wrap(async (req) => jobs.retry(req.params.id)));
router.post('/jobs/clear', wrap(async () => {
    jobs.clearFinished();
    return jobs.list();
}));

/** Flujo de eventos: el navegador ve el progreso en directo. */
router.get('/events', (req, res) => {
    res.set({
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write(': conectado\n\n');

    const send = (job) => {
        res.write('data: ' + JSON.stringify(job) + '\n\n');
    };
    jobs.bus.on('update', send);

    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => {
        clearInterval(ping);
        jobs.bus.off('update', send);
    });
});

/* ---------------------------------------------------------------- subidas -- */

/**
 * Sube un fichero propio (imagen, clip o musica) sin dependencias de multipart:
 * el cuerpo es binario crudo.
 */
router.put('/upload', express.raw({ type: '*/*', limit: '512mb' }), wrap(async (req) => {
    const { ep, kind, shotId, name } = req.query;
    if (!ep || !kind || !name) {
        throw new Error('Faltan parametros (ep, kind, name).');
    }
    const safeName = String(name).replace(/[^A-Za-z0-9._-]/g, '_');
    const relPath = project.saveAsset(Number(ep), kind, `${shotId || 'ep'}_${project.stamp()}_${safeName}`, req.body);

    if (shotId) {
        const { shot } = project.getShot(Number(ep), shotId);
        const entry = { file: relPath, provider: 'local', model: 'subido a mano', prompt: '', createdAt: new Date().toISOString() };
        if (kind === 'videos') {
            entry.duration = await ff.probeDuration(project.abs(relPath));
            shot.videos.unshift(entry);
            shot.selectedVideo = relPath;
        } else if (kind === 'images') {
            shot.images.unshift(entry);
            shot.selectedImage = relPath;
        } else if (kind === 'voice') {
            shot.voiceFile = relPath;
            shot.voiceDuration = await ff.probeDuration(project.abs(relPath));
        }
    } else if (kind === 'music') {
        const episode = project.getEpisode(Number(ep));
        episode.music = { prompt: episode.music ? episode.music.prompt : '', file: relPath, provider: 'local' };
    }
    project.save();
    return { file: relPath };
}));

/**
 * Sube el fichero de origen (libro, PDF...) a una carpeta de trabajo. El
 * navegador nunca da la ruta real del disco, asi que hay que copiarlo.
 */
router.put('/upload-source', express.raw({ type: '*/*', limit: '512mb' }), wrap(async (req) => {
    const name = String(req.query.name || 'fuente').replace(/[^A-Za-z0-9._-]/g, '_');
    const dir = path.join(config.DATA_DIR, 'fuentes');
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, Date.now().toString(36) + '_' + name);
    fs.writeFileSync(target, req.body);

    // Se comprueba ya que se puede leer, para no fallar dentro del trabajo largo.
    let words = null;
    const result = extract.extract(target);
    if (result.kind === 'text') {
        words = extract.wordCount(result.text);
    }
    return { path: target, name, kind: result.kind, words };
}));

/**
 * Comprueba una fuente elegida con el dialogo NATIVO: la ruta ya es real, no
 * hace falta copiar nada. Solo se valida que se puede leer.
 */
router.post('/check-source', wrap(async (req) => {
    const file = String(req.body.path || '').trim();
    if (!fs.existsSync(file)) {
        throw new Error('No encuentro el fichero: ' + file);
    }
    const result = extract.extract(file);
    if (result.kind === 'text' && extract.wordCount(result.text) < 50) {
        throw new Error('De ese fichero solo he sacado ' + extract.wordCount(result.text)
            + ' palabras. Puede estar escaneado como imagen: usa el original o guardalo como DOCX.');
    }
    return {
        path: file,
        kind: result.kind,
        words: result.kind === 'text' ? extract.wordCount(result.text) : null,
    };
}));

/**
 * Importa material local (imagen, clip, musica) elegido con el dialogo nativo.
 */
router.post('/import-local', wrap(async (req) => {
    const { ep, kind, shotId } = req.body;
    const source = String(req.body.path || '').trim();
    if (!fs.existsSync(source)) {
        throw new Error('No encuentro el fichero: ' + source);
    }
    const safeName = path.basename(source).replace(/[^A-Za-z0-9._-]/g, '_');
    const relPath = project.saveAsset(Number(ep), kind, `${shotId || 'ep'}_${project.stamp()}_${safeName}`, fs.readFileSync(source));

    if (shotId) {
        const { shot } = project.getShot(Number(ep), shotId);
        const entry = { file: relPath, provider: 'local', model: 'fichero propio', prompt: '', createdAt: new Date().toISOString() };
        if (kind === 'videos') {
            entry.duration = await ff.probeDuration(project.abs(relPath));
            shot.videos.unshift(entry);
            shot.selectedVideo = relPath;
        } else if (kind === 'images') {
            shot.images.unshift(entry);
            shot.selectedImage = relPath;
        } else if (kind === 'voice') {
            shot.voiceFile = relPath;
            shot.voiceDuration = await ff.probeDuration(project.abs(relPath));
        }
    } else if (kind === 'music') {
        const episode = project.getEpisode(Number(ep));
        episode.music = { prompt: episode.music ? episode.music.prompt : '', file: relPath, provider: 'local' };
    }
    project.save();
    return { file: relPath };
}));

/* ------------------------------------------------------------- descargas -- */

router.get('/output', wrap(async () => {
    const dir = project.outputDir();
    return fs.readdirSync(dir).map((name) => {
        const stat = fs.statSync(path.join(dir, name));
        return { name, size: stat.size, mtime: stat.mtimeMs };
    }).sort((a, b) => b.mtime - a.mtime);
}));

router.post('/open-folder', wrap(async (req) => {
    const { spawn } = require('child_process');
    const target = req.body.path === 'output' ? project.outputDir() : project.ASSETS_DIR;
    if (process.platform === 'win32') {
        spawn('explorer.exe', [target], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
        spawn('open', [target], { detached: true, stdio: 'ignore' }).unref();
    } else {
        spawn('xdg-open', [target], { detached: true, stdio: 'ignore' }).unref();
    }
    return { opened: target };
}));

module.exports = router;
