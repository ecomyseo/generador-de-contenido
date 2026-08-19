/**
 * test-labios.js — prueba del bloque de sincronia labial de los prompts de video.
 *
 * No gasta API ni toca disco: son funciones puras a las que se les pasa el
 * reparto a mano. Se ejecuta con:  node test-labios.js
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const labios = require('./server/labios');
const grok = require('./server/providers/grok');

let pasan = 0;
let fallan = 0;

function comprobar(titulo, condicion, detalle) {
    if (condicion) {
        pasan++;
        console.log('  OK  ' + titulo);
    } else {
        fallan++;
        console.log('  !!  ' + titulo + (detalle ? '\n      ' + String(detalle).slice(0, 300) : ''));
    }
}

const AJUSTES = { style: { lipSync: 'auto' }, languages: { audio: 'es', source: 'es' } };

const REPARTO = [
    { id: 'NARRADOR', nombre: 'Narrador', rol: 'narrador' },
    { id: 'BRUNO', nombre: 'Bruno', rol: 'invitado', genero: 'hombre', edad: '50 anos' },
    { id: 'ANA', nombre: 'Ana', rol: 'presentador', genero: 'mujer', edad: '30 anos' },
];

console.log('\n=== SINCRONIA LABIAL ===\n');

/* 1. Voz en off sobre un plano con gente: bocas quietas. -------------------- */
{
    const shot = {
        videoPrompt: 'A roman scholar walking through a sunlit library',
        narration: ['El imperio se desmoronaba mientras nadie miraba.'],
        speakers: [null],
        personajesEnPlano: ['BRUNO'],
    };
    const out = labios.paraPrompt(shot, AJUSTES, { reparto: REPARTO, segundos: 6, proveedor: 'gemini' });
    comprobar('voz en off -> pide bocas cerradas', /mouth.{0,20}closed/i.test(out), out);
    comprobar('voz en off -> NO mete texto del guion', !out.includes('El imperio'), out);
}

/* 2. Un personaje hablando en camara. -------------------------------------- */
{
    const shot = {
        videoPrompt: 'Close up of a man at a table',
        narration: ['Yo llegue a la fabrica en el cuarenta y dos.'],
        speakers: ['BRUNO'],
    };
    const out = labios.paraPrompt(shot, AJUSTES, { reparto: REPARTO, segundos: 8, proveedor: 'gemini' });
    comprobar('habla en camara -> incluye el texto literal', out.includes('Yo llegue a la fabrica en el cuarenta y dos.'), out);
    comprobar('habla en camara -> nombra al personaje', out.includes('Bruno'), out);
    comprobar('habla en camara -> dice el idioma', out.includes('Spanish'), out);
    comprobar('habla en camara -> mete la duracion del plano', out.includes('8-second'), out);
    comprobar('habla en camara -> avisa de no inventar dialogo', /Do NOT invent/i.test(out), out);
}

/* 3. Dos personajes alternando con narracion en medio. --------------------- */
{
    const shot = {
        videoPrompt: 'Two people talking in a studio',
        narration: ['Buenas tardes, Bruno.', 'Los dos se conocieron en el treinta y nueve.', 'Gracias por invitarme.'],
        speakers: ['ANA', null, 'BRUNO'],
    };
    const out = labios.paraPrompt(shot, AJUSTES, { reparto: REPARTO, segundos: 10, proveedor: 'gemini' });
    comprobar('dialogo -> nombra a los dos', out.includes('Ana') && out.includes('Bruno'), out);
    comprobar('dialogo -> el narrador intercalado calla las bocas', /off-camera narration: all mouths closed/i.test(out), out);
    comprobar('dialogo -> pide que el que escucha no mueva la boca', /listens with their mouth closed/i.test(out), out);
    comprobar('dialogo -> NO atribuye la narracion a un personaje',
        out.indexOf('Los dos se conocieron') === -1, out);
}

/* 4. Modo "nunca": no toca nada. ------------------------------------------- */
{
    const shot = { narration: ['Hola.'], speakers: ['ANA'] };
    const out = labios.paraPrompt(shot, { style: { lipSync: 'nunca' }, languages: { audio: 'es' } }, { reparto: REPARTO, segundos: 6, proveedor: 'gemini' });
    comprobar('modo nunca -> devuelve vacio', out === '', JSON.stringify(out));
}

/* 5. Paisaje sin caras y sin hablantes: no gasta prompt. ------------------- */
{
    const shot = { videoPrompt: 'Wide shot of the mediterranean sea at dawn, empty', narration: ['Amanecia.'], speakers: [null] };
    const out = labios.paraPrompt(shot, AJUSTES, { reparto: REPARTO, segundos: 6, proveedor: 'gemini' });
    comprobar('paisaje sin gente -> devuelve vacio', out === '', JSON.stringify(out));
}

