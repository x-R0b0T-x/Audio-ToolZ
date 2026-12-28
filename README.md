<div align="center">
  <img src="prez/v2/zonyx-mascot.webp" alt="ZØNYX, the Audio ToolZ Studio Mascot" width="240" />
  <h1>Audio ToolZ</h1>
  <p><strong>The Free, Lightweight, Portable Windows Audio Workstation (DAW) &amp; Pro Music Editor for Editing, Sampling, Vocal Processing, Audio Restoration &amp; Mastering, in 10 Languages.</strong></p>
  <p><em>Open-source (GPL-3.0) with 100% local offline audio processing (optional online metadata &amp; cover art lookup in Z-Tag / Z-Ripper). Zero Electron bloat. Zero installers. ~11.6 MB standalone portable Windows executable powered by Tauri v2, Rust, 14 AudioWorklet processors, Web Workers &amp; C++/WASM DSP.</em></p>

  <p>
    <a href="https://github.com/x-R0b0T-x/Audio-ToolZ/releases/latest"><img alt="Download Portable Windows EXE" src="https://img.shields.io/badge/DOWNLOAD_v2.1-PORTABLE_WINDOWS-39FF14?style=for-the-badge&logo=windows&logoColor=0B0B0B&labelColor=0D0D14"></a>
    &nbsp;
    <a href="https://github.com/x-R0b0T-x/Audio-ToolZ/stargazers"><img alt="GitHub Stars" src="https://img.shields.io/github/stars/x-R0b0T-x/Audio-ToolZ?style=for-the-badge&logo=github&color=B34DFF&labelColor=0D0D14"></a>
    &nbsp;
    <a href="https://t.me/Audio_ToolZ"><img alt="Telegram Community" src="https://img.shields.io/badge/TELEGRAM-COMMUNITY-26A5E4?style=for-the-badge&logo=telegram&logoColor=white&labelColor=0D0D14"></a>
    &nbsp;
    <a href="https://www.paypal.com/ncp/payment/GAUJE54VM28T8"><img alt="Support on PayPal" src="https://img.shields.io/badge/PAYPAL-SUPPORT_PROJECT-0070BA?style=for-the-badge&logo=paypal&logoColor=white&labelColor=0D0D14"></a>
  </p>

  <p>
    <img alt="Windows 64-bit" src="https://img.shields.io/badge/Platform-Windows_64--bit-0078D4?style=flat-square&logo=windows&logoColor=white">
    <img alt="Portable ~11.6 MB" src="https://img.shields.io/badge/Portable_EXE-~11.6_MB_(Zero_Installer)-39FF14?style=flat-square&labelColor=14101C">
    <img alt="Zero Electron" src="https://img.shields.io/badge/Runtime-Zero_Electron-FF2A55?style=flat-square&labelColor=14101C">
    <img alt="Tauri v2" src="https://img.shields.io/badge/Built_With-Tauri_v2-FFC131?style=flat-square&logo=tauri&logoColor=white&labelColor=14101C">
    <img alt="Rust Backend" src="https://img.shields.io/badge/Core-Rust_+_Lofty_0.26-DEA584?style=flat-square&logo=rust&logoColor=white&labelColor=14101C">
    <img alt="C++ and WASM DSP" src="https://img.shields.io/badge/DSP-C%2B%2B_%2F_WASM_%2F_AudioWorklet-B34DFF?style=flat-square&logo=cplusplus&logoColor=white&labelColor=14101C">
    <img alt="React 19 and TypeScript" src="https://img.shields.io/badge/UI-React_19_%2B_TypeScript-61DAFB?style=flat-square&logo=react&logoColor=white&labelColor=14101C">
    <img alt="WebGL2 GPU Bloom" src="https://img.shields.io/badge/Graphics-60_FPS_%2B_WebGL2_GPU_Bloom-39FF14?style=flat-square&logo=webgl&logoColor=white&labelColor=14101C">
    <img alt="10 Languages" src="https://img.shields.io/badge/Languages-10_Languages-00C2FF?style=flat-square&labelColor=14101C">
    <img alt="Themes" src="https://img.shields.io/badge/Themes-Studio_Dark_%7C_Foundry_%7C_Matrix-FF7B00?style=flat-square&labelColor=14101C">
    <img alt="License GPL v3" src="https://img.shields.io/badge/License-GPL--3.0-B34DFF?style=flat-square&labelColor=14101C">
    <img alt="Linux and macOS Planned" src="https://img.shields.io/badge/Roadmap-Linux_%26_macOS_Ports-FFB020?style=flat-square&labelColor=14101C">
  </p>

  <p>
    <a href="#why-audio-toolz">Why Audio ToolZ</a> &bull;
    <a href="#10-languages--instant-studio-onboarding">10 Languages</a> &bull;
    <a href="#interface-bpm-kick-magnet--matrix-theme">Interface &amp; Themes</a> &bull;
    <a href="#z-mastering-studio">Z-Mastering</a> &bull;
    <a href="#all-18-built-in-dsp-effects--processors">18 DSP Effects</a> &bull;
    <a href="#complete-studio-utilities-z-tag-z-splitter-z-ripper--more">Studio Utilities</a> &bull;
    <a href="#supported-audio-formats">Audio Formats</a> &bull;
    <a href="#architecture--portable-distribution">Architecture &amp; Download</a> &bull;
    <a href="#roadmap--community">Roadmap</a>
  </p>
