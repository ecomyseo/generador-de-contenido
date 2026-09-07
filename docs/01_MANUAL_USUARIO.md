# GENERADOR DE CONTENIDO — Manual de usuario
### De un libro (o de una idea) al vídeo publicado, sin tocar un editor de vídeo

---

## 1. Qué es esto

Un programa que se ejecuta **en tu ordenador** y cubre toda la cadena de producción de un canal de YouTube o un podcast:

1. **Escribe los guiones** a partir de un libro, un PDF, un EPUB, un artículo o simplemente un tema.
2. Los trocea en **planos**, y para cada plano te deja:
   - generar varias **imágenes** con IA y quedarte con la que te guste,
   - **ampliarlas y retocarlas** con Magnific,
   - generar la **voz en off** —con tu propia voz clonada, si quieres—,
   - **animar** la imagen en un clip de 5–8 s (opcional),
   - poner **música** que baja sola cuando habla el narrador,
3. Y **monta el MP4** con los rótulos quemados, subtítulos `.srt` y capítulos de YouTube.

**La clave del sistema:** la duración de cada plano no la pones tú, la marca la locución. Si el narrador tarda 43 segundos en decir su párrafo, el plano dura 43 segundos más los silencios. Todo encaja solo.

> Si ya tienes tus guiones escritos, puedes saltarte el paso 1: ponlos en el formato de marcadores (§5) y pulsa *Importar*.

---

## 2. Instalación (una sola vez)

Ejecuta **`GeneradorContenido-1.0.0-x64.exe`** (el instalador) o **`GeneradorContenido-portable-1.0.0.exe`** si prefieres no instalar nada.

Es una aplicación de Windows normal: se abre en **su propia ventana**, con su icono y su menú. No hay consola negra, no hay navegador, no hay que escribir ninguna dirección. **No necesitas instalar nada más** — ni Node.js, ni ffmpeg: van dentro.

Para cerrarla: la X de la ventana, como cualquier programa.

> **Windows SmartScreen** puede avisar de que el programa no está firmado digitalmente. Es normal: firmar cuesta cientos de euros al año. Pulsa **Más información → Ejecutar de todas formas**.

### Dónde guarda las cosas

Junto al ejecutable: `.env` (tus claves), `data/` (proyectos y material) y `output/` (los MP4). Si instalaste en *Archivos de programa*, que es de solo lectura, se usa `DocumentosGenerador de Contenido`.

Los tienes a un clic en el menú **Archivo → Carpeta de entregas / de material / de trabajo**.

### Formato del episodio al montar

Junto al botón **5 · MONTAR EPISODIO** hay un desplegable **Formato del episodio**:

| Opción | Para qué |
|---|---|
| Horizontal 16:9 | YouTube |
| Vertical 9:16 | TikTok, Reels, Shorts |
| Cuadrado 1:1 | Instagram |
| Los dos | Saca dos ficheros: horizontal y vertical |
| Los tres formatos | Los tres a la vez |

Afecta **solo a ese montaje**, así que puedes sacar el mismo episodio en horizontal para YouTube y volver a montarlo en vertical para TikTok sin tocar nada más. Si lo dejas en *(el de Ajustes)* usa el que tengas en **Ajustes → Montaje**, que es el que se pone solo al elegir el formato al crear la serie.

### Si el antivirus lo borra

Puede pasar. ESET, por ejemplo, borra el instalador y el portable diciendo `Backdoor.PHP/Webshell.NBV`. **Es un falso positivo**, y se comprobó así:

- El escáner de línea de comandos del propio ESET dio **0 detecciones** sobre el código fuente (39 ficheros), sobre el programa sin empaquetar (610 objetos) y sobre los tres instaladores recién generados.
- Dentro del `.exe` no hay **ni un solo fichero PHP**, ni las cadenas `<?php`, `shell_exec`, `passthru(`, `base64_decode` ni `eval($_`.

El borrado venía marcado con `@`, que en ESET significa **veredicto de reputación en la nube**, no de firma de virus. Un ejecutable autoextraíble recién compilado y **sin firmar** tiene reputación cero, y el nombre «webshell» sale porque el programa hace justo eso: levanta un servidor local y ejecuta `ffmpeg`.

Tres salidas:

1. **Usa el ZIP** (`GeneradorContenido-1.0.0-x64.zip`). Descomprímelo donde quieras y ejecuta el `.exe` de dentro. No es autoextraíble, así que no dispara la heurística.
2. **Añade una exclusión** en tu antivirus para la carpeta del programa.
3. **Reporta el falso positivo**: ESET lo recoge en `samples@eset.com` (asunto *False Positive*, el fichero en un ZIP con contraseña `infected`). Lo suelen corregir en 24-48 h.

### Si algo falla

Menú **Ayuda → Diagnóstico**: te dice si el motor de vídeo funciona, qué claves tienes puestas y dónde está tu carpeta de trabajo.

---

## 3. Poner las claves de API

Ve a la pestaña **Ajustes → Claves de API**, pega cada clave y pulsa *Guardar*. Se escriben en el fichero `.env` de la carpeta y **no salen de tu ordenador**.

> Si usas **Grok**, con una sola clave (`xAI`) tienes texto, imágenes y vídeo: el mismo sitio cubre las tres cosas.

### El previo: ver el episodio sin montarlo

Botón **👁 Previo**, al lado de MONTAR EPISODIO.

