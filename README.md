<div align="center">
  <img src="src/medias/ZØNYXRobot..png" alt="ZØNYX, the Audio ToolZ Mascot" width="210" />
  <h1>Audio ToolZ v2.0</h1>
  <p><strong>The Ultimate Free, Ultra-Light, 60 FPS Pro Audio Studio for Sampling, Mixing, Effects &amp; Mastering on Windows.</strong></p>
  <p><em>No bloated Electron runtime. Zero installers. 100% offline. ~9.1 MB single portable executable powered by Tauri v2, Rust, C++/WASM &amp; Real-Time AudioWorklets.</em></p>

  <p>
    <a href="https://github.com/x-R0b0T-x/Audio-ToolZ/releases/latest"><img alt="Download Portable ZIP" src="https://img.shields.io/badge/DOWNLOAD_v2.0-PORTABLE_ZIP_(6.7_MB)-39FF14?style=for-the-badge&logo=windows&logoColor=0B0B0B&labelColor=0D0D14"></a>
    &nbsp;
    <a href="https://github.com/x-R0b0T-x/Audio-ToolZ/stargazers"><img alt="GitHub Stars" src="https://img.shields.io/github/stars/x-R0b0T-x/Audio-ToolZ?style=for-the-badge&logo=github&color=B34DFF&labelColor=0D0D14"></a>
    &nbsp;
    <a href="https://t.me/Audio_ToolZ"><img alt="Telegram Community" src="https://img.shields.io/badge/TELEGRAM-COMMUNITY-26A5E4?style=for-the-badge&logo=telegram&logoColor=white&labelColor=0D0D14"></a>
    &nbsp;
    <a href="https://www.paypal.com/ncp/payment/GAUJE54VM28T8"><img alt="Support on PayPal" src="https://img.shields.io/badge/PAYPAL-SUPPORT_PROJECT-0070BA?style=for-the-badge&logo=paypal&logoColor=white&labelColor=0D0D14"></a>
  </p>

  <p>
    <img alt="Windows 64-bit" src="https://img.shields.io/badge/Platform-Windows_64--bit-0078D4?style=flat-square&logo=windows&logoColor=white">
    <img alt="Portable Under 10 MB" src="https://img.shields.io/badge/Portable_EXE-9.13_MB_(Zero_Installer)-39FF14?style=flat-square&labelColor=14101C">
    <img alt="Zero Electron" src="https://img.shields.io/badge/Runtime-Zero_Electron-FF2A55?style=flat-square&labelColor=14101C">
    <img alt="Tauri v2" src="https://img.shields.io/badge/Built_With-Tauri_v2-FFC131?style=flat-square&logo=tauri&logoColor=white&labelColor=14101C">
    <img alt="Rust Backend" src="https://img.shields.io/badge/Core-Rust-DEA584?style=flat-square&logo=rust&logoColor=white&labelColor=14101C">
    <img alt="C++ and WASM DSP" src="https://img.shields.io/badge/DSP-C%2B%2B_%2F_WASM_%2F_AudioWorklet-9B4DFF?style=flat-square&logo=cplusplus&logoColor=white&labelColor=14101C">
    <img alt="React 19 and TypeScript" src="https://img.shields.io/badge/UI-React_19_%2B_TypeScript-61DAFB?style=flat-square&logo=react&logoColor=white&labelColor=14101C">
    <img alt="WebGL2 GPU Bloom" src="https://img.shields.io/badge/Graphics-60_FPS_%2B_WebGL2_GPU_Bloom-39FF14?style=flat-square&logo=webgl&logoColor=white&labelColor=14101C">
    <img alt="Bilingual EN and FR" src="https://img.shields.io/badge/Languages-English_%7C_Fran%C3%A7ais-00C2FF?style=flat-square&labelColor=14101C">
    <img alt="Themes" src="https://img.shields.io/badge/Themes-Studio_Dark_%7C_Matrix-00FF41?style=flat-square&labelColor=14101C">
    <img alt="License GPL v3" src="https://img.shields.io/badge/License-GPL--3.0-B34DFF?style=flat-square&labelColor=14101C">
    <img alt="Linux and macOS Planned" src="https://img.shields.io/badge/Roadmap-Linux_%26_macOS_Ports-FFB020?style=flat-square&labelColor=14101C">
  </p>

  <p>
    <a href="#why-audio-toolz-v20">Why Audio ToolZ</a> &bull;
    <a href="#interface-themes--gpu-60-fps-fluidity">Interface &amp; Themes</a> &bull;
    <a href="#all-13-studio-effects--mastering-processors">13 Studio Effects</a> &bull;
    <a href="#complete-workflow-tools">Workflow &amp; Pop/Click</a> &bull;
    <a href="#supported-audio-formats">Audio Formats</a> &bull;
    <a href="#architecture--under-10-mb-portable-distribution">Architecture &amp; Download</a> &bull;
    <a href="#roadmap--community">Roadmap</a>
  </p>
