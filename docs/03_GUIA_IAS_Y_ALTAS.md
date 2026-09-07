# GUÍA DE IAs — qué contratar, para qué, y cómo darse de alta

Guía práctica para decidir dónde gastar y dónde no. Los precios son **órdenes de magnitud** para presupuestar: cámbianlos cada pocos meses, así que confirma siempre en la web del servicio antes de cargar saldo.

---

## 1. Resumen: qué IA hace qué

| Tarea | Recomendado | Alternativa | Coste relativo |
|---|---|---|---|
| **Imágenes** | Google · **Gemini 3 Pro Image** | **Grok Imagine**, Freepik (Mystic), fal.ai (Flux), OpenAI | bajo |
| **Vídeo** | Google · **Veo** | **Grok Imagine**, fal.ai / Replicate (Kling) | **muy alto** |
| **Voz en off** | **ElevenLabs** | OpenAI TTS, Gemini TTS | medio |
| **Música** | **ElevenLabs Music** | Replicate (MusicGen), fal.ai | bajo |
| **Texto y prompts** | **Claude** | Gemini, OpenAI | muy bajo |
| **Ampliar / retocar imagen** | **Magnific** (Freepik) | — | bajo |
| **Clonar tu voz** | **ElevenLabs** | — | plan de pago |

**Si solo vas a dar de alta una cosa: Google AI Studio.** Con esa única clave tienes imágenes, vídeo y texto.

> ⚠️ **Aviso importante sobre Google.** La capa gratuita cubre el texto, pero **los modelos de imagen y de vídeo exigen facturación activada** en tu proyecto de Google Cloud. Sin ella recibirás un error 429 de cuota. Entra en <https://aistudio.google.com/apikey> → *Set up Billing* y asocia una tarjeta.
>
> Además, `imagen-4.0-*` **ya no se sirve a cuentas nuevas**: los modelos de imagen vigentes son `gemini-3-pro-image` (calidad) y `gemini-3.1-flash-image` (más barato). El programa migra el ajuste automáticamente.

**Si vas a dar de alta dos: Google + ElevenLabs.** La voz es lo que separa un documental de una presentación de PowerPoint, y ahí ElevenLabs está claramente por delante.

---

## 2. Google AI Studio — Gemini · Imagen · Veo

**Cubre:** imágenes (Gemini 3 Image), vídeo (Veo), texto (Gemini), voz (Gemini TTS).

### Alta
1. Entra en <https://aistudio.google.com/apikey> con tu cuenta de Google.
2. **Create API key** → elige o crea un proyecto de Google Cloud.
3. Copia la clave (`AIza...`) y pégala en Ajustes → `GEMINI_API_KEY`.

### Capa gratuita
Hay cuota gratis con límites de peticiones por minuto, suficiente para probar el sistema entero. **Veo y los modelos de imagen de más calidad exigen facturación activada.** Para eso: menú → *Get API key* → *Set up Billing*, y asocia una tarjeta al proyecto de Google Cloud.

### Orden de magnitud
- Imagen: **céntimos por imagen**. Un episodio de 8 planos × 3 variantes ≈ 24 imágenes: calderilla.
- Vídeo: **de 0,32 € a 3,20 € por clip de 8 segundos**, según el modelo. Aquí se va el presupuesto — ver §7.

### Modelos
- **Texto:** `gemini-flash-latest` *(por defecto)* · `gemini-3-flash-preview` · `gemini-3-pro-preview` · `gemini-flash-lite-latest`
- **Imagen:** `gemini-3-pro-image` *(por defecto, mejor calidad)* · `gemini-3.1-flash-image` *(más barato)* · `gemini-2.5-flash-image`
- **Vídeo:** `auto` *(por defecto: pregunta a Google y coge el Veo más barato que tenga tu clave)* · `veo-3.1-lite-generate-preview` *(0,05 €/s)* · `veo-3.1-fast-generate-preview` *(0,10 €/s)* · `veo-3.1-generate-preview` *(0,40 €/s)*
- **Resolución de vídeo:** `720p` *(por defecto, la barata)* · `1080p` · `4k` *(no existe en Lite)*
- **Audio de los clips:** `no` *(por defecto)*. Veo genera banda sonora, pero el montaje la descarta porque el clip se repite en bucle para cubrir la locución. Pedirlo mudo evita además el rechazo más frecuente del filtro de Google: «we encountered an issue with the audio for your prompt».
- **Voz:** `gemini-2.5-flash-preview-tts` · `gemini-2.5-pro-preview-tts`