Enseña cada plano a pantalla completa con su locución sonando. **No codifica nada**, así que es instantáneo, y como cada plano dura lo que dura su audio —el mismo criterio que usa el montaje— el ritmo que ves ahí es el que va a salir.

| Tecla | Qué hace |
|---|---|
| **Espacio** | Pausa y continúa |
| **← →** | Plano anterior y siguiente |
| **Esc** | Cerrar |

No verás el Ken Burns, ni los rótulos quemados, ni la música. Para eso hay que montar. Esto es para lo otro: comprobar si la imagen pega con lo que se dice encima y si el episodio se sigue.

### Varias imágenes en un mismo plano

Un bloque de narración largo sobre una sola foto se hace pesado. Puedes poner **varias imágenes en el mismo plano** y que se fundan entre sí.

En el Editor, sobre las miniaturas de un plano:

- **Clic normal** — deja esa imagen y quita las demás. Es lo de siempre.
- **Ctrl+clic** (Cmd en Mac) — **añade** esa imagen a la secuencia, o la quita si ya estaba.

Las elegidas salen numeradas con el orden en que van a aparecer. El plano **dura lo mismo**: se reparte entre las imágenes que tenga. Con cuatro imágenes en un plano de 12 segundos, cada una sale unos 3 segundos.

El fundido se ajusta en **Ajustes → Montaje → Fundido entre imágenes del mismo plano**. Si el plano es corto, se acorta solo para que ninguna foto se quede en nada.

### Antes de montar, te avisa de lo que falta

Al darle a **MONTAR EPISODIO**, el programa revisa el episodio y **para** si encuentra algo grave:

- planos sin ninguna imagen — saldrían en **negro**
- planos con imágenes generadas pero **ninguna elegida** — el material ya está pagado y saldría en negro igual
- planos con texto escrito y **sin locutar**
- ficheros que el proyecto recuerda y ya no están

Puedes montar de todas formas confirmando, que para ver cómo va un episodio a medias es lo normal. Pero al menos ya no descubres después de ocho horas que catorce planos salieron negros.

### Que el montaje no tarde ocho horas

**Ajustes → Montaje → Codificador de vídeo.** En **Automático** el programa comprueba qué sabe hacer tu máquina y elige el más rápido que mantenga la calidad.

Si tienes tarjeta gráfica —o gráfica integrada de Intel, que también vale— **codificar por hardware va varias veces más rápido** y además deja la CPU libre para los filtros. En un portátil Intel m3 medimos 9,4 veces más rápido que por software, con una diferencia de calidad que no se ve.

Debajo del selector te dice exactamente qué ha encontrado en tu máquina y qué no. Para medirlo con tu propio material:

```bash
node scripts/bench-codec.js tu-video.mp4
```

Y **Planos a la vez** controla cuántos se montan en paralelo. En 0 lo decide el programa según tus núcleos y, si codificas por GPU, según cuántas sesiones admite la tarjeta.

### Remontar ya no cuesta lo mismo

Cambias la imagen de un plano y vuelves a montar: **solo se rehace ese plano**. Los demás estaban ya hechos y sin cambios, así que se reaprovechan. En el log te dice cuántos.

Y si el montaje se corta —se va la luz, cierras el programa, cancelas— al volver a darle **sigue donde estaba**. Se anota el progreso cada diez planos.

Si alguna vez algo huele raro y sospechas de lo guardado, hay una opción para descartarlo y montar de cero.

### Te dice cuánto va a tardar

Antes de empezar, y en el log al arrancar el montaje. La primera vez es un cálculo a ojo y te lo dice; a partir del segundo montaje en tu máquina, el número sale de **lo que tardaron los tuyos** y acierta.

### Ritmo: lo que más cambia la sensación

**Ajustes → Montaje → Ritmo.** Multiplica los silencios que rodean la voz en todo el episodio:

| Ritmo | Para qué |
|---|---|
| **Ágil** | Encadenado, sin respiro. Redes y vídeos cortos |
| **Normal** | Lo de siempre |
| **Pausado** | Deja respirar. Documental narrado |
| **Solemne** | Mucho aire entre frases |

Y un plano concreto puede llevar los suyos, que mandan sobre esto: un silencio antes de la frase que remata un bloque vale más que cualquier efecto.

### Ver un solo plano

Botón **👁 Ver este plano** en cada plano del Editor. La imagen a pantalla completa con su locución, sin codificar nada. Para comprobar uno concreto sin pasar por el episodio entero.

### Reordenar las imágenes de un plano

Cuando un plano lleva varias, **arrástralas** para cambiar el orden en que aparecen. El número de cada una te dice en qué posición va.

### El sonido sale al nivel que espera YouTube

Sin tocar nada. YouTube normaliza **todo** lo que le subes a unos -14 LUFS: si tu episodio va más bajo, te lo sube y con él sube el ruido de fondo; si va más alto, te lo baja y pierde pegada. Ahora sale ya en su sitio, que suena mejor que dejar que lo hagan ellos.

Se apaga en **Ajustes → Montaje** si prefieres el nivel crudo.

### Borrador rápido

Botón al lado de MONTAR. Monta el episodio **de verdad** pero a resolución baja y a toda velocidad — en las pruebas, **más del doble de rápido**. Para comprobar si el ritmo se sostiene o si una imagen desentona no hace falta 1080p.

Dura **exactamente lo mismo** que el montaje bueno, así que el ritmo que ves es el que va a salir.

### Montar TODOS los episodios

