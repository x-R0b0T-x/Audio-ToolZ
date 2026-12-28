# Audio ToolZ Global Theme Design System

**Status:** Permanent architectural requirement  
**Applies to:** All existing and future themes, UI components, effects, portals, dialogs, tooltips, and mascot assets.

This document defines the mandatory design and engineering rules for Audio ToolZ themes. Read it before creating, modifying, reviewing, or validating any theme.

---

## 1. Permanent Philosophy: Five Complete Visual Worlds

Audio ToolZ is built around five distinct visual identities (plus the existing `matrix` identity):

- Themes are **not** simple color schemes.
- Themes are **not** skins that swap backgrounds, borders, or accent hex values.
- **Every theme transforms the entire software into a completely different visual experience**, as if distinct professional audio applications shared the same audio engine, DSP processing, presets, localization, and functional architecture.

When a user switches theme, the selected theme must completely govern materials, lighting, typography, icon treatment, controls, windows, visualizations, help screens, tooltips, dialogs, Easter Eggs, and mascot presentation.

### Mandatory Nine-Point Theme Mandate
1. **Zero official violet/green colors** inside non-default themes: every decorative and UI color aligns strictly with the active theme.
2. **A genuinely different visual stack:** distinct rendering architecture and materials, not a stylesheet recolor.
3. **A unique experience:** each theme has its own mood, physics, and interactive light response.
4. **An authentic, realistic, pleasant visual identity** tailored to its universe.
5. **Impeccable detail and finish:** use dedicated transparent PNG/WebP PBR sprites and seamless tileable textures in `src/assets/themes/<theme>/` (knobs, faders, fasteners, welds, metal/glass/bubble surfaces) whenever CSS alone cannot achieve photorealistic hardware quality.
6. **The feeling of using another piece of software** sharing the same rock-solid audio engine.
7. **Preserve user landmarks:** keep layout positions, controls, workflow, gestures, and shortcuts identical so users never feel lost.
8. **Coherent end-to-end coverage:** control panel, playback/waveform grid, options, settings, all effects, tools, portals, and toast/notification badges all match seamlessly.
9. **Easter Eggs included:** `EasterEggCounter`, `.zonyx-egg-popover`, `features/q7m4n2/easterEgg.css` overlays, and mascot/egg animations are fully aligned to the active theme.

---

## 2. Absolute Rule: Zero Visual Contamination Between Themes

The default Studio Dark identity must never leak into or constrain any other theme.

Forbidden leaks inside any non-default theme:

- No inherited violet or purple lighting, glows, gradients, or borders (`#b34dff`, `#922bec`, `#533271`, `#3d2466`, `#241733`, `#c276ff`, `#bd93f9`).
- No inherited neon green decorative highlights, focus rings, scrollbars, or hover states (`#39ff14`, `#45f882`).
- No inherited Studio Dark backgrounds (`#161820`, `#1f222d`, `#282c3a`, `#13151c`, `#17131f`).
- No inherited button, knob, fader, switch, or modal styling from another theme.
- No residual decorative effects or elements borrowed from another theme.

**Sole functional exception:** Conventional audio signal colors (green, yellow, orange, red) used strictly for level meters and functional technical frequency/channel indicators where required for signal readability. These are audio engineering conventions, never decorative theme accents.

---

## 3. Complete Application Surface Coverage

Nothing may visually escape the active theme. Every theme must cover **100% of application-controlled surfaces**:

### Main application
- Main window and application background
- Header (`header.zonyx-top-header`), brand plaque (`[data-testid="header-brand-title"]`), GPU badge, right-side controls
- Navigation bars, toolbars (`.zonyx-main-effect-toolbar`), clock (`StudioClock`), Easter Egg counter (`EasterEggCounter`)
- Document tabs (`.zonyx-doc-tab`), overview strip, status bar, footers, sidebars, resizable panels
- Floating `ControlWindow` (`.zonyx-control-window`), transport buttons, analyzers, sliders. Non-default themes must replace `[data-zonyx-control-emblem]` beside `Contrôle` with a theme-native emblem (bolt, bubble, TIG weld, etc.) while preserving `handleControlLogoClick`, and must never place decorative corner sprites on the top-right collapse/expand arrows or other interactive header controls.
- Scrollbars (`::-webkit-scrollbar*` and `scrollbar-color` fallback)

