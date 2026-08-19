/**
 * generator.js — convierte una FUENTE (libro, PDF, EPUB, articulo o un simple
 * tema) en el kit de guiones completo, en el mismo formato de marcadores que
 * despues lee el parser. Esa es la clave del diseno: el generador escribe
 * exactamente lo que el parser sabe leer, asi que todo lo de aguas abajo
 * (imagenes, voz, montaje) funciona sin cambiar una linea.
 *
 * Proceso:
 *   1. RESUMEN   (solo si la fuente es larga) map-reduce por trozos
 *   2. ESCALETA  una llamada: estructura de la serie y de cada episodio
 *   3. GUION     una llamada por episodio, con los marcadores
 *   4. KIT       escribe 01..05 en la carpeta del proyecto
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');

const providers = require('./providers');
const extract = require('./extract');
const plataformas = require('./plataformas');

/* --------------------------------------------------------------- formatos -- */

const FORMATS = {
    documental: {
        name: 'Serie documental',
        hint: 'Narrador unico, tono cinematografico, ritmo de serie premium. Escenas dramatizadas y rotulos con fechas.',
        visual: 'fotorrealista cinematografico, luz dramatica, grano de pelicula',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 900, ritmo: 'documental', episodes: 6, burnSubtitles: false },
    },
    youtube: {
        name: 'Video de YouTube (divulgacion)',
        hint: 'Gancho fuerte en los primeros 15 segundos, ritmo agil, frases cortas, promesa clara y recapitulacion. Segunda persona.',
        visual: 'ilustracion editorial limpia y moderna, colores saturados, alto contraste',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 600, ritmo: 'normal', episodes: 1, burnSubtitles: false },
    },
    videoensayo: {
        name: 'Videoensayo',
        hint: 'Argumentacion con tesis, desarrollo y conclusion. Tono reflexivo, personal, sin condescendencia.',
        visual: 'fotografia atmosferica, composicion cuidada, paleta apagada y cinematografica',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 840, ritmo: 'documental', episodes: 1, burnSubtitles: false },
    },
    podcast: {
        name: 'Podcast narrativo (audio)',
        hint: 'Documental sonoro de un solo narrador. El diseno de sonido sustituye a la imagen. Las fechas y datos se dicen en voz alta.',
        visual: 'portada de podcast evocadora',
        needsImages: false,
        salida: { orientation: 'cuadrado', segundos: 1200, ritmo: 'documental', episodes: 6, burnSubtitles: false, soloAudio: true },
    },
    curso: {
        name: 'Curso o formacion',
        hint: 'Objetivos de aprendizaje al principio, ejemplos concretos, resumen al final de cada leccion. Claridad por encima del efecto.',
        visual: 'diagramas limpios, infografia didactica, fondo neutro',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 720, ritmo: 'normal', episodes: 8, burnSubtitles: true },
    },
    redes: {
        name: 'Video corto vertical (TikTok · Reels · Shorts)',
        hint: 'Vertical y muy rapido. El primer segundo tiene que frenar el dedo: se empieza por lo mas llamativo, sin presentacion ni "hola a todos". Frases de una linea. Un solo mensaje por video.',
        visual: 'imagen vertical impactante, colores saturados, mucho contraste, sujeto centrado',
        needsImages: true,
        salida: { orientation: 'vertical', segundos: 21, ritmo: 'corto', episodes: 3, burnSubtitles: true, aspect: '9:16' },
    },
    producto: {
        name: 'Video de producto / tienda',
        hint: 'Vende sin sonar a anuncio: problema que resuelve, en que se nota, para quien es y para quien no. Precio y disponibilidad si constan. Termina diciendo donde comprarlo.',
        visual: 'fotografia de producto limpia, fondo neutro, luz de estudio',
        needsImages: true,
        salida: { orientation: 'both', segundos: 45, ritmo: 'corto', episodes: 1, burnSubtitles: true },
    },
    tutorial: {
        name: 'Manual / video de ayuda de un programa',
        hint: 'Tutorial practico. Se habla al usuario de tu. Cada paso se ve en una CAPTURA real de la pantalla, no en una imagen inventada. Nada de florituras: que aprenda a usarlo.',
        visual: 'capturas de pantalla reales del programa',
        needsImages: false,
        usesScreenshots: true,
        salida: { orientation: 'horizontal', segundos: 360, ritmo: 'normal', episodes: 1, burnSubtitles: true },
    },
    ficcion: {
        name: 'Ficcion sonora / audiodrama',
        hint: 'Narrador y escenas con dialogo. Ambiente y foley marcados. Cada episodio cierra con gancho.',
        visual: 'ilustracion narrativa cinematografica, muy atmosferica',
        needsImages: true,
        salida: { orientation: 'cuadrado', segundos: 1080, ritmo: 'documental', episodes: 6, burnSubtitles: false, soloAudio: true },
    },

    /* ---------------------------------------------------------------------
       A partir de aqui, formatos anadidos para cubrir los usos que faltaban.
       Cada uno lleva su `salida` para que la interfaz se autoconfigure sola.
       --------------------------------------------------------------------- */

    podcast_conversacional: {
        name: 'Podcast conversacional (2 voces)',
        hint: 'Dos personas comentando algo: uno pregunta y conduce, el otro sabe y explica. '
            + 'Con sintonia de cabecera, cortinillas entre secciones y cierre. Suena a programa, '
            + 'no a texto leido: se interrumpen, se rien, repreguntan y discrepan.',
        visual: 'portada de podcast con dos retratos, tipografia grande',
        needsImages: false,
        conversacional: true,
        salida: { orientation: 'cuadrado', segundos: 2700, ritmo: 'normal', episodes: 1, burnSubtitles: false, soloAudio: true },
    },
    entrevista: {
        name: 'Entrevista / conversacion (audio)',
        hint: 'Dos voces: quien pregunta y quien responde. Las preguntas son cortas y directas; las respuestas llevan el peso. Nada de monologos del entrevistador.',
        visual: 'retrato editorial sobrio, fondo neutro',
        needsImages: false,
        salida: { orientation: 'cuadrado', segundos: 1800, ritmo: 'normal', episodes: 4, burnSubtitles: false, soloAudio: true },
    },
    noticia: {
        name: 'Noticia / actualidad',
        hint: 'Piramide invertida: lo mas importante primero. Que, quien, cuando, donde y por que importa. Tono neutro, sin adjetivos de opinion, sin especular.',
        visual: 'fotoperiodismo, luz natural, sin filtros',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 180, ritmo: 'normal', episodes: 1, burnSubtitles: true },
    },
    resumen_libro: {
        name: 'Resumen de un libro',
        hint: 'Las ideas que de verdad importan del libro, con ejemplos del propio autor. Se dice de que NO trata para descartar rapido. Termina con a quien le sirve y a quien no.',
        visual: 'ilustracion conceptual limpia, tipografia elegante',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 900, ritmo: 'normal', episodes: 1, burnSubtitles: false },
    },
    caso_estudio: {
        name: 'Caso de estudio / analisis',
        hint: 'Situacion de partida, decisiones tomadas, resultado y que se aprende. Cifras concretas siempre que las haya. Sin moraleja facil.',
        visual: 'infografia sobria, graficos limpios, paleta corporativa',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 720, ritmo: 'normal', episodes: 1, burnSubtitles: false },
    },
    receta: {
        name: 'Receta de cocina',
        hint: 'Ingredientes con cantidades exactas al principio. Pasos numerados, cada uno una accion. Tiempos y temperaturas concretos. Trucos donde de verdad ayudan.',
        visual: 'fotografia gastronomica cenital, luz suave, fondo de madera',
        needsImages: true,
        salida: { orientation: 'vertical', segundos: 60, ritmo: 'corto', episodes: 1, burnSubtitles: true, aspect: '9:16' },
    },
    viaje: {
        name: 'Viaje / destino',
        hint: 'Que se ve, que cuesta, cuando ir y que evitar. Concreto y util: nombres de sitios, precios y horarios si constan. Nada de "lugar magico".',
        visual: 'fotografia de viaje, hora dorada, gran angular',
        needsImages: true,
        salida: { orientation: 'vertical', segundos: 45, ritmo: 'corto', episodes: 3, burnSubtitles: true, aspect: '9:16' },
    },
    infantil: {
        name: 'Cuento infantil',
        hint: 'Frases cortas y vocabulario sencillo. Un protagonista claro, un problema y una solucion. Repeticiones que ayudan a seguir la historia. Nada de miedo ni de moralina.',
        visual: 'ilustracion infantil amable, colores calidos, trazo suave',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 300, ritmo: 'normal', episodes: 6, burnSubtitles: false },
    },
    corporativo: {
        name: 'Video corporativo / institucional',
        hint: 'Que hace la empresa, para quien y por que se la elige. Sin superlativos vacios. Datos verificables y un cierre con la accion que se espera del espectador.',
        visual: 'fotografia corporativa, luz limpia, espacios amplios',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 120, ritmo: 'normal', episodes: 1, burnSubtitles: true },
    },
    anuncio: {
        name: 'Anuncio publicitario',
        hint: 'Un problema reconocible en los primeros segundos, la solucion, y una llamada a la accion clara. Una sola idea. Nada de listas de caracteristicas.',
        visual: 'publicidad limpia, producto protagonista, luz de estudio',
        needsImages: true,
        salida: { orientation: 'vertical', segundos: 30, ritmo: 'corto', episodes: 1, burnSubtitles: true, aspect: '9:16' },
    },
    testimonio: {
        name: 'Testimonio / caso de cliente',
        hint: 'Habla en primera persona: como estaba antes, que probo y como esta ahora. Concreto y creible, con detalles que solo diria alguien que lo ha vivido.',
        visual: 'retrato natural, luz ambiente, sin postproduccion evidente',
        needsImages: true,
        salida: { orientation: 'vertical', segundos: 45, ritmo: 'corto', episodes: 1, burnSubtitles: true, aspect: '9:16' },
    },
    faq: {
        name: 'Preguntas frecuentes',
        hint: 'Una pregunta real por bloque y su respuesta directa en la primera frase. Despues el matiz. Nada de "buena pregunta" ni rodeos.',
        visual: 'grafismo limpio con la pregunta en pantalla, fondo plano',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 300, ritmo: 'normal', episodes: 1, burnSubtitles: true },
    },
    comparativa: {
        name: 'Comparativa entre opciones',
        hint: 'Los mismos criterios aplicados a cada opcion, en el mismo orden. Se moja: dice cual conviene a cada tipo de persona. Sin empates diplomaticos.',
        visual: 'composicion comparativa, division clara del encuadre',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 480, ritmo: 'normal', episodes: 1, burnSubtitles: true },
    },
    historia_personal: {
        name: 'Historia personal / storytelling',
        hint: 'Primera persona. Un momento concreto, no un resumen de vida. Detalles sensoriales. El aprendizaje se deduce, no se enuncia.',
        visual: 'fotografia intima, grano suave, luz natural',
        needsImages: true,
        salida: { orientation: 'vertical', segundos: 60, ritmo: 'corto', episodes: 1, burnSubtitles: true, aspect: '9:16' },
    },
    lista: {
        name: 'Lista / top N',
        hint: 'Cuenta atras o adelante, pero constante. Cada elemento con su motivo, no solo el nombre. El numero uno se gana el sitio con un argumento.',
        visual: 'grafismo numerado, alto contraste',
        needsImages: true,
        salida: { orientation: 'vertical', segundos: 60, ritmo: 'corto', episodes: 1, burnSubtitles: true, aspect: '9:16' },
    },
    explicativo: {
        name: 'Explicativo (como funciona algo)',
        hint: 'De lo conocido a lo desconocido. Una analogia buena vale mas que tres definiciones. Se comprueba la comprension recapitulando al final de cada bloque.',
        visual: 'diagramas animados, esquemas limpios, fondo claro',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 420, ritmo: 'normal', episodes: 1, burnSubtitles: true },
    },
    meditacion: {
        name: 'Meditacion / relajacion (audio)',
        hint: 'Ritmo muy lento, frases largas y suaves, silencios marcados. Segunda persona. Presente. Sin sobresaltos ni cambios bruscos de tema.',
        visual: 'paisaje sereno, colores suaves, desenfoque amplio',
        needsImages: false,
        salida: { orientation: 'cuadrado', segundos: 600, ritmo: 'documental', episodes: 4, burnSubtitles: false, soloAudio: true },
    },
    audiolibro: {
        name: 'Audiolibro / lectura narrada',
        hint: 'Se respeta el texto de origen. El narrador no interpreta de mas: marca los cambios de escena y de personaje con el ritmo, no con voces caricaturescas.',
        visual: 'portada literaria sobria',
        needsImages: false,
        salida: { orientation: 'cuadrado', segundos: 1800, ritmo: 'documental', episodes: 10, burnSubtitles: false, soloAudio: true },
    },
    documental_corto: {
        name: 'Mini documental (una sola pieza)',
        hint: 'Documental de una sentada: un caso, un conflicto y un cierre. Todo el arco en una pieza, sin continuara.',
        visual: 'fotorrealista cinematografico, luz dramatica, grano de pelicula',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 480, ritmo: 'documental', episodes: 1, burnSubtitles: false },
    },
    trailer: {
        name: 'Trailer / avance',
        hint: 'Promete sin destripar. Ritmo creciente, frases sueltas con peso, silencio antes del golpe final. Termina con el nombre y donde verlo.',
        visual: 'cinematografico de alto contraste, planos muy cerrados',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 60, ritmo: 'corto', episodes: 1, burnSubtitles: true },
    },
    critica: {
        name: 'Critica de pelicula / serie',
        hint: 'Critica con criterio: que intenta hacer la obra, si lo consigue y a que precio. Se moja con un veredicto claro. NADA de spoilers del tercer acto sin avisar. Se juzga la obra que es, no la que uno hubiera querido.',
        visual: 'fotograma cinematografico, iluminacion de cine, composicion de encuadre',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 600, ritmo: 'normal', episodes: 1, burnSubtitles: false },
    },
    analisis_cine: {
        name: 'Analisis TECNICO de pelicula / serie',
        hint: 'Analisis puramente tecnico y formal. Fotografia, montaje, sonido, direccion artistica e interpretacion. Se citan planos concretos con su minuto. Cero sinopsis, cero opinion de gustos: se explica COMO esta hecho y que efecto produce.',
        visual: 'desglose de fotograma, esquema de iluminacion, diagrama de planta de camara',
        needsImages: true,
        tecnicoCine: true,
        salida: { orientation: 'horizontal', segundos: 1200, ritmo: 'normal', episodes: 1, burnSubtitles: false },
    },
    resumen_semana: {
        name: 'Resumen periodico (semana / mes)',
        hint: 'Lo que ha pasado, por orden de importancia, con una frase de contexto por tema. Cierra con lo que viene despues.',
        visual: 'grafismo informativo, cabeceras por bloque',
        needsImages: true,
        salida: { orientation: 'horizontal', segundos: 420, ritmo: 'normal', episodes: 1, burnSubtitles: true },
    },
};