Botón **Montar TODOS**. Los hace uno detrás de otro en una sola tanda. Si alguno falla, se apunta y **se sigue con los demás**: que el cuarto esté a medias no es razón para no entregar los otros nueve.

### Encaje de un plano concreto

En cada plano del Editor hay un desplegable de encaje. Normalmente el de Ajustes vale, pero de vez en cuando hay una foto que pide otra cosa, y antes había que cambiarlo para todo el episodio.

### Detalles que se notan sin saber por qué

- **El Ken Burns ahora acelera y frena.** Antes arrancaba de golpe y paraba en seco.
- **Se quita el silencio que dejan las voces al principio.** Media décima aquí y allá, y el episodio entero se iba haciendo más lento.
- **Avisa si una locución existe pero no suena.** Ese plano iría mudo sin que nada fallase.

### Los rotulos, con el diseno que quieras

**Ajustes → Montaje → Diseno de los rotulos.** Seis a elegir, y cada uno cambia fuente, color, tamano, posicion y como entra:

| Diseno | Para que |
|---|---|
| **Documental** | Dorado con remate, abajo. El de siempre |
| **Noticias** | Banda solida inferior. Se lee sobre cualquier imagen |
| **Minimal** | Blanco fino, sin adornos |
| **Impacto** | Grande y centrado. Para videos cortos, se lee en un movil |
| **Manuscrito** | Cursiva con remate. Historia, epoca |
| **Tecnico** | Monoespaciado arriba. Tutoriales, datos |

### Subtitulos con la palabra resaltada

Lo que funciona en vertical: se ve marcada la palabra que se esta diciendo. Se activa en **Ajustes → Montaje**, y puedes cambiar los dos colores y cuantas palabras salen a la vez.

> **La sincronia es aproximada.** Se calcula por la longitud de cada palabra, no escuchando el audio, asi que con cifras y siglas se desvia un poco. Para seguir la frase con la vista va de sobra.

El `.srt` normal **sigue saliendo aparte** para subirlo a YouTube como pista de subtitulos.

### Zona segura

Las apps te tapan parte del video con sus botones: en vertical, TikTok se come como el 20 % de abajo y YouTube el 10 % de arriba. Con la zona segura activada, los rotulos y los subtitulos se apartan de ahi y se leen. Se puede desactivar.

### Careta y cierre

**Ajustes → Montaje.** Pones la ruta a un MP4 y se pega delante o detras del episodio. **Son opcionales**: en blanco, todo va como antes.

Se adaptan solas a la resolucion y a los fotogramas de tu episodio, y si el clip no trae audio se le pone silencio. Los capitulos de YouTube se desplazan solos lo que dure la cabecera.

### Buscar y reemplazar — Ctrl+F

Busca por todo el episodio en la narracion, los rotulos, los prompts, la camara y las notas. Te ensena donde esta cada coincidencia con su contexto y te lleva al plano.

Para reemplazar, **primero se prueba**: te dice cuantas cosas cambiarian y en cuantos planos, sin tocar nada. Y sobre todo te avisa de los planos que **ya tienen la voz grabada**, porque cambiar el texto no cambia el audio: esos hay que volver a locutarlos o el video dira una cosa y los subtitulos otra.

### Atajos de teclado

Pulsa **?** para verlos. Los principales:

| Tecla | Que hace |
|---|---|
| **Ctrl + F** | Buscar y reemplazar |
| **Ctrl + P** | Previo del episodio |
| **1 … 7** | Saltar de pestana |
| **Esc** | Cerrar lo que este abierto |

### Cuanto va a costar — boton 💶

Antes de generar. Te dice lo que costaria lo que falta y lo que costaria rehacerlo todo, desglosado.

> Son ordenes de magnitud, no una factura: los precios cambian y dependen de tu plan, y estan redondeados **hacia arriba**. Lo que de verdad gastas lo dice la consola de cada proveedor, y el tope diario de Ajustes sigue siendo la unica red de seguridad real.

### Plantillas

**Ajustes → Plantillas.** Guarda el look de una serie —estilo, voz, ritmo, montaje y proveedores— y aplicalo al siguiente proyecto sin volver a configurarlo todo. Son **opcionales**.

No guardan tus claves de API ni las rutas de tu disco: eso es de este ordenador, no de la serie.

### Que los personajes muevan la boca cuando toca

En **Ajustes → Estilo → Movimiento de labios**. Existe porque los modelos de vídeo, en cuanto ven una cara, la ponen a hablar —aunque quien hable sea el narrador, que no está en pantalla—. El resultado era gente moviendo los labios sin decir nada, descuadrada con una voz que no era suya.

| Opción | Qué hace |
|---|---|
| **Automático** (recomendado) | En los planos de voz en off pide **bocas cerradas y quietas**. Cuando quien habla es un personaje del plano, le pasa **su frase literal** para que los labios cuadren con lo que se va a oír |
| **Siempre** | Igual, pero avisa también en planos sin gente. Útil si el modelo se inventa caras al fondo |
| **Nunca** | No añade nada al prompt, como antes |

Funciona solo si el guion marca quién habla (`[VOZ:BRUNO]`). Con narración a secas, lo que hace es asegurarse de que **nadie** mueva la boca.

No hacen falta todas. Con **una** ya puedes empezar. La combinación mínima recomendada:

| Quiero… | Necesito |
|---|---|
| Solo probar el montaje | ninguna (usa imágenes tuyas subidas a mano) |
| Imágenes + montaje | `GEMINI_API_KEY` |
| Lo anterior + voz profesional | `+ ELEVENLABS_API_KEY` |
| Lo anterior + vídeo animado | ya la tienes (Veo va con la de Gemini) — o una de fal.ai, que sale aún más barato |
| Lo anterior + música | ya la tienes (ElevenLabs Music) |