### Menus and navigation
- File, Edit, Effects, Tools, Z-Mastering, Settings, and BPM menus
- Dropdown menus, context menus, popup menus, submenus, selection lists, recent files menu

### Audio modules, effects, and tools
Every effect and tool modal must look native to the selected theme (backgrounds, internal compartments, knobs, faders, sliders, switches, graphs, waveforms, frequency displays, parameter readouts, bypass switches, presets, Apply/Cancel/Reset buttons, active lighting):

- `Z-Chorus`, `Z-Compressor`, `Z-Deesser`, `Z-Delay`, `Z-Denoiser`, `Z-EQ`, `Z-Flanger`, `Z-Fade`, `Z-Limiter`, `Z-Multiband Monster`, `Z-Pitcher`, `Z-Pop/Clic`, `Z-Reverb`, `Z-Reviver`, `Z-Clipper`, `Z-Stereo`, `Z-Transient`, `Z-VoX`
- `Z-Mastering` (command bar, chain strip, Master I/O deck, meters, embedded editors, bottom player)
- `Z-Tag`, `Z-Splitter`, `Z-Ripper`, `ExportModal`, `BatchModal`, `JoinFilesModal`

### Help, information, and overlays
- `ZØNYX` contextual effect help (`EffectHelp`: `.zonyx-help-trigger`, `.zonyx-help-offer`, `.zonyx-help-dialog`, `.zonyx-help-bubble`)
- Hover tooltips (`#zonyx-description`)
- Tutorials (`Tutorial` inside `#zonyx-tutorial-root`)
- About window (`InfoModal`), credits, version info, release notes, community links, music wave
- Welcome screen (`main[data-testid="empty-workspace"]`), `WelcomeArtwork`, mood speech bubble (`.zonyx-mood-thought`)
- First-launch language picker (`FirstLaunchLanguage`)
- Settings / Preferences (`SettingsModal`, `ThemeSelect`, `LanguageSelect`)
- Loading overlays (`FileOpeningOverlay`), `CloseGuard`, notifications, confirmation dialogs, error dialogs, Easter Egg overlays

---

## 4. Current Architecture & Audited Contamination Vectors

This section records the concrete findings from auditing the codebase (`src/`). Check these vectors whenever building or fixing a theme.

### Theme registry and loading order
- **State & persistence:** `src/utils/theme.ts` (`Theme`, `THEMES`, `isValidTheme`, `localStorage` key `'audiotoolz.theme'`, `document.documentElement.setAttribute('data-theme', theme)` or attribute removal for `'default'`).
- **Selector UI:** `src/components/ThemeSelect.tsx` renders `THEMES.map(id => t('theme.' + id))`.
- **10-language parity:** Every theme requires a `theme.<id>` key in `src/i18n/settings.ts` (`settingsFr`, `settingsEn`) and all 8 locale files in `src/i18n/locales/{de,es,it,ja,ko,nl,pt,zh}.ts`, validated by `src/i18n/i18n.test.ts`.
- **CSS entry point:** `src/main.tsx` imports `index.css`, `windowClose.css`, `textReadability.css`, `interfaceConsistency.css`, `scrollbars.css`, `matrixTheme.css`, `zonyxHalo.css`, `gpuBloom.css`, and then `foundryTheme.css` (new complete themes should likewise load **after** `zonyxHalo.css` and `gpuBloom.css` so they override base glows cleanly).

