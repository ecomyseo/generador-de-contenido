# GENERADOR DE CONTENIDO — Documentación técnica

**Versión:** 1.0.0 · **Autor:** Ecom Experts · **Licencia:** AFL-3.0
**Stack:** Node.js ≥18.17 · Express 4 · ffmpeg-static · front vanilla (sin framework, sin build)

---

## 1. Arquitectura

Aplicación local cliente-servidor. El servidor Node hace de orquestador entre las APIs de IA y `ffmpeg`; el navegador es solo la interfaz. No hay base de datos: **el estado vive en un único JSON** y los binarios en disco.

```
generador-de-contenido/
├── ARRANCAR.bat            Lanzador Windows (instala deps la primera vez)
├── package.json
├── .env                    Claves de API (creado desde .env.example, NO se comparte)
├── test-render.js          Prueba del motor de montaje sin gastar API
│
├── server/
│   ├── index.js            Arranque Express, estáticos, apertura del navegador
│   ├── config.js           Parser .env propio + ajustes persistentes + claves
│   ├── generator.js        Fuente -> escaleta -> guiones (escribe el kit .md)
│   ├── extract.js          PDF/DOCX/EPUB/TXT -> texto (lector ZIP propio)
│   ├── voices.js           Grabación, limpieza de audio y clonado de voz
│   ├── parser.js           Markdown del guion  ->  episodios / planos
│   ├── project.js          Estado en data/project.json + gestión de assets
│   ├── studio.js           Operaciones de producción y orquestación del render
│   ├── ffmpeg.js           Motor de montaje (Ken Burns, concat, mezcla, ASS/SRT)
│   ├── jobs.js             Cola en memoria con progreso por SSE
│   ├── routes.js           API HTTP
│   ├── doctor.js           Diagnóstico del entorno (npm run doctor)
│   └── providers/
│       ├── index.js        Registro y enrutado capacidad -> proveedor
│       ├── http.js         fetch con reintentos, backoff y timeouts
│       ├── gemini.js       Imagen · Veo 3.1 · Gemini texto · Gemini TTS
│       ├── openai.js       gpt-image-1 · TTS · GPT
│       ├── elevenlabs.js   Voz · Music · Sound effects
│       ├── claude.js       Messages API (texto)
│       ├── replicate.js    Flux · Kling · MusicGen (predicciones con sondeo)
│       ├── fal.js          Flux (síncrono) · MiniMax H3 · LTX · Kling · Veo (por cola)
│       ├── freepik.js      MAGNIFIC: upscale, relight, style · Mystic · Kling
│       └── grok.js         Grok Imagine de xAI: imagen y vídeo (vídeo asíncrono)
│
├── public/                 index.html · app.js · styles.css
├── docs/                   Esta documentación
├── data/                   [generado] project.json, settings.json, assets/
└── output/                 [generado] MP4, MP3, SRT, capítulos
```

---

## 2. El parser (`parser.js`)

### 2.1 Gramática reconocida

```
# EPISODIO <n> — <TÍTULO>
**~15 min · Libro I · <subtítulo>**
### <Sección> — <timecode>
[IMAGEN IA] <prompt en inglés>
[VOZ] <narración>
[RÓTULO] <texto en pantalla>
[MÚSICA] <indicación>
[ESCENA] <dramatización>
```

También reconoce las variantes del guion de podcast: `[SONIDO]`, `[ESCENA SONORA]`, `[DECIR FECHA]`, y las etiquetas sin tilde (`[ROTULO]`, `[MUSICA]`).

Un beat puede ocupar varias líneas: las continuaciones se concatenan hasta una línea en blanco o un nuevo marcador.

Hay dos marcadores más que **también abren plano**, y que producen planos que no se generan con IA:

| Marcador | `shot.kind` | Origen de la imagen |
|---|---|---|
| `[IMAGEN IA] <prompt>` | `ai-image` | La genera el proveedor de imagen |
| `[CAPTURA] Pantalla: … \| Se debe ver: … \| Cómo llegar: …` | `screenshot` | La hace el usuario; se valida por visión |
| `[IMAGEN WEB] <n> — <por qué>` | `web-image` | Foto real descargada de la página de origen |

> **El número va FUERA del corchete.** `TAG_RE` es `/^\[([A-ZÁÉÍÓÚÑ ]+)\]\s*(.*)$/`: dentro de los corchetes solo caben letras y espacios, así que `[IMAGEN WEB 3]` **no casaría**. Como el modelo lo escribe así la mitad de las veces, `normalizeScript()` lo reescribe a `[IMAGEN WEB] 3 …` antes de parsear (también acepta `[FOTO WEB n]` y `[WEB n]`). El número acaba en `shot.webImageIndex`.

### 2.2 Construcción de planos

**Regla:** cada marcador de imagen abre un plano. Todo lo que sigue —voz, rótulos, escena, música— pertenece a ese plano hasta el siguiente.

Los beats que aparecen **antes** del primer `[IMAGEN IA]` del episodio (típicamente un `[MÚSICA]` de arranque) se acumulan en un buffer y se vuelcan en el primer plano real. Sin esto se creaban planos fantasma sin imagen y toda la numeración se desplazaba.

Cada plano recibe una clave `<episodio>.<ordinal>` — `1.1`, `1.2`… — que es exactamente la nomenclatura de los documentos `03_PROMPTS_IMAGENES.md` (`**1.3**`) y `04_PROMPTS_VIDEOS.md` (`**Plano 1.3**`). Así se enriquece cada plano con:

- el prompt canónico de imagen (doc 03),
- el prompt de vídeo, la indicación de cámara y la duración sugerida (doc 04),
- y los títulos SEO de la biblia (doc 05 §8).

Del kit actual salen **10 episodios, 72 planos, 125 bloques de voz y 49 rótulos**, cifras que coinciden con el recuento directo de marcadores en los `.md`.

---

## 3. Modelo de datos (`data/project.json`)

```jsonc
{
  "name": "Mi serie — Serie documental",
  "sourceDir": "...",
  "episodes": [{
    "n": 1, "title": "...", "subtitle": "...", "seoTitle": "...",
    "wordCount": 1013,
    "music":   { "prompt": "...", "file": "assets/ep01/music/....mp3" },
    "youtube": { "title": "...", "description": "...", "tags": [] },
    "podcast": { "narration": ["..."], "outputFile": null },
    "outputFile": null,
    "shots": [{
      "id": "ep01_s01", "n": 1, "key": "1.1",
      "section": "Gancho — 0:00",
      "imagePrompt": "...", "videoPrompt": "...",
      "camera": "dolly-in muy lento (push-in), 6 s",
      "suggestedDuration": 6,
      "narration": ["...", "..."],   // líneas [VOZ]
      "titles":    ["..."],          // líneas [RÓTULO]
      "scene": "...",                // [ESCENA]
      "music": "...",                // [MÚSICA]

      "images":  [{ "file": "assets/ep01/images/...png", "provider": "gemini", "model": "imagen-4.0-generate-001", "prompt": "...", "createdAt": "..." }],
      "selectedImage": "assets/ep01/images/...png",
      "videos":  [{ "file": "...", "duration": 6.0, ... }],
      "selectedVideo": null,
      "voiceFile": "assets/ep01/voice/...mp3",
      "voiceDuration": 43.7,
      "locked": false
    }]
  }]
}
```

**Rutas:** en el JSON siempre son relativas a `data/`, con `/` como separador. `project.abs()` y `project.rel()` hacen la conversión. Eso permite servirlas tal cual desde `/assets/<ruta>` y mover la carpeta del proyecto sin romper nada.

**Reimportación no destructiva.** `importFromSource()` reparsea el markdown y reinyecta los assets del proyecto anterior emparejando por `shot.id`. Si un plano está `locked`, además conserva sus prompts editados a mano.

---

## 4. Capa de proveedores

### 4.1 Contrato

Cada proveedor exporta `{ id, name, caps, ...métodos }`. El registro enruta capacidad → método:

| Capacidad | Método | Firma de entrada | Devuelve |
|---|---|---|---|
| `image` | `generateImage` | `{prompt, negative, aspect, count}` | `[{buffer, ext, model, provider}]` |
| `video` | `generateVideo` | `{prompt, imageBuffer\|imageDataUri, durationSec, aspect, onProgress}` | `{buffer, ext, ...}` |
| `voice` | `tts` | `{text, voice, model}` | `{buffer, ext, ...}` |
| `music` | `music` | `{prompt, durationSec}` | `{buffer, ext, ...}` |
| `text` | `text` | `{system, prompt, maxTokens}` | `string` |

`providers.call(cap, args, forzado?)` resuelve el proveedor desde `settings.providers[cap]`, comprueba que hay clave y lanza un error legible si no. Añadir un proveedor nuevo = un fichero en `providers/` + una línea en el registro.

### `xai` y `grok`: dos identificadores, un solo servicio

Son la misma empresa y la **misma clave** (`XAI_API_KEY`), pero endpoints que no se parecen en nada:

| id | Endpoint | Fichero | Capacidades |
|---|---|---|---|
| `xai` | `/v1/chat/completions` | `providers/openai-compat.js` | texto, visión |
| `grok` | `/v1/images/generations` y `/v1/videos/generations` | `providers/grok.js` | imagen, vídeo |

La parte visual **no habla el dialecto de `/chat/completions`**, así que no cabía en el motor compatible. El vídeo además es **asíncrono**: la petición devuelve un `request_id` y hay que sondear `GET /v1/videos/{id}` hasta que `status` pasa a `done`.

`grok.js` copia de `gemini.js` el patrón de **reintento tolerante**: xAI retoca los parámetros de Imagine cada pocas semanas y responde 400 nombrando el que ya no vale; en vez de dejar el lote muerto se quita ese campo opcional y se repite. `model` y `prompt` no se tocan nunca.

**Su vídeo trae audio propio** (diálogo, ambiente y música) y el montaje lo **descarta a propósito**: la duración del plano la fija la locución y el clip se estira con `-stream_loop`, así que su audio sonaría entrecortado. El clip suelto de `data/` sí lo conserva. Se anota en `entry.tieneAudio` y se avisa por pantalla.

### `labios.js` — sincronía labial en los prompts de vídeo

Los modelos de vídeo, cuando ven una cara, la hacen hablar. Siempre. En un documental la voz es de un narrador que **no está en pantalla**, así que lo que salía era un personaje moviendo la boca sin decir nada y desincronizado con una voz que no es suya.

Cada plano ya sabe quién habla en cada bloque (`shot.speakers` va en paralelo a `shot.narration`), así que se puede distinguir el caso y decírselo al modelo:

| `speakers[i]` | Qué se le pide al modelo |
|---|---|
| `null` o `NARRADOR` | Voz en off: **todas las bocas cerradas y quietas.** La cara vive por los ojos, el parpadeo y la respiración |
| un personaje | Labios, mandíbula y lengua **sincronizados con su frase literal**, en el idioma del audio |

El bloque va **al final del prompt**, detrás del estilo: es la instrucción que más se incumple y lo último que se lee pesa más. El texto hablado va literal y en su idioma, que es justo lo que determina la forma de la boca; las instrucciones van en inglés, que es lo que entienden los modelos.

Se controla en **Ajustes → Estilo → Movimiento de labios** (`style.lipSync`): `auto` (solo si hay caras), `siempre` o `nunca`. Si algo falla al componerlo, se anima **sin** la nota en vez de tumbar la generación del clip.

El bloque **depende del modelo**, porque no todos entienden lo mismo:

| Perfil | Proveedores | Qué recibe | Por qué |
|---|---|---|---|
| `dialogo` | `gemini` (Veo), `grok` | La frase **literal entrecomillada**, el idioma, y la petición de sincronía fonema a fonema | Generan audio: pronuncian de verdad, así que pueden cuadrar los labios con ese texto |
| `mudo` | `fal`, `replicate`, `freepik` (familia Kling) | Solo **quién habla y quién calla**, en 300 caracteres | No pronuncian nada: pedirles precisión de fonemas es gastar un prompt que además truncan |

Un proveedor que no esté en la tabla cae en `dialogo`, que es el bloque completo: con uno nuevo, más vale pasarse que quedarse corto.

**El bloque va ANTES del sufijo de estilo.** El primer intento lo ponía al final, razonando que lo último que se lee pesa más; el problema es que los Kling **truncan el prompt por detrás**, así que lo primero que se perdía era justo la sincronía. El estilo es decorativo y la sincronía no: si algo se ha de caer, que se caiga el estilo.

Pruebas: `node test-labios.js` (62 comprobaciones, sin gastar API).

### 4.2 Detalles por proveedor