</div>

---

## Why Audio ToolZ v2.0?

**Audio ToolZ v2.0** is engineered to be **the fastest, cleanest, and most complete free audio editor available on GitHub and the web**. Whether you are slicing tight drum loops, sampling vocals, restoring vinyl records, cleaning recordings, shaping transients, widening mixes, or finalizing an entire master in **32-bit float**, every single tool lives in one razor-sharp window that starts in under a second.

Most free audio editors either look stuck in 1998, take 200+ MB via bloated **Electron** bundles, or force you to open a heavy DAW just to trim a sample and audition an EQ. **Audio ToolZ changes the game:**

- **All-in-One Studio Powerhouse**: Sample editing, surgical waveform slicing, **13 pro-grade real-time effects**, Pop/Click vinyl repair, mastering limiters, multiband stereo imaging, batch folder processing, `.cue` mix assembly, Auto-Cue silence splitting, and live recording.
- **Instant Beat-Locked Workflow**: Automatic **BPM & kick transient detection** snaps your left/right loop handles right onto the beat, and tempo-aware effects sync automatically.
- **Zero-Latency Real-Time AudioWorklet Engine (~2.6 ms)**: Adjust EQ bands, transient attack, stereo width, compression, chorus, flanger, and harmonic sheen **live during playback** with zero stutters, dropouts, or computing wait bars.
- **Dead-Simple to Learn & Use**: Designed from day one for instant clarity. Hover any knob, click **?** inside any effect window for **ZØNYX**'s built-in interactive studio guide, or switch seamlessly between **English** and **Français** anytime.
- **Silky 60 FPS + Optional WebGL2 GPU Bloom**: Hardware-accelerated luminous glows, offscreen waveform caching, and fluid spectrum/scope rendering that stay smooth on any screen without stealing CPU cycles from your audio thread.
- **Zero Electron, Tiny Native Footprint**: Powered by **Tauri v2**, **Rust**, **C++ / WASM DSP (Signalsmith Stretch & Symphonia)**, and modern web tech. Portable **9.13 MB** executable (**6.74 MB** ZIP archive), 100% offline, zero telemetry, non-destructive editing with unlimited Undo/Redo.

| Feature | Audio ToolZ v2.0 | Typical Free Editors | Electron Audio Apps |
| :--- | :--- | :--- | :--- |
| **Executable / Bundle Size** | **9.13 MB EXE (6.74 MB ZIP)** | 40 - 90 MB installer | 140 - 300+ MB |
| **Runtime** | **Tauri v2 + Rust + WebView2** | Legacy desktop toolkit | Heavy bundled Chromium |
| **Effect Auditioning** | **Real-time AudioWorklets (~2.6 ms)** | Offline render / laggy preview | Variable JS thread stalls |
| **UI Framerate & GPU** | **60+ FPS + WebGL2 GPU Bloom toggle** | Static 2000s UI | High RAM & GPU overhead |
| **Built-In Mastering & FX** | **13 Studio FX + Pop/Click + Color Vectorscope/Meters** | Basic destructive filters | Plugin dependencies |
| **Looping & Beat Snapping** | **Built-in BPM + Kick Magnet + L/R Mouse** | Manual sample hunting | External tools needed |
| **Installation** | **Pure Portable Folder (Zero Registry)** | System-wide setup | Heavy background updater |