</div>

---

## Why Audio ToolZ?

**Audio ToolZ** is engineered from the ground up to be **a fast, lightweight, open-source digital audio workstation (DAW) and audio workspace for Windows**. Whether you are slicing tight drum loops on the kick, producing polished lead vocals, restoring noisy vinyl records, editing metadata tags across a FLAC/WAV/MP3/OGG library, splitting `.cue` sheets, ripping Audio CDs, or finalizing a broadcast-ready **32-bit float** master, every tool lives inside one portable executable that launches in under a second.

Most free audio editors either look stuck in 1998, ship as 250+ MB **Electron** bundles, or force you to boot a heavy DAW just to slice a sample and audition an EQ. **Audio ToolZ changes the game:**

- **All-in-One Studio Powerhouse**: Surgical waveform editing, **Z-Mastering** modular console, **18 built-in DSP effects &amp; processors** (including **Z-Multiband Monster** &amp; **Z-VoX**), **Z-Tag** (Rust Lofty 0.26), **Z-Splitter**, **Z-Ripper**, batch folder processing, `.cue` mix assembly, Auto-Cue silence splitting, and live audio recording.
- **Instant Beat-Locked Workflow**: Built-in **BPM &amp; adaptive kick transient detection** (65 to 300 BPM) snaps your selection handles directly onto kick attacks, while tempo-aware processors stay locked to your groove.
- **Hybrid Real-Time DSP Engine (14 AudioWorklets + Web Workers + C++/WASM)**: Sculpt EQ curves, multiband dynamics, vocal chains, stereo width, transient punch, reverb spaces, and brickwall limiting **live during playback** (~2.6 ms AudioWorklet processing) with offline export parity.
- **100% Local Audio Processing (Optional Online Metadata)**: All audio editing, playback, recording, DSP effects, restoration, mastering, and file encoding run completely offline on your PC with zero external plugins, zero accounts, and zero telemetry. Only optional metadata and cover art lookups (**MusicBrainz**, **Cover Art Archive**, **Apple Music / iTunes**, and **Discogs**) use an internet connection when triggered from **Z-Ripper** or **Z-Tag**.
- **10 Languages &amp; ZØNYX Built-In Studio Guide**: Instant language selection on first launch across 10 languages covering the UI, effects, presets, tutorial, and **?** ZØNYX help sheets inside every effect.
- **60 FPS Fluidity + Optional WebGL2 GPU Bloom**: Offscreen waveform caching, hardware-accelerated neon lighting, and crisp 60 FPS scopes and meters that never starve your audio thread.

