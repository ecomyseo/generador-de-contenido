/**
 * personajes.js — reparto de voces: quien habla en cada linea.
 *
 * Sirve para entrevistas, podcasts a varias voces, ficcion sonora y audiolibros
 * con dialogo. Cada personaje tiene una voz asignada, y el montaje locuta cada
 * bloque con la voz de quien habla en vez de con una unica voz de narrador.
 *
 * En el guion el hablante va DENTRO del marcador de voz:
 *
 *     [VOZ:ANA] Yo llegue a la fabrica en el cuarenta y dos.
 *     [VOZ:NARRADOR] Ana tenia entonces diecinueve anos.
 *     [VOZ] ...sin nombre: lo dice el narrador por defecto.
 *
 * Por que el nombre va detras de dos puntos y no en un marcador aparte: el
 * parser asocia todo lo que sigue a un marcador con ese marcador, asi que un
 * `[PERSONAJE]` suelto obligaria a llevar estado entre lineas y se rompe en
 * cuanto el modelo se salta una. Asi cada linea es autonoma.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const project = require('./project');
const providers = require('./providers');

/** Identificador interno del narrador, que siempre existe. */
const NARRADOR = 'NARRADOR';

/**
 * Normaliza el nombre de un personaje a como se escribe en el guion.
 * Sin tildes, en mayusculas y sin espacios raros: asi "María José" y
 * "MARIA JOSE" son el mismo personaje y el modelo no puede despistarse.
 */