**Gemini** (`https://generativelanguage.googleapis.com/v1beta/models`, cabecera `x-goog-api-key`)
- Imagen: `POST /{modelo}:predict` con `{instances:[{prompt}], parameters:{sampleCount, aspectRatio}}`. Devuelve `predictions[].bytesBase64Encoded`.
- **Imagen 4 ya no acepta `negativePrompt`** (responde `400 Setting negativePrompt is no longer supported`). El prompt negativo de Ajustes solo se envía a los proveedores que lo soportan (Flux vía fal/Replicate).
- `callPredictTolerant()` absorbe este tipo de cambios: ante un 400 que diga *no longer supported* / *Unknown name*, identifica el parámetro citado, lo elimina y reintenta. Si Google retira otro parámetro opcional mañana, el lote no se muere.
- Si el modelo configurado empieza por `gemini-`, se usa la vía multimodal `:generateContent` con `responseModalities:['IMAGE']`.
- Vídeo (Veo): `POST /{modelo}:predictLongRunning` → operación de larga duración. Se sondea `GET /v1beta/{op.name}` cada 5 s hasta 15 minutos. La URI del vídeo se descarga añadiendo `?key=`.
- TTS: `:generateContent` con `responseModalities:['AUDIO']`. Devuelve **PCM crudo**; `pcmToWav()` le pone la cabecera RIFF con el sample rate que anuncia el `mimeType`.

**Modelos permitidos** (normativa del proyecto, validados en `pick()`): `gemini-3-flash-preview`, `gemini-3-pro-preview`, `gemini-flash-latest` *(por defecto)*, `gemini-flash-lite-latest`, `imagen-4.0-generate-001`, `imagen-4.0-ultra-generate-001`. Si se configura otro, se avisa por consola y se cae al de fábrica.
Veo y Gemini TTS quedan fuera de esa lista: son **campo libre** en Ajustes porque su nomenclatura cambia con frecuencia. Si Google renombra el modelo, se corrige ahí sin tocar código.

**ElevenLabs** — `POST /v1/text-to-speech/{voiceId}?output_format=mp3_44100_128`, cabecera `xi-api-key`, cuerpo `{text, model_id, voice_settings}`. `GET /v1/voices` puebla el desplegable. `POST /v1/music` y `POST /v1/sound-generation` para música y efectos.

**OpenAI** — `POST /v1/images/generations` (`gpt-image-1`, devuelve `b64_json`), `POST /v1/audio/speech`, `POST /v1/chat/completions`.

**Claude** — `POST /v1/messages` con `x-api-key` y `anthropic-version: 2023-06-01`.

**Replicate** — `POST /v1/models/{owner}/{name}/predictions` (o `/v1/predictions` con `version` si el modelo lleva `:`), sondeo de `GET /v1/predictions/{id}`. La salida puede ser string, array u objeto: `run()` extrae la primera URL en cualquiera de los tres casos.

**fal.ai** — `POST https://fal.run/{modelId}` con `Authorization: Key <k>`, síncrono. `collectUrls()` recorre la respuesta recursivamente porque el esquema varía entre modelos.

### 4.3 Robustez de red (`http.js`)

`AbortController` con timeout por llamada (3 min texto/imagen, 10–15 min vídeo). Reintentos con backoff exponencial (2s, 4s, 8s… tope 30 s) **solo** ante `429` y `5xx`: un `400` es culpa del prompt y reintentar es tirar dinero. Los errores incluyen proveedor, código y los primeros 600 caracteres del cuerpo.

---

## 5. El motor de montaje (`ffmpeg.js`)

### 5.1 Principio de sincronía

```
duración_plano = max(minShotDuration, voiceDuration + padStart + padEnd)
```

Si el plano no tiene narración, se usa la duración sugerida por el doc 04. **Vídeo y audio se generan por separado pero con la misma duración exacta por plano**, así la concatenación no puede desincronizarse: el error acumulado medido en un episodio real de 7:29 es de **46 milisegundos**.

### 5.2 Ken Burns

Se genera con `zoompan` alimentado por `-loop 1 -framerate FPS -t D`, con `d=1` para que cada fotograma de entrada produzca uno de salida y la variable `on` avance de verdad (con `d=N` el zoom se atasca y da el típico tirón).

La imagen se preescala a `zoom × 1.12` (no al doble): es lo justo para que el recorte nunca se quede sin píxeles, y baja el coste del filtro a la mitad.

El movimiento se deduce del texto de cámara del guion:

| Guion dice | Movimiento |
|---|---|
| dolly-in / push-in / acercamiento | `zoomin` |
| pull-back / retroceso | `zoomout` |
| paneo de izquierda a derecha | `panright` |
| paneo de derecha a izquierda | `panleft` |
| tilt ascendente / hacia el cielo | `tiltup` |
| órbita / parallax / cámara fija | `zoomin` lento |
| *(sin indicación)* | alterna cíclicamente entre los seis |

Las expresiones de `zoompan` se construyen **sin comas** (`'1+0.16*on/449'` en vez de `min(zoom+0.001,1.16)`) para no tener que escapar el filtergraph. Nada de `min()`/`max()`.

### 5.3 Cadena completa

```
Por plano:
  vídeo → [clip: -stream_loop -1, scale/crop, fps]  ó  [imagen: zoompan]
        → fade in/out → yuv420p → seg_NNN.mp4        (sin audio)
  audio → [voz: adelay(padStart), apad, -t D]  ó  [anullsrc -t D]
        → aud_NNN.wav                                (48 kHz estéreo)

Concatenación:
  concat demuxer + -c copy          (vídeo: todos los segmentos son idénticos)
  concat demuxer + pcm_s16le        (audio)

Mezcla:
  [música] volume, atrim, afade in/out
  [voz]    asplit
  sidechaincompress(música ← voz)   ducking automático
  amix + alimiter

Mux final:
  con rótulos:  -vf ass=titles.ass[,subtitles=subs.srt] -c:v libx264
  sin rótulos:  -c:v copy
  audio: aac 192k · +faststart
```

**Doble codificación evitada.** Si se van a quemar rótulos, el mux recodifica todo el vídeo de todas formas; en ese caso los segmentos se generan con `-preset veryfast -crf (CRF-5)` porque son un paso intermedio. Si no se queman, el mux copia y los segmentos se generan ya con la calidad final. Esta optimización redujo el montaje de un episodio de 7:29 de **445 s a 334 s** sin tocar la calidad de salida.

**Escapado de rutas en Windows.** El filtro `ass=`/`subtitles=` es un infierno de escapado con rutas absolutas que llevan `Z:\` y espacios. Se resuelve ejecutando `ffmpeg` con `cwd` en el directorio de trabajo del episodio y pasando **solo nombres de fichero relativos**.

**Degradación controlada.** Si `libass` falla (fuente inexistente, por ejemplo), `muxFinal()` lo registra y reintenta **sin** los filtros de subtítulos en vez de perder todo el render. El `.ass` y el `.srt` se exportan siempre por separado.

### 5.4 Rótulos y subtítulos

Los rótulos se generan como **ASS** con estilo propio (serif dorada `&H005BB4D9` = RGB `D9B45B`, alineación 1 = abajo-izquierda, `\fad(400,400)`), no con `drawtext`: permite acentos, varias líneas y desvanecidos sin escapar nada.

Los subtítulos de narración se generan repartiendo la duración real del audio de cada plano entre sus frases, proporcionalmente a la longitud en caracteres, con corte por puntuación (`(?<=[.!?…:;])\s+`), máximo 84 caracteres y plegado a dos líneas equilibradas.

Los capítulos de YouTube salen de los títulos de `###` del guion, deduplicados y con el timecode real del montaje.

---

## 6. Cola de trabajos (`jobs.js`)

Cola en memoria con `MAX_PARALLEL` (2 por defecto, tope 6). Las tareas rápidas —imágenes, voz— entran con `priority: true` y adelantan a los montajes.

Cada tarea recibe un `ctx` con `log()`, `progress(0-100, msg)` e `isCancelled()`. Los cambios se publican en un `EventEmitter` que el endpoint `GET /api/events` retransmite como **SSE**; el navegador se suscribe con `EventSource` y refresca el episodio automáticamente cuando termina un trabajo suyo.

Los lotes (`/batch`) **no abortan al primer fallo**: capturan el error de cada plano, lo registran en el log del trabajo y siguen con el siguiente. Un prompt rechazado no tira por tierra los otros 7 planos.

---

## 7. API HTTP

