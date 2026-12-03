export const aboutText = {
  fr: {
    close: 'Fermer',
    telegram: 'Rejoindre la communauté Telegram',
    github: 'Visiter le dépôt GitHub',
    donate: 'Faire un don',
    linkError: 'Impossible d’ouvrir le lien dans le navigateur.',
    since: 'Changements depuis la version 1.9',
    additions: 'Nouveautés et améliorations',
    fixes: 'Corrections et confort',
    resizeAria: 'Redimensionner la fenêtre À propos',
    resizeTitle: 'Glisser pour redimensionner',
  },
  en: {
    close: 'Close',
    telegram: 'Join the Telegram community',
    github: 'Visit the GitHub repository',
    donate: 'Make a donation',
    linkError: 'Unable to open the link in the browser.',
    since: 'Changes since version 1.9',
    additions: 'New features and improvements',
    fixes: 'Fixes and comfort',
    resizeAria: 'Resize the About window',
    resizeTitle: 'Drag to resize',
  },
} as const;

export const RELEASE_ADDITIONS_EN = [
  'New Z-Reviver effect: real-time body, clarity, and harmonic sheen enhancer (AudioWorkletNode + 4x oversampled HQ mode) featuring a high-detail green waveform and violet flare.',
  'New Z-Transient effect: real-time transient shaper (Attack, Pump, Sustain, Speed, Clip, Mix, Output) with a 60 FPS high-resolution scrolling bipolar oscilloscope on a fine white grid.',
  'New Z-Deesser effect: real-time multiband de-esser featuring a glowing triangular spectrum, Normal / Filter / Diff audition modes, and an ultra-reactive GR meter.',
  'New Z-Stereo effect: 4-band Linkwitz-Riley M/S stereo imager with full-height draggable crossover columns, polar and Lissajous vectorscope, phase correlation meter, correlation history, and Stereoize Modes I & II.',
  'Complete Z-Chorus & Z-Flanger redesign: organized 3-column deck (Oscillator, Modulation, Stereo & Mix), full-width LFO scope with Bloom glow, and zero-shift Tempo sync.',
  'Zero-latency real-time AudioWorklet engine (~2.6 ms): Z-Equalizer, Z-Limit/Comp, Z-Transient, Z-Deesser, Z-Chorus, Z-Flanger, Z-Reviver, and Z-Stereo react instantaneously to knob moves with no computing delay or dropouts.',
  '60 FPS smoothness & waveform precision: offscreen bitmap caching, Colored Waveform #1 in Control matching track detail pixel-for-pixel, and crisp high-res waveforms across effects.',
  'WebGL2 GPU Bloom acceleration: automatic GPU detection, top-bar GPU badge, and smooth luminous halos toggleable in Settings and the tutorial.',
  'New Edit -> Reverse action: reverses the selected audio range in time with full Ctrl+Z undo support.',
  'Expanded tutorial & guided first launch: immediate language choice (English / Français) changeable anytime in Settings, full English localization, and a new Mouse & Loops guide page with ZØNYX.',
  'Refined interface: streamlined ZØNYX home screen with white-on-black green comic speech bubbles, unified Settings panel, Matrix theme, and effect power switches.',
  'Zero-start effect defaults: every effect window now opens at neutral rest settings so you dial in every parameter from scratch.',
  'Studio life: real-time studio clock, ZØNYX 24-hour mood cycle, and 7 encrypted hidden Easter Eggs including the revamped fake PC crash & reboot sequence.',
  'Version v2.0 with a cutout round logo icon for the executable and folder, and compact portable ZIP distribution (< 10 MB, no installer: Audio ToolZ.exe + Desktop.ini only).',
];

export const RELEASE_FIXES_EN = [
  'Audio & UI performance: eliminated computing lag on Z-Transient, Z-Reviver, Z-Deesser, Z-Chorus, Z-Flanger, Z-Equalizer, Z-Limit/Comp, and Z-Stereo, and fixed live Z-Transient scope scrolling during playback.',
  'Z-Equalizer & About wave: restored the colored musical spectrum (playing, paused, and inside selections), added linked hover/click glow between faders and numbered points, and unlocked 60+ FPS rendering.',
  'Effect layout & ergonomics: removed presets on Z-Chorus, Z-Flanger, Z-Reviver, and Z-Transient with centered HUD telemetry; pure glowing Bloom balls and aligned L/R markers in Z-Delay; white playhead without duplicate preview in Z-Fades; overlap-free Z-Reverb with dynamic Panoramic / Stereo / Mono labels; green Speed and Pitch headings in Z-Pitcher.',
  'Lossless-look optimization: converted large UI art to high-quality WebP and packed secret ZØNYX assets into an extensionless encrypted vault.',
  'Idle ZØNYX mascot (bottom-left): now stays hidden whenever an audio track is loaded and triggers after 1 minute of inactivity.',
  'Self-destruct Easter Egg: immediately stops active music playback and delivers a scarier fake PC crash and reboot sequence.',
  'Waveform & BPM grid: kick attacks realigned accurately with refined purple/green gradients and 10% beat gridlines.',
];