/* 6. Modo "siempre": blinda tambien el paisaje. ---------------------------- */
{
    const shot = { videoPrompt: 'Wide shot of the sea at dawn', narration: ['Amanecia.'], speakers: [null] };
    const out = labios.paraPrompt(shot, { style: { lipSync: 'siempre' }, languages: { audio: 'es' } }, { reparto: REPARTO, segundos: 6, proveedor: 'gemini' });
    comprobar('modo siempre -> si habla aunque no haya caras', out.length > 0 && /mouth/i.test(out), out);
}

/* 7. speakers mas corto que narration: no revienta. ------------------------ */
{
    const shot = { videoPrompt: 'A man', narration: ['Uno.', 'Dos.', 'Tres.'], speakers: ['BRUNO'] };
    const out = labios.paraPrompt(shot, AJUSTES, { reparto: REPARTO, segundos: 6, proveedor: 'gemini' });
    comprobar('speakers incompleto -> no revienta y trata el resto como narrador',
        out.includes('Uno.') && /off-camera narration/i.test(out), out);
}

/* 8. Texto larguisimo: se recorta y avisa. --------------------------------- */
{
    const largo = 'Frase de relleno que ocupa sitio. '.repeat(80);
    const shot = { videoPrompt: 'A man', narration: [largo], speakers: ['BRUNO'] };
    const out = labios.paraPrompt(shot, AJUSTES, { reparto: REPARTO, segundos: 6, proveedor: 'gemini' });
    comprobar('texto larguisimo -> el bloque no se dispara (<1800 car.)', out.length < 1800, 'longitud ' + out.length);
    comprobar('texto larguisimo -> lo marca como recortado', out.includes('...'), out);
}

/* 9. Marcadores y markdown fuera del texto hablado. ------------------------ */
{
    const shot = { videoPrompt: 'A man', narration: ['[ROTULO] **Hola** _mundo_'], speakers: ['BRUNO'] };
    const out = labios.paraPrompt(shot, AJUSTES, { reparto: REPARTO, segundos: 6, proveedor: 'gemini' });
    comprobar('limpia marcadores y markdown', out.includes('"Hola mundo"'), out);
}

/* 10. Plano sin narracion: nada que decir. --------------------------------- */
{
    comprobar('plano sin narracion -> vacio', labios.paraPrompt({ videoPrompt: 'A man' }, AJUSTES, { reparto: REPARTO, segundos: 6, proveedor: 'gemini' }) === '');
}

console.log('\n=== PERFIL POR PROVEEDOR: llega a todas las IAs de video ===\n');

const HABLA = {
    videoPrompt: 'Close up of a man at a table',
    narration: ['Yo llegue a la fabrica en el cuarenta y dos.'],
    speakers: ['BRUNO'],
};
const OFF = {
    videoPrompt: 'A roman scholar walking through a sunlit library',
    narration: ['El imperio se desmoronaba mientras nadie miraba.'],
    speakers: [null],
    personajesEnPlano: ['BRUNO'],
};
const opc = (prov) => ({ reparto: REPARTO, segundos: 8, proveedor: prov });

/* 14. Los CINCO proveedores de video reciben bloque: ninguno se queda fuera. */
{
    for (const prov of ['gemini', 'grok', 'fal', 'replicate', 'freepik']) {
        const hablando = labios.paraPrompt(HABLA, AJUSTES, opc(prov));
        const enOff = labios.paraPrompt(OFF, AJUSTES, opc(prov));
        comprobar(`${prov}: recibe bloque cuando alguien habla`, hablando.length > 40, hablando);
        comprobar(`${prov}: recibe bloque en voz en off`, /mouth.{0,25}closed/i.test(enOff), enOff);
    }
}

/* 15. Los que pronuncian reciben el texto literal. ------------------------- */
{
    for (const prov of ['gemini', 'grok']) {
        const out = labios.paraPrompt(HABLA, AJUSTES, opc(prov));
        comprobar(`${prov}: recibe el dialogo literal (pronuncia de verdad)`,
            out.includes('Yo llegue a la fabrica en el cuarenta y dos.'), out);
    }
}

/* 16. Los mudos NO reciben el texto: no pueden cuadrarlo. ------------------ */
{
    for (const prov of ['fal', 'replicate', 'freepik']) {
        const out = labios.paraPrompt(HABLA, AJUSTES, opc(prov));
        comprobar(`${prov}: NO recibe el dialogo literal (es mudo)`,
            !out.includes('Yo llegue a la fabrica'), out);
        comprobar(`${prov}: si recibe "esta hablando"`, /is talking|take turns talking/i.test(out), out);
        comprobar(`${prov}: bloque corto (<400 car., su prompt trunca)`, out.length < 400, 'longitud ' + out.length);
    }
}

/* 17. Un proveedor desconocido no se queda sin nada. ----------------------- */
{
    const out = labios.paraPrompt(HABLA, AJUSTES, opc('proveedor-que-no-existe-todavia'));
    comprobar('proveedor nuevo/desconocido -> cae al bloque completo', out.includes('Yo llegue a la fabrica'), out);
    comprobar('sin proveedor -> tampoco se queda vacio',
        labios.paraPrompt(HABLA, AJUSTES, { reparto: REPARTO, segundos: 8 }).length > 40);
}