/* ----------------------------------------------------------------- ayudas -- */

function ask({ system, prompt, documents, maxTokens = 8000, providerId, ctx }) {
    return providers.call('text', { system, prompt, documents, maxTokens }, providerId);
}

/** Extrae el primer objeto JSON de una respuesta, tolerando ```json y prosa. */
function parseJson(text, what) {
    let clean = String(text).trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/, '')
        .trim();
    try {
        return JSON.parse(clean);
    } catch (err) { /* se intenta recortar */ }

    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start >= 0 && end > start) {
        try {
            return JSON.parse(clean.slice(start, end + 1));
        } catch (err) { /* nada que hacer */ }
    }
    throw new Error(`La IA no devolvio un JSON valido al generar ${what}. Empieza por: ${clean.slice(0, 200)}`);
}

function slugify(text) {
    return String(text || 'proyecto')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'proyecto';
}

/* ---------------------------------------------------------- 1. resumen -- */

/**
 * Un libro entero no cabe (ni compensa) en una sola llamada. Se resume por
 * trozos y luego se funden los resumenes.
 */
async function condense({ text, providerId, ctx, language }) {
    const words = extract.wordCount(text);
    if (words <= 22000) {
        return { digest: text, condensed: false, words };
    }

    const chunks = extract.chunk(text, 55000);
    ctx.log(`Fuente larga (${words.toLocaleString('es')} palabras): resumiendo en ${chunks.length} partes...`);

    const summaries = [];
    for (let i = 0; i < chunks.length; i++) {
        if (ctx.isCancelled()) {
            throw new Error('Cancelado por el usuario');
        }
        ctx.progress(5 + (i / chunks.length) * 20, `Leyendo la fuente ${i + 1}/${chunks.length}`);
        const out = await ask({
            providerId,
            system: `Eres un documentalista. Resumes material de origen para que un guionista trabaje con el.
Idioma de salida: ${language}. No inventas nada que no este en el texto.`,
            prompt: `Resume esta parte ${i + 1} de ${chunks.length} conservando TODO lo que puede dar juego en un guion:
hechos concretos, fechas, nombres propios, cifras, anecdotas, citas textuales breves, giros y tensiones.
Prescinde de la palabreria. Estructura por temas, en vinetas densas. Maximo 900 palabras.

--- TEXTO ---
${chunks[i]}`,
            maxTokens: 3000,
        });
        summaries.push(`### Parte ${i + 1}\n${out}`);
    }

    return { digest: summaries.join('\n\n'), condensed: true, words };
}

/* --------------------------------------------------------- 2. escaleta -- */

const OUTLINE_SCHEMA = `{
  "title": "titulo de la serie",
  "logline": "una frase que la vende",
  "premise": "parrafo de premisa",
  "audience": "a quien va dirigida",
  "tone": "descripcion del tono narrativo",
  "visualStyle": "estilo visual en una linea, para todos los prompts de imagen",
  "palette": "paleta de color",
  "voiceProfile": "como debe sonar el narrador",
  "musicProfile": "como debe ser la musica",
  "seoTitles": ["un titulo con gancho por episodio, en el mismo orden"],
  "episodes": [{
    "n": 1,
    "title": "TITULO DEL EPISODIO",
    "subtitle": "~15 min · subtitulo descriptivo",
    "hook": "el gancho frio, que se cuenta en los primeros 40 segundos",
    "blocks": [{"title":"Nombre del bloque","covers":"que se cuenta aqui, en detalle"}],
    "cliffhanger": "con que se engancha al siguiente episodio"
  }]
}`;