Todas las respuestas: `{ok: true, data}` o `{ok: false, error}` con HTTP 400.

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/api/health` | Node, ffmpeg, claves presentes |
| GET·POST | `/api/settings` | Leer / guardar ajustes |
| POST | `/api/keys` | Escribir una clave en `.env` |
| POST | `/api/project/import` | Parsear el kit (no destructivo) |
| GET | `/api/project` | Resumen con progreso por episodio |
| GET | `/api/episode/:n` | Episodio completo + línea de tiempo |
| POST | `/api/episode/:n/shot/:id` | Editar prompts, selección, `locked` |
| POST | `/api/episode/:n/shot/:id/delete-asset` | Borrar una variante |
| POST | `/api/episode/:n/shot/:id/images` | → job |
| POST | `/api/episode/:n/shot/:id/video` | → job |
| POST | `/api/episode/:n/shot/:id/voice` | → job |
| POST | `/api/episode/:n/batch` | `{what:'images'\|'voice'\|'video', onlyMissing}` → job |
| POST | `/api/episode/:n/music` | → job |
| POST | `/api/episode/:n/render` | `{burnTitles, burnSubtitles}` → job |
| POST | `/api/episode/:n/podcast` | → job |
| POST | `/api/ai/improve-image-prompt` | Claude reescribe el prompt |
| POST | `/api/ai/improve-video-prompt` | Claude escribe el prompt de animación |
| POST | `/api/ai/youtube-meta` | Título, descripción y etiquetas (JSON estricto) |
| GET | `/api/voices` | Catálogo de voces de ElevenLabs |
| GET | `/api/jobs` · POST `/api/jobs/:id/cancel` | Cola |
| GET | `/api/events` | **SSE** de progreso |
| PUT | `/api/upload?ep&kind&shotId&name` | Subida de binario crudo |
| GET | `/api/output` | Listado de entregas |

**Sobre la subida:** se usa `express.raw` y el fichero va como cuerpo binario. Evita la dependencia `multer` y funciona igual desde el `<input type=file>` del navegador.

---

## 8. Seguridad y coste

- El servidor escucha en **`127.0.0.1`**: no es accesible desde la red local.
- Las claves viven en `.env`, incluido en `.gitignore` junto con `data/` y `output/`. La API nunca devuelve el valor de una clave, solo si está presente.
- **No hay ninguna acción automática recurrente.** Nada se genera sin que el usuario pulse un botón; no hay cron, ni scans, ni reprocesado de históricos. Cada llamada a una API de pago es consecuencia directa de un clic.
- Los lotes están acotados a los planos del episodio abierto (máximo 9), nunca a los 72 de la temporada.

---

## 9. Pruebas

```bash
npm run doctor      # ffmpeg, claves, parseo del guion, recuento por episodio
node test-render.js 1
```

`test-render.js` fabrica imágenes y locuciones sintéticas con `ffmpeg` (proporcionales al número real de palabras de cada plano) y monta el episodio completo **sin llamar a ninguna API de pago**. Al terminar compara la duración prevista con la real y falla si el desfase supera 0,5 s. Es la prueba de regresión del motor de montaje.

Resultado de referencia (EP01, 8 planos, 1013 palabras): 449,04 s previstos · 449,00 s reales · desfase −0,046 s.

---

## 10. Extensiones previstas

| Quiero… | Dónde tocar |
|---|---|
| Añadir un proveedor | `providers/nuevo.js` + registro en `providers/index.js` |

### El encaje "blur" y por qué el montaje iba lento

Una foto **horizontal** en un lienzo **vertical** se monta con fondo borroso (`decideFit` devuelve `blur`). La cadena original desenfocaba con `gblur=sigma=28` **a 1080x1920 y en cada fotograma**: un núcleo de 84 px de radio, 1.800 veces en un plano de 60 s... sobre una imagen fija, así que los 1.800 resultados eran idénticos.

Dos cambios, según de dónde salga el fondo:

| Fuente | Qué se hace | Por qué |
|---|---|---|
| **Imagen** | La imagen entra una **segunda vez** como entrada suelta. Se desenfoca **una sola vez** y `loop=loop=-1:size=1` reparte ese fotograma | El fondo ya no acompaña al Ken Burns, pero está borroso hasta ser una mancha: el movimiento no se ve |
| **Vídeo** | Se desenfoca por fotograma, pero **a 1/4 de lado y con sigma/4** | Ahí el fondo sí cambia. Un gaussiano cuesta ~área × sigma: 16 veces menos área |

Medido a 1080x1920 sobre 10 s de vídeo, en la misma máquina:

| | Segundos |
|---|---|
| Cadena anterior | **28,2** |
| Desenfoque una vez, tamaño completo | 18,8 |
| Sin desenfoque ninguno (referencia) | 19,5 |
| **Cadena actual** | **14,0** |

Está **por debajo de la referencia sin desenfoque**: el `gblur` ha dejado de costar.

> `loop=-1` produce un flujo **infinito**. Lo cortan el `shortest=1` del `overlay` y el `-t` de la salida. Quitar cualquiera de los dos cuelga ffmpeg para siempre; hay una prueba que lo vigila.

### La dirección de cámara se leía mal

`cameraMove` traduce la indicación del guion ("dolly-in", "paneo de izquierda a derecha") al movimiento de Ken Burns. Tenía dos fallos:

- **`dolly-out` no estaba reconocido.** `dolly-in` sí desde el principio, pero su contrario no aparecía en ninguna lista, así que caía al alternador por índice del final y salía un movimiento cualquiera.
- **El atajo `pan.*derecha` cazaba los paneos al revés.** "paneo **de derecha** a izquierda" lleva `pan` y lleva `derecha`, así que devolvía `panright`: **el plano se movía al contrario de lo que pedía el guion.**

Se arregló ordenando las comprobaciones —las frases que dicen las dos direcciones van antes que los atajos— y hay 20 formas de escribirlo cubiertas en `test-montaje.js`.

### Capturas de la interfaz

`scripts/capturar.js` las hace con el **propio Electron**. Los navegadores en modo headless no valen: la interfaz mantiene abierta una conexión SSE para el progreso de los trabajos, así que nunca hay «red inactiva» y tanto Chrome como Edge se quedan esperando indefinidamente. `webContents.capturePage()` no depende de eso.

```bash
# consola 1
PORT=4399 NO_OPEN=1 node server/index.js
# consola 2
env -u ELECTRON_RUN_AS_NODE npx electron scripts/capturar.js docs/img/ui
```

> Si lo lanzas desde una terminal de VS Code hay que quitar `ELECTRON_RUN_AS_NODE`, que VS Code exporta a 1: con esa variable puesta Electron arranca como un Node pelado, `require('electron')` devuelve una ruta en vez de la API y el script muere diciendo que `app` es `undefined`.

El **Editor** no se captura: sin un proyecto cargado la aplicación se queda en la vista Crear. Esa hay que hacerla a mano con una serie abierta.

### Por qué un episodio tardaba ocho horas

Un capítulo de 200 planos llegó a tardar **ocho horas**. Se midió dónde se iba el tiempo y salieron tres cosas, ninguna de ellas obvia:

**1 · El codificador estaba escrito a mano.** Todo pasaba por `libx264 -preset medium`, que es excelente y también lo más lento de la lista. ffmpeg trae compilados NVENC, Quick Sync y AMF **siempre**, estén o no la tarjeta y el driver, así que no basta con mirar `-encoders`: hay que **probarlos de verdad**. Eso hace `server/codecs.js`, codificando medio segundo de nada con cada uno y mirando el código de salida.

Medido con `scripts/bench-codec.js` sobre 6 s de documental a 1080p, en un portátil Intel m3-8100Y (2 núcleos a 1,1 GHz):

| Codificador | Tiempo | VMAF | Veredicto |
|---|---|---|---|
| `h264_qsv` (GPU Intel) | **2,2 s** | 94,8 | muy bueno |
| `h264_mf` | 3,8 s | 93,5 | muy bueno |
| `libx264 -veryfast` | 6,9 s | 93,8 | muy bueno |
| `libx264 -medium` ← *lo que se usaba* | **20,6 s** | 96,3 | indistinguible |
| `libx264 -slow` | 24,6 s | 96,3 | indistinguible |

VMAF es la métrica de Netflix y la única que se parece a lo que ve una persona: 95+ es indistinguible, 90+ muy bueno, por debajo de 80 se nota. **Quick Sync es 9,4 veces más rápido perdiendo 1,5 puntos que nadie ve.**

**2 · Los planos se montaban de uno en uno.** Con 200 planos y un `ffmpeg` por plano, la máquina se pasaba horas con un solo núcleo ocupado. Ahora van varios a la vez (`enParalelo` en `studio.js`).

El límite **no** es el número de núcleos: las tarjetas de consumo limitan cuántas codificaciones simultáneas aceptan —NVIDIA suele permitir entre 3 y 8— y pasarse de ahí hace que las de más **mueran a media faena**. Por eso cada codificador declara `maxParalelo` y `codecs.paralelismo()` toma el mínimo entre eso y los núcleos disponibles.

**3 · El desenfoque del fondo.** Ver el apartado del encaje `blur` más arriba: 28,2 s → 14,0 s.

Los tres se multiplican entre sí.

### `server/codecs.js`

| Función | Qué hace |
|---|---|
| `detectar(forzar)` | Prueba cada codificador de verdad. Cachea en `data/codecs.json` con una huella de la máquina: solo se repite si cambias de ordenador o instalas un driver |
| `mejorAutomatico()` | El primero de la lista de preferencia que funcione: GPU si la hay, `libx264` si no |
| `elegir(settings, intermedio)` | Devuelve `-c:v` y los argumentos de calidad ya traducidos. **La escala no es la misma en cada familia**: en libx264 el CRF va de 0 a 51 y menos es mejor; en Media Foundation va de 0 a 100 y más es mejor. Ahí se convierte |
| `paralelismo(settings, codec)` | Cuántos planos a la vez |
| `resumen()` | Lo que ven Ajustes y el doctor |

Si el usuario tiene elegido un codificador que ya no funciona —cambió de ordenador, desinstaló un driver— **se cae al automático con un aviso** en vez de reventar el montaje.

### Varias imágenes en un mismo plano

`shot.selectedImages` es una lista. Con más de una, se encadenan con `xfade`.

La cuenta importa: con **N** imágenes, **N-1** fundidos de **F** segundos y un total de **D**, cada imagen dura

```
d = (D + (N-1)·F) / N
```

porque cada fundido **solapa** dos imágenes y se come F segundos del total. El fundido *k* empieza en `k·(d-F)`. Si esta cuenta se hace mal el plano no dura lo que debe y **el episodio entero se desincroniza**, que es lo único que este programa no se puede permitir. Hay pruebas con 2, 3, 4 y 5 imágenes en las dos orientaciones.

El fundido se recorta solo si el plano es corto: nunca puede comerse más del 60 % de cada imagen. Con 5 imágenes en 4 segundos, F baja de 0,8 s a 0,48 s.

`selectedImage` se mantiene apuntando a la primera de la lista. No es redundante: es lo que miran la miniatura del episodio, el «usar como base» y todo lo escrito antes de que un plano pudiera llevar varias.

### `server/revision.js` — mirar antes de gastar horas

Montar son horas. Enterarse al final de que catorce planos salieron en negro porque nunca se eligió imagen es tirar toda esa tarde, y el vídeo **no falla**: sale entero y simplemente está mal, así que hay que verlo completo para darse cuenta.

`revisar(episode, lang)` devuelve problemas en tres niveles:

| Nivel | Significa | Ejemplos |
|---|---|---|
| `grave` | El episodio saldría roto. Se pide confirmar | Planos sin imagen, imágenes generadas pero sin elegir, texto sin locutar |
| `aviso` | Se puede montar, pero probablemente no es lo que se quería | Locuciones que el proyecto cree tener y no encuentra (**se regenerarían y eso cuesta dinero**) |
| `nota` | Información, nada que arreglar | Planos sin narración: en cabeceras y transiciones es lo correcto |

La interfaz lo consulta en `GET /api/episode/:n/revision` antes de encolar. Con `options.forzar` se monta igualmente: hay casos legítimos de montar a medias para ver cómo va.

### El previo — `public/previo.js`

Ver el episodio **sin codificar nada**: el navegador enseña la imagen a pantalla completa y reproduce el `.mp3` de la locución que ya está en disco. Cada plano dura lo que dura su audio, que es **el mismo criterio que usa el montaje real**, así que el ritmo que se ve ahí es el que va a salir.

No enseña Ken Burns, ni rótulos quemados, ni música, ni el encaje al lienzo final. Sirve para lo que sirve: ver si la imagen acompaña al texto y si el episodio se sigue. Con varias imágenes en un plano, se turnan con un fundido de CSS.

### `server/cachemontaje.js` — no rehacer lo que no ha cambiado

Un segmento es **determinista**: sale de unas imágenes, una duración, un movimiento de cámara, un lienzo y unos ajustes de codificación. Con las mismas entradas sale el mismo fichero. Así que se guarda una **huella** de esas entradas junto al segmento y, si coincide y el fichero sigue ahí, se reutiliza.

> Una caché mal invalidada es de lo peor que puede pasar aquí: entrega un episodio con un plano viejo y **nadie se entera**, porque el vídeo sale entero y sin errores. Por eso la huella incluye todo lo que puede cambiar el resultado, y ante la duda se rehace.

Entra en la huella: los ficheros de origen (ruta, **tamaño y fecha**), la duración, la cámara, el tipo de plano, el lienzo, `fps`, `fit`, Ken Burns y su zoom, la transición, el fundido entre imágenes, **el codificador ya resuelto con sus argumentos** —cambiar de libx264 a Quick Sync produce otro fichero— y si es paso intermedio o entrega final.

Y hay un `VERSION` en el módulo: **al tocar el motor de montaje hay que subirlo**, y toda la caché anterior queda invalidada de golpe. Es la red de seguridad para cuando se cambie algo y no se caiga en la cuenta de que afectaba a la huella.

Antes se vaciaba la carpeta de trabajo entera al empezar. Ahora `limpiar()` conserva lo vigente y tira el resto: los intermedios grandes (`video.mp4`, las pistas de audio, el MP4 final) se rehacen siempre y ocupan cientos de megas.

**Reanudar** sale de aquí sin código extra: el manifiesto se guarda **cada 10 planos**, no al final. Si se corta la luz en el plano 180, la próxima vez los anteriores están anotados y se reutilizan. Guardarlo solo al terminar no habría servido justo en el caso que duele.

`options.rehacer` descarta la caché y empieza limpio.

### `server/estimar.js` — cuánto va a tardar

No se puede calcular con una fórmula fija: depende de la CPU, de si hay GPU, de la resolución, de si hay fondos desenfocados y de si se queman rótulos. Así que **se mide**: cada montaje anota cuánto ha tardado por segundo de vídeo, y eso alimenta la estimación del siguiente.

Se guardan las últimas 20 medidas de cada combinación `codificador|resolución|quemado` y se usa la **mediana**, no la media: un montaje que se quedó esperando porque el usuario abrió otra cosa no debe estropear la estimación. La primera vez sale de una tabla base y **se dice que es a ojo**.

> Solo se apunta si **no se ha reaprovechado nada**. Un montaje que reutilizó 190 de 200 planos tardó poquísimo, y meter ese dato en el histórico haría que la siguiente estimación prometiera diez minutos para un episodio que se monta de cero.

### Ritmo y silencios

`render.ritmo` multiplica los silencios que rodean la voz en todos los planos: `agil` 0,55 · `normal` 1 · `pausado` 1,7 · `solemne` 2,4. Es lo que más cambia la sensación de un documental, y antes había que tocar `padStart` y `padEnd` a mano sabiendo lo que se hacía.

Un plano concreto puede llevar los suyos (`shot.pausaAntes`, `shot.pausaDespues`) y **mandan sobre el ritmo**: un silencio antes de la frase que remata un bloque vale más que cualquier efecto, y eso no se decide en Ajustes para todo el episodio. Topados entre 0 y 10 s para que un valor absurdo no convierta un plano de 8 segundos en uno de tres minutos.

### Planos que se hacen eternos

La revisión avisa de los planos de **más de 90 segundos sobre una sola imagen fija**. No es un capricho: con el zoom por defecto el Ken Burns deja de percibirse pasados los ~107 s (ver `MIN_ZOOM_POR_SEGUNDO`), así que lo que queda en pantalla es una foto quieta minuto y medio.

Se mira cuántas imágenes tiene **asignadas**, exista o no el fichero ahora mismo —que falte uno es otro problema y se reporta aparte—. Un clip de vídeo no se marca: ya se mueve solo.

### Sonoridad: por qué el episodio sale a -14 LUFS

YouTube, Spotify y compañía **normalizan todo lo que subes** a un objetivo fijo. Si tu episodio sale más bajo, la plataforma lo sube — y con él sube el ruido de fondo y la respiración. Si sale más alto, lo baja y pierde pegada. En los dos casos el resultado es peor que si hubiera salido ya en su sitio.

`cadenaSonoridad()` añade `loudnorm=I=-14:TP=-1.5:LRA=11` al final de la mezcla, **después** de mezclar y limitar: lo que hay que dejar en su sitio es el resultado, no cada pieza. El `TP=-1.5` deja aire para el recodificado a AAC, que puede pasarse de 0 y distorsionar aunque el WAV no lo hiciera.

Se apaga con `render.loudnorm: false` y el objetivo se cambia con `render.loudnormI`.

### Ken Burns con entrada y salida suaves

El movimiento era lineal: `1 + k·(on/N)`. Arrancaba de golpe, iba a velocidad constante y paraba en seco. Una cámara de verdad acelera al empezar y frena al acabar.

Ahora el avance pasa por la curva del coseno: `(1-cos(PI*on/N))/2`. Vale 0 en el primer fotograma y 1 en el último, **igual que la lineal**, así que el encuadre inicial y el final no cambian: solo cambia cómo se llega de uno a otro.

> Ninguna expresión puede llevar **comas**: el filtergraph las usa de separador y habría que escaparlas por todas partes. Hay una prueba que lo vigila.

### El silencio inicial de las locuciones

Los proveedores de voz a veces devuelven medio segundo de nada antes de la primera palabra. Como aquí **la duración del plano sale de la duración del audio**, ese silencio se suma al que ya pone el programa: el plano arranca mudo más rato del previsto y, plano tras plano, el episodio se va haciendo más lento sin que se sepa por qué.

`recortarSilencioInicial()` lo quita **al generar la voz, antes de medir su duración**. Es el único sitio que cuadra: recortarlo en el montaje dejaría la duración ya guardada sin valor y el silencio simplemente se movería al final.

Solo se toca un silencio que **empiece en el cero**: uno a mitad de frase es una pausa del locutor y hay que respetarla. Nunca más de dos segundos, y si el resultado no tiene sentido se deja el original — no recortar es siempre seguro, recortar de más se come el principio de la frase.

### El modo borrador, y por qué no bastaba con bajar la resolución de salida

`render.borrador` monta a **un tercio de lado** conservando la proporción — si se cambiara, el borrador enseñaría un encuadre distinto del que va a salir y no serviría de nada.

El primer intento bajó solo la resolución de salida y **apenas ganó tiempo**: 14,4 s contra 13,6 s. El motivo es que el Ken Burns trabajaba a 1920x1080 **sea cual sea el lienzo**, así que el `zoompan` seguía moviendo los mismos píxeles. Bajando también esa resolución de trabajo: **8,3 s contra 3,9 s**.

### Por qué el Ken Burns NO se baja de resolución en el montaje bueno

Se midió con `scripts/bench-kb.js`, salida 1080x1920:

| Resolución de trabajo | Tiempo | VMAF |
|---|---|---|
| 1920x1080 (lo que hace) | 13,1 s | referencia |
| 1440x810 | 13,8 s | 86,2 |
| 1080x608 (al ancho de salida) | **9,1 s** | 87,4 |
| 720x405 | 9,5 s | 74,7 |

Bajarla al ancho de salida da un **31 % de velocidad y cuesta unos 8 puntos de VMAF**. Hacerlo grande y reducir después actúa de **supermuestreo** y sale más nítido, así que en el montaje bueno no compensa. En el borrador sí: ahí lo que se mira es el ritmo, no la nitidez.

### `server/rotulos.js` — disenos y subtitulos con resalte

Los rotulos salian siempre igual —dorado, con remate, abajo— escrito a fuego. Ahora hay seis disenos (`documental`, `noticias`, `minimal`, `impacto`, `manuscrito`, `tecnico`) que definen fuente, cuerpo, colores, borde, alineacion y efecto de entrada.

> Los colores en ASS son `&HAABBGGRR`: van **al reves** que en HTML y con la transparencia delante, donde `00` es opaco. Es el error mas comun escribiendo `.ass` a mano, asi que hay una funcion `ass()` que convierte desde RGB normal.

**Subtitulos con resalte.** Un `.srt` pinta la linea entera igual; en vertical lo que funciona es ver marcada la palabra que se esta diciendo. `buildSubtitulosAss()` genera un `.ass` con una linea de dialogo **por palabra activa**: se repite el grupo entero y solo cambia de color la que toca.

> Se probo con `\k` (el karaoke de libass) y el relleno progresivo queda mas vistoso pero **se lee peor**: el ojo persigue el borde en movimiento en vez de la palabra.

**La sincronia es aproximada, y hay que decirlo.** Aqui no hay alineamiento forzado: nadie ha escuchado el audio para saber en que milisegundo empieza cada palabra. El tiempo se reparte por longitud, con un extra en las palabras que llevan puntuacion pegada porque ahi se respira. Cuadra en frases normales y se desvia con cifras y siglas, que se leen mas despacio de lo que su longitud sugiere. Para seguir la frase con la vista sobra; para doblaje no valdria.

El `.srt` plano **sigue saliendo aparte**: es el que se sube a YouTube como pista.

### Zona segura

Las apps tapan parte del video con su interfaz: en vertical, TikTok se come alrededor del 20 % de abajo y YouTube el 10 % de arriba. Los margenes de rotulos y subtitulos salen de `ZONA_SEGURA` y **se aplican segun donde este anclado el texto**: si el rotulo va arriba manda el margen de arriba.

### Caretas

`render.careta` y `render.cierre`, **opcionales**. Se pegan **al final del todo**, cuando el episodio ya esta montado con sus rotulos y subtitulos quemados.

> Meterlas antes obligaria a desplazar TODOS los tiempos del `.ass`, del `.srt` y de los capitulos, que es exactamente donde se rompe la sincronia. Pegadas al final, el episodio se monta igual que sin ellas.

`normalizarCareta()` las adapta al lienzo: **encaja sin recortar** —es material acabado del usuario y comerse los bordes le estropearia el diseno—, iguala fps, y **si no traen audio les pone silencio**, porque un tramo sin pista de audio en medio de un concat desincroniza todo lo que viene detras.

Los capitulos se desplazan lo que dure la cabecera, o apuntarian a un sitio equivocado.

### Transiciones

Entre las **imagenes de un mismo plano** se puede elegir cualquiera de las de `xfade`: fundido, disolucion, barridos, circulos, pixelado.

Entre **planos** solo hay fundido (a negro o a blanco) y corte seco. **No hay encadenado real entre planos, y no es un olvido**: obligaria a solapar los segmentos, y aqui la duracion de cada plano la manda la locucion. Solaparlos desincronizaria el episodio entero.

### `server/buscar.js` — buscar y reemplazar

Busca en narracion, rotulos, prompts, camara y notas. Sin `regex`, lo tecleado se toma **literal**: quien busca "1.2" espera "1.2" y no "132", que es lo que pasaria dejando el punto suelto.

El reemplazo **siempre se simula primero** y avisa aparte de los planos cuya voz ya esta generada: cambiar el texto **no cambia el audio**, y ese plano seguiria sonando como antes. Es el fallo mas facil de cometer aqui, asi que va en la respuesta y no en una nota al pie.

### `server/costes.js` — cuanto va a costar

Ya habia control de gasto y tope diario, pero uno se entera **despues**. Esto lo dice antes.

> Los precios **cambian** y dependen del plan contratado. Los de aqui son ordenes de magnitud publicos, redondeados **hacia arriba** a proposito: mas vale que asuste de mas y luego salga barato. No son una factura: sirven para decidir si merece la pena. Lo que de verdad gastas lo dice la consola de cada proveedor.

### Plantillas

Guardan `providers`, `models`, `style`, `voice`, `render`, `freepik` y `localMedia`. **No guardan claves de API ni `sourceDir`**: eso es de la maquina, no de la serie, y meterlo haria que una plantilla compartida apuntara a carpetas que no existen en el otro ordenador. Se aplican **sobre** lo que hay, no sustituyendo, para que una plantilla antigua no borre ajustes nuevos.

### `scripts/comprobar-ui.js`

`node --check` solo dice que un fichero **parsea**. Un `getElementById` sobre un id que no existe parsea perfectamente y luego tumba el resto del arranque de la interfaz: la pantalla se queda a medias y el error se queda en una consola que nadie abre.

Este script carga la pagina de verdad en Electron, recorre **las ocho pestanas**, escucha la consola y los errores no capturados, y comprueba que existan los elementos y funciones esperados. Se planta con codigo 1 si algo falla.

```bash
PORT=4399 NO_OPEN=1 node server/index.js      # consola 1
env -u ELECTRON_RUN_AS_NODE npm run comprobar-ui   # consola 2
```

### Pruebas del motor de montaje

`node test-montaje.js` (27 comprobaciones, no gasta API: el material lo fabrica ffmpeg). Vigila, por orden de importancia, que **la duración del segmento sale exacta** —todo el programa se apoya en que el plano dura lo que dura la locución—, que ninguna combinación se cuelga, y que los tres encajes y los dos tipos de fuente producen un MP4 válido. Con `--bench` mide además el encaje `blur`.
| Otro guion / otra serie | Ajustes → *Carpeta del guion*. El parser es genérico. |
| Cambiar el look de los rótulos | `buildTitlesAss()` en `ffmpeg.js` |
| Nuevos movimientos de cámara | `cameraMove()` y `kenBurnsFilter()` |
| Transiciones con `xfade` | Sustituir el concat demuxer por un `filter_complex` encadenado |
| Vertical / Shorts | Ajustes → Montaje: 1080×1920, y `aspect` `9:16` en Estilo |


---

## 11. El generador de guiones (`generator.js`)

**El principio de diseño:** el generador escribe exactamente el formato de marcadores que el parser sabe leer. Por eso todo lo de aguas abajo —planos, imágenes, voz, montaje— funciona sin una línea de cambio, tanto si el guion lo escribió la IA como si lo escribió una persona.

### 11.1 Las tres fases

```
1. CONDENSAR   solo si la fuente supera ~22.000 palabras
               map: resumen denso por trozos de 55k caracteres
               reduce: se concatenan los resúmenes
