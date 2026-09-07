<div align="center">

# 🎬 Generador de Contenido

**Del libro (o de una idea) al vídeo de YouTube terminado, sin abrir un editor de vídeo.**

[![Licencia: AFL-3.0](https://img.shields.io/badge/Licencia-AFL--3.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A518.17-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Windows · macOS · Linux](https://img.shields.io/badge/Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-0078D4?logo=windowsterminal&logoColor=white)](#instalación)
[![Dependencias](https://img.shields.io/badge/dependencias-3-brightgreen.svg)](#cómo-está-hecho)
[![Local](https://img.shields.io/badge/tus%20claves-nunca%20salen%20de%20tu%20PC-success.svg)](#privacidad)

Escribe los guiones con IA, genera las imágenes, clona tu voz, y monta el episodio en MP4
con rótulos, subtítulos y capítulos. Todo en tu ordenador.

[Instalación](#instalación) · [Cómo funciona](#cómo-funciona) · [IAs que conecta](#ias-que-conecta) · [Documentación](#documentación)

**Español** · [English](README.en.md)

</div>

<div align="center">

![Cuatro planos de un episodio montado con el programa](docs/img/demo.gif)

**Esto no es un montaje de ejemplo: es un episodio real, entero, hecho con el programa.**
Guion escrito por IA, imágenes generadas, voz clonada y montaje automático.

### ▶ [Episodios completos en YouTube](https://www.youtube.com/@podcastElOcasoRomano)

</div>

---

## Hecho con esto

![Planos de cuatro episodios distintos](docs/img/muestras.jpg)

Cuatro episodios distintos de la misma serie. El **canal entero** —guiones, voz, imágenes y montaje— sale de este programa:
**[youtube.com/@podcastElOcasoRomano](https://www.youtube.com/@podcastElOcasoRomano)**

---

## Qué es

Una aplicación local (servidor Node + interfaz web) que cubre **toda la cadena de producción** de un canal de YouTube o un podcast:

```
     un libro · un PDF · un EPUB · un artículo · o solo un tema
                              ↓
                    ✍️  la IA escribe los guiones
              (vídeo + podcast + prompts de imagen y vídeo + biblia)
                              ↓
        🖼️ imágenes    🔊 tu voz clonada    🎬 clips    🎵 música
                              ↓
              🎞️  MP4 montado + SRT + capítulos de YouTube
```

No es un generador de vídeos de un clic. Es un **estudio**: en cada paso decides tú —eliges qué imagen de las tres que te propone, editas el prompt, regeneras lo que no te convence— pero no tocas una línea de tiempo ni ajustas un fotograma.

## La idea que lo hace funcionar

**La duración de cada plano la fija la locución.** El narrador tarda 43 segundos en decir su párrafo → ese plano dura 43 segundos más los silencios de entrada y salida. No hay que cuadrar nada a mano, y no se desincroniza: el desfase medido en un episodio de 7 minutos y medio es de **46 milisegundos**.

Y si no generas vídeo (que es, con diferencia, lo más caro), los planos **no se quedan quietos**: se les aplica un Ken Burns que lee la indicación de cámara del propio guion — «dolly-in» hace un acercamiento, «paneo de izquierda a derecha» un barrido, «tilt ascendente» sube. Gratis, y con el acabado de un documental de toda la vida.

---

## Instalación

### Opción A — Descargar la aplicación

Todo va dentro: **Node.js y ffmpeg incluidos**, no hay que instalar nada más.
Descarga de [Releases](../../releases) el que te toque:

| Sistema | Fichero | Notas |
|---|---|---|
| **Windows** | `GeneradorContenido-*-x64.zip` | **Empieza por este.** Descomprime y ejecuta `Generador de Contenido.exe`. Es el que menos problemas da con los antivirus |
| | `GeneradorContenido-*-x64.exe` | Instalador, con accesos directos |
| | `GeneradorContenido-portable-*.exe` | Un solo fichero, no instala nada |
| **macOS** | `GeneradorContenido-*-mac-arm64.dmg` | Apple Silicon (M1 y posteriores) |
| | `GeneradorContenido-*-mac-x64.dmg` | Intel |
| **Linux** | `GeneradorContenido-*-linux-x86_64.AppImage` | Vale en cualquier distribución. `chmod +x` y a correr |
| | `GeneradorContenido-*-linux-amd64.deb` | Debian, Ubuntu y derivadas |
| | `GeneradorContenido-*-linux-x64.tar.gz` | Descomprimir y ejecutar, sin instalar nada |

Las sumas `SHA256SUMS.txt` van en cada release, por si quieres comprobar que el fichero es el que se publicó.

#### macOS: «la aplicación está dañada»

No lo está. Firmar una aplicación de Mac cuesta **99 $ al año**, y sin firma macOS la pone en cuarentena. Se quita el marcaje con una orden:

```bash
xattr -cr "/Applications/Generador de Contenido.app"
```

#### Linux: el AppImage

```bash
chmod +x GeneradorContenido-*.AppImage
./GeneradorContenido-*.AppImage
```

Para que los rótulos y los subtítulos salgan con una tipografía decente, ten instaladas las DejaVu (`fonts-dejavu` en Debian/Ubuntu). El programa las usa solo en Linux, donde Georgia y Arial no vienen de serie.

Es una aplicación de escritorio normal: **su propia ventana, su icono y su menú**. Sin consola negra, sin navegador y sin escribir ninguna dirección. Node.js y ffmpeg van dentro.

> Windows SmartScreen avisará de que el programa no está firmado digitalmente (una firma cuesta cientos de euros al año). Pulsa **Más información → Ejecutar de todas formas**.

#### Si tu antivirus lo marca como amenaza

**Es un falso positivo, y aquí está la comprobación, no la promesa.** ESET, por ejemplo, borra el instalador y el portable acusándolos de `Backdoor.PHP/Webshell.NBV`.

Qué se comprobó en la máquina donde pasó, con el escáner de línea de comandos del propio ESET (`ecls.exe`):

| Qué se escaneó | Resultado |
|---|---|
| Código fuente (`server/`, `public/`, `electron/`) — 39 ficheros | **0 detecciones** |
| Build sin empaquetar (`win-unpacked`) — 77 ficheros, 610 objetos | **0 detecciones** |
| Instalador, portable y ZIP recién generados | **0 detecciones** |
| Búsqueda de `<?php`, `shell_exec`, `passthru(`, `base64_decode`, `eval($_` en el `.exe` y en el `app.asar` | **0 coincidencias** |
| Ficheros `.php` dentro de lo que se empaqueta | **ninguno** |

Es decir: el motor de firmas local dice que está limpio. El borrado venía con prefijo `@`, que en ESET marca **veredicto de LiveGrid (reputación en la nube)**, no de firma. Un ejecutable **autoextraíble, recién compilado y sin firmar** no tiene reputación, y el sistema lo agrupa con muestras maliciosas. El nombre «webshell» encaja con lo que el programa hace de verdad —levanta un servidor HTTP local y lanza `ffmpeg`—, que es también la definición técnica de un webshell.

Qué puedes hacer, de menos a más:

1. **Usa el ZIP.** No es autoextraíble, así que no dispara la heurística. Descomprime donde quieras y ejecuta el `.exe` de dentro.
2. **Compílalo tú** (Opción B). Si no te fías de un binario, y haces bien, el código está entero aquí.
3. **Añade una exclusión** para la carpeta del programa, si decides fiarte del binario.
4. **Reporta el falso positivo** a tu antivirus. Con ESET: `samples@eset.com` con asunto *False Positive*, adjuntando el fichero en un ZIP con contraseña `infected` y el SHA-256. Suelen corregirlo en 24-48 h y beneficia a todo el mundo.

La solución de fondo es un **certificado de firma de código** (200-400 €/año). Sin él, cualquier ejecutable nuevo de Windows arranca con reputación cero.

### Opción B — Desde el código

```bash
git clone https://github.com/ecomyseo/generador-de-contenido.git
cd generador-de-contenido
npm install
npm start          # abre la aplicación de escritorio
```

Requiere Node.js ≥ 18.17. `ffmpeg` se instala solo como dependencia npm.

```bash
npm run server     # solo el motor, para usarlo desde el navegador
npm run doctor     # comprueba ffmpeg, claves y guiones
npm test           # las pruebas, sin gastar API

npm run build        # compila para Windows
npm run build-mac    # para macOS
npm run build-linux  # para Linux
```

> **Cada sistema se compila en su propio sistema.** El instalador de macOS
> necesita `hdiutil`, que solo existe en macOS, y `ffmpeg-static` descarga
> únicamente el binario de la máquina donde se instala. Para no necesitar los
> tres ordenadores está [`.github/workflows/build.yml`](.github/workflows/build.yml):
> empujas una etiqueta `v*` y GitHub compila los tres y prepara la release.

La misma interfaz sirve para los dos modos: dentro de la aplicación de escritorio usa los **diálogos nativos de Windows**; en el navegador cae a los del navegador.

### Configurar las claves

```bash
copy .env.example .env      # en Linux o macOS: cp .env.example .env
```

Abre el `.env` y rellena **solo las que vayas a usar**: ninguna es obligatoria y el programa
arranca sin ninguna. También se pueden pegar desde **Ajustes** dentro de la aplicación, sin
tocar ficheros.

`.env` está en el `.gitignore`. **Este repositorio no lleva ninguna clave**, y la API del
programa nunca devuelve el valor de una clave: solo si existe o no.

### Qué no viene en el repositorio, a propósito

| Ruta | Por qué |
|---|---|
| `.env` | Claves de API. Copia `.env.example` y rellénalo tú. |
| `data/` | Tus proyectos, tus ajustes y tus grabaciones de voz. Se crea sola al arrancar, con los valores por defecto de `server/config.js`. |
| `output/` | Los MP4 montados. |
| `media/` | Material generado. |
| `dist/` | Compilados. Los genera `npm run build`. |

Un clon recién hecho arranca y funciona: `npm install && npm start`, y a poner claves.


---

## Cómo funciona

### 1 · Crear la serie

![La pantalla de crear una serie](docs/img/ui/01-crear.jpg)

Pestaña **Crear**. Eliges de dónde sale el contenido:

| Fuente | Qué hace |
|---|---|
| **Un tema** | La IA escribe la serie desde su propio conocimiento |
| **Un fichero** | PDF, DOCX, EPUB, TXT, MD, HTML, RTF |
| **Texto pegado** | Un artículo, unas notas, un capítulo |
| **Una dirección web** | Blog, ficha de producto, artículo. Se limpia el menú y los banners… **y se usan las fotos de la propia página** |
| **Una carpeta de módulo** | Lee la documentación de un programa y escribe su vídeo de ayuda |

Y qué quieres que sea: **documental**, **vídeo de YouTube**, **videoensayo**, **podcast narrativo**, **curso**, **vídeo corto vertical** (TikTok · Reels · Shorts), **vídeo de producto**, **manual de un programa** o **ficción sonora**. Más el número de episodios, la duración, el idioma, el público y el tono.

**Cada formato se autoconfigura**: orientación, resolución, duración típica, subtítulos y ritmo de corte. La duración se pide en **segundos**, y el programa calcula cuántas palabras caben de verdad —descontando el silencio de cada corte— para que un TikTok de 21 s dure 21 s y no 31.

#### Las fotos salen de la web, no de la IA

Cuando la fuente es una URL, los planos usan las **fotos reales de esa página**. Para una ficha de producto es la diferencia entre un vídeo que sirve y uno que no.

Y antes de escribir nada, **la IA mira cada foto**. El texto alternativo suele estar vacío —en la prueba con Wikipedia lo estaba en las 22 imágenes—, así que sin verlas escribiría a ciegas. Con visión sabe que la foto 4 es *«un científico con bata blanca examinando una placa de Petri»*, elige cuál va en cada plano y **narra lo que se ve en ella**. Lo que la vista reconoce como logo o banner se descarta. Solo lo que no existe en la página se genera con IA.

La IA genera el kit completo:

```
00_README_KIT.md          índice
01_GUION_YOUTUBE.md       guion de vídeo con marcadores
02_GUION_PODCAST.md       versión sonora
03_PROMPTS_IMAGENES.md    prompts de imagen por plano
04_PROMPTS_VIDEOS.md      prompts de vídeo + movimiento de cámara
05_BIBLIA_PRODUCCION.md   tono, estilo, voz, música, pipeline
```

Un libro entero no se manda de golpe: se resume por partes, luego se diseña la escaleta, y después se escribe episodio a episodio. Los PDF se envían tal cual al modelo (Gemini y Claude los leen mejor que cualquier extractor).

> **Ya tienes tus guiones escritos?** Perfecto. Ponlos en el formato de marcadores (`[VOZ]`, `[IMAGEN IA]`, `[RÓTULO]`, `[MÚSICA]`, `[ESCENA]`) y pulsa *Importar*. El generador es opcional.

### 2 · Tu voz

![La pantalla de grabar tu voz, con los cinco párrafos](docs/img/ui/02-mi-voz.jpg)

Pestaña **Mi voz**. Grabas cinco párrafos desde el navegador —están escritos a propósito para cubrir registros distintos: narración neutra, preguntas, cifras, tensión y cierre cálido— y el programa crea una **voz clonada tuya** en ElevenLabs que locuta toda la serie.

Con 60 segundos funciona; con 2–3 minutos queda notablemente mejor.

### 3 · Producir

Pestaña **Editor**. Los botones van numerados en el orden correcto:

```
1 · Imágenes → 1b · Ampliar (Magnific) → 2 · Voz → 3 · Animar → 4 · Música → 5 · MONTAR
```

- **Imágenes** — 3 variantes por plano; eliges la que quieras con un clic.
- **Ampliar** — Magnific Upscaler. Importa más de lo que parece: el Ken Burns hace zoom sobre la imagen fija, y sin resolución de sobra ese zoom se ve blando. También hay **reiluminar** e **igualar estilo** (impone el look de un plano aprobado sobre el resto, para que la serie case).
- **Voz** — locuta cada plano. Aquí es donde se fija el ritmo real del episodio.
- **Animar** — *opcional*. Convierte la imagen en un clip de 5–8 s. Los labios se sincronizan solos: ver abajo.
- **Música** — lecho instrumental que baja solo cuando habla el narrador (*ducking* por cadena lateral).
- **Montar** — MP4 1920×1080 + `.srt` + capítulos + `.ass` de rótulos.

### 👁 Previo: verlo antes de montarlo

Montar un episodio de 200 planos son horas. Solo para ver si una imagen pega con lo que se dice encima, no compensa.

El **Previo** enseña cada plano a pantalla completa con su locución sonando, y **no codifica nada**: es instantáneo. Como cada plano dura lo que dura su audio —el mismo criterio que usa el montaje— **el ritmo que ves ahí es el que va a salir**.

Espacio pausa, ← → se mueven, Esc cierra.

### Varias imágenes en un mismo plano

Un bloque de narración largo sobre una sola foto se hace pesado. **Ctrl+clic** en las miniaturas añade imágenes a la secuencia del plano y se funden entre sí. El plano dura lo mismo: se reparte entre las que tenga.

### Antes de montar, avisa

Al darle a montar, revisa el episodio y **para** si hay planos sin imagen, imágenes generadas pero sin elegir, o texto sin locutar. Puedes confirmar y montar igual —para ver cómo va un episodio a medias es lo normal— pero ya no descubres después de ocho horas que catorce planos salieron en negro.

### Los labios, que es donde se nota el truco

Los modelos de vídeo, en cuanto ven una cara, la ponen a hablar. Siempre. Y en un documental la voz es de un **narrador que no está en pantalla**, así que lo que salía era un romano moviendo la boca sin decir nada, descuadrado con una voz que no es suya. Da el pego medio segundo y luego canta muchísimo.

El guion ya sabe quién habla en cada bloque, así que basta con decírselo al modelo:

| En el guion | Qué se le pide al modelo de vídeo |
|---|---|
| `[VOZ]` sin nombre, o `[VOZ:NARRADOR]` | Voz en off: **todas las bocas cerradas y quietas.** La cara vive por los ojos, el parpadeo y la respiración |
| `[VOZ:BRUNO]` | Labios, mandíbula y lengua **sincronizados con la frase literal de Bruno**, en el idioma del audio |

Y cuando hablan dos, solo mueve la boca el que tiene el turno: el otro escucha con la boca cerrada.

Se apaga en **Ajustes → Estilo → Movimiento de labios** si prefieres el comportamiento de antes.

---

## Subtítulos con la palabra resaltada

Lo que funciona en vertical: se ve marcada la palabra que se está diciendo, y eso retiene bastante mejor que un bloque de texto quieto. El `.srt` normal sigue saliendo aparte para subirlo a YouTube.

> La sincronía es **aproximada**: se calcula por la longitud de cada palabra, no escuchando el audio. Para seguir la frase con la vista va de sobra; para doblaje no valdría.

Y los **rótulos tienen seis diseños** —documental, noticias, minimal, impacto, manuscrito, técnico—, cada uno con su fuente, color, tamaño y posición.

## Careta, cierre y zona segura

Pones un MP4 delante y otro detrás, y se adaptan solos a la resolución y los fotogramas del episodio. **Opcionales.**

Y los rótulos se apartan de donde las apps ponen su interfaz: en vertical, TikTok se come alrededor del 20 % de abajo y YouTube el 10 % de arriba.

## Buscar y reemplazar

**Ctrl+F.** Por toda la narración, los rótulos, los prompts y las notas. El reemplazo se prueba antes de aplicarse y **avisa de los planos que ya tienen la voz grabada**: cambiar el texto no cambia el audio, y esos hay que volver a locutarlos.

## El sonido sale al nivel de YouTube

Sin tocar nada. Las plataformas **normalizan todo** lo que subes a unos -14 LUFS: si tu episodio va mas bajo, te lo suben y con el sube el ruido de fondo; si va mas alto, te lo bajan y pierde pegada. Ahora sale ya en su sitio, que suena mejor que dejar que lo hagan ellos.

Y el Ken Burns **acelera y frena** en vez de arrancar de golpe y parar en seco, que es como se mueve una camara de verdad.

## Borrador rapido

Monta el episodio **de verdad** pero a resolucion baja y a toda velocidad: en las pruebas, mas del doble de rapido. Dura exactamente lo mismo que el montaje bueno, asi que el ritmo que ves es el que va a salir.

## Remontar cuesta segundos, no horas

Cambias la imagen de un plano y vuelves a montar: **solo se rehace ese plano**. Un segmento es determinista —sale de unas imágenes, una duración, una cámara y unos ajustes— así que se guarda una huella de esas entradas y, si nada ha cambiado, se reaprovecha.

Y si el montaje se corta a medias, al volver **sigue donde estaba**: el progreso se anota cada diez planos, no al final, que es justo el caso que duele.

Además **te dice cuánto va a tardar** antes de empezar. La primera vez es a ojo y lo avisa; después el número sale de lo que tardaron tus propios montajes.

### Y avisa de los planos que se van a hacer eternos

Más de 90 segundos sobre una sola imagen fija es una foto quieta minuto y medio: pasados los ~107 s el Ken Burns es tan lento que ni se percibe. La revisión previa te los señala, y ahora tiene arreglo — repartir el plano entre varias imágenes.

### Ritmo

**Ajustes → Montaje → Ritmo** multiplica los silencios que rodean la voz: *ágil* para redes, *pausado* para documental narrado, *solemne* para dejar mucho aire. Es lo que más cambia la sensación del episodio. Un plano concreto puede llevar los suyos y mandan sobre esto.

## Que no tarde ocho horas

Un capítulo de 200 planos llegó a tardar **ocho horas**. Medido dónde se iba el tiempo, salieron tres cosas:

**El codificador estaba escrito a mano** — todo pasaba por `libx264 -preset medium`, que es excelente y también lo más lento. Pero ffmpeg trae compilados NVENC, Quick Sync y AMF **siempre**, estén o no la tarjeta y el driver, así que no basta con mirar la lista: hay que probarlos. Eso hace ahora al arrancar, y elige el mejor que funcione de verdad.

Medido con `scripts/bench-codec.js` sobre 6 s de documental a 1080p, en un portátil Intel m3 de dos núcleos:

| Codificador | Tiempo | VMAF |
|---|---|---|
| `h264_qsv` (GPU Intel) | **2,2 s** | 94,8 |
| `h264_mf` | 3,8 s | 93,5 |
| `libx264 -veryfast` | 6,9 s | 93,8 |
| `libx264 -medium` ← *lo de antes* | **20,6 s** | 96,3 |

VMAF es la métrica de Netflix: 95+ es indistinguible, 90+ muy bueno. **La GPU es 9,4 veces más rápida perdiendo punto y medio que nadie ve.**

**Los planos se montaban de uno en uno** — con 200 planos, la máquina se pasaba horas con un solo núcleo ocupado. Ahora van varios a la vez, con el límite puesto por los núcleos y, si se codifica por GPU, por cuántas sesiones admite la tarjeta: pasarse de ahí hace que las de más fallen a media faena.

**El desenfoque del fondo se recalculaba en cada fotograma** — 1.800 veces por plano, sobre una imagen fija, con resultados idénticos. Ahora una sola vez: 28,2 s → 14,0 s.

Los tres se multiplican. En **Ajustes → Montaje** te dice qué ha encontrado en tu máquina.

## IAs que conecta

| Tarea | Proveedores | Recomendado |
|---|---|---|
| **Guiones y prompts** | Claude · Gemini · OpenAI · Grok | Claude |
| **Imágenes** | Gemini · **Grok Imagine** · Freepik (Mystic) · fal.ai (Flux) · Replicate · OpenAI | Gemini |
| **Ampliar / reiluminar / estilo** | **Magnific** (Freepik) | Magnific |
| **Vídeo** | Gemini (**Veo 3.1** Lite/Fast/estándar) · fal.ai (**MiniMax H3**, LTX, Kling, Veo) · **Grok Imagine** · Replicate · Freepik | Veo 3.1 Lite o MiniMax H3 Max Turbo |
| **Voz y clonado** | **ElevenLabs** · OpenAI TTS · Gemini TTS | ElevenLabs |
| **Música** | ElevenLabs Music · Replicate · fal.ai | ElevenLabs |

![Ajustes: las claves de API, una por servicio](docs/img/ui/03-ajustes.jpg)

Se elige proveedor **por tarea** en Ajustes. **Ninguna clave es obligatoria**: funciona con las que tengas. Las claves viven en un `.env` local y no salen de tu ordenador.

Los nombres de modelo y las rutas de API son **campos de texto editables**. Cuando un proveedor renombra un modelo o mueve un endpoint —y lo hacen a menudo— se corrige en Ajustes sin tocar el código.

---

## Cuánto cuesta

Para una serie de 10 episodios:

| Concepto | Coste orientativo |
|---|---|
| Guiones (IA de texto) | céntimos |
| Imágenes (3 variantes × ~8 planos × 10 eps) | unos pocos euros |
| Voz en off + clonado | plan mensual de ElevenLabs (~5–22 €) |
| Música | céntimos |
| **Vídeo generativo** | **decenas de euros por episodio** |

> El vídeo cuesta más que todo lo demás junto. **Monta primero con Ken Burns, míralo, y anima solo los 2–3 planos que de verdad lo pidan.** El tráiler es donde mejor se aprovecha.

Pon límites de gasto en la consola de cada proveedor. Es la única red de seguridad real.

---

## Documentación

| Documento | Para quién |
|---|---|
| [Manual de usuario](docs/01_MANUAL_USUARIO.md) | De cero a episodio publicado |
| [Documentación técnica](docs/02_DOC_TECNICA.md) | Arquitectura, API, motor de montaje |
| [Guía de IAs y altas](docs/03_GUIA_IAS_Y_ALTAS.md) | Qué contratar y cómo registrarse |

---

## Cómo está hecho

```
server/
  index.js       arranque Express
  config.js      .env + ajustes + rutas (modo desarrollo y modo .exe)
  generator.js   fuente → escaleta → guiones (el kit completo)
  extract.js     PDF/DOCX/EPUB/TXT → texto (lector ZIP propio, sin dependencias)
  web-read.js    una URL → Markdown limpio, con sus imágenes reales
  labios.js      sincronía labial: quién habla en cada plano y quién calla
  codecs.js      qué sabe codificar esta máquina (los prueba de verdad)
  revision.js    si el episodio está listo, antes de gastar horas
  cachemontaje.js no rehacer los planos que no han cambiado
  estimar.js     cuánto va a tardar, medido de tus montajes anteriores
  rotulos.js     diseños de rótulo y subtítulos con resalte
  buscar.js      buscar y reemplazar por todo el episodio
  costes.js      cuánto va a costar, antes de darle al botón
  parser.js      markdown con marcadores → episodios y planos
  project.js     estado en disco, multi-proyecto, gestión de material
  studio.js      operaciones de producción y orquestación del montaje
  ffmpeg.js      Ken Burns, concatenado, mezcla con ducking, rótulos ASS, SRT
  voices.js      grabación, limpieza de audio y clonado de voz
  jobs.js        cola en segundo plano con progreso por SSE
  routes.js      API HTTP
  providers/     gemini · claude · openai · grok · elevenlabs · freepik · fal · replicate
public/          interfaz (HTML + JS sin framework, sin build)
```

Tres dependencias: `express`, `ffmpeg-static`, `ffprobe-static`. Nada más.

**Añadir un proveedor** = un fichero en `providers/` que exporte `{id, name, caps, ...métodos}` y una línea en el registro.

## Pruebas

```bash
npm run doctor            # entorno, claves y parseo de guiones
node test-labios.js       # 62 comprobaciones: sincronía labial por proveedor y alta de Grok
node test-montaje.js      # 117 comprobaciones
node test-buscar.js       # 19 de buscar/reemplazar y estimación de coste
npm run comprobar-ui      # carga la interfaz en Electron y busca errores: duración exacta, encajes, cámara, varias imágenes,
                          #   codificadores y revisión previa
node scripts/bench-codec.js tu-video.mp4   # qué codificador conviene en TU máquina
node test-render.js 1     # monta un episodio con material sintético, sin gastar API
```

`test-render.js` fabrica imágenes y locuciones con ffmpeg, monta el episodio completo y **falla si el desfase de sincronía supera 0,5 s**. Es la prueba de regresión del motor de montaje.

## Privacidad

- El servidor escucha solo en `127.0.0.1`. No es accesible desde la red.
- Las claves están en `.env` (en `.gitignore`). La API nunca devuelve su valor, solo si existe.
- **Nada se ejecuta solo.** No hay tareas programadas ni reprocesado automático: cada llamada de pago sale de un clic tuyo.
- Tus grabaciones de voz se quedan en `data/voz/`. Solo se envían a ElevenLabs cuando pulsas *Crear mi voz clonada*.

---

## Contribuir

Los fallos y las ideas van a [Issues](../../issues); hay plantilla para cada cosa.

Si mandas un *pull request*:

- **Sin dependencias nuevas.** Son tres a propósito, y la gracia está justo ahí. Si algo se
  puede hacer con el Node de serie, se hace con el Node de serie.
- **Un proveedor nuevo** = un fichero en `server/providers/` que exporte
  `{ id, name, caps, ...métodos }`, más una línea en el registro de `providers/index.js`.
  No hay que tocar nada más.
- **Antes de abrir el PR**, pasa las dos pruebas:
  ```bash
  npm run doctor
  node test-render.js 1
  ```
  La segunda falla sola si el desfase de sincronía se pasa de 0,5 s.
- **Nunca subas un `.env`**, ni una clave, ni una ruta tuya de disco.

## Quién lo hace

Lo escribe **Ecom Experts**. Si te dedicas al comercio electrónico,
el otro sitio donde ando es [gmartos.es](https://gmartos.es): módulos, tutoriales y
ayuda para **PrestaShop en español**. No tiene que ver con esto, pero por si te sirve.

El canal donde se ve el resultado: [youtube.com/@podcastElOcasoRomano](https://www.youtube.com/@podcastElOcasoRomano).

## Licencia

[AFL-3.0](LICENSE) · *Ecom Experts*

Las herramientas de IA que conecta tienen sus propios términos y precios. Este programa no incluye ninguna clave ni crédito.