/* 18. Dos hablantes en un mudo: los nombra y calla al que escucha. --------- */
{
    const dos = {
        videoPrompt: 'Two people talking in a studio',
        narration: ['Buenas tardes, Bruno.', 'Gracias por invitarme.'],
        speakers: ['ANA', 'BRUNO'],
    };
    const out = labios.paraPrompt(dos, AJUSTES, opc('fal'));
    comprobar('mudo con dos hablantes -> los nombra a los dos', out.includes('Ana') && out.includes('Bruno'), out);
    comprobar('mudo con dos hablantes -> el que escucha calla', /not talking listens/i.test(out), out);
}

/* 19. El perfil se resuelve como toca. ------------------------------------- */
{
    comprobar('perfilDe(gemini) = dialogo', labios.perfilDe('gemini') === labios.PERFILES.dialogo);
    comprobar('perfilDe(grok) = dialogo', labios.perfilDe('grok') === labios.PERFILES.dialogo);
    comprobar('perfilDe(fal) = mudo', labios.perfilDe('fal') === labios.PERFILES.mudo);
    comprobar('perfilDe(REPLICATE) = mudo (no distingue mayusculas)', labios.perfilDe('REPLICATE') === labios.PERFILES.mudo);
    comprobar('perfilDe(desconocido) = dialogo', labios.perfilDe('zzz') === labios.PERFILES.dialogo);
}

/* 20. En el prompt montado, la sincronia va ANTES del sufijo de estilo.
       Es lo que garantiza que, si el proveedor trunca por detras, lo que se
       pierda sea el estilo y no la sincronia. */
{
    const studio = require('./server/studio');
    const ajustes = {
        style: { lipSync: 'auto', videoSuffix: 'MARCA_DE_ESTILO_AL_FINAL' },
        languages: { audio: 'es' },
        providers: { video: 'gemini' },
    };
    const prompt = studio.composeVideoPrompt(HABLA, ajustes, 8, 'gemini');
    const posLabios = prompt.indexOf('SPEECH & LIP SYNC');
    const posEstilo = prompt.indexOf('MARCA_DE_ESTILO_AL_FINAL');
    comprobar('el prompt lleva la sincronia', posLabios !== -1, prompt.slice(0, 200));
    comprobar('el prompt lleva el estilo', posEstilo !== -1, prompt.slice(0, 200));
    comprobar('la sincronia va ANTES del estilo (si truncan, cae el estilo)',
        posLabios !== -1 && posEstilo !== -1 && posLabios < posEstilo,
        `labios en ${posLabios}, estilo en ${posEstilo}`);

    /* Y con un proveedor mudo el prompt sale mas corto, como debe. */
    const cortoMudo = studio.composeVideoPrompt(HABLA, ajustes, 8, 'fal');
    comprobar('con proveedor mudo el prompt es mas corto', cortoMudo.length < prompt.length,
        `mudo ${cortoMudo.length} vs dialogo ${prompt.length}`);
}

console.log('\n=== PROVEEDOR GROK: proporciones y errores tolerados ===\n');

/* 11. Proporcion exacta se respeta. ---------------------------------------- */
{
    const dentro = grok.ASPECTOS_VIDEO.includes('9:16');
    comprobar('9:16 esta entre las de video', dentro);
    comprobar('16:9 esta entre las de imagen', grok.ASPECTOS_IMAGEN.includes('16:9'));
}

/* 12. Los modelos por defecto son los que documenta xAI. ------------------- */
{
    comprobar('modelo de imagen por defecto', grok.MODELO_IMAGEN === 'grok-imagine-image-2.0', grok.MODELO_IMAGEN);
    comprobar('modelo de video por defecto', grok.MODELO_VIDEO === 'grok-imagine-video-1.5', grok.MODELO_VIDEO);
    comprobar('capacidades declaradas', JSON.stringify(grok.caps) === '["image","video"]', JSON.stringify(grok.caps));
}

/* 13. Esta dado de alta en el registro y con clave de xAI. ----------------- */
{
    const registro = require('./server/providers');
    comprobar('grok esta en el registro', Boolean(registro.REGISTRY.grok));
    comprobar('grok aparece entre los de imagen', registro.byCapability('image').some((p) => p.id === 'grok'));
    comprobar('grok aparece entre los de video', registro.byCapability('video').some((p) => p.id === 'grok'));
    const { keyStatus } = require('./server/config');
    comprobar('grok usa XAI_API_KEY', keyStatus().grok && keyStatus().grok.env === 'XAI_API_KEY',
        JSON.stringify(keyStatus().grok));
}

console.log('\n-----------------------------------------');
console.log(`  ${pasan} bien, ${fallan} mal`);
console.log('-----------------------------------------\n');
process.exit(fallan ? 1 : 0);