| Feature | Audio ToolZ | Typical Free Editors | Electron Audio Apps |
| :--- | :--- | :--- | :--- |
| **Portable Size** | **~11.8 MB standalone EXE** | 40 to 90 MB installer | 140 to 300+ MB |
| **Runtime** | **Tauri v2 + Rust + WebView2** | Legacy desktop toolkit | Bundled Chromium |
| **Mastering Console** | **Dedicated Z-Mastering Rack + LUFS / True Peak** | None | Plugin-dependent |
| **Built-In Effects** | **18 DSP Effects &amp; Processors (14 AudioWorklets, Workers, WASM)** | Offline destructive filters | Variable JS thread stalls |
| **Vocal & Multiband** | **Z-VoX (4-Column Suite) + Z-Multiband Monster** | Basic single-band tools | Paid add-ons |
| **Metadata, CUE & CD** | **Z-Tag (Lofty 0.26) + Z-Splitter + Z-Ripper** | External tools required | Not included |
| **Languages** | **10 Full Languages (UI, Effects, Presets, Tutorial &amp; Help)** | Partial community packs | English-only |
| **Installation** | **Standalone Portable (Zero Installer / Zero App Registry Edits)** | System-wide setup | Heavy background updater |

---

## 10 Languages & Instant Studio Onboarding

<p align="center">
  <img src="prez/v2/00-welcome-10-languages.webp" alt="Audio ToolZ v2.0 10-Language Welcome Screen with ZØNYX" width="760" />
</p>
<p align="center"><em><strong>First-Launch International Selector</strong>: Pick from 10 complete translations with crisp vector SVG flags (Français, English, Español, Deutsch, Italiano, Português, Nederlands, 日本語, 中文, 한국어) and switch anytime in Settings.</em></p>

<p align="center">
  <img src="prez/v2/01-studio-ready-zonyx.webp" alt="Audio ToolZ v2.0 Studio Opening Screen with ZØNYX Ready to Mix" width="920" />
</p>
<p align="center"><em><strong>Ready to Mix</strong>: Clean harmonized metallic-violet studio cockpit with ZØNYX at the decks, floating Control deck, real-time studio clock, and zero clutter.</em></p>

---

## Interface, BPM Kick Magnet & Matrix Theme

<p align="center">
  <img src="prez/v2/02-main-interface.webp" alt="Audio ToolZ v2.0 Studio Dark Main Interface in Live Playback" width="920" />
</p>
<p align="center"><em><strong>Studio Dark Theme (Default)</strong>: Dual-channel violet/green 32-bit float waveform, automatic BPM &amp; adaptive kick detection grid, active loop selection, and floating Control deck with 1px-accurate live Colored Waveform.</em></p>

<p align="center">
  <img src="prez/v2/03-matrix-theme.webp" alt="Audio ToolZ v2.0 Matrix Theme in Live Playback" width="920" />
</p>
<p align="center"><em><strong>Matrix Theme</strong>: Pure black &amp; phosphor-green studio cockpit, selectable anytime in Settings and persisted across launches.</em></p>

- **Intuitive 3-Gesture Mouse Workflow**:
  - **Hold Left Mouse Button**: Place and drag the loop start bar anywhere on the waveform.
  - **Hold Right Mouse Button**: Place and drag the loop end bar directly on the canvas.
  - **Mouse Wheel**: Zoom smoothly down to individual samples or back out to the full track overview.
- **BPM & Adaptive Kick Magnet**: Detects global tempo (65 to 300 BPM) and locks markers onto surgical kick attacks, magnetically snapping your selections for tight, click-free 1, 2, or 4-bar loops.
- **Floating Real-Time Control Deck**: Instant Volume, Balance, Speed, Loop & Reverse playback, live Mic/Line recording, and **6 real-time visualizers** (hi-res **Colored Waveform** by default, Stereo Spectrum, Oscilloscope, Spectrogram, Polar Vectorscope, and VU Meter).
- **WebGL2 GPU Acceleration Toggle**: Toggle hardware-accelerated Bloom lighting directly from the top-right **GPU** badge or Settings.

---

## Z-Mastering Studio

**Z-Mastering** is a dedicated full-screen 3-column modular mastering console built right into Audio ToolZ (`Ctrl+Shift+M`). Build custom drag-and-drop mastering chains from all studio modules plus three native mastering processors (**Z-Maximizer**, **Z-Bass Control**, and **Z-Unlimiter**), audition **69 curated mastering chains** across 6 genre and delivery families (`Streaming -14 LUFS`, `Club Master`, `Transparent Master`, and more), and monitor your final loudness in real time.

<p align="center">
  <img src="prez/v2/04-z-mastering-studio.webp" alt="Z-Mastering Console Overview with Live Rainbow IN/OUT Meters and LUFS Readout" width="920" />