async function buildOutline({ digest, brief, providerId, ctx }) {
    const format = FORMATS[brief.format] || FORMATS.documental;
    ctx.progress(28, 'Disenando la escaleta de la serie...');

    if (format.usesScreenshots) {
        return buildTutorialOutline({ digest, brief, providerId, ctx, format });
    }

    const sourceBlock = brief.sourceKind === 'topic'
        ? `TEMA SOBRE EL QUE HAY QUE CREAR LA SERIE:\n${brief.topic}\n\nUsa tu propio conocimiento del tema. Si no estas seguro de un dato, no lo afirmes.`
        : `MATERIAL DE ORIGEN:\n${digest}`;

    const out = await ask({
        providerId,
        maxTokens: 8000,
        system: `Eres director de contenidos. Disenas series de ${format.name.toLowerCase()} que enganchan.
Idioma: ${brief.language}. Formato: ${format.name}. ${format.hint}
Devuelves EXCLUSIVAMENTE un JSON valido con esta forma, sin markdown ni texto alrededor:
${OUTLINE_SCHEMA}`,
        prompt: `Disena una serie de ${brief.episodes} ${brief.episodes === 1 ? "pieza" : "episodios"} de ${duracionTexto(brief.segundos || (brief.minutes || 10) * 60)} cada uno.

${brief.tone ? 'Tono pedido: ' + brief.tone : ''}
${brief.audience ? 'Publico: ' + brief.audience : ''}
${brief.notes ? 'Instrucciones adicionales del autor: ' + brief.notes : ''}

Reglas:
- Cada episodio debe tener ${bloquesPorEpisodio(brief)} bloques, y sostenerse solo.
- El episodio 1 tiene que abrir con el gancho mas fuerte de todo el material.
- Reparte el material para que no se repita nada entre episodios.
- Los "seoTitles" deben dar curiosidad sin mentir. Uno por episodio, mismo orden.
- ${brief.episodes} episodios exactamente.

${sourceBlock}`,
    });

    const outline = parseJson(out, 'la escaleta');
    if (!Array.isArray(outline.episodes) || !outline.episodes.length) {
        throw new Error('La escaleta no trae episodios.');
    }
    outline.episodes.forEach((ep, i) => { ep.n = i + 1; });
    return outline;
}

/**
 * Escaleta de un video de ayuda: se ordena por TAREAS que el usuario quiere
 * hacer, no por capitulos. Y se apoya en la documentacion y en las pantallas
 * reales que se han detectado en el modulo.
 */
async function buildTutorialOutline({ digest, brief, providerId, ctx, format }) {
    ctx.progress(28, 'Analizando el modulo y planificando el tutorial...');

    const out = await ask({
        providerId,
        maxTokens: 8000,
        system: `Eres quien escribe la documentacion en video de un producto de software.
Idioma: ${brief.language}. ${format.hint}
Conoces PrestaShop y sus modulos. Ordenas el tutorial por lo que el usuario NECESITA HACER,
en el orden en que lo va a hacer: instalar, configurar lo minimo, usarlo, y despues lo avanzado.
Devuelves EXCLUSIVAMENTE un JSON valido con esta forma, sin markdown:
${OUTLINE_SCHEMA}`,
        prompt: `Disena un video de ayuda de ${brief.episodes} ${brief.episodes === 1 ? 'parte' : 'partes'} de unos ${brief.minutes} minutos.

${brief.audience ? 'Publico: ' + brief.audience : 'Publico: quien acaba de comprar el modulo y no lo ha usado nunca.'}
${brief.tone ? 'Tono: ' + brief.tone : ''}
${brief.notes ? 'Instrucciones del autor: ' + brief.notes : ''}

Reglas:
- Cada parte, entre 4 y 6 bloques; cada bloque, UNA tarea concreta.
- Empieza por lo que hay que hacer SI O SI para que el modulo funcione.
- Lo opcional y lo avanzado, al final.
- En "covers" describe la tarea Y que pantalla habra que ensenar.
- ${brief.episodes} ${brief.episodes === 1 ? 'parte' : 'partes'} exactamente.
- El "logline" explica en una frase que problema resuelve el modulo.

===== INFORMACION DEL MODULO =====
${digest}`,
    });

    const outline = parseJson(out, 'la escaleta del tutorial');
    if (!Array.isArray(outline.episodes) || !outline.episodes.length) {
        throw new Error('La escaleta no trae partes.');
    }
    outline.episodes.forEach((ep, i) => { ep.n = i + 1; });
    return outline;
}

/** "21 segundos", "2 min", "15 min". */
function duracionTexto(segundos) {
    if (segundos < 90) {
        return segundos + ' segundos';
    }
    const m = Math.round(segundos / 60);
    return '~' + m + ' min';
}

/* ------------------------------------------------------------ 3. guion -- */

/**
 * Reglas del analisis TECNICO de cine.
 *
 * Sin esto, pedir "analisis de una pelicula" devuelve una sinopsis con
 * adjetivos ("la fotografia es preciosa") que no analiza nada. El analisis
 * tecnico exige vocabulario concreto y, sobre todo, PLANOS CITADOS: si no se
 * puede senalar el minuto, no es analisis, es impresion.
 */
function bloqueCineTecnico() {
    return `
ESTO ES UN ANALISIS TECNICO. No es una critica ni una sinopsis:

- PROHIBIDO contar la trama. Se dan por vistos la pelicula o el episodio. Si hay
  que situar una escena, se sitia en una frase y se pasa al analisis.
- PROHIBIDOS los adjetivos sin dato: "preciosa", "espectacular", "magistral" no
  dicen nada. Se describe QUE se hace y QUE EFECTO produce en quien mira.
- Cada afirmacion se ancla en un PLANO CONCRETO con su minuto aproximado:
  "en el minuto 12, plano medio corto de ella con la ventana a contraluz...".

APARTADOS QUE HAY QUE CUBRIR (reparte los bloques entre ellos):

1. FOTOGRAFIA
   - Formato y relacion de aspecto; si cambia dentro de la obra, por que.
   - Optica: focal corta o larga, que hace con la profundidad de campo y con la
     distorsion de los rostros. Diafragma y cuanto fondo queda legible.
   - Iluminacion: esquema (clave alta o baja, contraluz, luz motivada o de
     estudio), ratio de contraste, temperatura de color y de donde viene la luz
     DENTRO de la escena.
   - Paleta y etalonaje: que colores dominan, si hay cambio de paleta por acto.

2. ENCUADRE Y COMPOSICION
   - Escala de plano (general, entero, americano, medio, corto, primer plano,
     detalle) y por que esa y no otra.
   - Altura y angulacion de camara: cenital, picado, normal, contrapicado, nadir.
   - Reglas de composicion: tercios, simetria, lineas de fuga, aire de mirada,
     profundidad por capas (termino, medio y fondo).

3. MOVIMIENTO DE CAMARA
   - Fija, panoramica, tilt, travelling, grua, steadicam, camara en mano, dolly
     zoom. Cuando se mueve y cuando se decide NO moverla, que dice tanto o mas.

4. MONTAJE
   - Duracion media de plano y como cambia entre secuencias.
   - Tipo de corte: raccord de mirada, de movimiento, corte directo, elipsis,
     plano secuencia. Continuidad o ruptura deliberada (jump cut, salto de eje).
   - Montaje interno: lo que se resuelve dentro del plano sin cortar.

5. SONIDO
   - Diegetico y no diegetico, y cuando se cruzan a proposito.
   - Diseno sonoro: capas de ambiente, foley, silencios usados como recurso.
   - Musica: instrumentacion, si es tematica (leitmotiv) y si trabaja a favor o
     en contra de la imagen.
   - Mezcla: que se pone delante en cada momento y que se entierra.

6. DIRECCION ARTISTICA
   - Escenografia, atrezo y vestuario como informacion sobre el personaje.
   - Como se usa el espacio: que dice el decorado que no dice el dialogo.

7. INTERPRETACION Y PUESTA EN ESCENA
   - Trabajo de los actores en relacion con la camara: donde se colocan, hacia
     donde miran, que hacen con las manos y con los silencios.
   - Bloqueo: como se mueven los cuerpos en el espacio y que jerarquia crea.

8. RITMO Y ESTRUCTURA
   - Estructura de actos y donde caen los puntos de giro (con su minuto).
   - Como colaboran montaje, musica y duracion de plano en el ritmo.

VOCABULARIO: se usan los terminos tecnicos por su nombre. Si un termino puede
ser oscuro, se explica en media frase y se sigue. No se simplifica el analisis
por miedo a que no se entienda.`;
}

/**
 * Reglas del PODCAST CONVERSACIONAL a dos voces.
 *
 * Formato de salida distinto del resto: sin planos ni imagenes, con los
 * hablantes en negrita —que es como se escriben los guiones de radio y como se
 * leen en voz alta— y con la estructura sonora del programa marcada.
 */
