import type { Lang } from './index';

export type TutorialItem = [string, string];
export type TutorialSection = { heading?: string; items: TutorialItem[] };
export type TutorialStepText = {
  alt: string;
  title: string;
  intro: string[];
  sections?: TutorialSection[];
  linksHeading?: string;
  linksText?: string;
  outro?: string;
};
export type TutorialText = {
  steps: TutorialStepText[];
  ui: { close: string; skip: string; prev: string; next: string; done: string; stepOf: (n: number, total: number) => string };
};

export const tutorialText: Record<Lang, TutorialText> = {
  fr: {
    ui: {
      close: 'Fermer le guide d’accueil',
      skip: 'Ne plus afficher au démarrage',
      prev: 'Précédent',
      next: 'Suivant',
      done: 'Terminer',
      stepOf: (n, total) => `Étape ${n} sur ${total}`,
    },
    steps: [
      {
        alt: 'ZØNYX, le robot mascotte, vous salue',
        title: 'Bienvenue dans Audio ToolZ',
        intro: [
          'Salut, moi c’est ZØNYX ! Je vous accompagne pour donner vie à vos sons.',
          'Léger, rapide, disponible en français et en anglais, et portable : pas d’installation, et tous les traitements se font sur votre machine. Vos fichiers ne quittent jamais votre ordinateur.',
          'Que vous prépariez un sample, nettoyiez une prise ou finalisiez un mix, je vous montre les outils à votre rythme. Essayez, écoutez : je vous guide pas à pas.',
        ],
        outro: 'Prêt ? Suivez-moi !',
      },
      {
        alt: 'ZØNYX examine votre configuration avec sa loupe',
        title: 'Votre configuration',
        intro: [],
      },
      {
        alt: 'ZØNYX règle des boutons',
        title: 'Un atelier complet, pensé pour la précision',
        intro: ['Ici, c’est mon coin préféré : tout se règle, et tout s’écoute en direct pendant la lecture, avant même d’appliquer l’effet.'],
        sections: [
          {
            heading: 'Précision et boucles',
            items: [
              ['Édition sur forme d’onde :', 'sélection, couper / copier / coller, rognage, silence, mixage au collage (crossfade) et annuler / rétablir.'],
              ['Zoom très fort :', 'plongez dans la forme d’onde pour caler chaque coupe avec précision, puis revenez à la vue totale en un clic.'],
              ['Boucles et samples :', 'bouclez un passage, jouez-le à l’envers, découpez et préparez vos échantillons.'],
            ],
          },
          {
            heading: 'Rythme',
            items: [['Détection du BPM :', 'repères de kicks, grille de tempo et aimantation des sélections pour couper pile sur le temps.']],
          },
          {
            heading: 'Son et effets',
            items: [
              ['Z-Égaliseur :', 'je vous aide à équilibrer le son avec sept bandes : fréquence, gain, largeur Q et formes de filtre, avec spectre d’entrée et courbe de réponse.'],
              ['Z-Limit/Comp :', 'contrôlez la dynamique en modes COMP et LIMIT, avec enveloppe, plafond et réduction de gain visibles.'],
              ['Z-Delay :', 'ajoutez des échos calés sur le tempo en Mono, Stéréo ou Ping-pong, avec répétitions et panoramique.'],
              ['Z-Pitcher :', 'modifiez la vitesse ou la hauteur du passage. Je vous conseille de comparer le résultat avant de valider.'],
              ['Z-Fondus :', 'adoucissez le début ou la fin d’un passage avec un fondu linéaire, exponentiel ou en S.'],
              ['Z-Reverbe :', 'donnez de l’espace au son avec le signal Direct, les premières réflexions et la traîne de réverbération.'],
              ['Réduction de bruit spectrale :', 'pour nettoyer une prise.'],
              ['Oscilloscope, spectre et forme d’onde colorée :', 'pour voir ce que vous entendez.'],
            ],
          },
        ],
      },
      {
        alt: 'ZØNYX vous guide dans les effets',
        title: 'Je suis là pour vous guider',
        intro: [
          'Un réglage vous intrigue ? Cliquez sur le « ? » en haut à droite de la fenêtre d’effet : je vous guide pas à pas.',
          'Je vous explique le rôle des commandes et vous aide à explorer les réglages, à votre rythme.',
        ],
      },
      {
        alt: 'ZØNYX se gratte la tête, l’air confus',
        title: 'Pas de panique !',
        intro: ['Une fausse manip, ça arrive même aux pros. Prenez votre temps : vous pouvez essayer un réglage, l’écouter et revenir en arrière. Je vous accompagne, un réglage à la fois.'],
        sections: [
          {
            items: [
              ['Annuler / Rétablir (Ctrl+Z / Ctrl+Y) :', 'revenez en arrière pas à pas, puis revenez en avant si vous changez d’avis.'],
              ['Votre fichier d’origine reste intact :', 'vous travaillez sur une copie en mémoire, l’original n’est pas modifié pendant que vous éditez.'],
              ['Préécoute avant de valider :', 'réglez un effet en écoutant le résultat en direct, sans rien appliquer tant que vous n’êtes pas satisfait.'],
              ['Mon petit conseil :', 'pensez à exporter votre travail avant de fermer le logiciel pour conserver le résultat.'],
            ],
          },
        ],
        outro: 'Pas de stress : je vous laisse explorer à votre rythme.',
      },
      {
        alt: 'ZØNYX lève les pouces, très content',
        title: 'Sauvegardez dans la qualité de votre choix',
        intro: ['Les bons réglages sont trouvés ? Parfait ! Je vous accompagne pour l’export, et vous gardez le choix de la qualité.'],
        sections: [
          {
            heading: 'À l’ouverture',
            items: [['Beaucoup de formats pris en charge :', 'MP3, FLAC, WAV (PCM), AAC, ALAC, Vorbis… selon vos fichiers et leurs conteneurs.']],
          },
          {
            heading: 'À l’export',
            items: [
              ['WAV :', 'PCM 16 bits, PCM 24 bits ou flottant 32 bits.'],
              ['MP3 :', '128, 192, 256 ou 320 kbit/s.'],
              ['FLAC :', 'compression sans perte, niveaux 0, 2 ou 5.'],
              ['OGG Vorbis :', 'qualité de 1 à 10.'],
            ],
          },
          {
            heading: 'Et pour aller plus loin',
            items: [
              ['Traitement par lots :', 'appliquez les mêmes réglages à toute une série de fichiers.'],
              ['Mixes et fichiers .cue :', 'assemblez des pistes, importez ou exportez un .cue, détectez les silences (Auto-Cue) et découpez en WAV.'],
              ['Enregistrement :', 'capturez directement depuis votre micro ou votre carte son.'],
            ],
          },
        ],
      },
      {
        alt: 'ZØNYX vous montre du doigt en souriant',
        title: 'À vous de jouer !',
        intro: ['Je vous ai montré les principaux outils. Maintenant, à vous de jouer !'],
        sections: [
          {
            items: [
              ['Ouvrir un fichier audio :', 'Ctrl+O, ou créez un document vierge avec Ctrl+N.'],
              ['Sélectionnez, bouclez, écoutez :', 'puis ouvrez un effet depuis le menu Effets et réglez-le en direct.'],
              ['Besoin de me retrouver ?', 'Outils, Paramètres, puis « Afficher le didacticiel ».'],
            ],
          },
        ],
        linksHeading: 'Un dernier mot de ZØNYX',
        linksText: 'Si Audio ToolZ vous plaît, retrouvez-moi avec la communauté sur Telegram pour suivre les nouveautés. Une étoile sur GitHub m’aide aussi beaucoup ! Vous pouvez également soutenir le projet par un don via PayPal.',
        outro: 'Bon son, et à très vite ! — ZØNYX',
      },
    ],
  },
  en: {
    ui: {
      close: 'Close the welcome guide',
      skip: 'Don’t show at startup',
      prev: 'Previous',
      next: 'Next',
      done: 'Finish',
      stepOf: (n, total) => `Step ${n} of ${total}`,
    },
    steps: [
      {
        alt: 'ZØNYX, the mascot robot, greets you',
        title: 'Welcome to Audio ToolZ',
        intro: [
          'Hi, I’m ZØNYX! I’ll help you bring your sounds to life.',
          'Light, fast, available in English and French, and portable: no installation, and all processing happens on your machine. Your files never leave your computer.',
          'Whether you’re preparing a sample, cleaning up a take or finalizing a mix, I’ll show you the tools at your own pace. Try things out, listen: I’ll guide you step by step.',
        ],
        outro: 'Ready? Follow me!',
      },
      {
        alt: 'ZØNYX inspects your setup with a magnifying glass',
        title: 'Your setup',
        intro: [],
      },
      {
        alt: 'ZØNYX adjusts the knobs',
        title: 'A complete workshop, built for precision',
        intro: ['This is my favorite corner: everything is adjustable, and you can hear it live during playback, even before applying the effect.'],
        sections: [
          {
            heading: 'Precision and loops',
            items: [
              ['Waveform editing:', 'selection, cut / copy / paste, trim, silence, mix paste (crossfade) and undo / redo.'],
              ['Deep zoom:', 'dive into the waveform to place every cut precisely, then return to the full view in one click.'],
              ['Loops and samples:', 'loop a passage, play it in reverse, slice it and prepare your samples.'],
            ],
          },
          {
            heading: 'Rhythm',
            items: [['BPM detection:', 'kick markers, a tempo grid and selection snapping so you can cut right on the beat.']],
          },
          {
            heading: 'Sound and effects',
            items: [
              ['Z-Equalizer:', 'I help you balance the sound with seven bands: frequency, gain, Q width and filter shapes, with input spectrum and response curve.'],
              ['Z-Limit/Comp:', 'control dynamics in COMP and LIMIT modes, with the envelope, ceiling and gain reduction in view.'],
              ['Z-Delay:', 'add tempo-synced echoes in Mono, Stereo or Ping-pong, with repeats and panning.'],
              ['Z-Pitcher:', 'change the speed or pitch of a passage. I recommend comparing the result before you confirm.'],
              ['Z-Fades:', 'soften the start or end of a passage with a linear, exponential or S-shaped fade.'],
              ['Z-Reverb:', 'give the sound some space with the Direct signal, early reflections and the reverb tail.'],
              ['Spectral noise reduction:', 'to clean up a take.'],
              ['Oscilloscope, spectrum and colored waveform:', 'to see what you hear.'],
            ],
          },
        ],
      },
      {
        alt: 'ZØNYX guides you through the effects',
        title: 'I’m here to guide you',
        intro: [
          'Curious about a setting? Click the “?” at the top right of the effect window: I’ll guide you step by step.',
          'I’ll explain what each control does and help you explore the settings at your own pace.',
        ],
      },
      {
        alt: 'ZØNYX scratches his head, looking confused',
        title: 'Don’t panic!',
        intro: ['A wrong move can happen even to the pros. Take your time: you can try a setting, listen to it and go back. I’ll be with you, one setting at a time.'],
        sections: [
          {
            items: [
              ['Undo / Redo (Ctrl+Z / Ctrl+Y):', 'step back one action at a time, then forward again if you change your mind.'],
              ['Your original file stays intact:', 'you work on an in-memory copy; the original is not modified while you edit.'],
              ['Preview before confirming:', 'tune an effect while hearing the result live, without applying anything until you’re happy with it.'],
              ['A little tip from me:', 'remember to export your work before closing the software so you keep the result.'],
            ],
          },
        ],
        outro: 'No stress: I’ll let you explore at your own pace.',
      },
      {
        alt: 'ZØNYX gives a thumbs up, very happy',
        title: 'Save in the quality of your choice',
        intro: ['Found the right settings? Perfect! I’ll walk you through exporting, and you keep the choice of quality.'],
        sections: [
          {
            heading: 'When opening',
            items: [['Many formats supported:', 'MP3, FLAC, WAV (PCM), AAC, ALAC, Vorbis… depending on your files and their containers.']],
          },
          {
            heading: 'When exporting',
            items: [
              ['WAV:', '16-bit PCM, 24-bit PCM or 32-bit float.'],
              ['MP3:', '128, 192, 256 or 320 kbps.'],
              ['FLAC:', 'lossless compression, levels 0, 2 or 5.'],
              ['OGG Vorbis:', 'quality from 1 to 10.'],
            ],
          },
          {
            heading: 'And to go further',
            items: [
              ['Batch processing:', 'apply the same settings to a whole series of files.'],
              ['Mixes and .cue files:', 'assemble tracks, import or export a .cue, detect silences (Auto-Cue) and split into WAV.'],
              ['Recording:', 'capture directly from your microphone or sound card.'],
            ],
          },
        ],
      },
      {
        alt: 'ZØNYX points at you with a smile',
        title: 'Your turn!',
        intro: ['I’ve shown you the main tools. Now it’s your turn!'],
        sections: [
          {
            items: [
              ['Open an audio file:', 'Ctrl+O, or create a blank document with Ctrl+N.'],
              ['Select, loop, listen:', 'then open an effect from the Effects menu and tune it live.'],
              ['Need to find me again?', 'Tools, Settings, then “Show tutorial”.'],
            ],
          },
        ],
        linksHeading: 'One last word from ZØNYX',
        linksText: 'If you enjoy Audio ToolZ, join me and the community on Telegram to follow the news. A star on GitHub helps me a lot too! You can also support the project with a donation via PayPal.',
        outro: 'Enjoy the sound, and see you soon! — ZØNYX',
      },
    ],
  },
};