### Vector 1: Portals and nodes mounted outside `#root`
**Critical rule: NEVER prefix rules for these elements with `#root`.** They are direct children of `document.body`:
1. `#zonyx-description` tooltip (`src/utils/finalUi.ts`): created dynamically on `document.body` with inline styles (`border: 1px solid #39ff14`, `background: #17131f`, `boxShadow: 0 0 6px #39ff14aa, ...`). Must be migrated to theme CSS tokens or overridden cleanly via `html[data-theme="..."] #zonyx-description` with `!important` (or class-based theming in `finalUi.ts`).
2. `EffectHelp` (`src/components/EffectHelp.tsx`): `.zonyx-help-offer` and `.zonyx-help-dialog` are mounted with `createPortal(..., document.body)`. Prefixing with `#root` makes theme rules silently fail on EffectHelp!
3. `Tutorial` (`src/main.tsx`): mounted in `#zonyx-tutorial-root`, appended directly to `document.body`. Prefixing with `#root` makes theme rules silently fail on the Tutorial!

### Vector 2: High-specificity `#root#root...` chains and `@layer zonyx-header-motion`
Existing stylesheets heavily use repeated `#root` IDs and a cascade layer with `!important` (which beats unlayered `!important` in standard CSS Cascade!). Top offenders measured in the audit:
- `ZMastering.css` (42 `#root#root` occurrences)
- `zonyxHalo.css` (36 occurrences, plus `@layer zonyx-header-motion` with `!important`)
- `effectStatus.css` (33), `finalFeedback.css` (24), `lightsControl.css` (23), `finishingV17.css` (15), `effectReview.css` (14)
- `studioClock.css` (11), `effectPower.css` (11), `knobStates.css` (11), `zonyxMood.css` (10), `easterEggCounter.css` (10), `gpuBloom.css` (10)

Whenever overriding header buttons/toolbars, theme stylesheets must include a matching `@layer zonyx-header-motion` block (or refactor shared rules to consume CSS variables).

### Vector 3: Hardcoded Studio Dark hex values in CSS
Audit counts of hardcoded Studio Dark colors (`#b34dff`, `#39ff14`, `#922bec`, `#533271`, `#3d2466`, `#241733`, `#c276ff`, `#bd93f9`, `#45f882`) outside tests:
- `src/components/ZMastering.css` (159)
- `src/components/voxModal.css` (48)
- `src/components/zonyxHalo.css` (38)
- `src/components/advancedEffects.css` (36)
- `src/components/tutorial.css` (27)
- `src/components/gpuBloom.css` (23)
- `src/components/zRipper.css` (21)
- `src/components/effectStudioStandard.css` (21)
- `src/components/modulation.css` (18)
- `src/components/finalFeedback.css` (17)
- `src/components/deesser.css` (16)
- `src/components/reverbPanel.css` (15)
- `src/components/zTagModal.css` (14)
- `src/components/stereoImager.css` (14)
- `src/components/transientShaper.css` (12), `reviver.css` (12), `interfaceConsistency.css` (12), `features/q7m4n2/easterEgg.css` (12)
- `src/components/configurationScan.css` (11), `delayPanel.css` (11)
- `src/scrollbars.css` (10), `effectStatus.css` (10), `faderRings.css` (10)
- Plus `aboutLayout.css`, `denoiser.css`, `firstLaunchLanguage.css`, `easterEggCounter.css`, `lightsControl.css`, `closeGuard.css`

Also note French-coupled selectors in legacy CSS (such as `aside[aria-label="Fenêtre de contrôle flottante"]` in `src/index.css`). Always target language-independent classes or `data-*` hooks (`.zonyx-top-header`, `.zonyx-menu-nav`, `.zonyx-control-window`, `[data-transport="play"]`).

### Vector 4: Hardcoded colors in TSX, SVG, Canvas, and JS
- `src/utils/finalUi.ts`: `#zonyx-description` inline tooltip colors + `useBeatSync` green/purple kick pulse (`[57,255,20]` / `[196,82,255]`).
- `src/components/BrandLogo.tsx`: inline `#f8f8f2`, `#39ff14`, `#b34dff` on wordmark spans.
- `src/components/WaveformView.tsx`: beat/kick markers, diagnostic labels, hover boundaries, selection accents, and overview border (must read theme state/tokens).
- `src/components/HeaderParticles.tsx`: WebGL2 and 2D fallback ribbon colors (must branch on active theme).
- `src/components/EffectControls.tsx`, `src/components/EffectParameter.tsx`, `src/components/MultibandMonsterModal.tsx`, `src/components/ZMasteringModal.tsx`, `src/components/ZRipperModal.tsx`, `src/components/ZTagModal.tsx`: inline SVG strokes/fills, Tailwind arbitrary colors (`border-[#b34dff]`, `accent-[#39ff14]`), and Canvas meter/scope colors.