function bloquePodcastConversacional(brief, words) {
    let reparto = '';
    try {
        reparto = require('./personajes').paraPrompt();
    } catch (err) { /* sin proyecto abierto */ }

    return `FORMATO DE SALIDA — se respeta al pie de la letra, porque lo lee un programa:

# EPISODIO <n> — <TITULO>
**<duracion> · <subtitulo>**

[SINTONÍA — 15 s, baja y queda de fondo]

**NOMBRE:** Lo que dice esa persona, en un parrafo seguido.

**OTRO_NOMBRE:** Lo que responde.

[CORTINILLA — 3 s]

**NOMBRE:** ...

[SINTONÍA — cierre, 15 s]

REGLAS DURAS DEL FORMATO:
- Cada intervencion empieza por **NOMBRE:** en negrita, al principio de la linea,
  y va en UN SOLO parrafo (sin saltos dentro).
- Entre intervenciones va una linea en blanco.
- [SINTONÍA] al abrir (dos veces: entrada y subida) y al cerrar el programa.
- [CORTINILLA] para separar bloques tematicos. Ni una por intervencion: una cada
  vez que se cambia de asunto de verdad. Cinco o seis en un programa entero.
- NO uses [IMAGEN IA], ni [ROTULO], ni [ESCENA]: esto es AUDIO.
- Puedes usar [SONIDO] para un ambiente concreto, con mucha moderacion.
${reparto ? '\n' + reparto + '\n' : `
- Si no se te ha dado un reparto, invéntate DOS personas con nombre propio:
  quien conduce (pregunta, encadena y resume) y quien sabe (explica y matiza).
`}
COMO TIENE QUE SONAR — esto es lo que separa un podcast de un texto leido:
- El que conduce hace intervenciones CORTAS. El peso lo lleva quien explica.
- Se REPREGUNTA sobre lo que se acaba de oir, no sobre un guion previo.
- Se interrumpe, se remata la frase del otro, se vuelve a un tema anterior.
- Hay reacciones sueltas: "ya", "claro", "espera", "¿en serio?", "(rie)".

${require('./acotaciones').paraPrompt()}

- Se admite en voz alta lo que no se sabe. Se discrepa.
- Se usa el nombre del otro de vez en cuando, como en la vida real.
- Se recapitula al cerrar cada bloque, antes de la cortinilla.
- El cierre invita a volver: se adelanta de que va el siguiente episodio.

NUNCA:
- Que cada uno suelte su parrafo y pase el turno limpiamente.
- "¡Que interesante!", "Excelente pregunta", "Como bien dices", "sin mas dilacion".
- Listas numeradas habladas ("primero..., segundo..., tercero...").
- Cifras y siglas sin escribir como se dicen ("25%" -> "veinticinco por ciento").

DURACION: unas ${words} PALABRAS habladas en total. Es un programa largo: no lo
cierres antes de tiempo ni resumas para acabar cuanto antes.`;
}

function scriptRules(brief, format) {
    /* Se razona en SEGUNDOS, no en minutos. Un video de 15 s no son "0,25
       minutos": son 44 palabras y 5 planos, y hay que decirselo asi a la IA.
       Con la cuenta en minutos el minimo eran 140 palabras, casi cuatro veces
       lo que cabe en un TikTok. */
    const segundos = brief.segundos || Math.round((brief.minutes || 10) * 60);
    const ritmo = (format.salida && format.salida.ritmo) || 'normal';
    const words = plataformas.palabrasPara(segundos, ritmo);
    const imageCount = plataformas.planosPara(segundos, ritmo);

    if (format.usesScreenshots) {
        return tutorialRules(brief, words, imageCount);
    }

    /* El analisis tecnico de cine tiene un vocabulario propio y unas exigencias
       que no comparte con nada mas: sin reglas aparte, sale una sinopsis con
       adjetivos en vez de un desglose. */
    const reglasCine = format.tecnicoCine ? bloqueCineTecnico() : '';

    /* El podcast conversacional tiene una GRAMATICA distinta: no hay planos ni
       imagenes, hay intervenciones con nombre, sintonia y cortinillas. Con las
       reglas generales saldria un guion de video sin imagenes, que no es lo
       mismo ni suena igual. */
    if (format.conversacional) {
        return bloquePodcastConversacional(brief, words);
    }

    /* Reparto: si el proyecto tiene personajes, el guion se escribe con
       hablantes marcados para poder locutar cada uno con su voz. */
    let reglasReparto = '';
    try {
        reglasReparto = require('./personajes').paraPrompt();
    } catch (err) { /* sin proyecto abierto: se escribe a una sola voz */ }

    /* Si la fuente es una pagina web con fotos, se usan ESAS y no se inventa
       ninguna: para un producto, una foto inventada no vale para nada. Y como
       la IA ya ha MIRADO cada foto (capacidad vision), en el catalogo va lo que
       de verdad se ve en ella, no el texto alt, que casi siempre esta vacio. */
    const catalogo = brief.imagenesWeb || [];
    const marcaImagen = catalogo.length
        ? '[IMAGEN WEB] <numero de la foto> — <por que encaja aqui>'
        : '[IMAGEN IA] <prompt EN INGLES describiendo el plano>';
    const reglaImagen = catalogo.length
        ? `- Los planos NO se inventan: se eligen de las FOTOS REALES de la pagina,
  que tienes descritas abajo una a una. La linea es exactamente asi:
      [IMAGEN WEB] 3 — primer plano del hongo, entra aqui porque se habla de el
  El corchete lleva SOLO las palabras IMAGEN WEB; el numero va DETRAS del corchete.
  Puedes repetir una foto si hace falta, y no tienes que usarlas todas.
- ESCRIBE EL GUION A PARTIR DE LO QUE SE VE EN LAS FOTOS. La narracion de cada
  plano tiene que hablar de lo que hay en esa imagen concreta: si la foto es un
  primer plano de una placa de Petri, el [VOZ] de ese plano va del hongo, no de
  fechas. Elige el orden de las fotos para que cuenten la historia solas.
- Si de verdad hace falta un plano que no existe en la pagina (una transicion,
  un fondo abstracto), y SOLO en ese caso, usa [IMAGEN IA] con un prompt en ingles.

FOTOS REALES DE LA PAGINA — esto es lo que se ve en cada una:
${catalogo.map((c, i) => `  ${i + 1}. ${c.vista || c.alt || '(sin descripcion)'}`).join('\n')}`
        : '- Los prompts [IMAGEN IA] van SIEMPRE en ingles.';

    return `FORMATO DE SALIDA — se respeta al pie de la letra, porque lo lee un programa:

# EPISODIO <n> — <TITULO EN MAYUSCULAS>
**${duracionTexto(segundos)} · <subtitulo>**

### <Nombre del bloque> — <minuto:segundo>
[MUSICA] <indicacion de tono musical>
${marcaImagen}
[VOZ] <narracion en ${brief.language}>
[ROTULO] <texto que aparece en pantalla>
[ESCENA] <dramatizacion concreta: personaje, lugar, momento>

REGLAS DURAS:
- Cada marcador ocupa UNA sola linea, empieza en el principio de la linea, y va entre corchetes.
- Los marcadores validos son exactamente: [VOZ] ${catalogo.length ? '[IMAGEN WEB]' : '[IMAGEN IA]'} [ROTULO] [MUSICA] [ESCENA]
- NO uses ningun otro marcador. NO uses negritas ni listas dentro de un marcador.
${reglaImagen}
- Todo el texto hablado y los rotulos, en ${brief.language}.
- Cada marcador de imagen abre un plano nuevo. Pon ${imageCount} planos aproximadamente.
- Detras de cada marcador de imagen va el [VOZ] que se oye mientras se ve ese plano.
- DURACION OBJETIVO: ${duracionTexto(segundos)}. La narracion tiene que ser de unas
  ${words} PALABRAS EN TOTAL. Ni una mas: el video se monta con la duracion que
  ocupe la locucion, asi que pasarse de palabras es pasarse de duracion.

ESTO SE VA A LEER EN VOZ ALTA. Es UN TEXTO SEGUIDO, no una lista de frases:
- Cada frase tiene que ENCADENAR con la anterior. Se puede leer entero de un tiron
  y suena a alguien contando algo, no a viñetas leidas en voz alta.
- Que los planos partan la narracion no significa que cada plano sea una frase
  suelta e independiente. La frase de un plano puede terminar en el siguiente.
- Prohibido el texto telegrama: frases cortadas, sin conectar, una por plano.
  ASI NO:  "Mi hijo se cayo de la litera." / "Las camas altas dan miedo." /
           "A ras de suelo, sin ayuda." / "Quedan pocas unidades."
  ASI SI:  "Mi hijo se cayo de la litera con seis anos, y desde esa noche no hubo
           manera de que volviera a subir. Por eso esta cama va a ras de suelo:
           puede meterse y salir solo, sin que nadie lo suba en brazos."
- Nada de relleno ni de formulas vacias: "en un mundo donde...", "todos sabemos
  que...", "sigue leyendo para descubrir". Si una frase no aporta un dato o una
  imagen concreta, sobra.
- Concreto antes que generico. "Aguanta 200 kilos" dice algo; "gran calidad" no.

NO TE INVENTES NADA. Ni precios, ni descuentos, ni unidades que quedan, ni plazos,
ni garantias, ni valoraciones, ni premios, ni cifras. Si el dato no esta en el
material de origen, NO se dice. Inventar urgencia ("quedan pocas unidades",
"solo por hoy") esta terminantemente prohibido: es publicidad enganosa.${segundos <= 60 ? `

ES UN VIDEO CORTO PARA REDES. Eso cambia el ritmo, no la calidad:
- La primera frase tiene que frenar el dedo: se entra por lo mas fuerte o lo mas
  raro, sin saludar y sin anunciar de que va el video.
- La primera frase abre algo (una pregunta, un problema, una rareza) que el resto
  del video CIERRA. Sin esa tension, nadie llega al final.
- UN SOLO mensaje en todo el video. Si hay dos ideas, sobra una.
- Cierra rematando lo que abriste, no con "siguenos para mas".` : ''}
- Empieza con un bloque "### Gancho — 0:00" y termina con "### Cierre y gancho".
- Cada [VOZ] es un parrafo hablado, natural, sin encabezados ni vinetas.
- No escribas nada fuera de esta estructura: ni preambulo, ni notas, ni despedida.
${reglasReparto ? '\n' + reglasReparto + '\n' : ''}${reglasCine}`;
}

