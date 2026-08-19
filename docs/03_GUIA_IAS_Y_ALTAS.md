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
- Veo: **varios euros por cada clip de 8 segundos**. Aquí es donde se va el presupuesto — ver §7.

### Modelos
- **Texto:** `gemini-flash-latest` *(por defecto)* · `gemini-3-flash-preview` · `gemini-3-pro-preview` · `gemini-flash-lite-latest`
- **Imagen:** `gemini-3-pro-image` *(por defecto, mejor calidad)* · `gemini-3.1-flash-image` *(más barato)* · `gemini-2.5-flash-image`
- **Vídeo:** `veo-3.1-generate-preview` · `veo-3.1-fast-generate-preview` · `veo-3.1-lite-generate-preview`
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
3. Modelos que ya vienen configurados: `fal-ai/flux-pro/v1.1-ultra` (imagen), `fal-ai/kling-video/v2/master/image-to-video` (vídeo), `fal-ai/stable-audio` (música).

### Replicate
1. <https://replicate.com> → *Sign up* → <https://replicate.com/account/api-tokens>.
2. Se paga por segundo de GPU.
3. Modelos configurados: `black-forest-labs/flux-1.1-pro`, `kwaivgi/kling-v2.1`, `meta/musicgen`.

En Ajustes → Modelos puedes cambiar cualquiera por otro del catálogo (`owner/nombre`). El código no asume nada del modelo concreto.

**Flux** es la mejor alternativa a Imagen 4 para el look fotorrealista cinematográfico de esta serie. **Kling** es la mejor alternativa a Veo en calidad-precio para animar imágenes fijas.

---

## 7. Cuánto cuesta un episodio (y cómo gastar poco)

Un episodio son ~8 planos y ~2.000 palabras de narración.

| Concepto | Cantidad | Coste orientativo |
|---|---|---|
| Imágenes (3 variantes × 8 planos) | 24 imágenes | **céntimos** |
| Voz en off | ~11.000 caracteres | incluido en el plan mensual |
| Música | 1 pista | céntimos |
| Prompts y metadatos (Claude) | ~15 llamadas | céntimos |
| **Vídeo animado (8 clips)** | 8 × 8 s | **decenas de euros** |

> **El vídeo cuesta más que todo lo demás junto, por un factor enorme.**

### La estrategia que recomiendo

1. **Monta el episodio entero solo con imágenes.** El Ken Burns del programa lee la indicación de cámara del guion y hace el movimiento que pedía el doc 04. Para un documental histórico es un acabado perfectamente profesional — así se han hecho toda la vida.
2. **Míralo entero.** Localiza los 2 o 3 planos que piden movimiento real: el gancho, el clímax del episodio, el plano final.
3. **Anima solo esos.** Pasas de decenas de euros por episodio a unos pocos, y el resultado percibido apenas cambia.
4. Deja el vídeo generativo para el **tráiler** de 60–90 s, que es donde de verdad importa.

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
