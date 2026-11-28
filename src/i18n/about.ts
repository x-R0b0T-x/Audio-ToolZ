export const aboutText = {
  fr: {
    close: 'Fermer',
    telegram: 'Rejoindre la communauté Telegram',
    github: 'Visiter le dépôt GitHub',
    donate: 'Faire un don',
    linkError: 'Impossible d’ouvrir le lien dans le navigateur.',
    since: 'Changements depuis la version 1.8',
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
    since: 'Changes since version 1.8',
    additions: 'New features and improvements',
    fixes: 'Fixes and comfort',
    resizeAria: 'Resize the About window',
    resizeTitle: 'Drag to resize',
  },
} as const;

export const RELEASE_ADDITIONS_EN = [
  'Language choice (French or English) at first launch, changeable at any time in Settings.',
  'Menus, toolbar, Settings and the About window are available in English.',
  'New Pop/Click button in the toolbar: select a portion, choose a cleaning level (from Gentle to Very strong) and repair vinyl clicks and pops, marked in red on the waveform.',
  'Z-Chorus and Z-Flanger: two new modulation effects, with an animated wave and optional sync to the detected BPM.',
  'Z-Denoiser reworked: noise profile captured and remembered, attenuation from 0 to 36 dB, and an oscilloscope during playback.',
  'Z-Fades: curve with editable points. Z-Limit/Comp: neutral compressor on opening.',
  'Real-time preview for Z-Reverb, Z-Equalizer, Z-Limit/Comp, Z-Pitcher, Z-Chorus and Z-Flanger.',
  'Neutral effects on opening: Apply stays disabled until a setting has moved.',
  'Fine adjustment with Shift, snapping with Ctrl and axis lock with Alt on equalizer points and Z-Limit/Comp lines.',
  'Effects menu sorted alphabetically, with a “?” help button for each effect.',
  'Confirmation window on close: quit without saving, save and close, or cancel.',
  'Interface: logo spinning at 33 rpm, waves around the title reacting to each channel, scrollbars and light halos, illuminated faders and knobs.',
  'Version number: v1.9.0.',
];

export const RELEASE_FIXES_EN = [
  'Z-Reverb: the 0 dBFS warning is removed.',
  'Faders: the halo now only lights up when hovering the knob or while dragging.',
  'Z-Pitcher: window-based calculation, with no loop and no BPM.',
  'Z-Flanger: ghost waves removed.',
  'Z-Delay: lighter BPM detection on long files.',
  'Playback: Play works again after reverse playback.',
  'Faster configuration check, and the tutorial music stays discreet during playback.',
  'Two-channel coloured spectrogram.',
];
