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
  'Language choice screen at first launch: English and Français buttons, a green WELCOME, the greeting in English then in French, and a green halo around the window.',
  'Tutorial, configuration check and effect help sheets are available in English.',
  'Matrix theme, black and phosphor green, selectable in Settings and remembered between launches.',
  'Waveform: purple and green gradients with more shades, time lines at 10 % and green kick markers.',
  'Effect windows: a green or red switch turns the effect off and greys out the window.',
  'The round logo is now the icon of the executable and of the folder.',
  'Version number: v2.0.',
];

export const RELEASE_FIXES_EN = [
  'Executable and folder icon: the square is replaced by the transparent round logo.',
  'Waveform: kick attacks realigned.',
  'Control window: the colored waveform (position 3) shows peaks more precisely.',
  'Long dashes removed from the application texts.',
];