2. ESCALETA    una llamada -> JSON con título, logline, biblia de estilo,
               títulos SEO y N episodios con sus bloques
3. GUIONES     una llamada por episodio -> markdown con marcadores
```

Un libro no se manda entero por dos razones: no cabe en la ventana y, aunque cupiera, salen guiones peores (el modelo se pierde). Trocear y resumir da mejor resultado y cuesta menos.

### 11.2 Normalización defensiva

Los modelos se desvían del formato: escriben `**[Voz]:**`, `[IMAGEN]`, `[Rotulo]`, o envuelven todo en un bloque de código. `normalizeScript()` repara los desvíos conocidos con expresiones regulares antes de escribir el fichero, y garantiza que la cabecera `# EPISODIO n — ` existe y lleva guion largo. Sin esto, un episodio de cada tres se perdería.

### 11.3 Derivados

El guion de podcast **no se genera aparte**: se deriva del de vídeo (misma narración, sin `[IMAGEN IA]`, y los `[RÓTULO]` pasan a `[DECIR FECHA]` porque en audio las fechas se dicen). Los documentos 03 y 04 se extraen del propio guion. Una sola llamada por episodio produce los cinco ficheros.

---

## 12. Extracción de texto (`extract.js`)

Sin dependencias: solo `zlib`.

| Formato | Cómo |
|---|---|
| TXT · MD · RTF | Lectura directa (el RTF se limpia con regex) |
| HTML · XHTML | `stripMarkup()` |
| **DOCX** | Es un ZIP → `word/document.xml` → `stripMarkup()` |
| **EPUB** | Es un ZIP → `META-INF/container.xml` → OPF → **spine** (orden real de capítulos) |
| **PDF** | **No se parsea.** Se manda al modelo como documento adjunto |