</p>
<p align="center"><em><strong>Z-Mastering Console</strong>: Live stereo IN/OUT LED metering with peak hold, real-time <strong>True Peak (dBTP)</strong>, <strong>Integrated LUFS (LUFS-I)</strong>, <strong>Loudness Range (LRA)</strong>, stereo width &amp; L/R trim knobs, and instant A/B, Gain Match, Delta, Mono, Dim -12 dB, and Codec auditioning.</em></p>

<p align="center">
  <img src="prez/v2/05-z-mastering-rack.webp" alt="Z-Mastering Active Chain Rack with Z-Equalizer, Z-Compressor and Z-Limiter" width="920" />
</p>
<p align="center"><em><strong>Live Modular Mastering Chain</strong>: Drag-and-drop module routing (<code>AUDIO IN &rarr; Z-Equalizer &rarr; Z-Compressor &rarr; Z-Limiter &rarr; MASTER</code>) with per-slot Wet/Dry Mix, Solo, Bypass, embedded real-time module view, and zero double Wet/Dry mixing.</em></p>

---

## All 18 Built-In DSP Effects & Processors

Open any processor directly from the **Effects** menu (or insert it inside **Z-Mastering**). Every standalone processor starts cleanly, includes a live **power/bypass toggle** for instant A/B comparison, a **?** studio help sheet from **ZØNYX**, real-time live parameter feedback, and zero-stutter playback auditioning before clicking **Apply**.

---

### 1. Z-Multiband Monster

<p align="center">
  <img src="prez/v2/06-z-multiband-monster.webp" alt="Z-Multiband Monster 3/4/5-Band Mastering Dynamics Processor" width="840" />
</p>

**Z-Multiband Monster - 3 / 4 / 5-Band Mastering Dynamics Processor**:
Inspired by flagship mastering multiband engines, split your mix into **3, 4, or 5 bands** with Linkwitz-Riley 24 dB/oct draggable crossovers, interactive multi-point transfer curves, live scrolling level/gain-reduction monitor, per-band saturation & stereo width, an independent **Master** stage with real **True Peak 4x** telemetry, **45 factory presets**, and personal preset saving.

---

### 2. Z-VoX

<p align="center">
  <img src="prez/v2/07-z-vox.webp" alt="Z-VoX 4-Column Vocal Production Suite" width="840" />
</p>

**Z-VoX - All-in-One 4-Column Vocal Production Suite**:
Shape release-ready vocals in seconds across four color-coded columns: **DYNAMICS** (compressor + de-esser with live GR/DS meters and mouse-wheel Ratio/Makeup controls with pink progressive illumination), **TONE** (sculpting vocal EQ with live analyzer and luminous **AIR+** brilliance halo), **SPACE** (Reverb & tempo-synced Stereo/Ping-Pong Delay with ducking meters and mouse-wheel duck/time controls with dark-green progressive illumination), and **SFX** (8 creative vocal engines including Pitch Widener, Saturation, Chorus, Phaser, Radio, Telephone, Amp, and Mic). Includes factory global presets, per-block mode presets, personal preset saving, and 10-step Undo/Redo.

---

### 3. Z-Equalizer

<p align="center">
  <img src="prez/v2/08-z-equalizer.webp" alt="Z-Equalizer 7-Band Parametric Equalizer with Live Colored Spectrum" width="820" />
</p>

**Z-Equalizer - 7-Band Parametric Equalizer with Colored Live Spectrum**:
Sculpt tonal balance across 7 color-coded precision bands (`Low Shelf`, `Peaking`, `High Shelf`, `Low/High Pass`, adjustable `Q` & slope) layered directly over a real-time musical frequency analyzer. Each vertical fader links visually with its numbered handle for effortless surgical cuts and mastering polish.

---

### 4. Z-Compressor

<p align="center">
  <img src="prez/v2/09-z-compressor.webp" alt="Z-Compressor Dedicated Real-Time Studio Compressor" width="760" />
</p>

**Z-Compressor - Dedicated Studio Dynamics Compressor**:
Dial in drum punch, vocal glue, or transparent master bus control with **Threshold**, **Ratio**, **Soft/Hard Knee**, **Attack**, **Release**, **Input**, **Makeup**, and **Ceiling** over a live interactive transfer curve and real-time **IN / OUT / GR** metering.

---

### 5. Z-Limiter

