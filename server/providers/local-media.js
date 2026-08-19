/**
 * local-media.js — imagenes y voz generadas EN TU ORDENADOR, sin pagar nada.
 *
 *   automatic1111  Stable Diffusion WebUI (AUTOMATIC1111 / Forge) — imagenes
 *   comfyui        ComfyUI — imagenes, ejecutando un flujo tuyo
 *   piper          Piper — voz, muy rapido y ligero
 *
 * Todo esto sustituye a los proveedores de pago cuando no hay presupuesto o no
 * hay internet. La calidad es menor, pero para maquetar un episodio y ver como
 * queda el ritmo sobra, y no cuesta un euro.
 *
 * @author    Ecom Experts <ecomyseo@gmail.com>
 * @copyright 2026 Ecom Experts
 * @license   AFL-3.0
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const { postJson, getJson } = require('./http');
const { getSettings } = require('../config');

/* --------------------------------------------------------------- ajustes -- */

const POR_DEFECTO = {
    a1111Url: 'http://127.0.0.1:7860',
    a1111Steps: 28,
    a1111Sampler: 'DPM++ 2M Karras',
    a1111Cfg: 6,
    a1111Negative: 'text, watermark, logo, deformed, blurry, extra limbs, lowres',
    comfyUrl: 'http://127.0.0.1:8188',
    comfyWorkflow: '',
    piperExe: '',
    piperVoice: '',
};

function cfg() {
    const s = getSettings();
    return Object.assign({}, POR_DEFECTO, s.localMedia || {});
}

function medidas(aspect) {
    // Medidas que SDXL maneja bien (multiplos de 64 y ~1 megapixel).
    if (aspect === '9:16') { return { width: 768, height: 1344 }; }
    if (aspect === '1:1') { return { width: 1024, height: 1024 }; }
    return { width: 1344, height: 768 };
}

function noArranca(nombre, url, comoArrancar) {
    return new Error(`No hay nadie escuchando en ${url}.\n\n`
        + `Comprueba que ${nombre} esta ARRANCADO en tu ordenador.\n\n${comoArrancar}`);
}

/* ------------------------------------ AUTOMATIC1111 / Forge — imagenes -- */

const A1111_ALTA = 'Descarga Stable Diffusion WebUI (AUTOMATIC1111 o Forge) y arrancalo CON LA API ACTIVADA:\n'
    + '  webui-user.bat  ->  set COMMANDLINE_ARGS=--api\n'
    + 'Despues abre http://127.0.0.1:7860 y comprueba que carga.';

async function a1111GenerateImage({ prompt, negative, aspect = '16:9', count = 1 }) {
    const c = cfg();
    const url = String(c.a1111Url).replace(/\/+$/, '');
    const { width, height } = medidas(aspect);

    try {
        const res = await postJson('automatic1111', `${url}/sdapi/v1/txt2img`, {
            body: {
                prompt,
                negative_prompt: negative || c.a1111Negative,
                width,
                height,
                steps: Number(c.a1111Steps) || 28,
                cfg_scale: Number(c.a1111Cfg) || 6,
                sampler_name: c.a1111Sampler || 'DPM++ 2M Karras',
                batch_size: Math.min(4, Math.max(1, count)),
                send_images: true,
                save_images: false,
            },
            // Generar en local puede tardar minutos y NO cuesta dinero, pero
            // reintentar solo duplicaria la espera.
            timeoutMs: 1800000,
            retries: 0,
        });
        const imagenes = res.images || [];
        if (!imagenes.length) {
            throw new Error('Stable Diffusion no ha devuelto ninguna imagen.');
        }
        return imagenes.slice(0, count).map((b64) => ({
            buffer: Buffer.from(String(b64).replace(/^data:[^,]+,/, ''), 'base64'),
            ext: 'png',
            model: 'stable-diffusion (local)',
            provider: 'automatic1111',
        }));
    } catch (err) {
        if (/ECONNREFUSED|fetch failed|ENOTFOUND/i.test(String(err.message))) {
            throw noArranca('Stable Diffusion WebUI', url, A1111_ALTA);
        }
        if (/404/.test(String(err.message))) {
            throw new Error('Stable Diffusion responde, pero SIN la API activada.\n\n' + A1111_ALTA);
        }
        throw err;
    }
}