Cómo darse de alta en cada servicio: **`03_GUIA_IAS_Y_ALTAS.md`**.

---

## 4. Crear una serie desde cero

Pestaña **Crear**.

### 4.1 De dónde sale el contenido

| Opción | Cuándo usarla |
|---|---|
| **Un tema** | No tienes material. Describe de qué va y la IA lo escribe con su propio conocimiento. Sé concreto: «la historia de la penicilina, del accidente de Fleming a la producción masiva en la guerra» sale mucho mejor que «la penicilina». |
| **Un fichero** | Tienes un libro, un informe, unos apuntes. Admite **PDF, DOCX, EPUB, TXT, MD, HTML y RTF**. |
| **Texto pegado** | Un artículo, un capítulo, unas notas. |
| **Una dirección web** | Una entrada de blog, una ficha de producto, un artículo. Pega una URL por línea si quieres varias. Se limpia el menú, el pie y los banners, y queda solo el contenido. **Además se traen las fotos de la propia página** (ver 4.5). |
| **Una carpeta de módulo** | Para manuales de software: lee la documentación y las opciones del programa y escribe el vídeo de ayuda, pidiéndote las capturas que hacen falta. |

Un libro entero no se manda de golpe: se resume por partes, luego se diseña la escaleta, y después se escribe episodio a episodio. Los PDF se envían tal cual al modelo, porque Gemini y Claude los leen mejor que cualquier extractor.

> **El .doc antiguo no se puede leer.** Ábrelo en Word y guárdalo como `.docx` o `.pdf`.
> **Un PDF escaneado** (páginas que son fotos) tampoco tiene texto: el programa te avisa. Usa el original o pásalo por un OCR.

### 4.2 Qué quieres que sea

| Formato | Qué produce |
|---|---|
| **Serie documental** | Narrador único, tono cinematográfico, escenas dramatizadas y rótulos con fechas |
| **Vídeo de YouTube** | Gancho fuerte en los primeros 15 s, ritmo ágil, frases cortas, segunda persona |
| **Videoensayo** | Tesis, desarrollo y conclusión. Reflexivo y personal |
| **Podcast narrativo** | Documental sonoro. El diseño de sonido sustituye a la imagen |
| **Curso o formación** | Objetivos de aprendizaje, ejemplos, resumen por lección |
| **Vídeo corto vertical** | TikTok, Reels y Shorts. Vertical, sin presentación, un solo mensaje, subtítulos quemados |
| **Vídeo de producto** | Ficha de tienda: qué problema resuelve, para quién es y dónde comprarlo |
| **Manual de un programa** | Tutorial con capturas reales de pantalla, no imágenes inventadas |
| **Ficción sonora** | Narrador y escenas con diálogo, ambiente y foley |

**Cada formato se autoconfigura.** Al elegirlo se ponen solos la orientación (vertical u horizontal), la resolución, la duración típica, los subtítulos y el aire entre planos. No tienes que acordarte de que TikTok es vertical ni de que un manual no lo es.

### La duración la eliges tú

El desplegable **Duración de cada pieza** solo ofrece lo que tiene sentido en el formato elegido: en «vídeo corto vertical» van de 15 segundos a 5 minutos, y en «serie documental» de 5 minutos a 1 hora. Al cambiar de formato se pone sola la duración típica de ese formato — 21 s en redes, 10 min en YouTube, 15 min en documental — y a partir de ahí eliges la que quieras.

Si en un formato de redes pasas de **1 minuto**, la nota de debajo se pone en color de aviso: no está prohibido, pero a partir de ahí se desploma el porcentaje de gente que llega al final.

La duración se pide en **segundos**, no en minutos: un TikTok dura 21 segundos y eso en minutos no se puede escribir. El programa calcula cuántas palabras caben de verdad en ese tiempo —descontando el silencio de cada corte—, se las pide a la IA, y **luego las cuenta**. Si el guion se ha pasado, se lo devuelve para que lo recorte antes de grabar nada. Un vídeo de 21 s sale de 18-24 s, no de cinco minutos.

| Red | Lo que mejor funciona | Límite técnico |
|---|---|---|
| TikTok | 15-34 s (21 es el punto dulce) | 10 min |
| Instagram Reels | 7-30 s | 3 min |
| YouTube Shorts | 15-60 s | 3 min |
| Facebook Reels | 15-45 s | 90 s |

Más el número de episodios, la duración, el idioma, el público y el tono. En **Instrucciones extra** puedes pedir lo que quieras: «que cada episodio empiece con una historia personal», «evitar tecnicismos», «citar siempre las fuentes».

Pulsa **Generar los guiones**. Tarda unos minutos (una llamada para la escaleta y otra por episodio); el avance se ve en **Trabajos**. Al terminar, la serie queda abierta y lista en **Episodios**.

### 4.3 Qué se genera

Un kit de seis ficheros `.md` en la carpeta de la serie: guion de vídeo, guion de podcast, prompts de imagen, prompts de vídeo, biblia de producción e índice. **Puedes editarlos a mano** y volver a pulsar *Importar*: el programa los relee.

### 4.4 Varias series a la vez

Al final de la pestaña **Crear** están todas tus series. *Abrir* cambia de una a otra; cada una tiene su material y su carpeta de entregas independientes.