function normalizar(nombre) {
    return String(nombre || '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9 _-]/g, '')
        .trim()
        .replace(/\s+/g, '_')
        .slice(0, 24);
}

/**
 * Roles del reparto. El rol NO es decorativo: cambia como escribe la IA a ese
 * personaje y como suena su voz.
 *
 * `tono` son los ajustes de la voz. Estabilidad baja = mas expresivo y variable
 * (suena vivo, a veces se le va); alta = plano y controlado (suena a locutor).
 * Un entrevistado que cuenta algo suyo NO puede sonar igual que un narrador.
 */
const ROLES = {
    narrador: {
        etiqueta: 'Narrador',
        comoEscribe: 'Cuenta y contextualiza. No opina ni interviene en la conversacion.',
        tono: { stability: 0.55, style: 0.10, speed: 0.95 },
    },
    presentador: {
        etiqueta: 'Presentador / anfitrion',
        comoEscribe: 'Conduce el programa: abre, presenta, encadena temas y cierra. '
            + 'Sus intervenciones son CORTAS. Reacciona a lo que oye antes de preguntar lo siguiente.',
        tono: { stability: 0.45, style: 0.35, speed: 1.0 },
    },
    entrevistador: {
        etiqueta: 'Entrevistador',
        comoEscribe: 'Pregunta. Preguntas de una o dos frases, concretas, y REPREGUNTA sobre lo que '
            + 'acaba de oir. No suelta discursos: el peso lo lleva quien responde.',
        tono: { stability: 0.45, style: 0.30, speed: 1.0 },
    },
    entrevistado: {
        etiqueta: 'Entrevistado',
        comoEscribe: 'Responde con lo que sabe y lo que ha vivido. Se explaya, se corrige, '
            + 'duda en voz alta y a veces se va por las ramas antes de volver.',
        tono: { stability: 0.35, style: 0.45, speed: 0.97 },
    },
    invitado: {
        etiqueta: 'Invitado / contertulio',
        comoEscribe: 'Aporta su punto de vista, discrepa cuando toca y engancha con lo que '
            + 'han dicho los demas. No monopoliza.',
        tono: { stability: 0.40, style: 0.40, speed: 0.98 },
    },
    experto: {
        etiqueta: 'Experto',
        comoEscribe: 'Aporta el dato y el matiz tecnico. Precavido con lo que no se sabe: '
            + 'distingue lo demostrado de lo probable.',
        tono: { stability: 0.55, style: 0.20, speed: 0.94 },
    },
    personaje: {
        etiqueta: 'Personaje (ficcion)',
        comoEscribe: 'Habla en su propia voz, con su vocabulario y sus tics. No explica lo que siente: se le nota.',
        tono: { stability: 0.30, style: 0.55, speed: 1.0 },
    },
};

function porDefecto() {
    return [{
        id: NARRADOR,
        nombre: 'Narrador',
        rol: 'narrador',
        descripcion: 'La voz que cuenta. Neutra, sin personaje.',
        voiceId: '',        // vacio = la voz general de Ajustes
        provider: '',
        genero: '',
        edad: '',
        acento: '',
        muletillas: '',
        fotos: [],          // imagenes de referencia de su cara / aspecto
        aspecto: '',        // como es fisicamente, en texto
        principal: true,
    }];
}

/** Reparto del proyecto abierto. Siempre incluye al narrador. */
function del(proyecto) {
    const d = proyecto || project.load();
    if (!d) {
        return porDefecto();
    }
    if (!Array.isArray(d.personajes) || !d.personajes.length) {
        d.personajes = porDefecto();
    }
    if (!d.personajes.some((p) => p.id === NARRADOR)) {
        d.personajes.unshift(porDefecto()[0]);
    }
    return d.personajes;
}

function guardar(lista) {
    const d = project.load();
    if (!d) {
        return null;
    }
    const vistos = new Set();
    const limpia = [];
    for (const p of (Array.isArray(lista) ? lista : [])) {
        const id = normalizar(p.id || p.nombre);
        if (!id || vistos.has(id)) {
            continue;   // sin nombre o repetido: no entra
        }
        vistos.add(id);
        const rol = ROLES[p.rol] ? p.rol : (id === NARRADOR ? 'narrador' : 'invitado');
        limpia.push({
            id,
            nombre: String(p.nombre || id).slice(0, 60),
            rol,
            descripcion: String(p.descripcion || '').slice(0, 400),
            voiceId: String(p.voiceId || ''),
            provider: String(p.provider || ''),
            genero: String(p.genero || ''),
            edad: String(p.edad || ''),
            acento: String(p.acento || '').slice(0, 60),
            muletillas: String(p.muletillas || '').slice(0, 160),
            /* FOTOS DE REFERENCIA. Son del PROYECTO, no del episodio: por eso
               el mismo personaje sale igual en el episodio 1 y en el 8, y en
               los que se anadan despues. */
            fotos: (Array.isArray(p.fotos) ? p.fotos : []).filter(Boolean).slice(0, 6).map(String),
            aspecto: String(p.aspecto || '').slice(0, 400),
            /* El tono se puede afinar a mano; si no, se hereda del rol. */
            tono: Object.assign({}, ROLES[rol].tono, p.tono || {}),
            principal: id === NARRADOR,
        });
    }
    if (!limpia.some((p) => p.id === NARRADOR)) {
        limpia.unshift(porDefecto()[0]);
    }
    d.personajes = limpia;
    project.save(true);
    return limpia;
}

/** Busca un personaje por su id, tolerando que venga sin normalizar. */
function buscar(id, lista) {
    const reparto = lista || del();
    const clave = normalizar(id);
    return reparto.find((p) => p.id === clave) || null;
}

/**
 * Voz que hay que usar para un bloque de narracion.
 *
 * Devuelve `null` si el personaje no tiene voz propia asignada, para que el
 * generador de voz caiga en la voz general de Ajustes. Es lo correcto: un
 * proyecto de una sola voz no debe comportarse distinto por existir el reparto.
 */
function vozDe(speaker, lista) {
    const p = buscar(speaker || NARRADOR, lista);
    if (!p || !p.voiceId) {
        return null;
    }
    return {
        voiceId: p.voiceId,
        provider: p.provider || undefined,
        ajustes: p.tono || (ROLES[p.rol] || ROLES.invitado).tono,
    };
}

/**
 * Texto para el prompt: quien es quien, para que la IA escriba dialogo
 * coherente y no confunda a los personajes entre si.
 */
function paraPrompt(lista) {
    const reparto = (lista || del()).filter((p) => p.id !== NARRADOR || p.descripcion);
    if (reparto.length <= 1) {
        return '';
    }

    const ficha = (p) => {
        const r = ROLES[p.rol] || ROLES.invitado;
        const rasgos = [p.genero, p.edad, p.acento].filter(Boolean).join(', ');
        return `  ${p.id}${p.nombre && p.nombre !== p.id ? ` — ${p.nombre}` : ''} [${r.etiqueta}]`
            + `${rasgos ? `
      Es: ${rasgos}` : ''}`
            + `${p.descripcion ? `
      Quien es: ${p.descripcion}` : ''}`
            + `
      Como habla: ${r.comoEscribe}`
            + `${p.muletillas ? `
      Muletillas suyas (usalas de vez en cuando, no en cada frase): ${p.muletillas}` : ''}`;
    };

    const conversan = reparto.filter((p) => p.id !== NARRADOR);
    const hayEntrevista = reparto.some((p) => p.rol === 'entrevistador' || p.rol === 'presentador');

    return `PERSONAJES (usa EXACTAMENTE estos identificadores):
${reparto.map(ficha).join('\n')}

COMO SE MARCA QUIEN HABLA:
- Cada bloque hablado empieza por [VOZ:IDENTIFICADOR], SIN espacios. Ej.: [VOZ:${conversan[0] ? conversan[0].id : NARRADOR}]
- El narrador es [VOZ:NARRADOR]. Un [VOZ] sin nombre se entiende como narrador.
- NO te inventes personajes que no esten en la lista.

ESTO ES UNA CONVERSACION DE VERDAD, NO DOS MONOLOGOS ALTERNOS.
Esta es la parte que mas se falla y la que decide si suena real o a robot:

- Cada intervencion RESPONDE A LA ANTERIOR. Se recoge una palabra, un dato o una
  idea de lo que acaba de decir el otro. Si una intervencion se podria mover a
  otro sitio del guion sin que se note, esta mal escrita.
- Las intervenciones son DESIGUALES. Unas de una linea, otras de seis. Nadie
  habla por turnos medidos.
- Se pregunta y se REPREGUNTA. La segunda pregunta sale de la respuesta que
  acaba de darse, no de un guion previo${hayEntrevista ? '' : ''}.
- Se interrumpe y se pisa: alguien corta al otro, alguien termina la frase del
  otro, alguien vuelve a un tema anterior ("perdona, antes has dicho que...").
- Se duda en voz alta: "no se si...", "dejame pensar", "no lo diria asi...".
  Alguien se corrige a media frase. Alguien no sabe algo y lo admite.
- Hay reacciones cortas entre medias: "ya", "claro", "espera", "¿en serio?".
  Van como intervencion propia, con su [VOZ:...], no metidas en la del otro.
- Se discrepa. Una conversacion donde todos estan de acuerdo no se escucha.
- Se usa el NOMBRE del otro de vez en cuando, como en la vida real.

NUNCA HAGAS ESTO (es lo que delata que lo ha escrito una maquina):
- Que cada uno suelte su parrafo y pase el turno limpiamente.
- Que todos hablen igual, con el mismo vocabulario y la misma longitud de frase.
- Frases de presentador de teletienda: "¡Que interesante!", "Excelente pregunta",
  "Como bien dices", "Y ahora, sin mas dilacion".
- Que nadie interrumpa, dude, se repita ni se equivoque en todo el episodio.
- Cerrar cada intervencion con una conclusion redonda. La gente deja frases a medias.

REALISMO DEL HABLA:
- Se escribe como se habla, no como se escribe: frases mas cortas, algun anacoluto,
  "es que", "o sea", "mira"... con MEDIDA (uno cada varias intervenciones, no en todas).
- Las cifras y siglas, escritas como se dicen: "veinticinco por ciento", "eme pe tres".
- Nada de listas numeradas habladas ("primero..., segundo..., tercero..."). Eso es
  texto escrito leido en voz alta y se nota al instante.`;
}

/* ------------------------------------------- deteccion automatica en libros -- */

/**
 * Lee el material de origen y saca los personajes que hablan.
 *
 * Pensado para libros (EPUB, DOCX, PDF): una novela con dialogo tiene personajes
 * que merecen voces distintas, y descubrirlos a mano es un trabajo tedioso que
 * la IA hace bien. Devuelve la propuesta SIN guardarla: el usuario decide.
 */
async function detectar({ texto, providerId, maxPersonajes = 8, ctx }) {
    const muestra = String(texto || '').trim();
    if (muestra.length < 400) {
        return { esLibro: false, personajes: [], motivo: 'El texto es demasiado corto para sacar personajes.' };
    }

    /* Se miran el principio, el medio y el final. Solo con el principio salen
       los personajes de los primeros capitulos y se pierden los que aparecen
       despues, que en una novela suelen ser la mitad del reparto. */
    const trozo = (desde) => muestra.slice(desde, desde + 14000);
    const partes = [
        trozo(0),
        muestra.length > 40000 ? trozo(Math.floor(muestra.length / 2)) : '',
        muestra.length > 80000 ? trozo(Math.max(0, muestra.length - 14000)) : '',
    ].filter(Boolean);

    if (ctx) {
        ctx.log('Buscando personajes en el material...');
    }

    const salida = await providers.call('text', {
        system: `Analizas material de origen para un audiolibro o una ficcion sonora.
Tu trabajo es decir si el texto tiene PERSONAJES QUE HABLAN y quienes son.

Respondes EXCLUSIVAMENTE un JSON valido, sin markdown:
{
  "esLibro": true|false,
  "tieneDialogo": true|false,
  "personajes": [
    {"id":"IDENTIFICADOR_EN_MAYUSCULAS","nombre":"Nombre real","genero":"hombre|mujer|indeterminado",
     "edad":"nino|joven|adulto|mayor","descripcion":"como habla y quien es, en una frase",
     "importancia":1}
  ]
}

REGLAS:
- "esLibro" es true si es una obra narrativa (novela, relato, guion), no un
  informe, un manual ni un articulo.
- Solo personajes que HABLAN. Alguien de quien solo se habla no cuenta.
- El identificador va en MAYUSCULAS, sin tildes ni espacios (usa guion bajo).
- "importancia" 1 es el mas importante. Ordena de mayor a menor.
- Maximo ${maxPersonajes} personajes: los que mas hablan.
- NO incluyas al narrador: se anade siempre aparte.
- Si no hay dialogo, devuelve "personajes": [].`,
        prompt: `Material de origen (fragmentos del principio, el medio y el final):

${partes.map((p, i) => `--- FRAGMENTO ${i + 1} ---\n${p}`).join('\n\n')}`,
        maxTokens: 3000,
    }, providerId);

    let json;
    try {
        const limpio = String(salida).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
        const a = limpio.indexOf('{');
        const b = limpio.lastIndexOf('}');
        json = JSON.parse(a >= 0 && b > a ? limpio.slice(a, b + 1) : limpio);
    } catch (err) {
        // Que falle la deteccion no puede tumbar la creacion del proyecto: es
        // una ayuda, no un requisito.
        return { esLibro: false, personajes: [], motivo: 'No he podido leer la respuesta de la IA.' };
    }

    const personajes = (Array.isArray(json.personajes) ? json.personajes : [])
        .slice(0, maxPersonajes)
        .map((p) => ({
            id: normalizar(p.id || p.nombre),
            nombre: String(p.nombre || p.id || '').slice(0, 60),
            genero: String(p.genero || ''),
            edad: String(p.edad || ''),
            descripcion: String(p.descripcion || '').slice(0, 400),
            voiceId: '',
            provider: '',
            principal: false,
        }))
        .filter((p) => p.id && p.id !== NARRADOR);

    if (ctx) {
        ctx.log(personajes.length
            ? `Detectados ${personajes.length} personajes: ${personajes.map((p) => p.nombre).join(', ')}`
            : 'No he encontrado personajes con dialogo.');
    }

    return {
        esLibro: Boolean(json.esLibro),
        tieneDialogo: Boolean(json.tieneDialogo) && personajes.length > 0,
        personajes,
    };
}

/**
 * Reparte voces automaticamente entre los personajes que no tienen ninguna.
 *
 * Empareja por genero y evita repetir voz: dos personajes con la misma voz en
 * un dialogo son indistinguibles, que es justo lo que se quiere evitar.
 */
function repartirVoces(personajes, voces) {
    const libres = (voces || []).slice();
    const usadas = new Set(personajes.map((p) => p.voiceId).filter(Boolean));

    const encaja = (p, v) => {
        if (!p.genero) { return true; }
        const etiquetas = (JSON.stringify(v.labels || {}) + ' ' + (v.name || '')).toLowerCase();
        if (p.genero === 'hombre') { return /male|masculin|hombre/.test(etiquetas) && !/female/.test(etiquetas); }
        if (p.genero === 'mujer') { return /female|femenin|mujer/.test(etiquetas); }
        return true;
    };

    return personajes.map((p) => {
        if (p.voiceId) {
            return p;
        }
        let elegida = libres.find((v) => !usadas.has(v.id) && encaja(p, v));
        if (!elegida) {
            elegida = libres.find((v) => !usadas.has(v.id));   // sin voces del genero: la que haya
        }
        if (!elegida) {
            return p;                                          // sin voces libres: se queda sin asignar
        }
        usadas.add(elegida.id);
        return Object.assign({}, p, { voiceId: elegida.id, provider: 'elevenlabs' });
    });
}

/* ------------------------------------------------------- biblia visual -- */

/**
 * ELEMENTOS RECURRENTES que no son personas: lugares, objetos, vehiculos.
 *
 * Mismo problema que con las caras y misma solucion: en un documental, la misma
 * villa romana sale distinta en cada plano porque cada imagen se genera de cero.
 * Con una foto de referencia y una etiqueta, se mantiene.
 *
 * Viven aparte de los personajes porque no tienen voz ni rol: comparten el
 * mecanismo visual, pero nada mas.
 */
function elementos(proyecto) {
    const d = proyecto || project.load();
    if (!d) {
        return [];
    }
    if (!Array.isArray(d.elementos)) {
        d.elementos = [];
    }
    return d.elementos;
}

function guardarElementos(lista) {
    const d = project.load();
    if (!d) {
        return null;
    }
    const vistos = new Set();
    d.elementos = (Array.isArray(lista) ? lista : []).map((e) => {
        const id = normalizar(e.id || e.nombre);
        if (!id || vistos.has(id)) { return null; }
        vistos.add(id);
        return {
            id,
            nombre: String(e.nombre || id).slice(0, 60),
            tipo: ['lugar', 'objeto', 'vehiculo', 'criatura', 'otro'].includes(e.tipo) ? e.tipo : 'lugar',
            descripcion: String(e.descripcion || '').slice(0, 400),
            fotos: (Array.isArray(e.fotos) ? e.fotos : []).filter(Boolean).slice(0, 6).map(String),
        };
    }).filter(Boolean);
    project.save(true);
    return d.elementos;
}

function buscarElemento(id, lista) {
    const clave = normalizar(id);
    return (lista || elementos()).find((e) => e.id === clave) || null;
}

/**
 * Elementos que salen en un plano.
 *
 * Se detectan por NOMBRE dentro del prompt de imagen o de la escena: si el
 * prompt habla de "la villa de Amastris", esa villa entra como referencia. Es
 * automatico a proposito — marcar a mano el decorado de cada plano de un
 * documental de 26 planos no lo hace nadie.
 */
function elementosDe(shot, lista) {
    const todos = lista || elementos();
    if (!todos.length) {
        return [];
    }
    const marcados = Array.isArray(shot.elementosEnPlano) ? shot.elementosEnPlano : null;
    if (marcados) {
        return marcados.map((id) => buscarElemento(id, todos)).filter(Boolean);
    }
    const texto = [shot.imagePrompt, shot.scene, (shot.narration || []).join(' ')]
        .filter(Boolean).join(' ').toLowerCase();
    return todos.filter((e) => {
        const nombre = String(e.nombre || '').toLowerCase().trim();
        if (nombre.length < 4) { return false; }   // nombres muy cortos dan falsos positivos
        return texto.includes(nombre);
    });
}

/**
 * Quien SALE en un plano (no quien habla: puede no coincidir).
 *
 * Orden: lo que el usuario haya marcado a mano manda; si no, se deduce de
 * quien habla en el plano. El narrador no cuenta — es una voz, no una cara.
 */
function enPlano(shot, lista) {
    const reparto = lista || del();
    const ids = Array.isArray(shot.personajesEnPlano) && shot.personajesEnPlano.length
        ? shot.personajesEnPlano
        : (shot.speakers || []);
    const vistos = new Set();
    const salida = [];
    for (const id of ids) {
        if (!id || id === NARRADOR || vistos.has(id)) { continue; }
        vistos.add(id);
        const p = buscar(id, reparto);
        if (p) { salida.push(p); }
    }
    return salida;
}

/**
 * Las fotos de referencia de los personajes que salen en un plano, con su
 * descripcion. Es lo que se le manda a la IA de imagen para que el personaje
 * sea el MISMO en todos los episodios.
 */
function referenciasDe(shot, lista) {
    return enPlano(shot, lista)
        .filter((p) => (p.fotos || []).length || p.aspecto)
        .map((p) => ({
            id: p.id,
            nombre: p.nombre,
            fotos: p.fotos || [],
            aspecto: p.aspecto || '',
            genero: p.genero || '',
            edad: p.edad || '',
        }));
}

/**
 * Da de alta en el reparto a los hablantes que aparecen en el guion.
 *
 * Al importar un kit conversacional escrito fuera, los nombres ya vienen en el
 * texto ("**BRUNO:**"), pero el reparto se quedaba solo con el narrador y no
 * habia forma de asignarles voz sin escribirlos otra vez a mano.
 *
 * A quien conduce se le pone rol de presentador y al resto de invitado: es lo
 * que acierta mas veces, y se cambia de un desplegable.
 */
function altaDesdeGuion(proyecto) {
    const d = proyecto || project.load();
    if (!d) {
        return [];
    }

    /* Se cuentan intervenciones Y palabras de cada uno.
       Lo que distingue a quien CONDUCE no es hablar menos veces —suele hablar
       incluso mas— sino hablar mas CORTO: pregunta y devuelve el turno. El peso
       lo lleva quien explica. Medido en el podcast real: 72 intervenciones el
       presentador frente a 70 el invitado, pero menos de la mitad de palabras. */
    const cuenta = new Map();
    const apuntar = (id, texto) => {
        if (!id || normalizar(id) === NARRADOR) { return; }
        const clave = normalizar(id);
        const dato = cuenta.get(clave) || { veces: 0, palabras: 0 };
        dato.veces += 1;
        dato.palabras += String(texto || '').split(/\s+/).filter(Boolean).length;
        cuenta.set(clave, dato);
    };
    for (const ep of (d.episodes || [])) {
        for (const shot of (ep.shots || [])) {
            (shot.speakers || []).forEach((s, i) => apuntar(s, (shot.narration || [])[i]));
        }
        ((ep.podcast && ep.podcast.speakers) || [])
            .forEach((s, i) => apuntar(s, (ep.podcast.narration || [])[i]));
    }
    if (!cuenta.size) {
        return del(d);
    }

    const existentes = del(d);
    const nuevos = [...cuenta.entries()]
        .filter(([id]) => !existentes.some((p) => p.id === id));
    if (!nuevos.length) {
        return existentes;
    }

    /* Quien conduce es el de intervenciones mas CORTAS de media. */
    const media = ([, d2]) => d2.palabras / Math.max(1, d2.veces);
    const conduce = nuevos.length > 1
        ? nuevos.slice().sort((a, b) => media(a) - media(b))[0][0]
        : null;

    const anadidos = nuevos.map(([id, dato]) => ({
        id,
        nombre: id.charAt(0) + id.slice(1).toLowerCase().replace(/_/g, ' '),
        rol: id === conduce ? 'presentador' : 'invitado',
        descripcion: `Detectado en el guion: ${dato.veces} intervenciones, `
            + `${Math.round(media([id, dato]))} palabras de media.`,
    }));

    return guardar(existentes.concat(anadidos));
}

module.exports = {
    NARRADOR,
    ROLES,
    altaDesdeGuion,
    elementos,
    guardarElementos,
    buscarElemento,
    elementosDe,
    enPlano,
    referenciasDe,
    normalizar,
    porDefecto,
    del,
    guardar,
    buscar,
    vozDe,
    paraPrompt,
    detectar,
    repartirVoces,
};