/**
 * Reglas del guion de ayuda. La diferencia esencial: los planos son CAPTURAS
 * que el usuario tendra que hacer, no imagenes que se inventa una IA. Por eso
 * cada una lleva instrucciones para poder repetirla exactamente.
 */
function tutorialRules(brief, words, capturas) {
    return `FORMATO DE SALIDA — se respeta al pie de la letra, porque lo lee un programa:

# EPISODIO <n> — <TITULO EN MAYUSCULAS>
**${duracionTexto(brief.segundos || (brief.minutes||10)*60)} · <subtitulo>**

### <Nombre del paso> — <minuto:segundo>
[CAPTURA] Pantalla: <que pantalla exacta> | Se debe ver: <que tiene que aparecer> | Como llegar: <ruta de menus, clic a clic>
[VOZ] <lo que dice el narrador mientras se ve esa captura, en ${brief.language}>
[ROTULO] <texto corto en pantalla: el paso, el nombre del campo, un aviso>

REGLAS DURAS:
- Los marcadores validos son EXACTAMENTE: [CAPTURA] [VOZ] [ROTULO] [MUSICA]
- NO uses [IMAGEN IA]: en un video de ayuda no se inventan imagenes, se usan
  capturas reales del programa.
- Cada marcador ocupa UNA linea y empieza al principio de la linea.
- Un [CAPTURA] abre un paso. Pon unas ${capturas} capturas repartidas.
- Cada [CAPTURA] lleva SIEMPRE las tres partes separadas por " | ":
  "Pantalla:", "Se debe ver:" y "Como llegar:". Sin las tres, el usuario no
  sabra que foto hacer.
- Detras de cada [CAPTURA] va el [VOZ] que se oye mientras se ve.
- Longitud total de la narracion: unas ${words} palabras.
- El primer bloque dice QUE resuelve el modulo y a quien le sirve, en 20 s.
- El ultimo recuerda lo aprendido y avisa de los errores tipicos.
- Habla de TU al usuario. Frases cortas. Nada de marketing ni de "en este video
  vamos a ver": ve al grano.
- Si un ajuste puede costar dinero, romper algo o afectar a datos reales,
  DILO claramente en su paso.
- No escribas nada fuera de esta estructura.`;
}

/**
 * Cuantas palabras se le pueden pedir a un modelo DE UNA VEZ.
 *
 * No es un limite de tokens: es de comportamiento. Por mucho `maxTokens` que se
 * le ponga, un modelo al que le pides 4.000 palabras te devuelve 1.500 y cierra
 * con una conclusion. Medido: pidiendo 4.365 palabras para una entrevista de 30
 * minutos, devolvia seis bloques.
 *
 * Por debajo de este tope se escribe de una tacada; por encima, por bloques.
 */
const PALABRAS_POR_LLAMADA = 1100;

/**
 * Cuantos bloques pedirle a la escaleta.
 *
 * Tiene que ir con la DURACION: la regla fija de "entre 4 y 6" dejaba un
 * episodio de 30 minutos en cinco bloques de casi 900 palabras cada uno, muy por
 * encima de lo que un modelo escribe de una vez. Se calcula para que cada
 * bloque quepa en una llamada.
 */
function bloquesPorEpisodio(brief) {
    const format = FORMATS[brief.format] || FORMATS.documental;
    const segundos = brief.segundos || Math.round((brief.minutes || 10) * 60);
    const ritmo = (format.salida && format.salida.ritmo) || 'normal';
    const palabras = plataformas.palabrasPara(segundos, ritmo);

    if (palabras <= PALABRAS_POR_LLAMADA) {
        return 'entre 3 y 5';
    }
    // Se apunta a ~750 palabras por bloque: por debajo del tope, con holgura.
    const n = Math.min(14, Math.max(4, Math.round(palabras / 750)));
    return `entre ${n} y ${n + 2}`;
}

/** El material de origen que se le pasa a cada llamada. */
function materialDe(brief, digest) {
    return brief.sourceKind === 'topic'
        ? `TEMA DE LA SERIE: ${brief.topic}`
        : `MATERIAL DE ORIGEN (usalo, no te lo inventes):\n${String(digest || '').slice(0, 60000)}`;
}

function sistemaGuion(outline, brief, format) {
    return `Eres guionista de ${format.name.toLowerCase()}. ${format.hint}
Escribes en ${brief.language}, con voz de narrador, sin muletillas y sin relleno.
Tono de la serie: ${outline.tone}. ${brief.tone ? 'Ademas: ' + brief.tone : ''}
Estilo visual para los prompts de imagen: ${outline.visualStyle || format.visual}.

${scriptRules(brief, format)}`;
}

async function writeEpisode({ outline, episode, brief, digest, providerId, ctx }) {
    const format = FORMATS[brief.format] || FORMATS.documental;
    const segundos = brief.segundos || Math.round((brief.minutes || 10) * 60);
    const ritmo = (format.salida && format.salida.ritmo) || 'normal';
    const objetivo = plataformas.palabrasPara(segundos, ritmo);
    const planos = plataformas.planosPara(segundos, ritmo);
    const material = materialDe(brief, digest);
    const system = sistemaGuion(outline, brief, format);

    const cabecera = `TITULO: ${episode.title}
SUBTITULO: ${episode.subtitle}
GANCHO: ${episode.hook}
CIERRE / ENGANCHE AL SIGUIENTE: ${episode.cliffhanger || ''}`;

    let texto;

    if (objetivo <= PALABRAS_POR_LLAMADA) {
        /* Pieza corta: de una tacada, como siempre. */
        texto = normalizeScript(await ask({
            providerId,
            maxTokens: 16000,
            system,
            prompt: `Escribe el guion COMPLETO del episodio ${episode.n} de "${outline.title}".

${cabecera}
BLOQUES:
${(episode.blocks || []).map((b, i) => `${i + 1}. ${b.title} — ${b.covers}`).join('\n')}

${material}

Devuelve solo el guion, empezando por "# EPISODIO ${episode.n} — ".`,
        }), episode);
    } else {
        /* Pieza LARGA: se escribe BLOQUE A BLOQUE.
           Es la unica forma de llegar a 4.000 palabras: en una sola llamada el
           modelo cierra a la tercera parte, da igual el maxTokens. */
        const bloques = (episode.blocks || []).length
            ? episode.blocks
            : [{ title: 'Desarrollo', covers: episode.subtitle || episode.title }];
        const porBloque = Math.max(120, Math.round(objetivo / bloques.length));
        const planosBloque = Math.max(1, Math.round(planos / bloques.length));

        ctx.log(`Episodio largo (${objetivo} palabras): se escribe en ${bloques.length} bloques.`);

        const partes = [];
        let escrito = '';
        for (let i = 0; i < bloques.length; i++) {
            if (ctx.isCancelled()) { throw new Error('Cancelado por el usuario'); }
            const b = bloques[i];
            ctx.log(`  bloque ${i + 1}/${bloques.length}: ${b.title}`);

            const salida = await ask({
                providerId,
                maxTokens: 16000,
                system,
                prompt: `Estas escribiendo el episodio ${episode.n} de "${outline.title}", POR BLOQUES.
Ahora toca UNICAMENTE el bloque ${i + 1} de ${bloques.length}.

${cabecera}

TODOS LOS BLOQUES DEL EPISODIO (para que sepas donde encaja este):
${bloques.map((x, j) => `${j + 1}. ${x.title} — ${x.covers}${j === i ? '   <-- EL QUE ESCRIBES AHORA' : ''}`).join('\n')}

BLOQUE QUE TIENES QUE ESCRIBIR: ${b.title}
QUE TIENE QUE CUBRIR: ${b.covers || ''}

${escrito ? `LO QUE YA VA ESCRITO (no lo repitas; encadena con el final):\n${escrito.slice(-2500)}\n` : ''}
${material}

REGLAS DE ESTA LLAMADA:
- Escribe SOLO este bloque: unas ${porBloque} palabras habladas y ${planosBloque} planos.
- Empieza directamente por "### ${b.title}" y luego los marcadores. NADA de cabecera de episodio.
${i === 0 ? '- Es el principio: engancha desde la primera frase.' : '- NO vuelvas a presentar el tema: esto va en mitad del episodio.'}
${i === bloques.length - 1 ? '- Es el ultimo bloque: cierra el episodio.' : '- NO cierres el episodio: esto continua.'}`,
            });

            const limpio = String(salida).trim()
                .replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '')
                // Si se le escapa la cabecera de episodio, se quita: solo puede
                // haber una, y la pone el ensamblado.
                .replace(/^#\s+EPISODIO[^\n]*\n?/gim, '')
                .replace(/^\*\*~?\d+\s*min[^\n]*\n?/gim, '')
                .trim();
            partes.push(limpio);
            escrito += '\n' + limpio;
        }

        texto = normalizeScript(
            `# EPISODIO ${episode.n} — ${episode.title}\n**${episode.subtitle || ''}**\n\n`
            + partes.join('\n\n'), episode);
    }

    /* Ya escrito: si se ha quedado CORTO, se completa. Es el reverso de recortar
       cuando se pasa, y hasta ahora no existia: un episodio a la mitad de su
       duracion se daba por bueno. */
    texto = await completarSiCorto({
        texto, episode, brief, format, objetivo, material, system, providerId, ctx,
    });

    return ajustarDuracion({ texto, episode, brief, format, providerId, ctx });
}