async function a1111Probe() {
    const c = cfg();
    const url = String(c.a1111Url).replace(/\/+$/, '');
    try {
        const res = await getJson('automatic1111', `${url}/sdapi/v1/sd-models`, { timeoutMs: 15000 });
        return {
            id: 'automatic1111', ok: true, baseUrl: url,
            modelos: (res || []).map((m) => m.model_name || m.title).filter(Boolean).slice(0, 40),
        };
    } catch (err) {
        return { id: 'automatic1111', ok: false, baseUrl: url, motivo: String(err.message).split('\n')[0] };
    }
}

/* ------------------------------------------------- ComfyUI — imagenes -- */

const COMFY_ALTA = 'Instala ComfyUI (https://github.com/comfyanonymous/ComfyUI) y arrancalo.\n'
    + 'Despues monta tu flujo, exportalo con "Save (API Format)" y pega el JSON en Ajustes.\n'
    + 'En el flujo, el texto del prompt debe aparecer literalmente como %PROMPT%.';

async function comfyGenerateImage({ prompt, aspect = '16:9', count = 1, onProgress }) {
    const c = cfg();
    const url = String(c.comfyUrl).replace(/\/+$/, '');
    if (!c.comfyWorkflow || !c.comfyWorkflow.trim()) {
        throw new Error('Falta el flujo de ComfyUI.\n\n' + COMFY_ALTA);
    }

    let flujo;
    try {
        flujo = JSON.parse(
            c.comfyWorkflow
                .split('%PROMPT%').join(JSON.stringify(prompt).slice(1, -1))
                .split('%WIDTH%').join(String(medidas(aspect).width))
                .split('%HEIGHT%').join(String(medidas(aspect).height))
        );
    } catch (err) {
        throw new Error('El flujo de ComfyUI no es un JSON valido. Exportalo con "Save (API Format)".');
    }

    try {
        const encolado = await postJson('comfyui', `${url}/prompt`, {
            body: { prompt: flujo },
            timeoutMs: 120000,
            retries: 0,
        });
        const id = encolado.prompt_id;
        if (!id) {
            throw new Error('ComfyUI no ha devuelto identificador: ' + JSON.stringify(encolado).slice(0, 200));
        }

        // ComfyUI trabaja por cola: se sondea el historial hasta que aparece.
        for (let i = 0; i < 600; i++) {
            await new Promise((r) => setTimeout(r, 2000));
            const hist = await getJson('comfyui', `${url}/history/${id}`, { timeoutMs: 20000 });
            const entrada = hist && hist[id];
            if (onProgress && i % 5 === 0) {
                onProgress(`ComfyUI generando... ${Math.round(i * 2 / 60 * 10) / 10} min`);
            }
            if (!entrada) {
                continue;
            }
            const salidas = entrada.outputs || {};
            const ficheros = [];
            for (const nodo of Object.values(salidas)) {
                for (const img of (nodo.images || [])) {
                    ficheros.push(img);
                }
            }
            if (!ficheros.length) {
                throw new Error('ComfyUI ha terminado pero el flujo no guarda ninguna imagen. Anade un nodo SaveImage.');
            }
            const out = [];
            for (const f of ficheros.slice(0, count)) {
                const q = new URLSearchParams({ filename: f.filename, subfolder: f.subfolder || '', type: f.type || 'output' });
                const res = await fetch(`${url}/view?${q}`);
                out.push({
                    buffer: Buffer.from(await res.arrayBuffer()),
                    ext: 'png',
                    model: 'comfyui (local)',
                    provider: 'comfyui',
                });
            }
            return out;
        }
        throw new Error('ComfyUI ha tardado mas de 20 minutos.');
    } catch (err) {
        if (/ECONNREFUSED|fetch failed|ENOTFOUND/i.test(String(err.message))) {
            throw noArranca('ComfyUI', url, COMFY_ALTA);
        }
        throw err;
    }
}