Todos son **campos de texto** en Ajustes → Modelos, porque Google los renombra con frecuencia. Si recibes «modelo no encontrado», consulta el nombre vigente en <https://ai.google.dev/gemini-api/docs/models> y pégalo ahí. No hace falta tocar código.

- Imagen: **céntimos por imagen**.

---

## 3. ElevenLabs — la voz del narrador

**Cubre:** voz en off, música instrumental, efectos de sonido.

### Alta
1. <https://elevenlabs.io> → *Sign up*.
2. Perfil (arriba a la derecha) → **API Keys** → *Create API Key*.
3. Pégala en Ajustes → `ELEVENLABS_API_KEY`.

### Planes
- **Gratis:** unos 10.000 caracteres al mes. Da para menos de un episodio (los guiones rondan los 5.500 caracteres… por episodio contando los diez, unos 55.000 en total). Sirve para elegir voz.
- **Starter (~5 €/mes):** ~30.000 caracteres. Un par de episodios.
- **Creator (~22 €/mes):** ~100.000 caracteres. **Este es el plan de esta serie**: cubre los 10 episodios de la temporada con margen para regenerar.

### Cómo elegir la voz
En Ajustes → Voz en off → *Cargar voces de ElevenLabs*, y escucha las previsualizaciones. Busca lo que pide la biblia (§4): **grave, cálida, autoridad tranquila, español de España o neutro**. Filtra por `narration` o `documentary` en las etiquetas.

Ajustes de la biblia, ya puestos por defecto: Estabilidad 0.50 · Similitud 0.75 · Estilo 0.10 · Velocidad 0.95.

### ⚠️ Permisos de la clave (el fallo nº1)

Al crear una clave, ElevenLabs deja **restringir** lo que puede hacer («Restrict Key»). Si la creas restringida y no activas lo que toca, todo falla con mensajes crípticos del tipo *«missing the permission create_instant_voice_clone»* — y **no es un problema de plan**, es de la clave.

Activa en <https://elevenlabs.io/app/settings/api-keys> → lápiz de tu clave → *Restrict Key*:

| Para | Activa |
|---|---|
| Ver el catálogo de voces | `Voices → Read` |
| **Clonar tu voz** | `Voices → Write` |
| **Locutar el guion** | `Text to Speech → Access` |
| Música de fondo | `Music Generation → Access` |
| Efectos de sonido (opcional) | `Sound Effects → Access` |

**Lo más simple: crea una clave nueva y no restrinjas nada.**

### Clonar tu propia voz

El programa lo hace por ti: pestaña **Mi voz**, grabas cinco párrafos y pulsa *Crear mi voz clonada*. Es la opción más distintiva para un canal — tu voz, pero sin tener que locutar diez episodios.

- Necesita **plan de pago** (Starter, ~5 €/mes, ya lo incluye).
- Con 60 s de grabación funciona; con 2–3 minutos queda notablemente mejor.
- **Solo tu voz, o la de alguien que te haya dado permiso por escrito.** Clonar la voz de un tercero sin consentimiento es ilegal en la mayoría de países y viola los términos de ElevenLabs.

### Música
`music_v1` genera lechos instrumentales por prompt. Suficiente para el fondo. Si buscas un **tema principal** memorable, Suno o Udio dan mejor resultado — no tienen API pública estable, así que se generan en su web y se suben con el botón *Subir* del programa.

---

## 4. Anthropic Claude — el cerebro de texto

**Cubre:** mejorar prompts de imagen y vídeo, escribir prompts de animación, generar título, descripción y etiquetas de YouTube.

### Alta
1. <https://console.anthropic.com> → *Sign up*.
2. **Settings → API keys → Create Key**.
3. Carga saldo en *Billing* (mínimo unos 5 $, dan para muchísimo).
4. Pégala en Ajustes → `ANTHROPIC_API_KEY`.

### Coste
**Céntimos por toda la temporada.** Es la clave más barata y la que más calidad aporta por euro: reescribir un prompt flojo cuesta menos de un céntimo y te ahorra generar imágenes que no vas a usar.

---

## 4b. Freepik / Magnific — el "todo en uno"

