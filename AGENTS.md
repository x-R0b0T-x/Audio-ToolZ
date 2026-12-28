# Audio ToolZ Project Instructions (`AGENTS.md`)

These instructions apply permanently to every AI coding session working in this repository.

## 1. Mandatory Theme Architecture Rule

Before creating, modifying, reviewing, or auditing **any** theme or theme-related UI component, **read and follow [`docs/THEME_DESIGN_SYSTEM.md`](docs/THEME_DESIGN_SYSTEM.md)**.

Core non-negotiable rules:
- **Complete visual transformation, never a color skin:** Each theme (Studio Dark / `default`, `foundry`, `candy`, `dream`, `metallic`, plus `matrix`) must use a truly distinct visual stack (materials, lighting, typography, knobs, faders, buttons, graphs, help, dialogs, tooltips, and mascot presentation) so the user feels like they are using a different, realistic, polished software.
- **Dedicated raster/PBR assets when CSS is not enough:** Use crisp transparent PNG/WebP sprites and seamless tileable textures in `src/assets/themes/<theme>/` (machined knobs, concave faders, fasteners, weld seams, glass/metal surfaces, overlays) whenever CSS alone cannot deliver realistic hardware detail and impeccable finish.
- **Preserve user landmarks:** Keep control placement, workflow, gestures, and keyboard shortcuts consistent so users always keep their bearings across every theme.
- **Zero cross-theme contamination:** Non-default themes must never inherit Studio Dark purple/violet (`#b34dff`, `#922bec`, `#533271`, `#3d2466`, `#241733`, `#c276ff`, `#bd93f9`), neon green (`#39ff14`, `#45f882`), or Studio Dark surfaces/effects. Every color must align with the active theme. Only functional audio level meter conventions (green, yellow, orange, red) may be shared where required for signal readability.
- **100% coherent surface coverage (including Easter Eggs):** Theme styling must cover main chrome, menus/submenus, floating `ControlWindow`, playback/waveform grid, all 18 effects, `Z-Mastering`, tools (`Z-Tag`, `Z-Splitter`, `Z-Ripper`, Export/Batch/Join), options, `SettingsModal`, `InfoModal` (About), `EffectHelp`, `#zonyx-description` tooltips, `Tutorial` (`#zonyx-tutorial-root`), welcome/empty state, `FirstLaunchLanguage`, `FileOpeningOverlay`, `CloseGuard`, notifications/toasts (including mini-`ZØNYX` icons), scrollbars, and **all Easter Eggs** (`EasterEggCounter`, `.zonyx-egg-popover`, `features/q7m4n2/easterEgg.css` overlays, and mascot animations).
- **Portals mounted outside `#root`:** Never prefix selectors for `#zonyx-description`, `.zonyx-help-offer`, `.zonyx-help-dialog`, or `#zonyx-tutorial-root` with `#root`. They live directly under `document.body`.
- **Cascade layer awareness:** Header and toolbar overrides must account for `@layer zonyx-header-motion` (`!important`) in `src/components/zonyxHalo.css`.
- **`ZØNYX` belongs to the active theme:** Adapt surrounding UI chrome, bubbles, halos, and frames for every theme, and explicitly track any mascot illustration assets that still need per-theme variants.
- **No language-locked selectors:** Target classes or `data-*` attributes instead of French-only `aria-label` strings.
- **Single source of truth for Canvas/SVG/Band palettes (`src/utils/themePalette.ts`):** Z-EQ (7 bands), Z-Multiband Monster (3/4/5 bands + Master), Z-Delay (zero green translucent leaks on non-matrix themes), and all effect graphs/scopes/tooltips must read from `themePalette.ts` (`getThemePalette` / `useThemePalette`). Never hardcode decorative green/violet hex values in TSX/Canvas/SVG.
- **Material parity across main UI and ALL effects:** Every effect window (including Z-EQ, Z-Multiband Monster, Z-Delay, Z-VoX, Z-Mastering, Z-Tag, Z-Splitter, Z-Ripper) must share its theme's exact physical materials (`frame-bezel-9slice.png`, title plaques, cracked smoked plexiglass on Foundry scopes, switches, diodes). Kill all inherited spinning green/violet conic-gradient title halos on non-default themes.
- **Armor-only `ZØNYX` recoloring (`src/utils/themedZonyx.ts`):** Load dedicated WebP sprites from `src/assets/themes/<theme>/zonyx/*.webp`. Only external armor changes color/material; eyes, eyebrows, smile, face screen, headphones, and proportions remain 100% original. Never apply CSS `hue-rotate`, `sepia`, or `grayscale` filters on armor-recolored `ZØNYX` `<img>` sprites.
- **Zero duplicated/overlapping controls & side-by-side visual verification:** PNG/WebP/SVG/Canvas assets are authorized for photorealistic hardware parity. Do not duplicate or overlap interactive controls, and always verify rendered screenshots side-by-side against the user's reference mock-ups across all 5 non-default themes (`foundry`, `candy`, `dream`, `metallic`, `matrix`).
- **Control window emblem & unobstructed top-right controls:** In non-default themes, replace `[data-zonyx-control-emblem]` beside `Contrôle` with the theme's own emblem (bolt, bubble, TIG weld, etc.) while keeping its Easter Egg click handler intact, and never place decorative corner hardware sprites over the top-right collapse/expand arrows or any interactive header button.

## 2. Audio Engine & Feature Preservation

- Never break or modify DSP engines, AudioWorklets, offline export pipelines, presets, parameter ranges, gestures, or accessibility when working on visual themes.
- Preserve existing behavior for all themes not currently being modified.

## 3. Localization (10 Languages)

- Every new user-facing string or theme label (`theme.<id>`) must be added to `src/i18n/settings.ts` (FR/EN) and all 8 locale packs in `src/i18n/locales/{de,es,it,ja,ko,nl,pt,zh}.ts`.
- Keep `src/i18n/i18n.test.ts` at 100% key parity.

## 4. Mascot Identity & Writing Style

- Always preserve the exact mascot spelling **`ZØNYX`**. Run `node src/utils/reviewAudit.mjs` (and explicitly scan any new untracked files with `scanLinesForRobotTypos`).
- Do **not** use the em-dash character (`U+2014`) in documentation, UI copy, comments, or reports. Use colons, commas, periods, or hyphens instead.

## 5. Git & Safety Discipline

- Never commit, push, reset, clean, or switch branches destructively without explicit user authorization.
- Run relevant validation before concluding: `npx tsc --noEmit`, `npm run lint`, `.test.mjs`, `.test.ts`, `node src/utils/reviewAudit.mjs`, and `npm run build`.