async function comfyProbe() {
    const c = cfg();
    const url = String(c.comfyUrl).replace(/\/+$/, '');
    try {
        await getJson('comfyui', `${url}/system_stats`, { timeoutMs: 15000 });
        return { id: 'comfyui', ok: true, baseUrl: url, modelos: [] };
    } catch (err) {
        return { id: 'comfyui', ok: false, baseUrl: url, motivo: String(err.message).split('\n')[0] };
    }
}

/* --------------------------------------------------------- Piper — voz -- */

const PIPER_ALTA = 'Descarga Piper de https://github.com/rhasspy/piper/releases (piper_windows_amd64.zip),\n'
    + 'descomprimelo, y bajate una voz en espanol (.onnx + .onnx.json) de\n'
    + 'https://huggingface.co/rhasspy/piper-voices/tree/main/es\n'
    + 'Despues indica aqui la ruta de piper.exe y la del fichero .onnx de la voz.';

function ejecutar(bin, args, entrada) {
    return new Promise((resolve, reject) => {
        const hijo = spawn(bin, args, { windowsHide: true });
        let err = '';
        hijo.stderr.on('data', (d) => { err += d.toString().slice(0, 2000); });
        hijo.on('error', reject);
        hijo.on('close', (code) => (code === 0 ? resolve() : reject(new Error('Piper ha fallado: ' + err.slice(-500)))));
        hijo.stdin.write(entrada);
        hijo.stdin.end();
    });
}

async function piperTts({ text }) {
    const c = cfg();
    if (!c.piperExe || !fs.existsSync(c.piperExe)) {
        throw new Error('Falta la ruta de piper.exe.\n\n' + PIPER_ALTA);
    }
    if (!c.piperVoice || !fs.existsSync(c.piperVoice)) {
        throw new Error('Falta el fichero de voz (.onnx) de Piper.\n\n' + PIPER_ALTA);
    }
    const salida = path.join(os.tmpdir(), 'piper_' + Date.now() + '.wav');
    try {
        await ejecutar(c.piperExe, ['--model', c.piperVoice, '--output_file', salida], text);
        const buffer = fs.readFileSync(salida);
        return { buffer, ext: 'wav', model: path.basename(c.piperVoice), provider: 'piper' };
    } finally {
        try { fs.unlinkSync(salida); } catch (e) { /* ya no esta */ }
    }
}

async function piperProbe() {
    const c = cfg();
    const ok = Boolean(c.piperExe && fs.existsSync(c.piperExe) && c.piperVoice && fs.existsSync(c.piperVoice));
    return {
        id: 'piper',
        ok,
        baseUrl: c.piperExe || '(sin configurar)',
        motivo: ok ? '' : 'falta piper.exe o el fichero de voz .onnx',
        modelos: ok ? [path.basename(c.piperVoice)] : [],
    };
}

/* ------------------------------------------------------------ exportado -- */

const automatic1111 = {
    id: 'automatic1111',
    name: 'Stable Diffusion WebUI (local)',
    caps: ['image'],
    local: true,
    alta: A1111_ALTA,
    generateImage: a1111GenerateImage,
    probe: a1111Probe,
};

const comfyui = {
    id: 'comfyui',
    name: 'ComfyUI (local)',
    caps: ['image'],
    local: true,
    alta: COMFY_ALTA,
    generateImage: comfyGenerateImage,
    probe: comfyProbe,
};

const piper = {
    id: 'piper',
    name: 'Piper (voz local)',
    caps: ['voice'],
    local: true,
    alta: PIPER_ALTA,
    tts: piperTts,
    probe: piperProbe,
};

module.exports = { automatic1111, comfyui, piper, POR_DEFECTO };