**Magnific es de Freepik** desde que lo compró: una sola clave da acceso a todo.

**Cubre:** Magnific **Upscaler** (subir resolución y detalle), **Relight** (reiluminar), **Style Transfer** (mismo estilo en toda la serie), **Mystic/Flux** (generación de imagen) y **Kling** (imagen a vídeo).

### Alta
1. <https://www.freepik.com/api> → *Get started*.
2. Panel de desarrollador → **API Keys** → crear clave.
3. Pégala en Ajustes → `FREEPIK_API_KEY`.

Se paga por créditos, incluidos en algunos planes de Freepik y comprables aparte.

### Por qué importa aquí el Upscaler

Es la mejora de calidad con mejor relación esfuerzo/resultado de todo el programa. El efecto **Ken Burns hace zoom sobre la imagen fija**: si la imagen no tiene resolución de sobra, ese zoom se ve blando y el vídeo entero parece barato. Pasar los planos elegidos por el upscaler antes de montar cambia por completo el acabado, y cuesta céntimos comparado con generar vídeo.

- **2x** basta para 1080p. **4x** si vas a 4K.
- **Creatividad 0** = fiel al original. Súbela solo si quieres que se invente detalle.

### Igualar estilo

El problema clásico de una serie hecha con IA es que los planos no parecen de la misma mano. *Igualar estilo* impone el look de un plano ya aprobado sobre los demás. Es más fiable que repetir el mismo sufijo de prompt.

### Si algo devuelve 404

Freepik reorganiza sus endpoints cada cierto tiempo. Las rutas son **campos de texto** en Ajustes → Magnific → *Rutas de la API*. Consulta la ruta vigente en <https://docs.freepik.com> y corrígela ahí; no hace falta tocar el programa.

---

## 5. OpenAI — alternativa

**Cubre:** imágenes (`gpt-image-1`), voz (`gpt-4o-mini-tts`), texto.

### Alta
1. <https://platform.openai.com/api-keys> → *Create new secret key*.
2. Carga saldo en *Billing* (hace falta: no hay capa gratuita de API).

**Cuándo usarlo:** `gpt-image-1` respeta muy bien las instrucciones complejas y es el único que escribe texto legible dentro de la imagen — útil para la **tarjeta de título** del plano 1.2 de cada episodio. Su TTS es correcto y barato, pero por debajo de ElevenLabs en español.

---

## 5b. Grok Imagine (xAI) — imagen y vídeo con una clave que quizá ya tienes

Si ya usas Grok para escribir, **no hace falta darse de alta otra vez**: la misma `XAI_API_KEY` sirve para imagen y vídeo. En el programa aparecen como dos proveedores (`xAI (Grok)` para texto y `Grok Imagine` para lo visual) porque son endpoints distintos, pero **la clave es una sola**.

1. <https://console.x.ai> → *API Keys* → *Create API key*.
2. Pégala en **Ajustes → Claves de API → xAI (Grok)**.
3. En **Ajustes → Proveedores** elige `Grok Imagine` en *Imágenes* o en *Vídeo*.

| | Modelo | Qué da |
|---|---|---|
| Imagen | `grok-imagine-image-2.0` | JPEG, hasta 10 variantes por petición, 1k o 2k |
| Vídeo | `grok-imagine-video-1.5` | 1–15 s, 480p / 720p / 1080p, texto a vídeo **o** imagen a vídeo |

Los dos son **campos de texto** en Ajustes → Modelos: cuando xAI saque el siguiente, se cambia ahí.

> **Su vídeo genera audio propio** —diálogo, ambiente y música—, cosa que ningún otro proveedor del programa hace. **El montaje no lo usa**, y no es un descuido: aquí la duración de cada plano la fija la locución y el clip se repite en bucle para llegar, así que ese audio sonaría cortado. El fichero suelto en `data/` sí lo conserva, por si quieres el clip para otra cosa.

> **El vídeo tarda.** La media son unos 30 s, pero con la cola llena se va a varios minutos. El programa sondea hasta 10 minutos antes de rendirse.

## 6. fal.ai y Replicate — el catálogo abierto

Dos pasarelas que dan acceso a decenas de modelos con una sola clave. Útiles cuando Veo te rechaza un plano o quieres comparar estéticas.