### Vector 5: Static `ZØNYX` artwork assets (Resolved for non-vaulted sprites)
The 22 active `ZØNYX` sprites have dedicated armor-only WebP variants in `src/assets/themes/<theme>/zonyx/*.webp`, loaded via `src/utils/themedZonyx.ts` (`useThemedZonyxSrc` / `resolveThemedZonyxSrc`).
- **Permanent rule: armor-only recoloring.** Only the robot's external armor/casing may adapt to the active theme material. Glowing neon-green eyes, eyebrows, smile, black face screen, headphones, and body proportions must remain 100% original pixel-for-pixel.
- **Strict CSS filter ban:** Never apply CSS `hue-rotate`, `sepia`, or `grayscale` filters on armor-recolored `ZØNYX` `<img>` elements (only clean `drop-shadow(...)` is permitted). Only the vaulted `InfoModal` `AboutRobot` image retains its fallback CSS material treatment because it lives inside `src/vault/`.

### Single Source of Truth for Canvas, SVG, and Band Palettes
- `src/utils/themePalette.ts` (`THEME_PALETTES`, `getThemePalette`, `useThemePalette`) is the single source of truth for Canvas/SVG graph colors, scopes, tooltips, and multi-band palettes across all 5 non-default themes plus `default`.
- **`Z-EQ` (7 bands):** Every theme owns a coherent 7-band palette (`eqBands`) mirrored in `src/components/themesEffectsComplete.css` (`.zonyx-band:nth-child(1..7)`), `AdvancedEffects.tsx`, `DetailedEffectGraph.tsx`, and `FilterShape.tsx`.
- **`Z-Multiband Monster` (3/4/5 bands + Master):** All band colors (`multiband3`/`4`/`5`), Master color (`multibandMaster`), custom SVG knob, transfer curve, and monitor views pull dynamically from `themePalette.ts`. The inherited spinning green/violet conic-gradient `.zmb-title-halo::before` is strictly disabled on non-default themes.
- **`Z-Delay`:** Zero inherited green translucent panels (`rgba(57,255,20,.16)`), green readouts/diodes, or violet borders on `foundry`, `candy`, `dream`, and `metallic`. Delay scopes, mode switch diodes, toggles, and focus outlines pull strictly from the active theme.
- **Material parity across main UI and effects:** All effect windows inherit their theme's exact physical frame (`frame-bezel-9slice.png`), title plaque, control geometry, and glass treatment (including Foundry's `plexiglass-cracked-overlay.png` over effect scopes/graphs).
- **Zero duplicated/overlapping controls & raster asset authorization:** Real PNG/WebP/SVG/Canvas assets are explicitly authorized for photorealistic hardware parity. Never duplicate or overlap controls, and always verify side-by-side against the user's reference mock-ups before concluding.

---

## 5. Twenty-Element Independent Design System Contract

Each theme must explicitly define its own independent specification for all 20 elements below:

1. Color palette (zero inherited decorative colors)
2. Background materials
3. Panel materials (texture, opacity, grain, wear)
4. Typography (font stack, weight, letter-spacing, numeric styling)
5. Icon appearance (stroke, fill, weight, glow/shadow)
6. Buttons (mechanical/glass/tactile geometry and states)
7. Rotary knobs (housing, cap, machining, wear, indicator, arc/ticks)
8. Faders (track recess, scale markings, handle geometry)
9. Sliders (horizontal/vertical tracks and thumbs)
10. Switches and toggles (on/off lamps, physical travel)
11. Borders and separators (seams, bevels, joints, fasteners if applicable)
12. Shadows (depth, ambient occlusion, underside bounce)
13. Lighting effects (rest, interactive, active, cooling/decay)
14. Hover effects
15. Active / pressed / latching states
16. Disabled states
17. Window decorations (title plaques, resize grips, close buttons, scrollbars)
18. Graphs and visualizations (waveforms, scopes, analyzers, room displays)
19. Help, tooltip, tutorial, and About styling
20. Animations and transitions (always respecting `prefers-reduced-motion: reduce`)