<p align="center">
  <img src="prez/v2/10-z-limiter.webp" alt="Z-Limiter True Peak 4x Brickwall Mastering Limiter" width="760" />
</p>

**Z-Limiter - True Peak 4x Brickwall Mastering Limiter**:
Maximize competitive loudness cleanly with **True Peak 4x** inter-sample protection, **Auto-Release**, configurable **Lookahead**, and a live scrolling peak & gain-reduction timeline alongside **IN / OUT / GR** telemetry and factory streaming presets.

---

### 6. Z-Clipper

<p align="center">
  <img src="prez/v2/11-z-clipper.webp" alt="Z-Clipper Soft and Hard Clipper with 4x Oversampling" width="760" />
</p>

**Z-Clipper - Musical Soft & Hard Clipper (1x / 2x / 4x Oversampling)**:
Tame sharp peaks and add analog punch without compressor pumping. Switch between **Soft** (`Soft`, `Warm`, `Tight`) and **Hard** clipping curves with selectable **1x / 2x / 4x** oversampling, real-time transfer curve visualization, parallel **Mix**, and sample-exact offline latency alignment.

---

### 7. Z-Transient

<p align="center">
  <img src="prez/v2/12-z-transient.webp" alt="Z-Transient 60 FPS Bipolar Transient Shaper" width="780" />
</p>

**Z-Transient - High-Precision Bipolar Transient Shaper**:
Boost drum snap or tighten muddy tails independently using **Attack**, **Pump**, **Sustain**, **Release**, **Output**, parallel **Mix**, and built-in **0 dBFS Clip** protection, watched live on a 60 FPS scrolling bipolar oscilloscope showing green shaped output, violet transient cuts, and a dynamic white gain curve.

---

### 8. Z-Reviver

<p align="center">
  <img src="prez/v2/13-z-reviver.webp" alt="Z-Reviver Analog Harmonic Exciter with 4x OS" width="780" />
</p>

**Z-Reviver - Analog Body, Clarity & Air Harmonic Exciter (4x OS)**:
Breathe immediate depth, harmonic warmth, and crisp top-end sheen into dull mixes or flat samples using **Input**, **Shape**, **Life**, parallel **Mix**, **Output**, and zero-aliasing **4x OS** oversampling with live `BODY / CLARITY / AIR` dB readouts.

---

### 9. Z-Deesser

<p align="center">
  <img src="prez/v2/14-z-deesser.webp" alt="Z-Deesser Multiband Vocal Sibilance Controller" width="760" />
</p>

**Z-Deesser - Surgical Multiband Sibilance & Harshness Tamer**:
Control piercing `S`, `T`, and harsh hi-hat energy across four selectable frequency ranges (`Low-Hi`, `Mid-Hi`, `High`, `Hi-End`) without dulling vocal presence. Includes live spectral sibilance highlighting, **Normal / Filter / Diff** audition modes, circular **Processing** indicator, and dedicated **GR** meter.

---

### 10. Z-Stereo

<p align="center">
  <img src="prez/v2/15-z-stereo.webp" alt="Z-Stereo 4-Band Linkwitz-Riley M/S Imager and Polar Vectorscope" width="820" />
</p>

**Z-Stereo - 4-Band Linkwitz-Riley Mid/Side Stereo Imager**:
Keep sub-bass mono-solid while opening mids and highs into a wide soundstage. Drag the 3 vertical crossover bars directly across the color-coded M/S spectrum (`Lows`, `Low Mids`, `High Mids`, `Highs`), engage **Stereoize Modes I & II**, and verify phase safety in real time with the **Polar Vectorscope** and **Correlation Trace**.

---

### 11. Z-Reverb

<p align="center">
  <img src="prez/v2/16-z-reverb.webp" alt="Z-Reverb Algorithmic and FDN 8x8 Studio Reverb" width="780" />
</p>

**Z-Reverb - Algorithmic & FDN 8x8 Hadamard Acoustic Space Processor**:
Craft intimate rooms, lush concert halls, vintage plates, chambers, or classic springs (`Room`, `Hall`, `Plate`, `Chamber`, `Spring`) powered by selectable **Classic** and **FDN 8x8** engines. Features tempo-syncable **Pre-delay**, **Freeze**, built-in **Ducking**, **Direct / Early / Reverb** faders, and **Stereo / Panoramic / Mono** width inside a live room visualizer.