---

## Interface, Themes & GPU 60 FPS Fluidity

<p align="center">
  <img src="prez/01-main-interface.webp" alt="Audio ToolZ v2.0 Main Studio Dark Interface in English" width="920" />
</p>
<p align="center"><em><strong>Studio Dark Theme (Default)</strong> &mdash; Dual-channel violet/green waveform, BPM &amp; kick grid, loop selection, and floating Control deck with 1px-accurate Colored Waveform.</em></p>

<p align="center">
  <img src="prez/02-matrix-theme.webp" alt="Audio ToolZ v2.0 Matrix Theme in English" width="920" />
</p>
<p align="center"><em><strong>Matrix Theme</strong> &mdash; Pure black &amp; phosphor-green studio cockpit, selectable anytime in Settings and saved across launches.</em></p>

- **Intuitive 3-Gesture Mouse Workflow**:
  - **Hold Left Mouse Button**: Create and drag the loop start bar anywhere along the waveform.
  - **Hold Right Mouse Button**: Create and drag the loop end bar directly on the canvas.
  - **Mouse Wheel**: Zoom smoothly down to individual samples or pull back out to the full track.
- **Real-Time Floating Control Window**: Instant Volume, Balance, Speed, Loop/Reverse playback, live Mic/Line recording, and **6 real-time visualizers** (with hi-res **Colored Waveform** #1 by default, Stereo Spectrum, Oscilloscope, Spectrogram, Polar Vectorscope, and VU Meter).
- **WebGL2 GPU Acceleration Toggle**: Click the top-right **GPU** badge (or configure in Settings / Setup Wizard) to toggle hardware-accelerated Bloom lighting with zero impact on audio stability.
- **Instant Bilingual Switch (English &amp; Français)**: Guided language choice on first launch and instant switching in `Tools -> Settings`, covering every menu, button, waveform readout, tutorial page, and help topic.

---

## All 13 Studio Effects & Mastering Processors

Open any processor directly from the **Effects** menu. Every window starts in **neutral zero position**, features a **live bypass switch** for instant A/B comparison, a **?** guide button, and lets you dial in your sound **live while your loop plays** before clicking **Apply**.

---

### 1. Z-Equalizer

<p align="center">
  <img src="prez/03-z-equalizer.webp" alt="Z-Equalizer 7-Band Parametric EQ" width="800" />
</p>

**Z-Equalizer &mdash; 7-Band Parametric Equalizer with Colored Live Spectrum**:
Sculpts tonal balance across 7 precision bands (`Low Shelf`, `Peaking`, `High Shelf`, `Low/High Pass`, adjustable `Q` & slope) over a full colored musical frequency analyzer. Hovering or dragging any vertical fader illuminates its numbered curve handle simultaneously for effortless mixing, loop carving, and final mastering polish.

---

### 2. Z-Limit/Comp

<p align="center">
  <img src="prez/04-z-limit-comp.webp" alt="Z-Limit/Comp Dual Compressor and Brickwall Limiter" width="800" />
</p>

**Z-Limit/Comp &mdash; Real-Time Studio Compressor &amp; Brickwall Limiter**:
Switch between **COMP** (punchy drum & vocal glue with ratio, knee, attack, release, and threshold) and **LIMIT** (transparent loudness maximizing down to ceiling target). Real-time envelope & gain-reduction waveforms let you push masters hot without blind clipping.

---

### 3. Z-Transient

<p align="center">
  <img src="prez/05-z-transient.webp" alt="Z-Transient Real-Time Bipolar Transient Shaper" width="800" />
</p>

**Z-Transient &mdash; High-Precision Bipolar Transient Shaper**:
Independently boost or soften drum **Attack**, **Pump**, and **Sustain** with **Speed**, **Soft Clip**, **Mix**, and **Output** controls. A 60 FPS scrolling bipolar oscilloscope overlays shaped green output, carved violet transient attenuation, and a dynamic white gain-shaping curve at full sample clarity.

---

### 4. Z-Reviver

<p align="center">
  <img src="prez/06-z-reviver.webp" alt="Z-Reviver Harmonic Enhancer and Presence Exciter" width="800" />
</p>

**Z-Reviver &mdash; Analog Body, Harmonic Warmth &amp; Air Exciter (with 4x HQ Oversampling)**:
Breathes immediate depth, chest, and crisp high-frequency sheen into flat recordings or dull mixes using **Input** drive, **Shape** contour, dynamic **Life** brilliance, parallel **Mix**, **Output**, and zero-aliasing **4x HQ** oversampling with a glowing green output wave and violet shimmer halo.

---

### 5. Z-Deesser

<p align="center">
  <img src="prez/07-z-deesser.webp" alt="Z-Deesser Multiband Vocal Sibilance Controller" width="800" />
</p>

**Z-Deesser &mdash; Surgical Multiband Sibilance &amp; Harshness Tamer**:
Targets piercing `S`, `T`, and harsh hi-hat frequencies without dulling your vocal brightness. Includes a glowing triangular focus spectrum, **Normal / Filter / Diff** audition modes to solo the exact suppressed harshness, and an ultra-fast gain-reduction meter.

---

### 6. Z-Stereo

<p align="center">
  <img src="prez/08-z-stereo.webp" alt="Z-Stereo 4-Band M/S Imager and Polar Vectorscope" width="800" />
</p>

**Z-Stereo &mdash; 4-Band Linkwitz-Riley Mid/Side Stereo Imager**:
Keep sub-bass mono-tight while expanding highs into an enveloping soundstage. Drag the 3 full-height vertical crossover columns directly on the M/S spectrum (`Lows`, `Mids`, `High-Mids`, `Highs`), engage **Stereoize Modes I &amp; II** for mono-safe width, and monitor phase safety with the live **Polar Vectorscope** and **Correlation History**.

---

### 7. Z-Reverb

<p align="center">
  <img src="prez/09-z-reverb.webp" alt="Z-Reverb Acoustic Space Processor" width="800" />
</p>

**Z-Reverb &mdash; Algorithmic Studio Room &amp; Hall Reverb**:
Build small vocal booths or vast cinematic halls with tempo-syncable **Pre-delay**, **Size**, **Modulation**, **Diffusion**, **Decay**, **High Damping**, **Low Cut**, separate **Direct / Early / Reverb** mix faders, and dynamic **Panoramic / Stereo / Mono** width control inside a live 3D particle room visualizer.

---

### 8. Z-Delay

<p align="center">
  <img src="prez/10-z-delay.webp" alt="Z-Delay Tempo-Synced Echo with Ping-Pong Bloom" width="740" />
</p>

**Z-Delay &mdash; Tempo-Locked Mono, Stereo &amp; Ping-Pong Echo**:
Generates rhythmic echoes locked to musical note divisions (`1/64` to `1/1` dotted/triplets) from your detected BPM, with adjustable repeats, wet mix, and starting stereo panorama illustrated as luminous **L / R** Bloom bounce points across a crisp beat grid.

---

### 9. Z-Chorus

<p align="center">
  <img src="prez/11-z-chorus.webp" alt="Z-Chorus Multi-Voice Stereo Modulator" width="800" />
</p>

**Z-Chorus &mdash; Rich Multi-Voice Stereo Chorus**:
Thickens guitars, synths, pads, and backing vocals with up to 4 phase-offset modulated voices, BPM-syncable LFO rate, stereo spread, delay offset, and real-time multi-voice wave animation.

---

### 10. Z-Flanger

<p align="center">
  <img src="prez/12-z-flanger.webp" alt="Z-Flanger Jet and Through-Zero Comb Modulator" width="800" />
</p>

**Z-Flanger &mdash; Studio Sweeping &amp; Through-Zero Flanger**:
Delivers classic swirling comb-filter jet sweeps or subtle metallic sheen with **-95% to +95% feedback**, **Through-0** phase-cancellation mode, stereo width control, and glowing real-time LFO telemetry.

---

### 11. Z-Fades

<p align="center">
  <img src="prez/13-z-fades.webp" alt="Z-Fades Interactive Multi-Point Fade In and Out Editor" width="640" />
</p>

**Z-Fades &mdash; Multi-Point Fade In / Fade Out Curve Sculptor**:
Design silky transitions with **Linear**, **Exponential**, and **S-Curve** presets or drop and round custom control points directly over the modulated musical waveform while watching the luminous white playhead sweep across your fade.

---

### 12. Z-Pitcher

<p align="center">
  <img src="prez/14-z-pitcher.webp" alt="Z-Pitcher Independent Speed and Pitch Shifter" width="640" />
</p>

**Z-Pitcher &mdash; Independent C++ / WASM Time-Stretch &amp; Pitch Shifter**:
Powered by **Signalsmith Stretch**, shift musical pitch from **-12 to +12 semitones** and playback speed from **0.5x to 2.0x** independently with zero metallic artifacts &mdash; ideal for matching vocal/sample tempos or creating deep bass &amp; octave drops.

---

### 13. Z-Denoiser

<p align="center">
  <img src="prez/15-z-denoiser.webp" alt="Z-Denoiser Spectral Noise Reduction" width="640" />
</p>

**Z-Denoiser &mdash; Capture-Guided Spectral Noise Reduction**:
Sample a slice of room hiss, hum, or vinyl noise floor and cleanly subtract up to **36 dB** of background noise while preserving vocal and instrument clarity, monitored on a real-time green spectral contour scope.

---

## Complete Workflow Tools

Beyond editing and mastering effects, Audio ToolZ packs full mix-prep, restoration, and automation utilities straight out of the box:

### Pop/Click Restoration (Quick Toolbar)

<p align="center">
  <img src="prez/16-pop-click.webp" alt="Pop/Click Surgical Vinyl and Transient Repair" width="640" />
</p>

**Pop/Click &mdash; Surgical Vinyl &amp; Glitch Repair**:
Accessible directly from the quick toolbar whenever an audio slice (`0.1 s` to `60 s`) is selected, **Pop/Click** detects and repairs clicks, crackles, and digital pops automatically with 5 smart presets (**Gentle** to **Very strong**) plus fine **Tolerance** and **Maximum size** knobs that highlight every repaired click marker directly on your waveform.

- **Precision Editing &amp; Time Reverse**: Cut, Copy, Paste at cursor, Crossfade Mix Paste, Silence, Trim (`Ctrl+T`), **Edit &rarr; Reverse** (time-reverse selected audio cleanly with full `Ctrl+Z` / `Ctrl+Y` history), Invert Phase, Swap L/R Channels, Remove DC Offset, and Multi-Tab Workspace.
- **BPM &amp; Kick Magnet**: Automatic tempo analysis + visual beat/kick markers + magnetic selection snapping to cut dead-on 1, 2, or 4-bar loops.
- **Batch Processor**: Apply saved studio preset chains across dozens of audio files in one click and export them all together.
- **Join Files &amp; `.cue` Sheet Studio**: Assemble multi-track DJ mixes cleanly, import or export `.cue` cue sheets, run **Auto-Cue** silence detection, and batch-split mixes into clean numbered tracks.
- **Built-In Studio Recorder**: Capture audio directly from your microphone or audio interface cleanly into a new tab with device selection.

---

## Supported Audio Formats

| Input Formats (15 Extensions Decoded Locally) | Studio Export Formats (Native &amp; WASM Encoders) |
| :--- | :--- |
| **Lossless**: `.wav`, `.flac`, `.aif`, `.aiff`, `.caf`, ALAC (`.m4a`/`.mp4`) | **WAV**: 16-bit PCM, 24-bit PCM, **32-bit IEEE Float** |
| **Lossy**: `.mp3`, `.ogg`, `.oga`, `.opus`, `.aac`, `.m4a`, `.mp4` | **MP3**: 128, 192, 256, **320 kbps** (LAME WASM) |
| **Video Audio Extraction**: `.mkv`, `.mka`, `.webm` (opens video soundtracks directly!) | **FLAC**: Lossless compression levels `0`, `2`, `5` |
| **Native Rust Symphonia + Browser Fallback Decoder** | **OGG Vorbis**: Quality scale `1` to `10` |

---

## Architecture &amp; Under-10 MB Portable Distribution

<div align="center">

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Desktop Shell** | **Tauri v2 + Rust** | Native Windows windowing, dialogs, zero Electron bloat |
| **Native Audio Decoder** | **Rust Symphonia v0.6** | Fast multi-codec local decoding for WAV, FLAC, MP3, OGG, AAC, ALAC, MKV |
| **Time / Pitch DSP** | **C++ / WebAssembly (`signalsmith-stretch`)** | Studio-grade phase-locked time stretching &amp; pitch shifting |
| **Real-Time Effects** | **Web Audio `AudioWorkletNode` (~2.6 ms)** | Click-free smoothed stereo DSP + telemetry on dedicated audio thread |
| **UI &amp; GPU Engine** | **React 19 + TypeScript + WebGL2** | 60 FPS offscreen waveform bitmaps, Canvas scopes &amp; hardware Bloom |

</div>

### How to Install &amp; Run (Portable Zero-Install Release)

1. Download **`Audio ToolZ v2.0.zip`** (**6.74 MB**) from the [GitHub Releases](https://github.com/x-R0b0T-x/Audio-ToolZ/releases/latest) page.
2. Right-click &rarr; **Extract All...** anywhere (Desktop, SSD, or USB thumb drive).
3. Inside the extracted **`Audio ToolZ`** folder you get **only two files**:
   - **`Audio ToolZ.exe`** (**9.13 MB** standalone portable executable with the round cutout icon)
   - **`Desktop.ini`** (hidden, read-only &amp; system file so Windows displays the round Audio ToolZ icon directly on the folder)
4. Double-click **`Audio ToolZ.exe`** and start producing immediately &mdash; **zero installer, zero registry writes, 100% offline!**

---

## Building from Source

```bash
# Prerequisites: Node.js 22+, Rust toolchain (stable), MSVC Build Tools on Windows
git clone https://github.com/x-R0b0T-x/Audio-ToolZ.git
cd Audio-ToolZ
npm ci

# Run in live dev mode
npm run dev

# Build production web bundle + portable Windows executable + ZIP
npm run build
cargo build --manifest-path src-tauri/Cargo.toml --release --features tauri/custom-protocol
python .github/release/package_v17.py
```

---

## Roadmap &amp; Community

- [x] **v2.0 Windows Portable (`x64`)**: 13 studio effects + Pop/Click restoration, real-time AudioWorklet engine, WebGL2 GPU Bloom, 60 FPS waveforms, Studio Dark &amp; Matrix themes, English &amp; French localization, under-10 MB portable executable.
- [ ] **Linux &amp; macOS Native Ports**: Cross-platform Tauri v2 builds (`AppImage` / `.deb` / `.dmg` Universal) planned next so producers on Linux and Mac get the same under-10 MB pro workflow!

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
  <p><sub><strong>Keywords &amp; Topics:</strong> <code>#audio-editor</code> <code>#daw</code> <code>#mastering</code> <code>#sampling</code> <code>#music-production</code> <code>#beatmaking</code> <code>#dsp</code> <code>#audioworklet</code> <code>#webaudio</code> <code>#tauri</code> <code>#rust</code> <code>#wasm</code> <code>#cpp</code> <code>#webgl2</code> <code>#equalizer</code> <code>#compressor</code> <code>#limiter</code> <code>#transient-shaper</code> <code>#deesser</code> <code>#stereo-imager</code> <code>#bpm-detector</code> <code>#loop-slicer</code> <code>#portable-app</code> <code>#windows</code> <code>#open-source</code></sub></p>
</div>