**El lector ZIP** (`readZip`) recorre el directorio central, soporta los métodos 0 (almacenado) y 8 (deflate) —los únicos que usan DOCX y EPUB— y **normaliza `\` a `/`** en los nombres de entrada, porque algunas herramientas de Windows (`Compress-Archive`, entre otras) escriben separadores no estándar.

**Sobre el PDF:** un extractor casero de PDF es frágil (streams comprimidos, codificaciones de fuente, texto en columnas). Gemini y Claude lo leen nativamente y con mucha mejor calidad, así que el PDF viaja como `inline_data` / `document` en la propia llamada. OpenAI no lo admite por esta vía y devuelve un mensaje que lo explica.

---

## 13. Clonado de voz (`voices.js`)

1. El navegador graba con `MediaRecorder` (webm/opus), con `echoCancellation`, `noiseSuppression` y `autoGainControl` **desactivados**: esos filtros mejoran una videollamada pero estropean una muestra para clonar.
2. El servidor normaliza cada muestra con ffmpeg: `highpass=f=70` (quita retumbe), `afftdn` (reducción de ruido) y `dynaudnorm` (nivel constante), a WAV mono 44,1 kHz.
3. `POST /v1/voices/add` de ElevenLabs con **multipart construido a mano** (`buildMultipart`), para no arrastrar una dependencia por una sola llamada.
4. La voz creada se guarda en `data/voz/muestras.json` y se selecciona automáticamente como narrador.

Los cinco párrafos de lectura cubren registros distintos a propósito —enunciado largo, interrogación, enumeración de cifras, tensión dramática y cierre cálido—: la variedad prosódica de la muestra pesa más en la calidad del clon que la duración total.

---

## 14. Multi-proyecto

```
data/
  settings.json
  current.txt              slug del proyecto activo
  voz/                     muestras de voz (compartidas entre proyectos)
  fuentes/                 ficheros de origen subidos
  projects/<slug>/
    guion/                 los .md generados
    project.json           estado
    assets/epNN/           images · videos · voice · music · build