---

### 12. Z-Delay

<p align="center">
  <img src="prez/v2/17-z-delay.webp" alt="Z-Delay Tempo-Synced Mono, Stereo and Ping-Pong Echo" width="760" />
</p>

**Z-Delay - Tempo-Synced Mono, Stereo & Ping-Pong Echo**:
Lock rhythmic echoes to 22 musical divisions (normal, dotted, and triplet values from `1/64` to `4/1`) synced to your detected BPM, with independent **Loop Filters** (`Low cut`, `High cut`), analog **Tape / Wow / Flutter** coloration, built-in **Ducking**, stereo **Width**, and luminous **L / R** bounce visualization.

---

### 13. Z-Chorus

<p align="center">
  <img src="prez/v2/18-z-chorus.webp" alt="Z-Chorus Multi-Voice Stereo Modulator" width="760" />
</p>

**Z-Chorus - Rich Multi-Voice Stereo Chorus**:
Thicken synths, guitars, pads, and backing vocals with up to **4 phase-offset voices**, free Hz or BPM-locked **Tempo** rate, modulation **Depth**, **Delay**, stereo **Width**, and **Mix**, displayed on a glowing multi-voice LFO oscilloscope.

---

### 14. Z-Flanger

<p align="center">
  <img src="prez/v2/19-z-flanger.webp" alt="Z-Flanger Sweeping and Through-Zero Comb Modulator" width="760" />
</p>

**Z-Flanger - Studio Sweeping & Through-Zero Flanger**:
Deliver classic jet sweeps or metallic phase textures with **-95% to +95% feedback**, phase-coherent **Through-0** cancellation mode, BPM tempo lock, stereo width, and live 3-rail LFO telemetry.

---

### 15. Z-Fades

<p align="center">
  <img src="prez/v2/20-z-fades.webp" alt="Z-Fades Interactive Multi-Point Fade In and Out Editor" width="600" />
</p>

**Z-Fades - Multi-Point Fade In / Fade Out Curve Sculptor**:
Shape silky transitions with **Linear**, **Exponential**, and **S-Curve** presets or drop, drag, and round custom Bézier points directly over the audio waveform with a live playhead.

---

### 16. Z-Pitcher

<p align="center">
  <img src="prez/v2/21-z-pitcher.webp" alt="Z-Pitcher Signalsmith Stretch Speed and Pitch Shifter" width="640" />
</p>

**Z-Pitcher - Independent C++ / WASM Time-Stretch & Pitch Shifter**:
Powered by **Signalsmith Stretch**, shift musical pitch from **-12 to +12 semitones** and speed from **0.5x to 2.0x** independently without metallic artifacts, ideal for tempo-matching loops, vocal pitching, or deep octave drops.

---

### 17. Z-Denoiser

<p align="center">
  <img src="prez/v2/22-z-denoiser.webp" alt="Z-Denoiser Capture-Guided Spectral Noise Reduction" width="620" />
</p>

**Z-Denoiser - Capture-Guided Spectral Noise Reduction**:
Capture a noise print of room hiss, hum, or tape floor and cleanly attenuate up to **36 dB** of background noise with adjustable **Sensitivity**, monitored live on a green spectral contour oscilloscope.

---

### 18. Z-Pop/Click

<p align="center">
  <img src="prez/v2/23-z-pop-click.webp" alt="Z-Pop/Click LSAR Vinyl Click and Crackle Restoration" width="680" />
</p>

**Z-Pop/Click - LSAR / LPC Vinyl Click, Pop & Crackle Restoration**:
Restore digitized vinyl records cleanly using linear-prediction (**LSAR/LPC**) impulse reconstruction, 5 restoration profiles (`Gentle`, `Clean vinyl`, `Worn vinyl`, `Heavy scratches`, `Max restore`), **Stereo vinyl correlation** to protect drum transients, visual red defect markers, and **Audition removed clicks (Diff)** mode.

---

## Complete Studio Utilities (Z-Tag, Z-Splitter, Z-Ripper & More)

Beyond real-time audio editing and mastering, Audio ToolZ v2.0 includes a full suite of studio preparation and archival tools directly in the **Tools** menu:

- **Z-Tag (Batch Metadata & Cover Art Editor - Powered by Rust Lofty 0.26.0)**:
  - Edit tags across batches of audio files with atomic safe writes, automatic backups, and instant rollback.
  - Native support for **8 writable formats** (`MP3`, `FLAC`, `WAV`, `AIFF`, `M4A`, `OGG`, `OPUS`, `APE`) without audio re-encoding.
  - Custom tag fields, case conversion, auto-numbering, bidirectional filename-to-tag synchronization, and built-in HD album cover art lookup.
- **Z-Splitter (Lossless `.cue` Album Splitter)**:
  - Split continuous albums using single-file or multi-file `.cue` sheets with sample-exact boundaries across **8 supported extensions** (`.wav`, `.aif`, `.aiff`, `.flac`, `.mp3`, `.m4a`, `.mp4`, `.ogg`; `OPUS`, `APE`, and `WMA` are not supported in Z-Splitter v2.0).
  - Automatic pregap handling, hidden track (**HTOA**) detection, customizable filename masks, and automatic tag & cover art writing.
- **Z-Ripper (Audio CD Extractor)**:
  - Rip physical Audio CDs into individual tracks or complete album images with `.cue` sheets, encoding straight to WAV, FLAC, MP3, or OGG.
  - Automatic **DiscID** identification (MusicBrainz), Apple Music / iTunes & Discogs lookup, and integrated HD cover art download.
- **Join Files & Auto-Cue Studio**:
  - Combine multiple audio files or open tabs into one seamless DJ mix with automatic sample-rate harmonization, track reordering, and `.cue` generation.
  - One-click **Auto-Cue** silence detection, `.cue` import/export, and instant track splitting.
- **Batch Processor & Built-In Studio Recorder**:
  - Apply saved DSP effect chains across entire folders and export all tracks in one click.
  - Record cleanly from any microphone or audio interface directly into a new tab.
- **Precision Editing**: Cut, Copy, Paste at cursor, Crossfade Mix Paste, Silence, Trim (`Ctrl+T`), **Edit &rarr; Reverse**, Invert Phase, Swap L/R Channels, Remove DC Offset, Multi-Tab Workspace, and unlimited Undo/Redo.

---

## Supported Audio Formats

| Input Formats (15 Extensions Decoded Locally) | Studio Export Formats (Native &amp; WASM Encoders) |
| :--- | :--- |
| **Lossless**: `.wav`, `.flac`, `.aif`, `.aiff`, `.caf`, ALAC (`.m4a`/`.mp4`) | **WAV**: 16-bit PCM, 24-bit PCM, **32-bit IEEE Float** |
| **Lossy**: `.mp3`, `.ogg`, `.oga`, `.opus`, `.aac`, `.m4a`, `.mp4` | **MP3**: 128, 192, 256, **320 kbps** (LAME WASM) |
| **Video Audio Extraction**: `.mkv`, `.mka`, `.webm` (opens video soundtracks directly) | **FLAC**: Lossless compression levels `0`, `2`, `5` |
| **Native Rust Symphonia + WebView2 Decoder** (`.opus` / `.webm` decoded via WebView2) | **OGG Vorbis**: Quality scale `1` to `10` |

---

## Architecture & Portable Distribution

<div align="center">

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Desktop Shell** | **Tauri v2 + Rust** | Native Windows windowing, dialogs, zero Electron overhead |
| **Audio Decoding & Tags** | **Rust Symphonia v0.6 + Lofty v0.26** | High-speed local decoding + atomic lossless metadata editing across 8 formats |
| **Time / Pitch DSP** | **C++ / WebAssembly (`signalsmith-stretch`)** | Studio-grade phase-locked time stretching &amp; pitch shifting |
| **Audio Processing DSP** | **14 `AudioWorkletNode` Processors + Web Workers + C++/WASM** | Hybrid real-time DSP (~2.6 ms AudioWorklets), background workers &amp; offline export parity |
| **UI & GPU Engine** | **React 19 + TypeScript + WebGL2** | 60 FPS offscreen waveform bitmaps, Canvas scopes &amp; hardware Bloom |

</div>

### How to Install & Run (Standalone Portable Release)