### 4.6 Idiomas: el sistema completo

Cada serie tiene **un idioma principal** —en el que la IA escribe— y los **adicionales** que quieras. No se configura en Ajustes: es de cada proyecto, así que un documental en castellano y un TikTok en inglés conviven sin pisarse.

Al crear la serie eliges el principal y marcas los adicionales. El **texto se traduce solo, de todos los episodios**, nada más crearla: traducir es barato y así el proyecto nace completo.

Lo demás se genera cuando tú lo pidas, porque cuesta dinero:

| | Cuándo |
|---|---|
| Texto | Siempre, en todos los idiomas |
| Imágenes | Se comparten (una imagen no habla) |
| Locución | Solo en los idiomas que marques |
| Vídeo | Solo en los idiomas que marques |

En **Episodios** hay una barra con los idiomas. Al pulsar uno **cambia todo lo que ves**: narración, rótulos, título y locución. Lo que edites ahí no toca el original — la estrella (★) marca el principal.

Desde esa barra puedes **traducir el episodio**, **traducir a todos los idiomas** y abrir **Idiomas del proyecto…** para añadir o quitar.

**Montar en un idioma** es simplemente tenerlo seleccionado y pulsar *MONTAR EPISODIO*. El fichero sale con el código en el nombre: `EP01_TITULO.en.mp4`. El principal no lo lleva.

> La duración del vídeo cambia con el idioma, porque la marca la locución: una misma frase no dura lo mismo en castellano que en alemán. Es normal que el mismo episodio dure 10 s en uno y 15 en otro.

### 4.7 Mejorar cualquier cosa con IA

Junto a cada campo hay dos botones:

- **Mejorar con IA** — pule lo que ya hay.
- **Proponer otra/o** — ignora lo que hay y propone algo distinto. Útil cuando el texto no te convence y no quieres una variación de lo mismo.

Funciona en la narración, los rótulos, el prompt de imagen, el prompt de vídeo, la escena y el título. **Siempre te enseña la propuesta antes de aplicarla**: puedes rechazarla.

### 4.8 Generar imágenes a partir de otra imagen

En cada plano, debajo de *Generar imágenes*:

- **USAR como base la imagen actual** — la IA parte de la que ya tiene el plano y la modifica. Sirve para cambiar el estilo sin perder el encuadre.
- **Subir imagen de base…** — usa una imagen tuya como punto de partida.
- El campo de al lado es **qué hacerle**: «cambiar a acuarela», «añadir niebla», «quitar el texto». Si lo dejas vacío se rehace con el estilo de la serie.

### 4.9 Episodio completo

- **Ampliar episodio…** — escribe planos NUEVOS al final, continuando la historia. No toca nada de lo que ya hay.
- **Rehacer todo el episodio…** — vuelve a generar imágenes, voz y montaje de una pasada. Respeta los planos que hayas **fijado** con el candado, así que fija primero los que ya te valgan.
- **Marca de agua…** — sube un logotipo (mejor PNG con transparencia) y elige posición, tamaño y opacidad. Puedes ponerlo para todo el proyecto o solo para un episodio; la del episodio manda.
- **Podcast desde documento…** — sube un PDF, DOCX o EPUB, o pega texto. La IA **no lo lee tal cual**: lo reescribe para que suene bien dicho en voz alta (frases más cortas, siglas deletreadas, cifras escritas como se dicen), respetando el contenido.

### 4.10 Si algo se atasca

En **Ajustes → Mantenimiento**:

- **Recargar proyectos** — vuelve a leer la carpeta de datos sin cerrar nada. Úsalo si has copiado proyectos a mano y no aparecen.
- **Reiniciar el programa** — cierra y vuelve a abrir el motor. No se pierde nada: todo está guardado en disco.

### 4.5 Las fotos de la página, no fotos inventadas

Cuando la fuente es una **dirección web**, los planos no se inventan: se usan las fotos que ya están en esa página. Para una ficha de producto esto no es un detalle, es la diferencia entre un vídeo que sirve y uno que no — una foto inventada de tu producto no vale para nada.

Cómo funciona, en orden:

1. **Se buscan las fotos** de la página: la imagen social, las que declara la tienda en sus datos de producto y las que están dentro del artículo. Se tiran logos, iconos, banderas, botones de pago y píxeles de seguimiento.
2. **Se piden en grande.** Muchas webs sirven miniaturas de 250 píxeles; el programa reescribe la dirección para traer la versión de 1024, porque el zoom lento del montaje se hace *encima* de la foto y una miniatura se ve pixelada.
3. **La IA las mira, una a una.** Aquí está la diferencia. El texto alternativo de una foto suele estar vacío (en la prueba con Wikipedia lo estaba en las 22), así que sin mirarlas la IA escribiría a ciegas. Con visión, sabe que la foto 4 es «un científico con bata blanca examinando una placa de Petri» y la 6 «un diagrama del experimento en ratones».
4. **Se descarta lo que no sirve.** Lo que la vista reconoce como logo, banner o anuncio se cae aquí, aunque el nombre del fichero no lo delatara.
5. **Se escribe el guion sobre esas fotos.** La IA elige cuál va en cada plano y **narra lo que se ve en ella**. Si el plano es el primer plano del hongo, la voz habla del hongo, no de fechas.
6. **Si algo no existe en la página**, y solo entonces, ese plano se marca como imagen de IA y se genera. Por ejemplo: la página cuenta que la cepa buena salió de un melón podrido, pero no tiene ninguna foto del melón.