### fal.ai
1. <https://fal.ai> → *Sign up* → <https://fal.ai/dashboard/keys> → *Add key*.
2. Se paga por uso con saldo prepago. Es **rápido y barato**.
3. Modelos que ya vienen configurados: `fal-ai/flux-pro/v1.1-ultra` (imagen), **`minimax/h3-max-turbo/image-to-video`** (vídeo) y `fal-ai/stable-audio` (música).
4. Vídeo, de más barato a más caro: `minimax/h3-max-turbo/image-to-video` (0,04 €/s a 768P, clips de 5 a 15 s, listos en segundos) · `fal-ai/ltx-2.3/image-to-video/fast` (0,04 €/s a 1080p, hasta 20 s) · `minimax/h3-max/image-to-video` (0,08 €/s) · `fal-ai/kling-video/v3/standard/image-to-video` (0,084 €/s, mudo) · `fal-ai/veo3.1/image-to-video` (0,40 €/s).
5. Las peticiones de vídeo van por **cola** (`queue.fal.run`), no por llamada síncrona: da igual lo que tarde el modelo, la conexión no se queda colgada y no se paga dos veces por un reintento.

### Replicate
1. <https://replicate.com> → *Sign up* → <https://replicate.com/account/api-tokens>.
2. Se paga por segundo de GPU.
3. Modelos configurados: `black-forest-labs/flux-1.1-pro`, `kwaivgi/kling-v2.1`, `meta/musicgen`.

En Ajustes → Modelos puedes cambiar cualquiera por otro del catálogo (`owner/nombre`). El código no asume nada del modelo concreto.

**Flux** es la mejor alternativa a Imagen 4 para el look fotorrealista cinematográfico de esta serie. Para animar imágenes fijas, **MiniMax H3 Max Turbo** es hoy la mejor relación calidad-precio: cuesta la séptima parte que el Kling que venía antes de fábrica y devuelve el clip en segundos en vez de en minutos.

---

## 7. Cuánto cuesta un episodio (y cómo gastar poco)

Un episodio son ~8 planos y ~2.000 palabras de narración.

| Concepto | Cantidad | Coste orientativo |
|---|---|---|
| Imágenes (3 variantes × 8 planos) | 24 imágenes | **céntimos** |
| Voz en off | ~11.000 caracteres | incluido en el plan mensual |
| Música | 1 pista | céntimos |
| Prompts y metadatos (Claude) | ~15 llamadas | céntimos |
| **Vídeo animado (8 clips de 8 s)** | 64 s | **de 2,56 € a 25,60 €, según el modelo** |

> **El vídeo cuesta más que todo lo demás junto.** Y entre el modelo más caro y el
> más barato hay **diez veces**, por animar exactamente la misma imagen.

### 7.1 El modelo importa más que el proveedor

Esta es la tabla que usa el programa para estimar (`server/videomodelos.js`). Los
precios son **por segundo de vídeo**, públicos en septiembre de 2026, tomados como
1 $ = 1 € y redondeados hacia arriba.

| Modelo | Proveedor | €/s | Un clip de 8 s | Audio propio |
|---|---|---|---|---|
| **MiniMax H3 Max Turbo** `768P` | fal.ai | **0,040** | **0,32 €** | sí |
| Veo 3.1 **Lite** `720p` | Gemini | **0,050** | **0,40 €** | sí |
| MiniMax H3 Max `768P` | fal.ai | 0,080 | 0,64 € | sí |
| Veo 3.1 Lite `1080p` | Gemini | 0,080 | 0,64 € | sí |
| Kling 3.0 Standard | fal.ai | 0,084 | 0,67 € | no |
| LTX 2.3 Fast `1080p` | fal.ai | 0,040 | 0,32 € | sí |
| Veo 3.1 Fast `720p` | Gemini | 0,100 | 0,80 € | sí |
| Grok Imagine 1.5 `720p` | xAI | 0,100 | 0,80 € | sí |
| Kling 3.0 Pro | fal.ai | 0,112 | 0,90 € | no |
| Kling 2.1 Master | Freepik | 0,250 | 2,00 € | no |
| Kling 2 Master | fal.ai | 0,280 | 2,24 € | no |
| **Veo 3.1 estándar** `720p/1080p` | Gemini | **0,400** | **3,20 €** | sí |
| Veo 3.1 estándar `4K` | Gemini | 0,600 | 4,80 € | sí |