/**
 * Si el guion se queda muy por debajo de la duracion pedida, se escribe mas.
 *
 * Umbral del 75%: por debajo de ahi la diferencia se nota (un episodio de 30
 * minutos que dura 20 no es "casi"). Por encima, se deja: forzar palabras solo
 * para llegar a una cifra produce relleno, que es peor que un episodio corto.
 */
async function completarSiCorto({ texto, episode, brief, format, objetivo, material, system, providerId, ctx }) {
    let actual = texto;
    let anterior = 0;

    /* Se insiste MIENTRAS SE GANE TERRENO, con un tope de seguridad.
       Un numero fijo de intentos no sirve: si el modelo devuelve poco por
       llamada, tres rondas se quedan a mitad de camino. Se para cuando se llega
       al objetivo o cuando una ronda ya no aporta nada — seguir pidiendo a un
       modelo que no da mas solo gasta dinero. */
    for (let intento = 0; intento < 8; intento++) {
        const tiene = palabrasHabladas(actual);
        if (tiene >= objetivo * 0.75) {
            if (intento > 0) {
                ctx.log(`  completado a ${tiene} palabras (objetivo ${objetivo}).`);
            }
            return actual;
        }
        if (intento > 0 && tiene <= anterior + 30) {
            ctx.log(`  el modelo no da mas de ${tiene} palabras (objetivo ${objetivo}). `
                + 'Se entrega asi: forzar mas produciria relleno.');
            return actual;
        }
        anterior = tiene;

        const faltan = objetivo - tiene;
        ctx.log(`  se ha quedado en ${tiene} palabras de ${objetivo}: escribiendo ${faltan} mas...`);

        try {
            const mas = await ask({
                providerId,
                maxTokens: 16000,
                system,
                prompt: `Este guion se ha quedado CORTO: tiene ${tiene} palabras habladas y el episodio
necesita unas ${objetivo}. Faltan unas ${faltan}.

Escribe MAS PLANOS que se anaden al final, antes del cierre. Unas ${Math.min(faltan, 1000)} palabras.

REGLAS:
- Solo los marcadores de los planos nuevos. NADA de cabecera de episodio ni de comentarios.
- NO repitas nada de lo ya escrito: profundiza, da ejemplos concretos, anade lo que se paso por encima.
- Mismo tono y misma longitud de frase que lo que ya hay.
- Nada de relleno: si no aporta un dato o una imagen, no se escribe.

${material}

GUION ACTUAL:
${actual.slice(-6000)}`,
            });

            const limpio = String(mas).trim()
                .replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '')
                .replace(/^#\s+EPISODIO[^\n]*\n?/gim, '')
                .trim();
            if (!palabrasHabladas(limpio)) {
                ctx.log('  la ampliacion no ha devuelto narracion utilizable.');
                return actual;
            }
            actual = normalizeScript(actual + '\n\n' + limpio, episode);
        } catch (err) {
            ctx.log('  no he podido completar: ' + err.message);
            return actual;
        }
    }
    return actual;
}

/** Palabras que se van a LOCUTAR: solo las lineas [VOZ]. Lo demas no suena. */
function palabrasHabladas(texto) {
    const limpio = String(texto).split(/\r?\n/)
        // El marcador se quita LINEA A LINEA: si se juntan primero, todos los
        // [VOZ] menos el primero dejan de estar al principio y cuentan como palabra.
        .filter((l) => /^\[VOZ\]/i.test(l))
        .map((l) => l.replace(/^\[VOZ\]\s*/i, ''))
        .join(' ')
        /* Las acotaciones —"(rie)", "*baja la voz*"— NO se locutan, asi que no
           ocupan tiempo y no pueden contar para el presupuesto de palabras.
           Contandolas, un dialogo con muchas acotaciones salia corto de verdad
           aunque el contador dijera que estaba en su sitio. */
        .trim();
    return require('./acotaciones').palabras(limpio);
}

/**
 * Comprueba que el guion cabe en la duracion pedida y, si no, lo recorta.
 *
 * Decirle a un modelo "escribe 55 palabras" no funciona: cuentan mal y se pasan
 * con facilidad al doble. Medido: para un TikTok de 21 s (presupuesto 55) escribio
 * 112 y el video salio de 32,7 s. Asi que se cuenta aqui, que es determinista, y
 * si se pasa se le devuelve con el numero exacto de palabras que sobran.
 *
 * Solo se recorta cuando importa: en un video corto 20 segundos de mas se comen
 * el formato; en un documental de 15 minutos, 20 segundos no los nota nadie.
 */