1. Download the latest **`Audio ToolZ v2.0`** portable archive from the [GitHub Releases](https://github.com/x-R0b0T-x/Audio-ToolZ/releases/latest) page.
2. Extract the `Audio ToolZ` folder anywhere (Desktop, SSD, or USB drive).
3. Double-click **`Audio ToolZ.exe`** (~11.8 MB standalone executable) and start producing immediately: **zero installer and zero Windows Registry modifications by the application**. *(Recent files are stored in `user-data/` next to the executable when writable; safety backups from Z-Tag and Windows WebView2 runtime data use `%LOCALAPPDATA%`. Optional online lookups in Z-Ripper/Z-Tag only run when triggered by the user.)*

---

## Building from Source

```bash
# Prerequisites: Node.js 22+, Rust toolchain (stable), MSVC Build Tools on Windows
git clone https://github.com/x-R0b0T-x/Audio-ToolZ.git
cd Audio-ToolZ
npm ci

# Run in live dev mode
npm run dev

# Run TypeScript check and production web build
npm run lint
npm run build

# Build standalone Windows Release executable
cargo build --manifest-path src-tauri/Cargo.toml --release --features tauri/custom-protocol
```

---

## Roadmap & Community

- [x] **v2.0 Windows Portable (`x64`)**: Z-Mastering modular console, 18 built-in DSP effects &amp; processors (14 real-time AudioWorklet processors, Web Workers &amp; C++/WASM; including Z-Multiband Monster, Z-VoX, Z-Compressor, Z-Limiter, Z-Clipper, Z-Pop/Click), Z-Tag (Lofty 0.26), Z-Splitter, Z-Ripper, 10 full languages (UI, effects, presets, tutorial &amp; help sheets), harmonized metallic-violet &amp; Matrix themes, WebGL2 GPU Bloom, and ~11.8 MB standalone portable executable.
- [ ] **Linux & macOS Native Ports**: Cross-platform Tauri v2 builds (`AppImage` / `.deb` / `.dmg` Universal) planned next so producers on Linux and Mac get the same ultra-light pro workflow.

<div align="center">
  <br />
  <p>If <strong>Audio ToolZ v2.0</strong> speeds up your workflow, <strong>drop a Star on GitHub</strong> to help other producers find it!</p>
  <p>
    <a href="https://t.me/Audio_ToolZ"><img alt="Telegram" src="https://img.shields.io/badge/Telegram-Join_the_Studio-26A5E4?style=for-the-badge&logo=telegram&logoColor=white"></a>
    &nbsp;
    <a href="https://github.com/x-R0b0T-x/Audio-ToolZ"><img alt="GitHub" src="https://img.shields.io/badge/GitHub-Star_Repo-B34DFF?style=for-the-badge&logo=github&logoColor=white"></a>
    &nbsp;
    <a href="https://www.paypal.com/ncp/payment/GAUJE54VM28T8"><img alt="PayPal" src="https://img.shields.io/badge/PayPal-Donate-0070BA?style=for-the-badge&logo=paypal&logoColor=white"></a>
  </p>
  <p>Licensed under the <strong>GNU General Public License v3.0 (GPL-3.0)</strong> &bull; Made with passion for audio creators.</p>
  <p><sub><strong>Keywords &amp; Topics:</strong> <code>#daw</code> <code>#digital-audio-workstation</code> <code>#audio-workstation</code> <code>#audio-workspace</code> <code>#audio-editor</code> <code>#music-editor</code> <code>#free-audio-software</code> <code>#lightweight-audio-editor</code> <code>#open-source</code> <code>#gpl-3</code> <code>#mastering</code> <code>#audio-processing</code> <code>#vocal-processing</code> <code>#audio-restoration</code> <code>#multiband-compressor</code> <code>#music-production</code> <code>#dsp</code> <code>#audioworklet</code> <code>#webaudio</code> <code>#tauri</code> <code>#rust</code> <code>#wasm</code> <code>#webgl2</code> <code>#equalizer</code> <code>#compressor</code> <code>#limiter</code> <code>#clipper</code> <code>#transient-shaper</code> <code>#deesser</code> <code>#stereo-imager</code> <code>#bpm-detector</code> <code>#cue-sheet</code> <code>#cue-splitter</code> <code>#audio-tagger</code> <code>#cd-ripper</code> <code>#wav</code> <code>#flac</code> <code>#mp3</code> <code>#ogg</code> <code>#portable-app</code> <code>#windows</code></sub></p>
</div>