**Lo que cambió en la versión 0.6.0.** Hasta la 0.5.0 el programa venía de fábrica
con `veo-3.1-generate-preview` y `fal-ai/kling-video/v2/master/image-to-video`: los
dos de la parte cara de la tabla. Ahora viene con **Veo 3.1 Lite** y **MiniMax H3
Max Turbo**, y el mismo episodio de 8 clips pasa de **25,60 €** a **2,56 €**.

Si tenías una de esas dos opciones de fábrica guardadas, el programa **te las
cambia solo** al arrancar y lo dice por consola. Si habías elegido tú otro modelo,
no se toca nada.

### 7.2 «auto»: que Google elija el barato

El campo *Gemini · vídeo* admite el valor **`auto`**, que es el de fábrica. Con él,
el programa pregunta a la API de Google **qué modelos Veo puede usar tu clave** y se
queda con el más barato de los que existan, en este orden: Lite → Fast → estándar.
Cuando Google saque un Veo nuevo, aparecerá solo, sin actualizar el programa.

En Ajustes verás, debajo del selector de proveedor, a qué resuelve `auto` en tu
cuenta y **lo que va a costar un clip de 8 segundos** con lo que tienes puesto.

### 7.3 Resolución y audio

- **La resolución multiplica.** Veo 3.1 Lite cuesta 0,05 €/s a 720p y 0,08 €/s a
  1080p; el estándar sube a 0,60 €/s en 4K. Para un vídeo de YouTube que se ve en
  un móvil, **720p en el clip animado no se distingue**: el montaje final se
  entrega igual en 1080p.
- **El audio del clip se tira.** El plano dura lo que dura la locución y el clip se
  repite en bucle para llegar, así que su banda sonora sonaría cortada: el montaje
  la descarta a propósito. Por eso el programa pide los clips **mudos** cuando el
  modelo lo permite. En Veo tiene además una segunda ventaja: es el audio lo que
  más veces dispara el filtro de contenido de Google.

### 7.4 La estrategia que recomiendo

1. **Monta el episodio entero solo con imágenes.** El Ken Burns del programa lee la
   indicación de cámara del guion y hace el movimiento que pedía el doc 04. Para un
   documental histórico es un acabado perfectamente profesional.
2. **Míralo entero.** Localiza los 2 o 3 planos que piden movimiento real: el
   gancho, el clímax, el plano final.
3. **Anima solo esos**, y con el modelo barato. Con H3 Max Turbo, tres clips cuestan
   menos de un euro.
4. Reserva Veo 3.1 estándar para el **plano estrella** o para el tráiler.

---

## 8. Privacidad y buenas prácticas

- Las claves se guardan en el fichero `.env` **de tu ordenador** y no se envían a ningún sitio salvo al proveedor correspondiente. Están en `.gitignore`.
- El programa escucha solo en `127.0.0.1`: nadie de tu red puede entrar.
- Los prompts sí viajan al proveedor que elijas. Son descripciones de escenas históricas: no hay nada sensible, pero tenlo presente.
- **Pon límites de gasto** en cada consola (Google Cloud → *Budgets & alerts*; Anthropic y OpenAI → *Usage limits*). Es la única red de seguridad real contra un lote lanzado por error.
- Nada en este programa se ejecuta solo. No hay tareas programadas ni reprocesado automático: cada llamada de pago sale de un clic tuyo.

---

## 9. Enlaces rápidos

| Servicio | Alta | Claves | Precios |
|---|---|---|---|
| Google AI Studio | <https://aistudio.google.com> | <https://aistudio.google.com/apikey> | <https://ai.google.dev/pricing> |
| ElevenLabs | <https://elevenlabs.io> | <https://elevenlabs.io/app/settings/api-keys> | <https://elevenlabs.io/pricing> |
| Anthropic Claude | <https://console.anthropic.com> | Settings → API keys | <https://anthropic.com/pricing> |
| OpenAI | <https://platform.openai.com> | <https://platform.openai.com/api-keys> | <https://openai.com/api/pricing> |
| Freepik / Magnific | <https://www.freepik.com/api> | Panel → API Keys | <https://www.freepik.com/api/pricing> |
| fal.ai | <https://fal.ai> | <https://fal.ai/dashboard/keys> | <https://fal.ai/pricing> |
| Replicate | <https://replicate.com> | <https://replicate.com/account/api-tokens> | por modelo, en su ficha |