En el editor, esos planos salen marcados como **«foto de la web»**, con un enlace al original y con la descripción de lo que la IA ha visto. Si alguna no te convence, súbela tú o genérala con IA desde el mismo sitio: no hay nada bloqueado.

> **Necesita un proveedor con visión** configurado en *Ajustes > Proveedores > Visión* (Gemini o Claude sirven). Sin él, las fotos se bajan igual, pero la IA escribe sin verlas y el guion encaja bastante peor.

---

## 5. Tu voz

Pestaña **Mi voz**. Grabas cinco párrafos desde el navegador y el programa crea una **voz clonada tuya** en ElevenLabs para locutar toda la serie.

1. Pulsa **Grabar** en el primer párrafo, léelo, pulsa **Detener**.
2. Repite con los cinco. Están escritos a propósito para cubrir registros distintos —narración neutra, preguntas, cifras, tensión y cierre cálido—: una muestra con variedad de entonación clona mucho mejor que leer siempre igual.
3. Cuando la barra llegue al mínimo (60 s; lo ideal son 150 s), escribe un nombre y pulsa **Crear mi voz clonada**.

Al terminar, esa voz queda seleccionada automáticamente como la del narrador.

**Consejos que se notan:** sitio silencioso, micrófono a un palmo de la boca, y lee **con la entonación que quieres para tus vídeos** — el clon copia tu forma de narrar, no solo tu timbre.

> El clonado necesita ElevenLabs con plan de pago (desde ~5 €/mes). Tus grabaciones se quedan en `data/voz/` y solo se envían cuando pulsas el botón.

> **Si dice que falta un permiso:** no es el plan, es la clave. Al crearla, ElevenLabs deja restringir lo que puede hacer. Ve a <https://elevenlabs.io/app/settings/api-keys>, pulsa el lápiz de tu clave y en *Restrict Key* activa **`Voices → Write`** (clonar) y **`Text to Speech → Access`** (locutar). Lo tienes desplegado en Ajustes → Voz en off. Lo más simple: crea una clave nueva sin restringir nada.

### 5.1 Elegir una voz del catálogo

Si prefieres no clonar la tuya: **Ajustes → Voz en off → Cargar voces de ElevenLabs**, elige una y escúchala. Tus voces clonadas salen primero en la lista.

Ajustes recomendados para narración: **Estabilidad** 0.50 · **Similitud** 0.75 · **Estilo** 0.10 · **Velocidad** 0.95.

---

## 6. Producir un episodio

### 6.1 Importar el guion

Pestaña **Episodios → Importar / recargar guion**. Aparecen los episodios con su barra de progreso.

Si retocas un `.md`, vuelve a pulsarlo: **conserva las imágenes, clips y voces ya generados** de los planos que no han cambiado.

> ¿Quieres que un plano no se toque nunca al reimportar? Marca la casilla **fijar** en su cabecera.

**El formato de marcadores**, por si escribes los guiones tú:

```
# EPISODIO 1 — TÍTULO DEL EPISODIO
**~15 min · subtítulo**

### Nombre del bloque — 0:00
[MÚSICA] tono musical
[IMAGEN IA] prompt en inglés del plano
[VOZ] la narración que se oye mientras se ve ese plano
[RÓTULO] texto que aparece en pantalla
[ESCENA] dramatización concreta
```

Cada `[IMAGEN IA]` abre un plano; todo lo que va detrás pertenece a ese plano hasta el siguiente.

### 6.1 bis Importar kits escritos con otra IA — un episodio cada vez

Botón **Importar kit de otra IA…**. Es para guiones que vienen de fuera: escritos con ChatGPT,
Gemini, a mano, o de una temporada anterior. **No genera nada ni gasta un céntimo.**

Lo importante: si ya tienes un proyecto abierto, el kit se **AÑADE** como un episodio más.
No reemplaza nada. Para empezar de cero hay que pulsar **Cerrar proyecto** antes (o elegir
*Empezar un proyecto nuevo* en el desplegable).

**El número de episodio** sale, por este orden:

1. El que escribas tú en el campo *Nº de episodio*.
2. El que se deduzca del **nombre de la carpeta**: `LA_OTRA_LINEA_EP02`, `T2E05`,
   `capitulo-3`, `PARTE 7`, `guion_episodio_12`.
3. Si no hay pista, va **detrás del último** que tengas.

Se deduce del nombre de la carpeta y **no de la cabecera del guion** a propósito: prácticamente
todos los kits generados por IA empiezan por `# EPISODIO 1` aunque sean el séptimo de la serie.

Antes de importar, **Ver qué contiene** te dice exactamente a qué número va a ir y por qué.

Cada kit importado se guarda en su propia subcarpeta dentro de `guion/`, con un fichero
`_kit.json` que recuerda su número. Así puedes recargar el guion las veces que quieras sin que
los episodios se pisen entre sí.

### 6.1 ter Quitar un episodio

Pasa el ratón por la tarjeta del episodio: aparece una **✕** arriba a la derecha.

Borra el episodio **y el guion del que salió**, porque si no volvería a aparecer la próxima vez
que recargues. Pregunta aparte si quieres borrar también sus imágenes, locuciones y montajes;
por defecto **se conservan**, que es lo que casi siempre quieres cuando borras un episodio para
volver a importarlo corregido.

### 6.2 Abrir el episodio

Pulsa la tarjeta. Verás:

- Una **línea de tiempo** arriba: cada bloque es un plano, con su anchura proporcional a su duración. Azul = tiene imagen, morado = tiene clip, apagado = no tiene voz. Púlsalo para saltar a ese plano.
- La **lista de planos**, cada uno con su prompt de imagen, su prompt de vídeo, su narración y sus rótulos.

### 6.3 El orden correcto

Los botones grandes del panel superior están numerados a propósito:

```
1 · Imágenes → 1b · Ampliar → 2 · Voz → 3 · Animar → 4 · Música → 5 · MONTAR
```

**Paso 1 — Imágenes.** Genera 3 variantes de cada plano que no tenga ninguna. Cuando terminen, repasa la lista y **haz clic en la miniatura que prefieras** de cada plano (la elegida sale con borde dorado). La `x` de la esquina borra una variante.

¿No te convence ninguna? Edita el prompt en el cuadro de texto y vuelve a pulsar *Generar imágenes*, o pulsa **Mejorar prompt con IA** y deja que Claude lo reescriba (te pregunta qué quieres cambiar).

**Paso 1b — Ampliar (Magnific).** Pasa las imágenes elegidas por el upscaler.

Esto importa más de lo que parece: el Ken Burns **hace zoom sobre la imagen fija**, y si la imagen no tiene resolución de sobra ese zoom se ve blando. Con 2x sobra para 1080p; usa 4x solo si vas a 4K.

En cada plano tienes además dos botones:
- **Reiluminar** — cambia la luz del plano sin regenerarlo (hora del día, dramatismo). Te pregunta cómo la quieres.
- **Igualar estilo** — impone el look de otro plano ya aprobado del mismo episodio. Es la forma más fiable de que toda la serie parezca de la misma mano.

Los retoques **no borran el original**: se añaden como una variante nueva y quedan seleccionados. Siempre puedes volver atrás pulsando la miniatura anterior.

**Paso 2 — Voz.** Locuta el texto `[VOZ]` de cada plano. Los planos sin narración (cabeceras, transiciones) se saltan solos y usan la duración sugerida por el guion.

Al terminar verás que la línea de tiempo cambia: ahora las anchuras son las reales.

**Paso 3 — Animar** *(opcional, es el paso caro)*. Convierte la imagen elegida en un clip con movimiento real.

Es el único paso donde **el modelo que elijas multiplica la factura**. Con los que vienen de fábrica —Veo 3.1 Lite o MiniMax H3 Max Turbo— un clip de 8 segundos sale por unos 30-40 céntimos y tarda menos de un minuto; con Veo 3.1 estándar, ese mismo clip cuesta 3,20 €. En Ajustes, justo debajo del bloque donde eliges qué IA hace cada cosa, tienes escrito **lo que va a costar un clip con lo que tienes puesto**, y la lista de modelos sale con su precio por segundo al lado. Antes de lanzar una tanda, el botón de coste te da el total del episodio.

> **Si te lo saltas no pasa nada:** el montaje aplica un movimiento de cámara suave (Ken Burns) leyendo la indicación del guion — «dolly-in» hace un acercamiento, «paneo de izquierda a derecha» hace un barrido, «tilt ascendente» sube. Para un documental queda perfectamente digno y es gratis.
>
> Estrategia razonable: anima solo los 2–3 planos más espectaculares del episodio y deja el resto en Ken Burns.

Si generas un clip y luego no te gusta, pulsa **Usar solo la imagen**.

**Paso 4 — Música.** Genera un lecho instrumental. El texto de descripción sale de las indicaciones `[MÚSICA]` del propio guion; puedes editarlo. También puedes subir un MP3 tuyo.

**Paso 5 — Montar.** Encola el montaje. Ve a la pestaña **Trabajos** para ver el progreso en directo. Un episodio de 15 minutos tarda entre 8 y 25 minutos según tu ordenador.

### 6.4 Lo que sale

En la carpeta `output/` (pestaña **Entregas**):

| Fichero | Qué es |
|---|---|
| `EP01_....mp4` | El episodio, 1920×1080, con rótulos quemados |
| `EP01_....srt` | Subtítulos de la narración (súbelos a YouTube) |
| `EP01_..._capitulos.txt` | Capítulos, pégalos al final de la descripción |
| `EP01_..._rotulos.ass` | Los rótulos por separado, por si retocas en otro editor |

---

## 7. Material propio

Cada plano tiene **Subir imagen** y **Subir clip**. Úsalo para:

- Los **mapas** ya rotulados de la saga (`Mapa_*.png`) — súbelos al plano donde el guion los pida.
- Imágenes que hayas generado en Midjourney y no en el programa.
- Metraje de archivo.

Lo subido pasa a ser la selección de ese plano automáticamente.

---

## 8. Título y descripción de YouTube

Botón **Título y descripción** del panel superior. Claude lee la narración completa del episodio y devuelve título con gancho, descripción de tres párrafos y 15 etiquetas. Se guardan en el episodio y puedes editarlos.

---

## 9. El podcast

Botón **Exportar podcast**. Usa `02_GUION_PODCAST.md` (narración algo más larga, sin rótulos porque en audio las fechas se dicen en voz alta) y saca un MP3 con la misma voz y la misma música.

Las locuciones se guardan en caché **a nivel de proyecto**: la misma frase con la misma voz se
graba una sola vez. Si ya has locutado el vídeo, exportar el podcast **no vuelve a llamar a la API**
ni te cobra otra vez; y al revés. La caché se invalida sola cuando cambias el texto o la voz, que es
justo cuando hace falta rehacer el audio.