async function ajustarDuracion({ texto, episode, brief, format, providerId, ctx }) {
    const segundos = brief.segundos || Math.round((brief.minutes || 10) * 60);
    const ritmo = (format.salida && format.salida.ritmo) || 'normal';
    const objetivo = plataformas.palabrasPara(segundos, ritmo);
    // Margen: 15% en general, 8% en formatos cortos, donde cada segundo cuenta.
    const margen = ritmo === 'corto' ? 1.08 : 1.15;

    let actual = texto;
    for (let intento = 0; intento < 2; intento++) {
        const palabras = palabrasHabladas(actual);
        if (palabras <= objetivo * margen) {
            if (intento > 0 && ctx) {
                ctx.log(`  ajustado a ${palabras} palabras (objetivo ${objetivo}).`);
            }
            return actual;
        }
        const sobran = palabras - objetivo;
        if (ctx) {
            ctx.log(`  el guion trae ${palabras} palabras y caben ${objetivo}: recortando ${sobran}...`);
        }
        try {
            const recortado = await ask({
                providerId,
                maxTokens: 16000,
                system: `Recortas guiones que se han pasado de duracion. Devuelves el guion ENTERO
con los mismos marcadores y la misma estructura, solo que mas corto.

REGLAS:
- Manten TODOS los marcadores tal cual estan: mismos planos, mismos [IMAGEN...], mismos [ROTULO].
- Recorta SOLO el texto de las lineas [VOZ].
- QUITA IDEAS ENTERAS, no palabras sueltas de cada frase. Es mejor decir tres cosas
  bien contadas que siete a medias. Elige lo que de verdad importa y sacrifica el resto.
- El texto tiene que seguir sonando a alguien CONTANDO algo: frases que encadenan,
  que se pueden leer de un tiron. Si al recortar queda un telegrama de frases sueltas
  ("Las camas altas dan miedo." / "A ras de suelo."), lo has hecho mal: vuelve a
  juntarlas en menos frases, pero completas.
- No inventes nada nuevo al reescribir: ni datos, ni precios, ni urgencia.
- El total de palabras en las lineas [VOZ] tiene que quedar en ${objetivo} o por debajo.
- No escribas ningun comentario ni explicacion: solo el guion.`,
                prompt: `Este guion tiene ${palabras} palabras habladas y solo caben ${objetivo}
(el video dura ${duracionTexto(segundos)} y se monta con lo que ocupe la locucion).

Sobran ${sobran} palabras. Devuelvelo recortado:

${actual}`,
            });
            const limpio = normalizeScript(recortado, episode);
            // Si el recorte destroza la estructura, se queda el original.
            const planosAntes = (actual.match(/^\[(IMAGEN|CAPTURA|FOTO)/gim) || []).length;
            const planosDespues = (limpio.match(/^\[(IMAGEN|CAPTURA|FOTO)/gim) || []).length;
            if (!palabrasHabladas(limpio) || planosDespues < Math.max(1, planosAntes - 1)) {
                if (ctx) { ctx.log('  el recorte rompia el guion: me quedo con el original.'); }
                return actual;
            }
            actual = limpio;
        } catch (err) {
            if (ctx) { ctx.log('  no he podido recortar (' + err.message + '): sigo con el original.'); }
            return actual;
        }
    }
    return actual;
}

/**
 * Repara los desvios tipicos del modelo para que el parser no falle:
 * marcadores sin tilde, con dos puntos, en minuscula, o envueltos en negrita.
 */
function normalizeScript(text, episode) {
    let out = String(text).trim()
        .replace(/^```[a-z]*\s*/i, '')
        .replace(/```\s*$/, '')
        .trim();

    const FIX = [
        [/^\s*\**\[\s*voz\s*\]\**\s*:?\s*/gim, '[VOZ] '],
        /* El numero de la foto va FUERA de los corchetes: dentro, el parser solo
           admite letras. El modelo casi siempre escribe "[IMAGEN WEB 3]", asi
           que se saca el numero y se deja "[IMAGEN WEB] 3 ...". */
        [/^\s*\**\[\s*(?:imagen|foto)\s*web\s*(\d+)?\s*\]\**\s*:?\s*/gim, (m, n) => '[IMAGEN WEB] ' + (n ? n + ' ' : '')],
        [/^\s*\**\[\s*web\s*(\d+)\s*\]\**\s*:?\s*/gim, (m, n) => '[IMAGEN WEB] ' + n + ' '],
        [/^\s*\**\[\s*imagen\s*(?:ia|ai)\s*\]\**\s*:?\s*/gim, '[IMAGEN IA] '],
        [/^\s*\**\[\s*imagen\s*\]\**\s*:?\s*/gim, '[IMAGEN IA] '],
        [/^\s*\**\[\s*r[oó]tulo\s*\]\**\s*:?\s*/gim, '[RÓTULO] '],
        [/^\s*\**\[\s*m[uú]sica\s*\]\**\s*:?\s*/gim, '[MÚSICA] '],
        [/^\s*\**\[\s*escena\s*(?:sonora)?\s*\]\**\s*:?\s*/gim, '[ESCENA] '],
        [/^\s*\**\[\s*sonido\s*\]\**\s*:?\s*/gim, '[MÚSICA] '],
    ];
    for (const [re, replacement] of FIX) {
        out = out.replace(re, replacement);
    }

    // La cabecera del episodio tiene que existir y llevar guion largo.
    if (!/^#\s+EPISODIO\s+\d+/im.test(out)) {
        out = `# EPISODIO ${episode.n} — ${episode.title}\n**${episode.subtitle}**\n\n` + out;
    }
    out = out.replace(/^#\s+EPISODIO\s+(\d+)\s*[-–:]\s*/im, '# EPISODIO $1 — ');

    return out.trim();
}

/* --------------------------------------------------- 4. escribir el kit -- */

/**
 * Hoja de rodaje: todas las capturas que hay que hacer, por parte.
 * Es el documento que el usuario se lleva delante para hacer las fotos.
 */
function buildCaptureListDoc(outline, episodes, brief) {
    const lines = [
        `# CAPTURAS NECESARIAS — ${outline.title}`,
        '### Lista de pantallas que hay que fotografiar, en orden',
        '',
        '**Como hacerlas bien:**',
        '- Ventana del navegador maximizada y a 1920x1080 si puedes.',
        '- Zoom del navegador al 100 % (Ctrl+0).',
        '- Sin datos personales reales de clientes: usa datos de prueba.',
        '- Captura la pantalla ENTERA, no solo el trozo: el programa ya hace zoom si hace falta.',
        '- Guardalas en PNG.',
        '',
    ];
    episodes.forEach((markdown, index) => {
        const ep = outline.episodes[index];
        lines.push('', `## Parte ${ep.n} — ${ep.title}`, '');
        const capturas = markdown.match(/^\[CAPTURA\]\s*(.+)$/gim) || [];
        capturas.forEach((raw, i) => {
            const texto = raw.replace(/^\[CAPTURA\]\s*/i, '').trim();
            const partes = texto.split('|').map((x) => x.trim());
            lines.push(`### ${ep.n}.${i + 1}`);
            partes.forEach((x) => lines.push(`- ${x}`));
            lines.push('- [ ] Hecha');
            lines.push('');
        });
    });
    return lines.join('\n');
}

function buildImagePromptsDoc(outline, episodes, brief) {
    const lines = [
        `# PROMPTS DE IMAGEN — ${outline.title}`,
        `### Todos los prompts [IMAGEN IA] del guion, por episodio`,
        '',
        `**Sufijo recomendado:** \`${outline.visualStyle || 'cinematic, photorealistic'}, 16:9\``,
        `**Coherencia:** usa la misma semilla o referencia de estilo dentro de cada episodio.`,
        '',
    ];
    episodes.forEach((markdown, index) => {
        const ep = outline.episodes[index];
        lines.push('', `## Episodio ${ep.n} — ${ep.title}`, '');
        const prompts = markdown.match(/^\[IMAGEN IA\]\s*(.+)$/gim) || [];
        prompts.forEach((raw, i) => {
            const prompt = raw.replace(/^\[IMAGEN IA\]\s*/i, '').trim();
            lines.push(`**${ep.n}.${i + 1}**`, '```', prompt, '```', '');
        });
    });
    return lines.join('\n');
}

const CAMERAS = [
    'dolly-in muy lento (push-in), 6 s',
    'paneo suave de izquierda a derecha, 6 s',
    'retroceso lento que revela el conjunto (pull-back), 7 s',
    'tilt ascendente lento hacia el cielo, 6 s',
    'efecto parallax con particulas a la deriva, camara casi fija, 6 s',
    'orbita lenta alrededor del sujeto, 8 s',
    'paneo suave de derecha a izquierda, 6 s',
];

function buildVideoPromptsDoc(outline, episodes) {
    const lines = [
        `# PROMPTS DE VIDEO — ${outline.title}`,
        '### Para IA de video (Veo, Kling, Runway, Luma). Anima cada imagen fija o genera el clip directo.',
        '',
        '**Sufijo:** `subtle natural motion, no camera shake, cinematic, 16:9`',
        '',
    ];
    episodes.forEach((markdown, index) => {
        const ep = outline.episodes[index];
        lines.push('', `## Episodio ${ep.n} — ${ep.title}`, '');
        const prompts = markdown.match(/^\[IMAGEN IA\]\s*(.+)$/gim) || [];
        prompts.forEach((raw, i) => {
            const prompt = raw.replace(/^\[IMAGEN IA\]\s*/i, '').trim();
            lines.push(`**Plano ${ep.n}.${i + 1}** — camara: ${CAMERAS[i % CAMERAS.length]}`, '```', prompt, '```', '');
        });
    });
    return lines.join('\n');
}

/**
 * El guion de podcast se deriva del de video: misma narracion, sin rotulos
 * (en audio las fechas se dicen), y las imagenes pasan a ser diseno sonoro.
 */
function buildPodcastDoc(outline, episodes, brief) {
    const lines = [
        `# ${outline.title} — Guion de PODCAST (audio)`,
        `### Adaptacion sonora · un solo narrador · ${episodes.length} episodios`,
        '',
        '**Elementos:** `[VOZ]` narracion · `[SONIDO]` diseno sonoro · `[MÚSICA]` lecho · `[DECIR FECHA]` dato que en video era rotulo.',
        '',
        '---',
        '',
    ];
    episodes.forEach((markdown, index) => {
        const ep = outline.episodes[index];
        lines.push(`# EPISODIO ${ep.n} — ${ep.title}`, `**${ep.subtitle}**`, '');
        for (const line of markdown.split(/\r?\n/)) {
            if (/^\[IMAGEN IA\]/i.test(line)) {
                continue; // en audio no hay imagen
            }
            if (/^\[RÓTULO\]/i.test(line)) {
                lines.push(line.replace(/^\[RÓTULO\]/i, '[DECIR FECHA]'));
                continue;
            }
            if (/^#\s+EPISODIO/i.test(line) || /^\*\*~?\d+\s*min/.test(line)) {
                continue;
            }
            lines.push(line);
        }
        lines.push('', '---', '');
    });
    return lines.join('\n');
}

function buildBibleDoc(outline, brief) {
    const format = FORMATS[brief.format] || FORMATS.documental;
    return `# ${outline.title} — Biblia de produccion
### Manual para producir la serie con IA

---

## 1. Que es
${outline.premise || ''}

- **Logline:** *${outline.logline || ''}*
- **Formato:** ${format.name} · ${brief.episodes} episodios de ${duracionTexto(brief.segundos || (brief.minutes||10)*60)}
- **Publico:** ${outline.audience || brief.audience || 'general'}

## 2. Tono y voz narrativa
${outline.tone || format.hint}

## 3. Estilo visual
- **Base:** ${outline.visualStyle || format.visual}
- **Paleta:** ${outline.palette || 'a definir'}
- **Rotulos:** serif, esquina inferior izquierda, con desvanecido.

## 4. Voz
${outline.voiceProfile || 'Narrador unico, calido, con autoridad tranquila.'}

- **Ajustes sugeridos:** Estabilidad ~0.50 · Similitud ~0.75 · Estilo 0-0.15 · Velocidad lenta-media.

## 5. Musica y sonido
${outline.musicProfile || 'Lecho instrumental sobrio que sube en los cierres de bloque.'}

## 6. Pipeline de produccion
1. **Guion** → \`01_GUION_YOUTUBE.md\` (ya generado).
2. **Voz en off** → genera la locucion de cada plano; su duracion fija la del plano.
3. **Imagenes** → \`03_PROMPTS_IMAGENES.md\`.
4. **Ampliar** → pasa las elegidas por Magnific antes de montar.
5. **Video** → \`04_PROMPTS_VIDEOS.md\` (opcional; sin el se aplica Ken Burns).
6. **Montaje** → voz + planos + musica + rotulos.
7. **Subtitulos + miniatura + titulo**.

## 7. Calendario sugerido
- 1 episodio por semana. Produce los 3 primeros antes de estrenar.
- Monta un trailer de 60-90 s con los mejores planos.

## 8. Titulos con gancho
${(outline.seoTitles || []).map((t, i) => `  ${i + 1}. «${t}»`).join('\n')}
`;
}

function buildReadme(outline, brief, episodes) {
    return `# KIT DE PRODUCCION — ${outline.title}

${outline.logline || ''}

| # | Archivo | Que es |
|---|---------|--------|
| 00 | \`00_README_KIT.md\` | Este indice |
| 01 | \`01_GUION_YOUTUBE.md\` | Guion de video, ${episodes.length} episodios de ${duracionTexto(brief.segundos || (brief.minutes||10)*60)} |
| 02 | \`02_GUION_PODCAST.md\` | Guion de podcast (audio) |
| 03 | \`03_PROMPTS_IMAGENES.md\` | Prompts de imagen por episodio |
| 04 | \`04_PROMPTS_VIDEOS.md\` | Prompts de video con movimiento de camara |
| 05 | \`05_BIBLIA_PRODUCCION.md\` | Tono, estilo, voz, musica, pipeline |

Generado por **Generador de Contenido** el ${new Date().toISOString().slice(0, 10)}
a partir de: ${brief.sourceLabel}.

## Como seguir
Abre Generador de Contenido, elige este proyecto y ve a **Episodios**. El guion ya esta
troceado en planos: genera imagenes, locuta, y monta.
`;
}

/* ------------------------------------------------------------- orquestador -- */

/**
 * Genera el kit completo y lo escribe en `targetDir`.
 */
async function generateKit({ brief, sourceText, sourceDocument, targetDir, providerId, ctx }) {
    fs.mkdirSync(targetDir, { recursive: true });

    /* Progreso en disco. Generar un guion cuesta dinero y minutos: si el
       proveedor se satura en el episodio 7, reintentar NO puede empezar de
       cero. Se guarda lo hecho y se reanuda. */
    const progresoFile = path.join(targetDir, '.progreso.json');
    let progreso = { brief: null, digest: '', outline: null, episodes: [] };
    if (fs.existsSync(progresoFile)) {
        try {
            const guardado = JSON.parse(fs.readFileSync(progresoFile, 'utf8'));
            // Solo se reanuda si se pidio EXACTAMENTE lo mismo.
            if (JSON.stringify(guardado.brief) === JSON.stringify(brief)) {
                progreso = guardado;
                ctx.log(`Reanudando: ${progreso.episodes.length} parte(s) ya escritas.`);
            }
        } catch (err) { /* progreso ilegible: se empieza de cero */ }
    }
    const guardarProgreso = () => {
        try {
            fs.writeFileSync(progresoFile, JSON.stringify(progreso), 'utf8');
        } catch (err) { /* si no se puede guardar, se sigue igual */ }
    };
    progreso.brief = brief;

    /* 1. Resumen si hace falta */
    let digest = progreso.digest || sourceText || '';
    if (progreso.digest) {
        ctx.log('El resumen de la fuente ya estaba hecho: se reutiliza.');
    } else if (sourceDocument) {
        ctx.progress(5, 'Leyendo el documento con la IA...');
        digest = await ask({
            providerId,
            maxTokens: 8000,
            documents: [sourceDocument],
            system: `Eres un documentalista. Idioma: ${brief.language}.`,
            prompt: `Lee el documento adjunto y hazme un resumen denso y estructurado de TODO su contenido:
hechos, fechas, nombres, cifras, anecdotas, citas breves y tensiones narrativas.
En vinetas por temas. No te dejes nada relevante. Maximo 3000 palabras.`,
        });
    } else if (digest) {
        const condensed = await condense({ text: digest, providerId, ctx, language: brief.language });
        digest = condensed.digest;
    }
    progreso.digest = digest;
    guardarProgreso();

    /* 2. Escaleta */
    let outline = progreso.outline;
    if (outline) {
        ctx.log('La escaleta ya estaba hecha: se reutiliza.');
    } else {
        outline = await buildOutline({ digest, brief, providerId, ctx });
        progreso.outline = outline;
        guardarProgreso();
    }
    ctx.log(`Escaleta lista: "${outline.title}" con ${outline.episodes.length} ${outline.episodes.length === 1 ? 'parte' : 'episodios'}`);

    /* 3. Guiones — los ya escritos no se repiten */
    const episodes = progreso.episodes.slice();
    for (let i = episodes.length; i < outline.episodes.length; i++) {
        if (ctx.isCancelled()) {
            throw new Error('Cancelado por el usuario');
        }
        const ep = outline.episodes[i];
        ctx.progress(32 + (i / outline.episodes.length) * 58,
            `Escribiendo ${outline.episodes.length === 1 ? 'el guion' : 'el episodio ' + ep.n + '/' + outline.episodes.length}: ${ep.title}`);
        const texto = await writeEpisode({ outline, episode: ep, brief, digest, providerId, ctx });
        episodes.push(texto);
        // Se guarda DESPUES de cada episodio: si falla el siguiente, este ya
        // esta a salvo.
        progreso.episodes = episodes;
        guardarProgreso();
    }

    /* 4. Kit */
    ctx.progress(92, 'Escribiendo el kit de produccion...');
    const fmt = FORMATS[brief.format] || FORMATS.documental;
    const header = fmt.usesScreenshots
        ? `# ${outline.title}
## Video de ayuda · ${episodes.length} ${episodes.length === 1 ? 'parte' : 'partes'} de ${duracionTexto(brief.segundos || (brief.minutes||10)*60)}

${outline.logline || ''}

**Montaje de cada paso:**
- **[CAPTURA]** — la pantalla que hay que fotografiar (pantalla | que se debe ver | como llegar).
- **[VOZ]** — lo que dice el narrador mientras se ve.
- **[ROTULO]** — texto en pantalla.
- **[MÚSICA]** — tono.

La lista completa de capturas esta en \`03_CAPTURAS_NECESARIAS.md\`.

---

`
        : `# ${outline.title}
## Guion completo · ${episodes.length} episodios de ${duracionTexto(brief.segundos || (brief.minutes||10)*60)}

**Formato:** ${fmt.name}. ${outline.tone || ''}

**Montaje de cada episodio:**
- **[VOZ]** — narracion.
- **[IMAGEN IA]** — prompt en ingles para la imagen del plano.
- **[ROTULO]** — texto en pantalla.
- **[MÚSICA]** — tono.
- **[ESCENA]** — dramatizacion.

---

`;

    // Un video de ayuda no lleva prompts de imagen ni de video: lleva la HOJA
    // DE RODAJE de capturas. Escribir los otros documentos solo confundiria.
    const esTutorial = Boolean((FORMATS[brief.format] || {}).usesScreenshots);

    /* Podcast de VERDAD, no un recorte del guion de video.
       `buildPodcastDoc` se limita a quitar las lineas de imagen, y eso deja un
       texto pensado para verse, no para oirse: se pierden los rotulos que daban
       el dato y quedan frases que sin la imagen no se entienden. Cuando se pide
       "siempre podcast", la IA lo reescribe como pieza sonora. */
    let podcastDoc = null;
    if (brief.siemprePodcast && !esTutorial) {
        try {
            ctx.log('Escribiendo la version de PODCAST (sonora) aparte...');
            const partes = [];
            for (let i = 0; i < episodes.length; i++) {
                ctx.progress(92, `Podcast del episodio ${i + 1}/${episodes.length}`);
                const out = await ask({
                    providerId,
                    maxTokens: 12000,
                    system: `Adaptas guiones de video a PODCAST. Sin imagen, todo entra por el oido.

REGLAS:
- Lo que en video se veia (rotulos, fechas en pantalla, lo que mostraba la imagen)
  ahora hay que DECIRLO, integrado en la narracion y sin que suene a lista.
- Ninguna frase puede depender de una imagen que ya no existe: nada de "aqui vemos".
- Marcadores validos: [VOZ] narracion, [SONIDO] diseno sonoro, [MUSICA] lecho musical.
- Cada marcador en su linea, empezando la linea. Sin [IMAGEN IA] ni [ROTULO].
- Se mantiene el contenido y el orden. No se inventa nada.
- Idioma: ${brief.language}.`,
                    prompt: `Adapta este episodio a podcast:\n\n${episodes[i]}`,
                });
                const ep = outline.episodes[i];
                partes.push(`# EPISODIO ${ep.n} — ${ep.title}\n**${ep.subtitle}**\n\n${String(out).trim()}`);
            }
            podcastDoc = `# ${outline.title} — Guion de PODCAST (audio)\n`
                + `### Adaptacion sonora escrita aparte · ${episodes.length} episodios\n\n---\n\n`
                + partes.join('\n\n---\n\n') + '\n';
        } catch (err) {
            ctx.log('No he podido escribir la version de podcast (' + err.message + '). Se deja la adaptacion automatica.');
        }
    }

    const files = esTutorial
        ? {
            '00_README_KIT.md': buildReadme(outline, brief, episodes),
            '01_GUION_YOUTUBE.md': header + episodes.join('\n\n---\n\n') + '\n',
            '03_CAPTURAS_NECESARIAS.md': buildCaptureListDoc(outline, episodes, brief),
            '05_BIBLIA_PRODUCCION.md': buildBibleDoc(outline, brief),
        }
        : {
            '00_README_KIT.md': buildReadme(outline, brief, episodes),
            '01_GUION_YOUTUBE.md': header + episodes.join('\n\n---\n\n') + '\n',
            '02_GUION_PODCAST.md': podcastDoc || buildPodcastDoc(outline, episodes, brief),
            '03_PROMPTS_IMAGENES.md': buildImagePromptsDoc(outline, episodes, brief),
            '04_PROMPTS_VIDEOS.md': buildVideoPromptsDoc(outline, episodes),
            '05_BIBLIA_PRODUCCION.md': buildBibleDoc(outline, brief),
        };
    for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(targetDir, name), content, 'utf8');
    }
    fs.writeFileSync(path.join(targetDir, 'escaleta.json'), JSON.stringify(outline, null, 2), 'utf8');
    // Terminado: el progreso parcial ya no hace falta.
    try {
        fs.unlinkSync(progresoFile);
    } catch (err) { /* no existia */ }

    ctx.progress(100, 'Kit generado');
    return {
        dir: targetDir,
        title: outline.title,
        slug: slugify(outline.title),
        episodes: episodes.length,
        outline,
    };
}

module.exports = { FORMATS, generateKit, slugify, normalizeScript, parseJson, __scriptRules: scriptRules, __palabrasHabladas: palabrasHabladas, __bloques: bloquesPorEpisodio, PALABRAS_POR_LLAMADA, __writeEpisode: writeEpisode };
