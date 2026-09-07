<div align="center">

# 🎬 Generador de Contenido

**From a book (or just an idea) to a finished YouTube episode, without opening a video editor.**

[![License: AFL-3.0](https://img.shields.io/badge/License-AFL--3.0-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A518.17-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Windows · macOS · Linux](https://img.shields.io/badge/Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-0078D4?logo=windowsterminal&logoColor=white)](#installation)
[![Dependencies](https://img.shields.io/badge/dependencies-3-brightgreen.svg)](#how-its-built)
[![Local](https://img.shields.io/badge/your%20API%20keys-never%20leave%20your%20machine-success.svg)](#privacy)

AI writes the scripts, generates the images, clones your voice, and assembles the
episode as an MP4 with titles, subtitles and chapters. All on your own machine.

[Installation](#installation) · [How it works](#how-it-works) · [AI providers](#ai-providers) · [Docs](#documentation)

**English** · [Español](README.md)

</div>

<div align="center">

![Four shots from an episode assembled by the program](docs/img/demo.gif)

**This isn't a mock-up: it's a real, complete episode made with the program.**
Script written by AI, images generated, voice cloned, assembly automatic.

### ▶ [Full episodes on YouTube](https://www.youtube.com/@podcastElOcasoRomano)

</div>

---

## Made with this

![Shots from four different episodes](docs/img/muestras.jpg)

Four different episodes of the same series. The **entire channel** — scripts, voice, images and assembly — comes out of this program:
**[youtube.com/@podcastElOcasoRomano](https://www.youtube.com/@podcastElOcasoRomano)**

> The episodes are in Spanish, but the program writes in whatever language you ask it to.

---

## What it is

A local application (Node server + web UI) that covers the **whole production chain** of a YouTube channel or a podcast:

```
    a book · a PDF · an EPUB · an article · or just a topic
                            ↓
                  ✍️  the AI writes the scripts
          (video + podcast + image/video prompts + series bible)
                            ↓
      🖼️ images    🔊 your cloned voice    🎬 clips    🎵 music
                            ↓
          🎞️  assembled MP4 + SRT + YouTube chapters
```

It is **not** a one-click video generator. It's a **studio**: at every step you decide — you pick which of the three proposed images you want, you edit the prompt, you regenerate what doesn't convince you — but you never touch a timeline or nudge a single frame.

## The idea that makes it work

**The voiceover sets the length of every shot.** The narrator takes 43 seconds to read their paragraph → that shot lasts 43 seconds plus the lead-in and lead-out silences. There is nothing to line up by hand, and nothing drifts out of sync: measured drift across a 7½-minute episode is **46 milliseconds**.

And if you don't generate video — which is by far the expensive part — the shots **don't sit still**: a Ken Burns move is applied that reads the camera direction out of the script itself. "dolly-in" pushes in, "pan left to right" sweeps, "tilt up" rises. Free, and it looks like a proper documentary.

---

## Installation

### Option A — Download the app

Everything is bundled: **Node.js and ffmpeg included**, nothing else to install.
Grab the one you need from [Releases](../../releases):

| OS | File | Notes |
|---|---|---|
| **Windows** | `GeneradorContenido-*-x64.zip` | **Start here.** Unzip and run `Generador de Contenido.exe`. Least likely to upset antivirus software |
| | `GeneradorContenido-*-x64.exe` | Installer, with shortcuts |
| | `GeneradorContenido-portable-*.exe` | Single file, installs nothing |
| **macOS** | `GeneradorContenido-*-mac-arm64.dmg` | Apple Silicon (M1 and later) |
| | `GeneradorContenido-*-mac-x64.dmg` | Intel |
| **Linux** | `GeneradorContenido-*-linux-x86_64.AppImage` | Works on any distro. `chmod +x` and run |
| | `GeneradorContenido-*-linux-amd64.deb` | Debian, Ubuntu and derivatives |
| | `GeneradorContenido-*-linux-x64.tar.gz` | Extract and run, installs nothing |

Every release ships a `SHA256SUMS.txt` if you want to verify what you downloaded.

#### macOS: "the application is damaged"

It isn't. Signing a Mac app costs **$99/year**, and without a signature macOS quarantines it. One command clears the flag:

```bash
xattr -cr "/Applications/Generador de Contenido.app"
```

#### Linux: the AppImage

```bash
chmod +x GeneradorContenido-*.AppImage
./GeneradorContenido-*.AppImage
```

Install the DejaVu fonts (`fonts-dejavu` on Debian/Ubuntu) so burned-in titles and subtitles get a decent typeface. The app only reaches for them on Linux, where Georgia and Arial don't ship by default.

#### Windows: SmartScreen and antivirus

SmartScreen will warn you the binary isn't code-signed (a certificate runs €200–400/year). **More info → Run anyway.**

Some antivirus products flag the installer. ESET, for one, deletes it claiming `Backdoor.PHP/Webshell.NBV`. It's a false positive, and here's the check rather than the promise — run with ESET's own command-line scanner (`ecls.exe`):

| What was scanned | Result |
|---|---|
| Source code (`server/`, `public/`, `electron/`) | **0 detections** |
| Unpacked build (`win-unpacked`), 610 objects | **0 detections** |
| Freshly built installer, portable and ZIP | **0 detections** |
| Searching the `.exe` and the `app.asar` for `<?php`, `shell_exec`, `passthru(`, `base64_decode`, `eval($_` | **0 matches** |
| `.php` files inside the package | **none** |

ESET's verdict came prefixed with `@`, which marks a **cloud reputation (LiveGrid)** call, not a signature match. A freshly compiled, unsigned self-extracting executable has no reputation, so it gets lumped in with malware samples. And "webshell" describes exactly what the program genuinely does — it starts a local HTTP server and shells out to `ffmpeg`.

Your options, cheapest first: **use the ZIP** (not self-extracting, doesn't trip the heuristic) · **build it yourself** (the source is all here) · add an exclusion · or report the false positive to your vendor, which helps everyone.

### Option B — From source

```bash
git clone https://github.com/ecomyseo/generador-de-contenido.git
cd generador-de-contenido
npm install
npm start          # opens the desktop app
```

Needs Node.js ≥ 18.17. `ffmpeg` comes in as an npm dependency.

```bash
npm run server     # engine only, drive it from a browser
npm run doctor     # checks ffmpeg, API keys and script parsing
npm test           # the test suites — no API calls, no cost

npm run build        # build for Windows
npm run build-mac    # for macOS
npm run build-linux  # for Linux
```

> **Each OS has to be built on that OS.** The macOS installer needs `hdiutil`, which only exists on macOS, and `ffmpeg-static` only downloads the binary for the machine it's installed on. So you don't need three computers, [`.github/workflows/build.yml`](.github/workflows/build.yml) does it for you: push a `v*` tag and GitHub builds all three and drafts the release.

### Setting up API keys

```bash
cp .env.example .env
```

Fill in **only the ones you'll use** — none are required, and the program starts with none. You can also paste them in **Settings** inside the app without touching files.

`.env` is gitignored. **This repository ships no keys**, and the app's own API never returns a key's value — only whether one exists.

---

## How it works

### 1 · Create the series

![The create-a-series screen](docs/img/ui/01-crear.jpg)

The **Create** tab. Pick where the content comes from:

| Source | What it does |
|---|---|
| **A topic** | The AI writes the series from its own knowledge |
| **A file** | PDF, DOCX, EPUB, TXT, MD, HTML, RTF |
| **Pasted text** | An article, some notes, a chapter |
| **A URL** | Blog post, product page, article. Navigation and banners are stripped… **and the page's own photos are used** |
| **A code folder** | Reads a program's docs and writes its walkthrough video |

Then what it should be: **documentary**, **YouTube video**, **video essay**, **narrative podcast**, **course**, **vertical short** (TikTok · Reels · Shorts), **product video**, **software manual** or **audio fiction**. Plus episode count, duration, language, audience and tone.

**Each format configures itself**: orientation, resolution, typical length, subtitles and cutting rhythm. Duration is asked for in **seconds**, and the program works out how many words actually fit — discounting the silence around each cut — so a 21-second TikTok runs 21 seconds and not 31.

#### The photos come from the page, not from the AI

When the source is a URL, the shots use the **real photos from that page**. For a product page that's the difference between a video that works and one that doesn't.

And before writing a word, **the AI looks at every photo**. Alt text is usually empty — in a Wikipedia test run it was empty on all 22 images — so without seeing them it would be writing blind. With vision it knows photo 4 is *"a scientist in a white coat examining a Petri dish"*, picks which one belongs in each shot, and **narrates what's actually visible**. Anything that reads as a logo or a banner gets dropped. Only what doesn't exist on the page is generated with AI.

The AI produces the full kit:

```
00_README_KIT.md          index
01_GUION_YOUTUBE.md       video script with markers
02_GUION_PODCAST.md       audio version
03_PROMPTS_IMAGENES.md    per-shot image prompts
04_PROMPTS_VIDEOS.md      video prompts + camera moves
05_BIBLIA_PRODUCCION.md   tone, style, voice, music, pipeline
```

A whole book doesn't get sent in one go: it's summarised in parts, then the outline is designed, then episodes are written one at a time. PDFs go straight to the model — Gemini and Claude read them better than any extractor.

> **Already have your scripts?** Great. Put them in the marker format (`[VOZ]`, `[IMAGEN IA]`, `[RÓTULO]`, `[MÚSICA]`, `[ESCENA]`) and hit *Import*. The generator is optional.

### 2 · Your voice

![The voice-recording screen, with the five paragraphs](docs/img/ui/02-mi-voz.jpg)

The **My voice** tab. You record five paragraphs in the browser — deliberately written to cover different registers: neutral narration, questions, numbers, tension and a warm close — and the program creates a **clone of your voice** on ElevenLabs that narrates the whole series.

60 seconds works; 2–3 minutes is noticeably better.

### 3 · Produce

The **Editor** tab. The buttons are numbered in the right order:

```
1 · Images → 1b · Upscale (Magnific) → 2 · Voice → 3 · Animate → 4 · Music → 5 · ASSEMBLE
```

- **Images** — 3 variants per shot; pick one with a click.
- **Upscale** — Magnific Upscaler. Matters more than it sounds: Ken Burns zooms into a still, and without spare resolution that zoom looks mushy. There's also **relight** and **style match** (imposes the look of an approved shot on the rest, so the series hangs together).
- **Voice** — narrates each shot. This is where the episode's real rhythm gets set.
- **Animate** — *optional*. Turns a still into a 5–8 s clip.
- **Music** — an instrumental bed that ducks itself under the narrator (sidechain).
- **Assemble** — MP4 + `.srt` + chapters + an `.ass` for titles.

### 👁 Preview: see it before rendering it

Assembling a 200-shot episode takes hours. Just to check whether an image fits what's being said over it, that's a terrible trade.

**Preview** shows each shot full-screen with its voiceover playing, and **encodes nothing** — it's instant. Since each shot lasts exactly as long as its audio (the same rule the real assembly uses), **the pacing you see is the pacing you'll get**.

Space pauses, ← → move, Esc closes.

### Several images in one shot

A long narration block over a single photo drags. **Ctrl+click** the thumbnails to add images to a shot's sequence and they cross-fade between each other. The shot lasts the same: it's split between however many it has.

### It warns you before assembling

Hit assemble and it checks the episode first, stopping if there are shots with no image, images generated but never picked, or text that was never voiced. You can confirm and assemble anyway — normal when you want to see a half-finished episode — but you no longer find out after eight hours that fourteen shots came out black.

### Lip sync, which is where the trick shows

Video models, the moment they see a face, make it talk. Always. In a documentary the voice belongs to a **narrator who isn't on screen**, so what you got was a Roman moving his mouth while saying nothing, out of sync with a voice that isn't his. It fools you for half a second and then it screams.

The script already knows who speaks in every block, so the model just gets told:

| In the script | What the video model is asked for |
|---|---|
| `[VOZ]` with no name, or `[VOZ:NARRADOR]` | Voice-over: **every mouth closed and still.** The face lives through eyes, blinking and breathing |
| `[VOZ:BRUNO]` | Lips, jaw and tongue **in sync with Bruno's literal line**, in the audio language |

When two people talk, only whoever has the turn moves their mouth; the other listens with theirs closed.

**And it adapts to the model.** Veo and Grok Imagine generate audio, so they actually pronounce the line and can lip-sync to it — they get the literal quoted text. The Kling family (fal, Replicate, Freepik) is mute and truncates long prompts, so asking it for phoneme accuracy is wasted budget: it only gets *who is talking and who is silent*.

Turn it off in **Settings → Style → Lip movement** if you prefer the old behaviour.

---

## Subtitles with the spoken word highlighted

What works in vertical: the word being said is highlighted, which holds attention far better than a static block of text. The plain `.srt` is still produced separately for YouTube.

> Timing is **approximate**: it is worked out from how long each word takes to say, not by listening to the audio. Plenty for following along; not enough for dubbing.

And **titles now have six designs** — documentary, news, minimal, impact, manuscript, technical — each with its own font, colour, size and position.

## Intro, outro and safe area

Drop in an MP4 for the front and another for the end; they adapt themselves to your episode resolution and frame rate. **Optional.**

And titles keep clear of where the apps put their own interface: in vertical, TikTok covers roughly the bottom 20% and YouTube the top 10%.

## Find and replace

**Ctrl+F**, across narration, titles, prompts and notes. Replacement is previewed before it applies, and **it flags the shots whose voice is already recorded**: changing the text does not change the audio, so those have to be re-narrated.

## Audio comes out at the level YouTube expects

Without touching anything. Platforms **normalise everything** you upload to about -14 LUFS: if your episode is quieter they turn it up, and the background hiss comes up with it; if it is louder they turn it down and it loses punch. It now arrives already in the right place.

And the Ken Burns move **eases in and out** instead of starting abruptly and stopping dead, which is how a real camera moves.

## Quick draft

Assembles the episode **for real** but at low resolution and full speed: more than twice as fast in testing. It lasts exactly as long as the good render, so the pacing you see is the pacing you get.

## Re-assembling costs seconds, not hours

Change one image in a shot and assemble again: **only that shot is redone**. A segment is deterministic — it comes from some images, a duration, a camera move and some settings — so a fingerprint of those inputs is stored, and if nothing changed it gets reused.

And if assembly is interrupted, it **picks up where it left off**: progress is written every ten shots rather than at the end, which is precisely the case that hurts.

It also **tells you how long it will take** before starting. The first time it says so is a guess; after that the number comes from your own previous runs.

### And it flags shots that will drag

More than 90 seconds on a single still image is a photo sitting there for a minute and a half: past ~107 s the Ken Burns move is so slow it stops being perceptible. The pre-flight check points them out, and now there is a fix — split the shot across several images.

### Pacing

**Settings → Assembly → Pacing** scales the silences around the voice: *brisk* for social, *unhurried* for narrated documentary, *solemn* for plenty of air. It is what changes the feel of an episode most. Individual shots can carry their own and they win.

## Making it not take eight hours

One 200-shot chapter took **eight hours**. Measured where the time went, three things came out:

**The encoder was hardcoded** — everything went through `libx264 -preset medium`, which is excellent and also the slowest. But ffmpeg ships NVENC, Quick Sync and AMF compiled in **always**, whether or not the card and driver exist, so listing them proves nothing: you have to actually try them. It now does that at startup and picks the best one that really works.

Measured with `scripts/bench-codec.js` over 6 s of documentary footage at 1080p, on a dual-core Intel m3 laptop:

| Encoder | Time | VMAF |
|---|---|---|
| `h264_qsv` (Intel GPU) | **2.2 s** | 94.8 |
| `h264_mf` | 3.8 s | 93.5 |
| `libx264 -veryfast` | 6.9 s | 93.8 |
| `libx264 -medium` ← *the old default* | **20.6 s** | 96.3 |

VMAF is Netflix's metric: 95+ is indistinguishable, 90+ very good. **The GPU is 9.4× faster for a point and a half nobody sees.**

**Shots were rendered one at a time** — with 200 shots, the machine spent hours with a single core busy. They now run several at once, bounded by core count and, when encoding on GPU, by how many concurrent sessions the card allows: exceed that and the extra ones die mid-job.

**The blurred background was recomputed every frame** — 1,800 times per shot, from a still image, with identical results every time. Now once: 28.2 s → 14.0 s.

The three multiply. **Settings → Assembly** tells you what it found on your machine.

## AI providers

| Task | Providers | Recommended |
|---|---|---|
| **Scripts and prompts** | Claude · Gemini · OpenAI · Grok | Claude |
| **Images** | Gemini · **Grok Imagine** · Freepik (Mystic) · fal.ai (Flux) · Replicate · OpenAI | Gemini |
| **Upscale / relight / style** | **Magnific** (Freepik) | Magnific |
| **Video** | Gemini (**Veo 3.1** Lite/Fast/standard) · fal.ai (**MiniMax H3**, LTX, Kling, Veo) · **Grok Imagine** · Replicate · Freepik | Veo 3.1 Lite or MiniMax H3 Max Turbo |
| **Voice and cloning** | **ElevenLabs** · OpenAI TTS · Gemini TTS | ElevenLabs |
| **Music** | ElevenLabs Music · Replicate · fal.ai | ElevenLabs |

![Settings: one API key field per service](docs/img/ui/03-ajustes.jpg)

You choose a provider **per task** in Settings. **No key is mandatory**: it runs with whatever you have. Keys live in a local `.env` and never leave your machine.

It also speaks to models running **on your own computer**, which need no key and cost nothing: Ollama, LM Studio, Jan, llama.cpp/vLLM, LocalAI, Stable Diffusion WebUI, ComfyUI and Piper.

Model names and API paths are **editable text fields**. When a provider renames a model or moves an endpoint — and they do, often — you fix it in Settings without touching code.

---

## What it costs

For a 10-episode series:

| Item | Ballpark |
|---|---|
| Scripts (text AI) | cents |
| Images (3 variants × ~8 shots × 10 eps) | a few euros |
| Voiceover + cloning | ElevenLabs monthly plan (~€5–22) |
| Music | cents |
| **Generative video** | **tens of euros per episode** |

> Video costs more than everything else combined. **Assemble with Ken Burns first, watch it, and only animate the 2–3 shots that genuinely ask for it.** The trailer is where it pays off best.

Set spending limits in each provider's console. That's the only real safety net.

---

## Documentation

Currently in Spanish.

| Document | Who for |
|---|---|
| [User manual](docs/01_MANUAL_USUARIO.md) | From zero to a published episode |
| [Technical docs](docs/02_DOC_TECNICA.md) | Architecture, API, assembly engine |
| [AI providers guide](docs/03_GUIA_IAS_Y_ALTAS.md) | What to sign up for and how |

---

## How it's built

```
server/
  index.js       Express bootstrap
  config.js      .env + settings + paths (dev mode and packaged mode)
  generator.js   source → outline → scripts (the whole kit)
  extract.js     PDF/DOCX/EPUB/TXT → text (own ZIP reader, no dependencies)
  web-read.js    a URL → clean Markdown, with its real images
  labios.js      lip sync: who talks in each shot and who stays quiet
  codecs.js      what this machine can encode (probed for real, not listed)
  revision.js    whether the episode is ready, before spending hours
  cachemontaje.js skip shots that have not changed
  estimar.js     how long it will take, learned from your own runs
  rotulos.js     title designs and highlighted subtitles
  buscar.js      find and replace across the whole episode
  costes.js      what it will cost, before you press the button
  parser.js      marked-up markdown → episodes and shots
  project.js     on-disk state, multi-project, asset management
  studio.js      production operations and assembly orchestration
  ffmpeg.js      Ken Burns, concat, ducked mix, ASS titles, SRT
  voices.js      recording, audio cleanup and voice cloning
  jobs.js        background queue with SSE progress
  routes.js      HTTP API
  providers/     gemini · claude · openai · grok · elevenlabs · freepik · fal · replicate
public/          UI (HTML + JS, no framework, no build step)
```

Three dependencies: `express`, `ffmpeg-static`, `ffprobe-static`. That's it.

**Adding a provider** = one file in `providers/` exporting `{id, name, caps, ...methods}` and one line in the registry.

## Tests

```bash
npm run doctor            # environment, keys and script parsing
npm test                  # both suites below
node test-labios.js       # 62 checks: lip sync per provider, provider registration
node test-montaje.js      # 117 checks
node test-buscar.js       # 19 for find/replace and cost estimation
npm run comprobar-ui      # loads the UI in Electron and looks for errors: exact duration, fit modes, camera, multi-image shots,
                          #   encoders and the pre-flight check
node scripts/bench-codec.js your-video.mp4   # which encoder suits YOUR machine
node test-render.js 1     # assembles a full episode from synthetic material, no API calls
```

`test-montaje.js` guards the thing everything else rests on: that a rendered shot comes out at **exactly** the requested duration. `test-render.js` builds a whole episode and **fails if sync drift exceeds 0.5 s** — it's the regression test for the assembly engine.

## Privacy

- The server listens on `127.0.0.1` only. Not reachable from your network.
- Keys live in `.env` (gitignored). The API never returns a key's value, only whether it exists.
- **Nothing runs on its own.** No scheduled jobs, no automatic reprocessing: every paid call comes from a click of yours.
- Your voice recordings stay in `data/voz/`. They're only sent to ElevenLabs when you press *Create my cloned voice*.

## Contributing

Bugs and ideas go to [Issues](../../issues); there's a template for each.

If you send a pull request:

- **No new dependencies.** Three is deliberate, and that's the point. If the Node standard library can do it, it does it.
- **A new provider** = one file in `server/providers/` exporting `{ id, name, caps, ...methods }`, plus one line in the registry in `providers/index.js`. Nothing else.
- **Before opening the PR**, run the tests:
  ```bash
  npm test
  node test-render.js 1
  ```
  The second one fails on its own if sync drift goes over 0.5 s.
- **Never commit a `.env`**, a key, or a path off your own disk.

Spanish and English are both fine in issues and PRs.

## Who makes it

Written by **Ecom Experts**. If you happen to work with e-commerce,
my other corner of the internet is [gmartos.es](https://gmartos.es): modules, tutorials
and help for **PrestaShop, in Spanish**. Unrelated to this, but there it is.

The channel where you can see the output: [youtube.com/@podcastElOcasoRomano](https://www.youtube.com/@podcastElOcasoRomano).

## License

[AFL-3.0](LICENSE) · *Ecom Experts*

The AI services it connects to have their own terms and pricing. This program includes no keys and no credits.