En la barra de Episodios verás algo como `312 locuciones guardadas (48 MB)`. Púlsalo para vaciarlas
si has cambiado una voz y quieres rehacer todos los audios de verdad.

---

## 9 bis. Acotaciones: «(ríe)», «(susurra)», «(llora)»

En los guiones de diálogo aparecen constantemente indicaciones de lo que el personaje **hace**,
no de lo que dice:

```
ELENA: (ríe) No, no, déjame que te cuente...
BRUNO: [suspira] Ya... *baja la voz* eso no me lo esperaba.
```

Eso **no es texto para locutar**. Antes se mandaba tal cual y el locutor lo leía en voz alta.
Ahora el programa las reconoce en las tres formas en que se escriben —`(entre paréntesis)`,
`[entre corchetes]` y `*entre asteriscos*`— y hace una de dos cosas según el modelo de voz:

| Modelo de ElevenLabs | Qué hace |
|---|---|
| `eleven_v3` (y cualquier `*_v3`) | Convierte la acotación en su **etiqueta de audio** (`[laughs]`, `[sighs]`, `[whispers]`…) y el locutor la actúa de verdad. |
| `eleven_multilingual_v2` y anteriores (**el de por defecto**) | La **quita del texto** y en su lugar mueve el tono de esa línea: un susurro baja estabilidad y velocidad, un grito sube el estilo. |

Reconoce: risa, sonrisa, suspiro, llanto, susurro, grito, duda, nervios, emoción, tristeza,
enfado, ironía, curiosidad, carraspeo y pausa. En castellano y en inglés.

Dos detalles que importan:

- Un paréntesis **normal** no se toca. `Roma cayó en 476 (según los manuales)` se locuta entero:
  solo se retiran los paréntesis que contienen una acotación reconocida y son cortos.
- Las acotaciones **no cuentan como palabras habladas**, así que ya no descuadran el cálculo de
  duración. Un diálogo con muchas acotaciones salía corto aunque el contador dijera lo contrario.

Si quieres que el locutor las actúe, pon `eleven_v3` en Ajustes → Modelos → *Modelo de voz*.

---

## 10. Ajustes que merece la pena tocar

**Ajustes → Montaje:**

| Ajuste | Para qué |
|---|---|
| Silencio antes / después de la voz | Da aire. 0.35 / 0.65 s va bien. Súbelos si el ritmo te parece atropellado. |
| Duración mínima de plano | Ningún plano baja de aquí aunque no tenga voz. |
| Transición | *Fundido a negro* (documental) o *Corte seco* (más nervioso). |
| Zoom de Ken Burns | 1.16 es sutil. Por encima de 1.3 se nota demasiado. |
| Volumen de la música | 0.14 deja la voz muy por delante. |
| Atenuar música al hablar | Déjalo en *Sí*: baja la música automáticamente en cada frase. |
| Preset x264 | `veryfast` para pruebas, `medium` para la versión final. |
| Calidad CRF | 19 es alta. 23 pesa la mitad y casi no se nota en YouTube. |

**Ajustes → Estilo visual:** el sufijo de estilo se añade a **todos** los prompts de imagen. Es lo que mantiene la coherencia visual de la serie. Cámbialo solo si quieres cambiar el look de toda la temporada.

---

## 11. Problemas frecuentes

**«Falta la clave de X»** → Ajustes → Claves de API.

**Una imagen sale rara o con texto raro.** Los modelos meten texto inventado. Añade al prompt negativo `text, letters, signage` y regenera.

**El montaje falla en un plano.** Mira el mensaje en Trabajos. Casi siempre es una imagen corrupta: bórrala con la `x`, regenera y vuelve a montar.

**Los rótulos no aparecen en el MP4.** El programa avisa en el log y monta sin ellos en vez de perder el trabajo. Suele ser que la fuente no existe: en Ajustes → Montaje cambia *Fuente de los rótulos* a `Georgia` o `Times New Roman`. El `.ass` siempre se exporta aparte.

**Tarda muchísimo.** Baja el preset a `veryfast` y sube el CRF a 23 mientras pruebas. Deja `medium`/19 solo para la versión que vas a publicar.

**Un trabajo se ha quedado colgado.** Botón *Cancelar* en Trabajos. Los de vídeo tienen corte automático a los 15 minutos.

**Quiero empezar de cero.** Usa **Cerrar proyecto** en la pantalla de Episodios. A partir de ahí,
lo siguiente que importes o crees será un proyecto nuevo.

**He importado un kit y me ha borrado el episodio anterior.** Eso ya no pasa: importar con un
proyecto abierto **añade** un episodio. Si de verdad quieres empezar de cero, cierra el proyecto
antes o elige *Empezar un proyecto nuevo* en el desplegable del panel de importación.

**«La IA no devolvió un JSON válido al traducir».** Era un episodio con bloques muy largos: se
mandaban doce de golpe y la respuesta se cortaba a mitad. Ahora las tandas se miden en palabras,
no en bloques, y si aun así viene cortada la tanda se parte en dos y se reintenta. Un bloque que
siga sin poder traducirse se queda en el idioma original y se avisa en el log, en vez de tumbar
el episodio entero.

---

## 12. Consejo de producción

Sigue la biblia (§7): **produce los 3 primeros episodios antes de estrenar**. Y monta primero un episodio entero con Ken Burns y sin animar nada — así ves el ritmo real antes de gastarte el dinero en clips de vídeo, que es con diferencia lo más caro.