output/<slug>/             entregas
```

El proyecto activo se resuelve en `projectRoot()`. El `data/project.json` de las primeras versiones se sigue leyendo como «proyecto inicial» para no romper instalaciones existentes.

---

## 15. Empaquetado a .exe

`npm run build` (`build.js`) produce `dist/GeneradorContenido/` con el ejecutable, `bin/` (ffmpeg + ffprobe), `docs/`, `.env.example` y un `LEEME.txt`.

Se usa **@yao-pkg/pkg** (el fork mantenido de `pkg`), destino `node22-win-x64`.

Tres detalles que hay que respetar:

1. **Rutas.** Con `process.pkg` activo, `__dirname` apunta al sistema de ficheros virtual del ejecutable. `config.js` distingue `ROOT` (carpeta del `.exe`, donde viven `.env`, `data/` y `output/`) de `BUNDLE_ROOT` (dentro del ejecutable, donde viven `public/` y `docs/`).
2. **Estáticos.** `express.static` no sirve de forma fiable desde el FS virtual de pkg. `serveBundled()` lee con `fs.readFileSync`, que sí está parcheado, y bloquea el salto de directorio. `/assets` y `/output` siguen con `express.static` porque son ficheros reales y el vídeo necesita peticiones por rango.
3. **ffmpeg.** No hay `node_modules` en el ejecutable. `locateBinary()` busca por orden: variable de entorno → `bin/` junto al `.exe` → `node_modules` → `PATH`.

`pkg` se invoca con `process.execPath` sobre `lib-es5/bin.js`, **no** con el shim `.cmd`: con `shell:true` una ruta con espacios se parte y el comando falla.

---

## 16. Cambios de API absorbidos

Los proveedores mueven el suelo con frecuencia. El programa está preparado:

| Qué pasó | Cómo se absorbe |
|---|---|
| Imagen 4 retiró `negativePrompt` | `callPredictTolerant()` detecta el 400, quita el parámetro citado y reintenta |
| `imagen-4.0-*` dejó de servirse a cuentas nuevas | Migración automática de ajustes (`DEAD_MODELS`) a `gemini-3-pro-image` |
| 429 por falta de facturación | `isHardQuota()` no reintenta y `explain()` da la instrucción concreta |
| Freepik reorganiza endpoints | Las rutas son campos de texto en Ajustes |
| Google renombra Veo / TTS | Los modelos son campos de texto en Ajustes |

---

## 17. Lectura de páginas web (`web-read.js`)

Convierte una URL en Markdown limpio **y en un catálogo de fotos reales**. Sin dependencias: extractor propio, al estilo del modo lectura de un navegador.

### 17.1 Texto

`bloquePrincipal()` prueba primero las etiquetas semánticas (`<article>`, `<main>`, `role=main`). Si no las hay, puntúa cada `<div>`/`<section>` por densidad de texto en párrafos y penaliza los que se llaman `menu`, `sidebar`, `footer`, `cookie`… `esProsa()` descarta después las líneas que no son prosa (celdas de fichas técnicas, listas de navegación).

`datosEstructurados()` lee el JSON-LD: si la tienda publica el producto ahí, es la mejor fuente —precio, marca, disponibilidad, valoraciones— sin adivinar nada.

### 17.2 Fotos

`extraerImagenes(html, baseUrl, contenidoHtml)` devuelve candidatas ordenadas por `peso`:

| Origen | Peso |
|---|---|
| `og:image` | 100 |
| JSON-LD (`image` del producto/artículo) | 95 |
| `twitter:image` | 90 |
| `<img>` dentro del contenido | 50 |
| `background-image` en el estilo | 30 |

Filtros: `IMG_BASURA` (sprite, icon, logo, avatar, badge, pixel, tracking, visa, gravatar, favicon…) sobre la URL y sobre el `alt`; descarte por `width`/`height` declarados (<300×200); resolución de carga diferida vía `data-src`, `data-srcset`, `srcset`, `data-lazy-src`, `data-original`.

`descargarImagenes()`:

- **Pide la versión grande.** `versionGrande()` reescribe `/250px-` → `/1024px-` (patrón Wikimedia) y `nombre-800x600.jpg` → `nombre.jpg` (patrón WordPress). Una miniatura de 250 px no aguanta el zoom del Ken Burns en 1080p.
- **No hace ráfagas.** 350 ms entre peticiones y reintento con `Retry-After` en 429/503. Sin esto, Wikimedia devolvía 429 a partir de la quinta imagen y se perdían 19 de 22.
- Descarta lo que no es `image/*`, los SVG (casi siempre iconos), lo que pesa menos de 15 KB y lo que pasa de 25 MB.

### 17.3 Visión: que la IA mire las fotos

`describirImagenes()` pasa cada foto descargada por la capacidad `vision` y pide un JSON `{vista, tipo, sirve}`. Tres en paralelo.

**Por qué existe:** el `alt` de una foto suele estar vacío. En la página de la penicilina de Wikipedia lo estaba en las **22 candidatas**. Sin visión, el guionista recibiría un catálogo de líneas en blanco y elegiría al azar.

Con visión, el catálogo que se le enseña al modelo dice *«placa de Petri con colonia de moho verde y halo transparente»*, y las reglas del guion le piden explícitamente que **la narración de cada plano hable de lo que hay en esa foto**.

`sirve: false` descarta lo que la vista reconoce como logo, banner o anuncio: basura que el filtro por nombre de fichero no pilla.

Tres decisiones defensivas, todas por fallos reales:

1. **`maxTokens: 1500`, no 400.** Los modelos que razonan gastan parte del presupuesto pensando; con 400 la respuesta llegaba cortada a mitad de frase y `JSON.parse` reventaba en las tres imágenes.
2. **`leerRespuesta()` rescata lo que haya**: quita el vallado ```` ```json ````, recorta entre la primera `{` y la última `}`, y si el JSON viene truncado saca el campo `"vista"` con una regex. Si el modelo contesta en prosa, esa prosa ya describe la foto y se usa tal cual.
3. **Un fallo de visión nunca tira la imagen.** Se queda con el `alt` y sigue. Sin proveedor de visión configurado (`providers.disponible('vision')`), la función devuelve las fotos intactas y no se llama a nadie.

### 17.4 Del catálogo al plano

1. `routes.js` (`/projects/create`, rama `url`) junta las candidatas de todas las páginas, deduplica por URL y ordena por `peso`.
2. Dentro del **trabajo** (no en el handler HTTP: tarda) descarga hasta 14 y las describe.
3. `brief.imagenesWeb` = `[{alt, vista, tipo, url}]`. `scriptRules()` cambia el marcador a `[IMAGEN WEB]` e imprime el catálogo numerado con las descripciones.
4. Tras `importFromSource()`, `colocarFotosWeb()` traduce cada `webImageIndex` a un fichero real, lo guarda con `project.saveAsset(ep, 'images', …)` y rellena `selectedImage`, `imagePrompt` (lo que se ve) y `webImageOrigen`.
5. Un plano cuyo número esté fuera de rango coge la siguiente foto sin usar, antes que quedarse en blanco.

**Prueba real** (Wikipedia · penicilina · formato «vídeo corto vertical», 21 s): 22 candidatas → 14 descargadas → 8 planos, de los que **7 usan foto real**. El octavo es `[IMAGEN IA]` porque el guion menciona el melón podrido del que salió la cepa buena y en la página no hay ninguna foto de eso: exactamente el respaldo previsto.

---

## 18. Duración real vs duración pedida

Un vídeo de 21 s salía de **30,8 s**. El cálculo de palabras era una regla de tres con las palabras por minuto y **no descontaba el silencio de cada corte**: ocho planos con los márgenes de documental (0,35 + 0,65 s) son 8 segundos de silencio, casi la mitad del vídeo.

Dos cambios:

- **`plataformas.MARGENES`** ata el aire al ritmo del formato. En `corto`: `padStart 0,10`, `padEnd 0,22`, `minShotDuration 1,2`, `transitionDuration 0,18`. Los cortes van secos, que además es el lenguaje del formato. Se aplican solos al crear el proyecto, junto con la orientación.
- **`palabrasPara()`** descuenta `planosPara(segundos, ritmo) × (padStart + padEnd)` antes de convertir a palabras, con un suelo del 50 % del tiempo para que nunca se quede sin narración.

| Pedido | Ritmo | Planos | Palabras | Duración estimada |
|---|---|---|---|---|
| 15 s | corto | 5 | 39 | 15,0 s |
| 21 s | corto | 7 | 55 | 21,1 s |
| 30 s | corto | 10 | 78 | 29,9 s |
| 600 s | normal | 24 | 1455 | 600,0 s |
| 900 s | documental | 26 | 2039 | 899,9 s |

Medido en el ejecutable: el mismo TikTok de 21 s pasó de **30,8 s a 24,3 s** (1080×1920). Sigue 3 s largo porque el modelo escribió 62 palabras en vez de 55 y la voz de Gemini va algo por debajo de 175 ppm, pero entra en el rango bueno de las cuatro redes cortas.

---

## 19. Que el video dure lo que se ha pedido

Dos fallos distintos, uno encima del otro. El sintoma que se veia era el mismo: pedir un TikTok y recibir un video de cinco minutos.

### 19.1 La interfaz mandaba siempre 600 segundos

`aplicarFormato()` rellenaba `cEpisodes` y un campo oculto `cMinutes` con `salida.minutes`. **Ningun formato define `minutes`** —todos definen `segundos`—, asi que `s.minutes || 10` valia siempre 10. Y `pintarDuraciones()` estaba definida pero **no se llamaba desde ningun sitio**: el `<select id="cDuracion">` se quedaba vacio, `Number('')` daba 0, y el envio caia al respaldo `cMinutes * 60` = **600 segundos, elijas lo que elijas**.

Se corrigio asi:

- `aplicarFormato()` llama a `pintarDuraciones(formato)`, que repinta el desplegable con la franja del formato y deja marcada su duracion propia.
- El campo oculto `cMinutes` **se ha eliminado**. La duracion sale solo del desplegable.
- `FRANJAS` limita lo que se ofrece: `corto` 15-300 s, `normal` 90-1800 s, `documental` 300-3600 s. No es cosmetica: si en "video corto vertical" se puede elegir 20 minutos, alguien lo elige.
- Por encima de `TOPE_REDES` (60 s) en un formato corto, la nota se pone en color de aviso y explica el rango que rinde.

> **Leccion:** esto se me escapo porque probe la API (`POST /api/projects/create` con `segundos: 21`) y no el formulario. La API funcionaba perfectamente. El fallo estaba entre el formulario y la API. Las pruebas de la interfaz (`test-ui-duracion.js`, Playwright sobre Chrome del sistema, interceptando `**/api/projects/create` para leer el cuerpo sin gastar API) recorren los 9 formatos y comprueban duracion por defecto, opciones ofrecidas, el aviso y el cuerpo que se envia.

### 19.2 El modelo se pasa del presupuesto de palabras

Arreglado lo anterior, un TikTok de 21 s salia de **32,7 s**: el modelo habia escrito **112 palabras** cuando el presupuesto era 55. Decirle "ni una mas" en el prompt no sirve — los modelos cuentan mal.

`ajustarDuracion()` lo comprueba de forma determinista despues de `normalizeScript()`:

1. `palabrasHabladas()` cuenta **solo las lineas `[VOZ]`**, que es lo unico que se locuta. Los prompts de imagen en ingles y los rotulos no suenan y no deben contar.
2. Si se pasa del margen (8 % en formatos cortos, 15 % en el resto), se hace **una** llamada de recorte diciendo el numero exacto de palabras que sobran, con la orden de mantener todos los marcadores y quitar palabras, no ideas.
3. Se reintenta como mucho una vez mas.
4. **Salvaguarda:** si el recorte se deja planos por el camino o vuelve vacio, se descarta y se queda el guion original. Antes un video largo que uno roto.

Medido de punta a punta por la interfaz del ejecutable, formato `redes` a 21 s:

| | Palabras habladas | Video final |
|---|---|---|
| Antes (fallo de la interfaz) | — | ~5 min |
| Solo con la interfaz corregida | 112 | 32,7 s |
| Con el recorte | **54** | **18,0 s** (1080×1920) |

---

## 20. Por que los textos salian en telegrama

Sintoma real, subtitulos de un video de producto de 21 s:

```
Mi hijo se cayo de la litera.      Las camas altas dan miedo.
A ras de suelo, sin ayuda.         Anade patas y crece con el.
No parece mueble de nino.          Quedan pocas unidades disponibles.
```

Siete frases sueltas, sin ninguna relacion entre ellas. **No era culpa del modelo: era del reparto.**

### 20.1 La causa: 7,9 palabras por plano

`planosPara(21, 'corto')` daba un plano cada 3 segundos = **7 planos**, y el presupuesto era de 55 palabras. Eso son **7,9 palabras por plano**. Como cada plano lleva su propio `[VOZ]`, el modelo no tiene sitio para una frase completa: solo le cabe un fragmento. Escribia exactamente lo unico que se podia escribir.

Cambiado a un plano cada 4,5 s (`Math.max(3, Math.min(9, segundos / 4.5))`):

| Duracion | Planos antes | Planos ahora | Palabras/plano antes | Ahora |
|---|---|---|---|---|
| 15 s | 5 | 3 | 7,8 | **13,7** |
| 21 s | 7 | 5 | 7,9 | **11,4** |
| 30 s | 10 | 7 | 7,8 | **11,6** |
| 45 s | 12 | 9 | 10,0 | **13,7** |

El corte sigue siendo rapido —cada 4,5 s en pantalla es ritmo de red social—, pero ahora cabe una frase de verdad.

### 20.2 Las reglas empujaban al mismo sitio

Decian literalmente *"Frases de una linea. Sujeto, verbo y al grano"*, que es una receta para el telegrama. Sustituido por reglas que exigen lo contrario:

- El guion es **un texto seguido**, no una lista: cada frase encadena con la anterior y la frase de un plano puede terminar en el siguiente.
- Se incluye el **ejemplo real del fallo** como contraejemplo ("ASI NO") junto a la version buena ("ASI SI"). Los modelos corrigen mucho mejor con un contraejemplo concreto que con una instruccion abstracta.
- Prohibido el relleno ("en un mundo donde...", "todos sabemos que...").
- Concreto antes que generico: *"aguanta 200 kilos"* dice algo, *"gran calidad"* no.

### 20.3 Y algo mas grave: se inventaba datos

En ese guion aparecia **"Quedan pocas unidades disponibles"** y **"Reservala antes de que se agote"**. Esos datos **no estaban en el material de origen**: se los invento el modelo. No es un problema de estilo, es una afirmacion comercial falsa, y la urgencia inventada es publicidad enganosa.

Regla nueva, en todos los formatos:

> NO TE INVENTES NADA. Ni precios, ni descuentos, ni unidades que quedan, ni plazos, ni garantias, ni valoraciones, ni premios, ni cifras. Si el dato no esta en el material de origen, NO se dice.

### 20.4 El recorte tambien empujaba al telegrama

`ajustarDuracion()` (§19.2) pedia *"quita palabras, frases mas secas"*, que sobre un texto ya corto lo acaba de romper. Ahora pide **quitar ideas enteras, no palabras sueltas** —mejor tres cosas bien contadas que siete a medias— y comprueba explicitamente que el resultado siga sonando a alguien contando algo.

---

## 21. Formato del episodio en el momento de montar

La orientacion estaba solo en *Ajustes > Montaje*, como valor global. Para sacar un episodio en vertical habia que ir a Ajustes, cambiarlo, volver, montar y deshacerlo.

Ahora hay un desplegable **Formato del episodio** junto al boton *MONTAR EPISODIO*: 16:9 horizontal, 9:16 vertical, 1:1 cuadrado, los dos y los tres. En blanco usa el de Ajustes, que es el comportamiento de siempre.

- `studio.renderEpisode()` ya aceptaba `options.orientation`; solo faltaba la interfaz.
- La ruta **valida** el valor contra una lista blanca. `ff.formatosDe()` cae a horizontal ante cualquier cosa desconocida, y montar veinte minutos en la orientacion equivocada sin avisar es peor que fallar.
- La orientacion va en la etiqueta del trabajo (`Montaje EP1 (vertical)`): con varios montajes del mismo episodio en la cola, si no se distinguen no sirve de nada.

---

## 22. La orientacion era GLOBAL: un proyecto reconfiguraba a los demas

El sintoma: en una serie documental, las imagenes eran 16:9, los clips 16:9, y el MP4 salia vertical con la imagen encajada en el centro entre barras borrosas.

### 22.1 La prueba

Dimensiones reales de los MP4 entregados, ordenados por hora:

| Cuando | Que se monto | Salio |
|---|---|---|
| 30/07 08:29–10:04 | penicilina, cielo azul, flamencos, camas | 1080×1920 **vertical** |
| 30/07 **11:37–12:04** | **documental EP02, EP03, EP04** | 1080×1080 **cuadrado** |
| 30/07 12:43 | carburo | 1920×1080 horizontal |
| 31/07 11:41 | documental EP01 | 1920×1080 horizontal |

La orientacion seguia **la hora, no el proyecto**. Tres episodios del mismo documental salieron cuadrados porque justo antes se habia creado un proyecto de podcast (cuya `salida.orientation` es `cuadrado`).

### 22.2 La causa

En `POST /projects/create` habia esto:

```js
config.saveSettings({ render: { orientation: salidaFormato.orientation, ... }, style: { aspect: ... } });
```

`settings.json` es **uno solo para todo el programa**. Cada proyecto que se creaba reescribia la orientacion, el aspecto de las imagenes y los margenes de ritmo para TODOS los demas. Crear un TikTok dejaba en vertical el documental que tenias a medias, y quien mandaba siempre era el ultimo proyecto creado.

Peor todavia: como las imagenes ya se habian generado antes en 16:9, al montar sobre un lienzo 9:16 entraba `decideFit()` y las metia con fondo borroso. Todo "funcionaba"; el resultado era inservible.

### 22.3 La correccion

La configuracion de salida es **del proyecto**, no del programa:

- `project.json` guarda `salida: {orientation, aspect, ritmo, burnSubtitles, formato}`, escrita al crear el proyecto y conservada al reimportar.
- `studio.getSettings()` (interno) devuelve los ajustes globales **con la salida del proyecto superpuesta**, solo en los campos que son suyos. Todo `studio.js` ya lo usaba por ese nombre, asi que el cambio es de una sola funcion.
- `POST /projects/create` **ya no escribe ajustes globales**.
- Prioridad al montar: `options.orientation` (selector del episodio) → `project.salida.orientation` → `settings.render.orientation`.
- Los proyectos anteriores no tienen `salida`: caen a la global y se comportan como siempre.
- `project.summary()` expone `salida`, y el selector del episodio muestra el formato real de la serie —`(el de esta serie: horizontal 16:9)`—. Que no se viera en ninguna parte es lo que permitio que tres episodios salieran cuadrados sin que nadie lo notara hasta abrir el MP4.

Comprobado con `test-salida-proyecto.js`, que trabaja sobre una carpeta de datos aparte y **no gasta ninguna llamada de IA**: crea un documental, crea un TikTok despues, vuelve al documental y verifica que conserva orientacion, aspecto y ritmo; que los ajustes globales quedan intactos; y que un proyecto sin `salida` sigue usando la global.

---

## 23. Encaje: cuando recortar y cuando rellenar

Despues de arreglar §22 seguia saliendo mal, y por otro motivo: **los clips de video estaban generados en vertical** aunque el lienzo ya era 16:9. En el montaje entraban con fondo borroso a los lados, ocupando un tercio de la pantalla.

### 23.1 Por que los clips salieron verticales

`generateShotVideo()` pide el clip con `settings.style.aspect`. Y **la mayoria de los formatos no declara `aspect`**: solo lo hacen los de redes (`redes`, `producto`). Un documental solo declara `orientation: 'horizontal'`. Asi que la proporcion caia a la global, que estaba contaminada en 9:16 por §22.

Corregido en `studio.getSettings()`: si la salida del proyecto no trae `aspect`, **se deriva de la orientacion**.

| `salida.orientation` | Se piden imagenes y clips en |
|---|---|
| `horizontal` | 16:9 |
| `vertical` | 9:16 |
| `cuadrado` | 1:1 |
| `both` / `todos` | 16:9 (el principal; los otros se sacan encajando) |

Comprobado con la proporcion global puesta a 9:16 **a proposito**: los cuatro tipos de proyecto piden la suya y ninguno hace caso de la global.

### 23.2 `auto` era simetrico y no debia serlo

`decideFit()` devolvia `blur` para cualquier diferencia mayor del 12%. Eso trata igual dos casos que no se parecen en nada:

- **Vertical dentro de horizontal** → rellenando, el contenido queda en una franja central que ocupa **un tercio** de la pantalla y los dos lados son fondo borroso. Se ve pobre y se desperdicia el video. **Ahora recorta.**
- **Horizontal dentro de vertical** → recortando, de un 16:9 solo sobrevive el **32% del ancho**, lo que parte por la mitad casi cualquier encuadre. Ademas en redes el fondo desenfocado es el lenguaje normal del formato. **Se sigue rellenando.**

La perdida es la misma en ambos sentidos (32% de lo que habia); lo que cambia es que en un caso el recorte da un resultado utilizable y en el otro no. Por eso la regla es asimetrica a proposito.

Tambien se recorta cuando fuente y destino tienen **la misma orientacion** y la diferencia es menor del 35% (4:3 en 16:9, por ejemplo): recortar quita poco y llena la pantalla, mientras que el fondo borroso ahi canta mucho.

| Fuente | Lienzo | Antes | Ahora |
|---|---|---|---|
| 9:16 | 16:9 | blur | **cover** |
| 16:9 | 9:16 | blur | blur |
| 4:3 | 16:9 | blur | **cover** |
| 16:9 | 16:9 | cover | cover |
| 9:16 | 1:1 | blur | blur |

### 23.3 Bonus: la pantalla de Ajustes prometia algo que el codigo no cumplia

El texto decia *"Las capturas de pantalla nunca se recortan"*, pero la comprobacion de `kind === 'screenshot'` estaba **despues** de la preferencia manual:

```js
if (preferido && preferido !== 'auto') { return preferido; }   // <- salia por aqui
if (kind === 'screenshot') { ... }                             // <- no llegaba nunca
```

Poner "Llenar recortando" en Ajustes recortaba tambien las capturas, que es exactamente lo que no puede pasar en un video de ayuda: se pierde parte de la interfaz que se esta explicando. La proteccion va ahora la primera.

---

## 24. Sistema multiidioma (`idiomas.js`)

### 24.1 Por que el idioma de Ajustes no hacia nada

Habia **dos cosas distintas que no se hablaban**:

- En *Crear* un campo de TEXTO LIBRE (`espanol de Espana`) que iba a `brief.language` y era lo unico que miraba el generador.
- En *Ajustes* unos desplegables con CODIGOS (`es`, `en`) en `settings.languages`, que solo usaban el doblaje y los subtitulos.

Cambiabas el idioma en Ajustes, el generador seguia leyendo el campo de texto y todo salia en castellano. No era un fallo de guardado: es que apuntaban a sitios distintos.

Ahora manda **un codigo**: `brief.idiomaPrincipal`. De ahi se saca el texto que ve el modelo (`translate.idioma(code).prompt`). El campo de texto libre ha desaparecido.

### 24.2 Los idiomas son del PROYECTO

Misma leccion que con la orientacion (§22): en `settings.json` habrian sido globales y el ultimo proyecto creado le habria cambiado el idioma a los demas. Viven en `project.json`:

```jsonc
"idiomas": {
  "principal": "es",            // en el que ESCRIBE la IA
  "adicionales": ["en", "fr"],  // a los que se traduce
  "conVoz": ["es"],             // en cuales se locuta (cuesta)
  "conVideo": ["es"],           // en cuales se genera video (lo mas caro)
  "conSubtitulos": ["es","en","fr"],
  "viendo": "es"                // lo que se esta editando ahora
}
```

**Prioridad**, que es lo que pidio el usuario y coincide con el coste real:

| | Se hace en | Motivo |
|---|---|---|
| TEXTO | todos los idiomas, al crear | traducir es barato |
| IMAGEN | se comparte | la imagen no habla |
| VOZ | solo los marcados | cuesta por caracter |
| VIDEO | solo los marcados | lo mas caro con diferencia |

### 24.3 Donde vive cada traduccion

El idioma **principal NO se duplica**: sigue en los campos de siempre (`shot.narration`, `shot.titles`, `shot.voiceFile`). Los demas van en `shot.i18n[codigo]`. Asi un proyecto de un solo idioma queda byte a byte como antes y no hay migracion que hacer.

`versionPlano(shot, lang, principal)` resuelve cual toca. Es la unica funcion que sabe de esa asimetria; el resto del programa pide "la version en X" y no se entera.

### 24.4 La duracion cambia con el idioma

`buildTimeline(episode, lang)` calcula la linea de tiempo **por idioma**, porque la duracion de cada plano la marca su locucion y una frase no dura lo mismo en espanol que en aleman. El mismo episodio puede durar 10 s en un idioma y 15 en otro; comprobado en la prueba en frio.

El MP4 lleva el codigo en el nombre salvo el principal: `EP01_TITULO.mp4`, `EP01_TITULO.en.mp4`.

---

## 25. Lo demas que se ha anadido

### 25.1 Imagen de partida ("usar como base")

`generateShotImages({ base, instruccion })`. `base` puede ser `'seleccionada'` (la imagen que ya tiene el plano) o la ruta de cualquier material del proyecto, incluida una que subas en ese momento.

Con imagen de partida el prompt **cambia de naturaleza**: ya no describe una imagen nueva, es la instruccion de que hacerle a la que hay. Sin instruccion se asume "el mismo plano con el estilo de la serie".

En el proveedor de Gemini la imagen va **primero** en las partes del mensaje y el texto detras: asi el modelo la trata como material y el texto como orden. Los modelos de la familia `imagen-*` son de texto a imagen y no la mirarian, asi que con `base` se fuerza un modelo `gemini-*`.

### 25.2 "Mejorar con IA" en todo

`studio.mejorarConIA({ campo, usarActual })` cubre narracion, rotulos, prompt de imagen, prompt de video, escena y titulo. Un solo camino con una receta por campo (`MEJORAS`), en vez de una funcion por campo que se irian separando con el tiempo.

`usarActual: false` es "propon otra cosa": se le da el contexto del plano pero **no** el texto actual, para que no se limite a parafrasear. La propuesta se ensena antes de aplicarla — la IA acierta a menudo, pero perder un texto bueno por un boton es muy molesto.

### 25.3 Ampliar y rehacer episodios

- `ampliarEpisodio()` escribe planos NUEVOS al final. Se le pasa lo que ya hay para que no repita y enlace. Se reutiliza el parser del kit, asi que no hay dos gramaticas.
- `regenerarEpisodio()` rehace imagenes, voz y montaje de una pasada. **Respeta los planos fijados** (`locked`) por defecto: es donde el usuario ya decidio algo a mano.

### 25.4 Marca de agua / logotipo

Se compone en el mux final con `filter_complex` (no `-vf`: hay que mezclar dos flujos de video). El logo se escala a un **porcentaje del ancho**, asi que el mismo PNG vale para 16:9 y para 9:16.

La marca del EPISODIO manda sobre la del PROYECTO, para poder poner un patrocinador distinto en un episodio suelto. Si el fichero ya no existe se avisa y se monta sin el; si el filtro falla, el rescate parte de cero (el `-map [v]` del filtro roto no sirve).

### 25.5 Reiniciar el programa

En la version de escritorio **el servidor corre dentro del proceso de Electron**, asi que `process.exit()` cerraria el programa y no lo volveria a abrir. El boton usa `app.relaunch()` por IPC. En modo navegador si sale del proceso y sondea `/api/health` hasta que vuelve a responder, en vez de esperar un tiempo fijo.

Hay tambien un **Recargar proyectos** que solo vacia el cache en memoria: para cuando se copian proyectos a mano en la carpeta de datos.

### 25.6 Podcast

- Con **"generar siempre el podcast"** marcado, la version sonora se **reescribe con IA** en vez de derivarse quitando las lineas de imagen. Un guion de video sin sus imagenes deja frases que no se entienden ("aqui vemos...") y pierde los datos que iban en rotulos.
- `POST /episode/:n/podcast/desde-texto` convierte un documento subido —o texto pegado— en guion de podcast: frases mas cortas, siglas deletreadas, cifras escritas como se dicen, respetando el contenido.

### 25.7 Formatos

De 9 a **29**. Los nuevos: entrevista, noticia, resumen de libro, caso de estudio, receta, viaje, cuento infantil, corporativo, anuncio, testimonio, preguntas frecuentes, comparativa, historia personal, lista/top N, explicativo, meditacion, audiolibro, mini documental, trailer y resumen periodico. Cada uno con su `salida` para que la interfaz se autoconfigure.

---

## 26. Acotaciones de dialogo (`acotaciones.js`)

**El sintoma.** En los guiones de dialogo aparece `(Rie)`, `[suspira]`, `*baja la voz*`. Eso llegaba
tal cual a ElevenLabs y el locutor lo LEIA: se oia "parentesis rie".

**Por que.** El modelo por defecto (`eleven_multilingual_v2`) no entiende etiquetas de audio; para el
son texto normal. Las etiquetas (`[laughs]`, `[sighs]`) solo las actuan los modelos `*_v3`.

**La solucion.** Un modulo que separa lo que se DICE de lo que se HACE, y dos caminos segun el modelo:

| Modelo | Camino |
|---|---|
| `*_v3` | La acotacion se traduce a su etiqueta de audio y se antepone a la linea. El modelo la actua. |
| resto | Se QUITA del texto y se convierte en un delta sobre `voice_settings` de esa linea. |

Detalles que importan:

- **Tres formas** aceptadas: `(...)`, `[...]`, `*...*`. Cada IA que escribe guiones usa la suya.
- **Limite de 60 caracteres.** Un parentesis largo casi nunca es una acotacion: es texto del guion
  que hay que locutar (`Roma cayo en 476 (segun los manuales)`). Cortar por longitud + catalogo
  cerrado de senales evita comerse frases enteras.
- Los deltas de tono se **acumulan y se recortan** al rango valido. `speed` se limita a 0.7–1.2
  porque fuera de ahi ElevenLabs devuelve error de validacion.
- Una linea que es SOLO una acotacion se queda sin texto. Mandar cadena vacia a la API es un 400:
  se devuelve un MP3 de silencio del largo del gesto, generado con ffmpeg en memoria.
- `acotaciones.palabras()` sustituye al conteo crudo en `palabrasHabladas()`: una acotacion no se
  locuta, luego no ocupa tiempo, luego no puede contar para el presupuesto de palabras.

## 27. Cache de voz global (`cachevoz.js`)

**El sintoma.** Locutar el episodio para el VIDEO y despues exportar el PODCAST cobraba dos veces
exactamente el mismo texto con las mismas voces.

**Por que.** Cada camino guardaba su audio en su carpeta y con su nombre. Ninguno veia el del otro.
Habia ocho sitios distintos que locutaban y cada uno cacheaba a su manera (o no cacheaba).

**La solucion.** Una cache en el PROYECTO, enganchada en `providers.call('voice', ...)`, que es el
unico punto por el que pasan todas las locuciones. Poner el control en cada ruta era justo lo que
fallaba: siempre quedaba una sin enganchar.

La firma es `sha1(texto + voz + proveedor + modelo + idioma + ajustes redondeados)`.

- Los **ajustes se redondean a 2 decimales** antes de firmar. Sin eso, `0.5` y `0.5000000001`
  (que salen de sumar los deltas de las acotaciones) darian firmas distintas y no acertaria nunca.
- `previo` / `siguiente` **NO entran en la firma** a proposito: cambian la entonacion un pelo, pero
  incluirlos significaria que corregir una coma en el bloque 3 invalida tambien el 2 y el 4.
- Limpieza por **fecha de ultimo uso**, no de creacion: la sintonia que suena en veinte episodios
  tiene que sobrevivir aunque se grabara el primer dia.
- Si algo falla (sin proyecto abierto, sin permisos), se locuta y ya esta. La cache es un extra,
  nunca un requisito.

Se ve y se vacia desde la barra de Episodios (`GET /api/voz/cache`, `POST /api/voz/cache/vaciar`).

## 28. Traducir: el JSON que llegaba cortado

**El sintoma.** `La IA no devolvio un JSON valido al traducir. Empieza por: {`.

**Por que.** `translateMany` mandaba **12 bloques FIJOS** por llamada, contando bloques y no
contenido, con `maxTokens: 8000` fijo. En un documental un bloque son 30 palabras y no pasa nada;
en un podcast conversacional un bloque son 500, asi que doce bloques eran ~6000 palabras de entrada
y otras tantas de salida. El modelo cortaba la respuesta a mitad, el JSON llegaba **empezado pero
sin cerrar** —de ahi el "Empieza por: {"— y `JSON.parse` lo rechazaba entero, perdiendo tambien las
traducciones que SI estaban completas.

**Tres arreglos, en este orden:**

1. `repartirEnTandas()` mide en **palabras** (tope 900) ademas de en bloques (tope 12). Manda el
   limite que se alcance antes. Un bloque que por si solo pase del tope va en su propia tanda:
   partirlo descuadraria la correspondencia uno a uno.
2. `maxTokens` se calcula sobre la entrada (`palabras * 4.5 + 800`, techo 32000) en vez de ser fijo.
   Traducir ocupa mas que el original en casi todos los idiomas.
3. `leerJson()` tolerante: quita vallas ```json, extrae el primer `{...}`, y si sigue sin parsear
   **rescata por regex los pares `"clave": "valor"` que si estan cerrados**. Quien llama ve que
   faltan claves.

Y una red debajo: si faltan bloques, `traducirTanda()` **parte la tanda en dos y reintenta cada
mitad** (hasta 4 niveles). Repitiendo, cualquier bloque acaba yendo solo en su llamada, que es el
caso en el que es imposible que no quepa. Un bloque que aun asi falle se queda en el idioma original
y se avisa en el log, en vez de tumbar el episodio entero.

## 29. Varios kits en un proyecto: anadir episodios en vez de reemplazar

**El sintoma.** "Importar kit de otra IA" **reemplazaba** el proyecto en vez de anadir el episodio 2.

**Dos causas distintas:**

1. La ruta `/projects/importar-kit` **siempre creaba un proyecto nuevo** (`slug + Date.now()`).
2. Aunque no lo hiciera, `importProject` solo sabia leer UN kit: `localizarKit()` busca el mejor
   `.md` de todo el arbol y se queda con uno. Copiar un segundo kit en `guion/` habria hecho que
   uno de los dos guiones desapareciera.

**La solucion.**

- Cada kit se copia en **su propia subcarpeta** de `guion/` con una marca `_kit.json` que guarda su
  numero de episodio, el nombre y la carpeta de origen.
- `importProject()` mira si hay marcas. **Si no las hay, se comporta exactamente como antes**
  (`leerUnKit`): un kit normal viene repartido en subcarpetas (`01_YOUTUBE/`, `02_PODCAST/`) y
  trocearlo por carpetas romperia todos los que ya funcionan. Solo se parte con marcas explicitas.
- `unirKits()` junta los episodios resolviendo choques de numeracion: si el numero esta cogido, se
  pasa al primero libre. Perder un episodio por un choque es mucho peor que verlo renumerado.
- `renumerar()` cambia tambien el prefijo de los ids de plano (`ep02_s07`), que es lo que ata cada
  imagen y cada locucion a su plano.
- Un proyecto antiguo con los `.md` sueltos en `guion/` se **recoge** a su propia carpeta la primera
  vez que se le anade un segundo episodio (`recogerKitSuelto`), respetando su numeracion original.

**`numeroDesdeNombre()`** deduce el numero del nombre de carpeta: `EP02`, `T2E05`, `capitulo-3`,
`PARTE 7`, `episodio_12`. El separador se escribe a mano (`(?:^|[^A-Za-z0-9])`) y **no con `\b`**,
porque el guion bajo cuenta como letra: en `LA_OTRA_LINEA_EP02` no hay ningun limite de palabra
delante de `EP` y `\bEP` no encuentra nada — que es justo el nombre de carpeta de los kits reales.
`EP2026` se descarta por el tope de 300: es un ano, no un episodio.

Se deduce del **nombre de la carpeta y no de la cabecera del guion** a proposito: practicamente
todos los kits generados por IA empiezan por `# EPISODIO 1` aunque sean el septimo.

## 30. Borrar un episodio (`DELETE /api/episode/:n`)

Se lleva por delante tres cosas, y las tres hacen falta:

1. El episodio de `project.json`.
2. **La carpeta del kit que lo genero.** Sin esto la siguiente reimportacion lo resucita y parece
   que el borrado no ha funcionado.
3. Sus assets — **solo si se pide** (`?assets=1`). Por defecto se conservan: casi siempre se borra
   un episodio para volver a importarlo corregido, y rehacer treinta imagenes cuesta dinero.

Si el episodio venia de un kit suelto (proyecto de un solo episodio, sin marca), no se toca el
guion —borrarlo dejaria el proyecto sin nada— y se devuelve un `aviso` para decirlo.

## 31. "Se queda parado" en el montaje: no lo estaba, es que no informaba

**El sintoma.** El montaje se planta en `Plano 7/9 — 1.7 (image)` y no se mueve.

**La causa.** `run()` buscaba el avance con un regex sobre `time=` del stderr. Esa linea SOLO la
escribe ffmpeg con el nivel de log por defecto, y aqui se usa `-loglevel warning`: **el progreso no
llegaba nunca**. Dentro de un plano no habia ni una senal. En un documental daba igual —cada plano
son 8 segundos— pero un podcast conversacional montado en video tiene planos de tres y cuatro
minutos, y ahi la pantalla se queda quieta un cuarto de hora.

**Los arreglos:**

1. `-progress pipe:1 -nostats` en todas las llamadas. Escribe `clave=valor` en la salida estandar
   independientemente del nivel de log; se lee `out_time_us` y se traduce a porcentaje y a tiempo
   restante estimado. El buffer puede partir una linea en dos, de ahi el acumulador `resto`.
2. La etiqueta del plano lleva ahora su DURACION (`Plano 7/9 — 1.7 (image, 3:24)`), para que se vea
   de antemano que ese plano va a tardar.
3. **Vigilante de bloqueo.** El corte NO va por tiempo total —un plano puede tardar minutos de
   verdad— sino por tiempo SIN AVANZAR: si ffmpeg no emite nada en 4 minutos, se le mata y se dice
   que casi siempre es una imagen corrupta en ese plano. Antes no habia ningun timeout: se podia
   quedar colgado para siempre.

**El coste del Ken Burns: cuidado con medir a la resolucion equivocada.**

Primera medicion, a **1280x720**: 60 s tardaban 19,8 s con Ken Burns y 19,6 s sin el. Conclusion
—equivocada— "no cuesta nada, manda el codificador". A esa resolucion el filtro cabe de sobra en el
tiempo que tarda x264 y la diferencia se diluye.

Repetida a **1920x1080**, que es como se monta de verdad:

| Plano (1080p, medium, crf 19) | Con Ken Burns | Sin Ken Burns |
|---|---|---|
| 60 s | 30,9 s | 20,6 s |

Un **50 % mas**. La leccion: medir a la resolucion real, no a una comoda.

**El criterio para quitarlo no es la duracion, es la VELOCIDAD del movimiento.** Lo que se percibe
no es el zoom total sino cuanto cambia el encuadre por segundo. Un 16 % en 8 s son 2 %/s y se ve;
el mismo 16 % en 3 min y medio son 0,076 %/s y no lo ve nadie. Por debajo de
`MIN_ZOOM_POR_SEGUNDO = 0.15` el zoompan no aporta nada y cuesta ese 50 %, asi que se quita y se
dice en el log con el numero exacto.

Con el zoom por defecto el umbral cae en planos de mas de ~107 s. **En un documental no salta
nunca.** Salta en un podcast conversacional montado en video, donde cada bloque son tres o cuatro
minutos sobre una sola imagen — que es justo el caso donde el montaje se hacia eterno. Medido: un
plano de 210 s pasa de ~108 s a 72,5 s.

**Otra idea probada y descartada.** Codificar los segmentos intermedios (los que se recodifican
despues al quemar subtitulos) con `ultrafast` en vez de `veryfast`. Medido a 1080p: 60 s pasan de
31,5 s a 29,7 s (un 6 %), pero el temporal pasa de 3,9 MB a 21,6 MB. En un episodio de media hora
son 650 MB de temporales para ahorrar un minuto. No compensa.

## 32. Traducir: las tandas van en paralelo

Al pasar el reparto de lotes de "12 bloques" a "900 palabras" (ver el apartado 28) salen mas tandas
que antes, y se lanzaban una detras de otra. Cada tanda es una llamada independiente —no comparten
contexto— asi que encadenarlas solo servia para esperar.

Ahora van **de tres en tres**. Tres y no mas: por encima de eso los proveedores empiezan a devolver
429 y se tarda mas por los reintentos. Una tanda que falle del todo no tumba a las demas: esos
bloques se quedan en el idioma original y se avisa en el log.

## 33. Video: el catalogo de modelos (`videomodelos.js`)

Hasta la version 0.5.0 el precio del video era **uno por proveedor** (`costes.js`) y
el modelo un campo de texto libre sin ninguna pista. Eso escondia el mayor gasto
evitable de todo el programa: por animar **la misma imagen**, con el mismo prompt,
Veo 3.1 estandar cuesta 0,40 €/s y Veo 3.1 Lite 0,05 €/s. Ocho veces. Un episodio de
8 clips de 8 segundos pasa de 25,60 € a 3,20 € cambiando una cadena de texto que
nada en la pantalla invitaba a cambiar.

`server/videomodelos.js` es la tabla de verdad: **por modelo y por resolucion**.
Cada entrada lleva el proveedor que lo sirve, la **familia** (como se le habla), el
precio por segundo en cada resolucion, las duraciones que acepta y si genera audio.

De ahi beben cuatro sitios:

| Quien | Para que |
|---|---|
| `costes.js` | La estimacion previa usa el precio del MODELO, no el del proveedor, y si hay uno mas barato del mismo proveedor lo dice |
| `studio.js` | Escribe en el registro lo que va a costar el clip **antes** de pedirlo, y lo guarda en el plano (`costeEstimado`) |
| `providers/*.js` | Redondea la duracion pedida a una que ese modelo acepte, y elige el cuerpo de la peticion segun la familia |
| `public/app.js` | Ajustes ensena el precio por segundo junto a cada modelo y lo que sale un clip de 8 s con lo que hay puesto |

**Un modelo que no este en el catalogo no rompe nada**: se estima con el precio alto
del proveedor y se avisa de que es una estimacion. El campo sigue siendo libre.

### 33.1 `auto`: que la API elija el barato

El valor de fabrica de *Gemini · video* es **`auto`**. Con el, `resolverVeo()`
pregunta a `GET /v1beta/models` que modelos `veo-*` puede usar **esa clave** y se
queda con el primero de `VEO_PREFERENCIA` (Lite → Fast → estandar) que exista. La
lista se cachea una hora.

Asi el programa se pone al dia **solo**: cuando Google saque un Veo nuevo y lo
anada a la lista de la clave, aparece sin tocar codigo ni publicar version. Es la
misma idea que ya habia con los nombres de modelo como campo de texto, pero sin
tener que enterarse el usuario.

### 33.2 Los modelos caros de fabrica se cambian al arrancar

`config.migrate()` tenia ya una tabla de modelos RETIRADOS (`DEAD_MODELS`). Se le ha
anadido otra de modelos **caros de fabrica** (`VIDEO_CARO_DE_FABRICA`): si el ajuste
guardado es **exactamente** el que venia de serie en una version anterior —es decir,
si el usuario nunca lo toco— se cambia por el barato equivalente y se avisa por
consola. La comparacion es con `===` a proposito: lo que alguien haya elegido a mano
no se toca jamas.

    veo-3.1-generate-preview                        -> auto
    fal-ai/kling-video/v2/master/image-to-video      -> minimax/h3-max-turbo/image-to-video

### 33.3 Cada familia habla distinto

No hay un esquema de entrada comun, y el fallo tipico no da error: da un 422 que
solo se ve pagando. Lo que espera cada una:

| Familia | Duracion | Resolucion | Formato | Audio |
|---|---|---|---|---|
| **veo** (Gemini) | `durationSeconds` numero, solo 4 / 6 / 8 | `resolution` `720p`/`1080p`/`4k` | `aspectRatio` | siempre, no se puede apagar en esta API |
| **h3** (MiniMax) | `duration` **numero**, 5 a 15 | `resolution` `480P`/`768P` | solo en texto a video | si |
| **ltx** | `duration` **texto** de una lista cerrada | `resolution` `1080p`/`1440p`/`2160p` | — | `generate_audio` |
| **kling** | `duration` **texto**, `"5"` o `"10"` | — | `aspect_ratio` | mudo (los v3 cobran +50 % con audio) |
| **veofal** | `duration` `"8s"` | `resolution` | `aspect_ratio` | `generate_audio`, y **sin audio cuesta la mitad** |

`fal.entradaVideo()` monta el cuerpo de cada una y esta **exportada a proposito**:
`test-video.js` la comprueba entera sin red y sin gastar un centimo.

### 33.4 El video de fal va por COLA

`fal.run` es sincrono: la conexion se queda abierta hasta que el clip esta hecho.
Con Kling (dos o tres minutos) se cortaba por el camino y, como fal cobra por
peticion, el reintento **pagaba dos veces**. Ahora el video va por `queue.fal.run`:
devuelve un `request_id` al instante y se sondea el estado. Se informa del puesto en
la cola. La imagen y la musica siguen siendo sincronas porque tardan segundos.

### 33.5 Parametros que Veo retira, y el filtro de contenido

Dos cosas que aparecieron al probarlo de verdad contra la API el 7/9/2026, y que en
las dos el sintoma era una pantalla de error inutil:

1. **`negativePrompt` ya no existe en Veo 3.1.** La API responde
   `400 · "negativePrompt isn't supported by this model"`. Antes el negativo de las
   imagenes se heredaba al video y **dejaba muerto el boton de animar**. Ahora
   `postTolerante()` lee del mensaje que parametro sobra, lo quita y repite; un 400
   se contesta antes de generar nada, asi que reintentar no cuesta dinero. Es el
   mismo patron que ya usaba `grok.js`. El `prompt` y la imagen no se sacrifican
   nunca.
2. **El filtro de contenido bloquea por el AUDIO.** Veo devuelve `done: true`, sin
   video, con un `raiMediaFilteredCount` y el motivo *«we encountered an issue with
   the audio for your prompt»*. Lo que se veia era `Veo termino sin video utilizable`
   con 400 caracteres de JSON detras. Ahora `motivoFiltrado()` lo traduce a una frase
   con la solucion dentro. **Y esa llamada ya se ha cobrado**, asi que la pista tiene
   que llegar a la primera.

Por eso los clips se piden **mudos** por defecto (`geminiVideoAudio: 'no'`): el
montaje descarta el audio del clip de todas formas —el plano dura lo que dura la
locucion y el clip se repite en bucle— y ademas es lo que mas veces dispara el
filtro.

**Ojo con lo que se dice de vuelta.** La API de Gemini **no admite** `generateAudio`
(solo Vertex AI), asi que `postTolerante()` lo quita y el clip llega **con** banda
sonora aunque se pidiera mudo. Por eso devuelve tambien la lista de lo que quito: si
no, el programa anotaria «sin audio» en un fichero que lo lleva. Comprobado con
`ffprobe`: pista `aac` presente.

## 34. Aviso de version nueva (`actualizaciones.js`)

No hay actualizador automatico y no lo va a haber: `electron-updater` necesita
instaladores **firmados** y un servidor de actualizaciones; sin certificado, en
Windows salta el SmartScreen igual y en macOS ni arranca.

Lo que si se puede hacer sin nada de eso es preguntar a la API publica de GitHub
cual es la ultima release, compararla con la version que corre y ensenar un aviso
con el enlace en Ajustes. Una peticion cada seis horas, sin clave (GitHub admite 60
por hora sin autenticar), con ocho segundos de espera maxima. **Si no hay red o
GitHub no contesta, no se pinta nada**: un aviso de actualizacion no puede ser
motivo de que una pantalla no cargue.

La comparacion es por numero, no por texto: `0.10.0` es posterior a `0.9.0`.