### Separation of logic and visual identity
- Share functional audio/state/DSP/gesture/accessibility logic across themes.
- Keep visual styling, textures, interaction lighting, and custom visual treatments strictly decoupled per theme.
- Never alter DSP engines, Worklets, offline exports, presets, or parameter ranges when styling a theme.

---

## 6. Artistic Directions Reference

These directions are strictly independent. Never borrow visual motifs or residual colors from one universe into another:

- **Studio Dark (`default`):** Signature violet metallic (`#b34dff`) and neon green (`#39ff14`) on dark slate studio surfaces. Preserved as the default identity.
- **Foundry (`foundry`):** Aged, heavy industrial machine above an incandescent furnace. Blackened steel, cast iron, scratched smoked plexiglass, worn/chipped old-metal knobs with individual differences, heavy mechanical faders, ivory markings (`#D7CBB8`), burnt metal (`#743313`), and extreme white-hot/molten orange (`#FFF1D0` / `#FFC078` / `#FF8A00` / `#FF6500`) interaction eruption with thermal cooling.
- **Candy (`candy`):** Nostalgic translucent 2000s / Frutiger Aero liquid-glass world. High translucency, pastel rainbow iridescent highlights, glossy jelly bubble controls, and a delicate girly touch with crisp readable typography.
- **Dream (`dream`):** Calm, airy, soothing sky-blue translucent glass universe. Deep-to-sky blues, luminous misty/cloudy light trails on fader/knob movement (no literal cartoon clouds), clean white typography, atmospheric serenity.
- **Metallic (`metallic`):** Raw scratched stainless/titanium steel with visible weld seams and spot-welds, electric cyan/cobalt accents (zero yellow-orange), plain `Audio ToolZ` title, and vintage hi-fi latching steel menu push-buttons.
- **Matrix (`matrix`):** Authentic CRT operator terminal with phosphor green monospace HUD, subtle digital rain, scanlines, oscilloscope knobs, and segmented data-stream faders.

---

## 7. ZØNYX Adaptation Contract

`ZØNYX` is part of the software's visual identity and must not remain permanently trapped in purple armor and green eyes across all themes.

For a theme to be considered fully complete, `ZØNYX` must adapt across:

- **Robot body materials and colors** (armor-only recoloring via `src/assets/themes/<theme>/zonyx/*.webp` and `src/utils/themedZonyx.ts`; keep glowing neon-green eyes, eyebrows, smile, face screen, headphones, and proportions 100% original)
- **Eye and face illumination** (preserved 100% original pixel-for-pixel; never distort with CSS `hue-rotate`/`sepia`/`grayscale`)
- **Ring, halo, and accent lighting** (clean `drop-shadow(...)` aligned to the active theme)
- Welcome screen artwork and mood speech bubble (`.zonyx-mood-thought`)
- Contextual help professor presentation (`EffectHelp`: `pro.webp`, `help.webp`, bubble frame)
- Tutorial mascot illustrations and frames (`#zonyx-tutorial-root`)
- About dialog robot presentation (`AboutRobot`, `AboutMusicWave`)
- Micro-animations (`ControlZonyxVibe`, `IdleMascotSonic`)

Where dedicated per-theme artwork assets are not yet available, document the gap explicitly and ensure all UI chrome, bubbles, halos, and frames surrounding `ZØNYX` fully belong to the active theme.

---

## 8. Mandatory Zero-Leakage Validation Checklist

No theme may be declared complete until **every applicable surface below** has been checked live in the running application with zero unapproved leaks:

### Static and automated checks
- [ ] `src/utils/theme.ts` registers the theme, validates stored values, and stays SSR-safe.
- [ ] `theme.<id>` exists and is non-empty in all 10 languages (`src/i18n/i18n.test.ts` passes).
- [ ] `node src/utils/reviewAudit.mjs` reports `0` mascot spelling errors (also scan new untracked CSS/TS/MD files).
- [ ] Zero em-dash characters (`U+2014`) in new docs, copy, and comments.
- [ ] Portal selectors (`#zonyx-description`, `.zonyx-help-dialog`, `.zonyx-help-offer`, `#zonyx-tutorial-root`) are **not** erroneously prefixed with `#root`.
- [ ] Header/menu overrides account for `@layer zonyx-header-motion` when applicable.
- [ ] `npx tsc --noEmit`, `npm run lint`, full `.test.mjs` suite, full `.test.ts` suite, and `npm run build` pass.

### Live visual inspection checklist (all surfaces)
- [ ] Welcome / empty workspace (background, `WelcomeArtwork`, `.zonyx-mood-thought`, wordmark)
- [ ] First-launch language picker (`FirstLaunchLanguage`)
- [ ] Main workspace with loaded stereo audio (header, brand plaque, GPU badge, clock, Easter Egg counter, toolbar, tabs, waveform frame, left channel gutter, time ruler, overview, status bar)
- [ ] All menus and submenus (`File`, `Edit`, `Effects`, `Tools`, `BPM`, `Recent files`) in rest, hover, expanded, and disabled states
- [ ] Floating `ControlWindow` (collapsed & expanded, transport buttons, sliders, analyzer canvas, status)
- [ ] Hover tooltips (`#zonyx-description`) and toast/status notifications (including mini-`ZØNYX` icons)
- [ ] Easter Eggs (`EasterEggCounter`, `.zonyx-egg-popover`, `features/q7m4n2/easterEgg.css` overlays, and mascot/egg animations)
- [ ] `SettingsModal` (all sections, checkboxes, selects, device list, scrollbars)
- [ ] `EffectHelp` (trigger `?`, `.zonyx-help-offer` popup, `.zonyx-help-dialog` bubble, expanded topics, scrollbar)
- [ ] `Tutorial` (`#zonyx-tutorial-root`: backdrop, cards, nav buttons, progress dots, scrollbar)
- [ ] `InfoModal` (About window, robot, release notes, community links, music wave)
- [ ] `FileOpeningOverlay`, `CloseGuard`, `ExportModal`, `BatchModal`, `JoinFilesModal`
- [ ] Representative & specialized audio modules: `Z-Reverb`, `Z-Delay`, `Z-EQ`, `Z-Compressor`, `Z-Limiter`, `Z-Clipper`, `Z-Deesser`, `Z-Transient`, `Z-Reviver`, `Z-Denoiser`, `Z-Chorus`/`Z-Flanger`, `Z-Stereo`, `Z-Multiband Monster`, `Z-VoX`, `Z-Pitcher`, `Z-Fade`, `Z-Pop/Clic`, `Z-Mastering`, `Z-Tag`, `Z-Splitter`, `Z-Ripper`
- [ ] Active interaction lighting (rest, hover, active drag/wheel/keyboard, cooling/release decay)
- [ ] Text readability, contrast, header clearance at narrower widths, and zero accidental blue text selection during knob/fader dragging
- [ ] Theme switching round-trip: confirm `default` (Studio Dark), `matrix`, and every other existing theme show zero leakage from the new theme
- [ ] Zero console errors or failed network requests

### Defect classification
Record every remaining leak explicitly with file and selector:
- Residual purple or green decorative accents
- Studio Dark inherited backgrounds, borders, or gradients
- Unstyled portals (`#zonyx-description`, `EffectHelp`, `Tutorial`)
- Inconsistent fonts, icons, or scrollbars
- Missing or clipped active interaction lighting
- Unadapted `ZØNYX` artwork assets
