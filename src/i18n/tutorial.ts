import type { Lang } from './index';
import { tutorialEs } from './tutorialLocales/es';
import { tutorialDe } from './tutorialLocales/de';
import { tutorialIt } from './tutorialLocales/it';
import { tutorialPt } from './tutorialLocales/pt';
import { tutorialNl } from './tutorialLocales/nl';
import { tutorialJa } from './tutorialLocales/ja';
import { tutorialZh } from './tutorialLocales/zh';
import { tutorialKo } from './tutorialLocales/ko';

export type TutorialItem = [string, string];
export type TutorialSection = { heading?: string; items: TutorialItem[] };
export type TutorialStepText = {
  alt: string;
  title: string;
  intro: string[];
  sections?: TutorialSection[];
  linksHeading?: string;
  linksText?: string;
  closing?: string[];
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
          'Bonjour, moi, c’est **ZØNYX**, votre assistant studio !',
          'Félicitations pour votre choix ! Vous entrez dans l’univers d’**Audio ToolZ**, un éditeur audio **open source** conçu pour allier vitesse, précision et plaisir de création.',
          '**Mais qu’est-ce qui le rend si différent ?**',
          'Léger, portable et fonctionnant à **100 % en local**, **Audio ToolZ** démarre instantanément et vous permet de travailler sur une **copie non destructive** de vos fichiers audio.',
          'Mais son véritable atout, c’est sa **détection automatique du BPM**, particulièrement performante et précise. Une fonctionnalité qui fait toute la différence pour **synchroniser vos boucles**, repérer les temps et **découper vos samples** avec une précision remarquable, tout en accélérant considérablement votre flux de travail.',
          'Et ce n’est pas tout !',
          'Tous les **effets intégrés** réagissent **instantanément à l’écoute** et vous offrent un contrôle précis sur le traitement de votre son.',
          'Sculpter un spectre sonore, maîtriser la dynamique, nettoyer un enregistrement ou préparer un **export en qualité studio** : tout se fait directement dans **Audio ToolZ**, sans installation complexe ni manipulation superflue.',
          '**Avec Audio ToolZ, vous allez droit à l’essentiel : le son, la précision et la créativité.**',
        ],
        outro: 'Prêt ? Suivez-moi !',
      },
      {
        alt: 'ZØNYX examine votre configuration avec sa loupe',
        title: 'Votre configuration',
        intro: [],
      },
      {
        alt: 'ZØNYX présente une carte graphique pour les effets Bloom',
        title: 'Accélération GPU et effets Bloom',
        intro: [
          'Bonne nouvelle : l’analyse confirme que votre PC dispose d’une **carte graphique compatible avec l’accélération GPU** !',
          'En activant les **effets Bloom**, votre carte graphique prend en charge les halos néon profonds, les reflets lumineux et les animations de l’interface. Le **traitement audio reste 100 % fluide et prioritaire** : aucun ralentissement ni craquement pendant votre travail.',
          '**Vous gardez la main à tout instant** : activez-le ici dès maintenant, ou basculez-le d’un clic plus tard via le badge **GPU** en haut à droite de la fenêtre.',
        ],
        outro: 'Choisissez le confort visuel qui vous plaît !',
      },
      {
        alt: 'ZØNYX règle des boutons',
        title: 'Un atelier complet, pensé pour la précision',
        intro: ['Ici, vous êtes aux commandes sans aucune pression : **chaque réglage s’écoute en direct** pendant la lecture, avant même d’être appliqué à votre piste. Prenez le temps d’essayer librement !'],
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
            heading: 'Effets audio (par ordre alphabétique)',
            items: [
              ['Pop/Clic :', 'répare automatiquement les clics, craquements et bruits impulsionnels sur une sélection sans altérer le reste du signal.'],
              ['Z-Chorus :', 'épaissit et élargit votre son grâce à une modulation multi-voix douce, idéale pour enrichir voix, guitares ou synthés.'],
              ['Z-Delay :', 'ajoute des échos calés sur le tempo en mode Mono, Stéréo ou Ping-pong, avec réglages de répétitions et de panoramique.'],
              ['Z-Denoiser :', 'réduit efficacement le bruit de fond (souffle, ronflette, ambiance) par analyse spectrale à partir d’un profil de bruit capturé.'],
              ['Z-Égaliseur :', 'équilibre et sculpte le spectre sur 7 bandes (fréquence, gain, largeur Q et pentes de filtre), avec analyseur d’entrée et courbe de réponse.'],
              ['Z-Flanger :', 'génère un balayage harmonique fluide et tourbillonnant pour donner du relief et du mouvement à vos transitions.'],
              ['Z-Fondus :', 'adoucit les entrées et sorties (Fade In / Fade Out) avec courbe linéaire, exponentielle ou en S ajustable sur mesure.'],
              ['Z-Limit/Comp :', 'maîtrise et densifie la dynamique en mode COMP ou LIMIT, avec enveloppe, plafond et réduction de gain visibles en direct.'],
              ['Z-Pitcher :', 'modifie indépendamment la vitesse de lecture ou la hauteur (pitch), idéal pour transposer ou ajuster un sample en écoute directe.'],
              ['Z-Reverbe :', 'donne de la profondeur et de l’espace acoustique en dosant séparément signal Direct, premières réflexions et traîne de réverbération.'],
              ['Z-Stéréo :', 'sculpte la largeur stéréo sur 4 bandes indépendantes avec Stereoize compatible mono, vectorscope polaire et corrélomètre temps réel.'],
            ],
          },
          {
            heading: 'Analyse visuelle',
            items: [['Oscilloscope, spectre, spectrogramme, vectorscope, VU-mètre et forme d’onde colorée :', 'surveillez vos niveaux, fréquences et stéréo en temps réel pour voir exactement ce que vous entendez.']],
          },
        ],
        outro: 'Testez librement : rien n’est définitif tant que vous ne validez pas !',
      },
      {
        alt: 'ZØNYX tient une souris et vous montre comment créer vos boucles',
        title: 'Créer vos boucles à la souris',
        intro: [
          'Pour découper un passage ou préparer une boucle en un instant, **tout se fait directement à la souris** sur la forme d’onde : pas besoin de menus compliqués !',
        ],
        sections: [
          {
            heading: 'Les 3 gestes à connaître',
            items: [
              ['Bouton gauche maintenu :', 'crée le début de votre boucle et déplace la barre verticale de départ sur la forme d’onde.'],
              ['Bouton droit maintenu :', 'crée la fin de votre boucle et déplace la barre verticale de fin avec le bouton droit.'],
              ['Molette de la souris :', 'zoome et dézoome instantanément sur la forme d’onde pour caler vos coupes avec précision.'],
            ],
          },
        ],
        closing: [
          'Combinez ces gestes avec la **détection du BPM (Ctrl+B)** et l’aimantation sur les kicks pour obtenir des boucles parfaitement calées sur le rythme !',
        ],
        outro: 'Clic gauche, clic droit, molette et votre boucle est prête !',
      },
      {
        alt: 'ZØNYX vous guide dans les effets',
        title: 'Je suis là pour vous guider',
        intro: [
          'Vous débutez sur un effet ou un terme technique vous intrigue ? **Pas d’inquiétude : je reste à vos côtés dans chaque fenêtre du logiciel.**',
          'Inutile de tout mémoriser dès le premier jour : partout où vous travaillez, vous avez un accompagnement clair et rassurant pour avancer en toute confiance.',
        ],
        sections: [
          {
            heading: 'Votre guide intégré, au bon moment',
            items: [
              ['Bouton « ? » dans chaque effet :', 'cliquez en haut à droite d’une fenêtre d’effet et je vous explique simplement le rôle de chaque réglage, pas à pas.'],
              ['Repères clairs à l’écran :', 'survolez une commande pour voir son utilité précise ; curseurs et boutons s’illuminent doucement pour confirmer votre action.'],
              ['Zéro jargon bloquant :', 'vous progressez à votre rythme, vous comparez à l’oreille et vous gardez toujours le contrôle.'],
            ],
          },
        ],
        outro: 'Vous n’êtes jamais seul : je veille toujours à portée de clic !',
      },
      {
        alt: 'ZØNYX se gratte la tête, l’air confus',
        title: 'Pas de panique !',
        intro: [
          '**Audio ToolZ est pensé pour que vous ne puissiez rien casser.** Chaque outil a été conçu pour vous laisser essayer sans risque : pas besoin d’être expert pour avancer sereinement.',
          'Testez, comparez, recommencez : **vous pouvez vous tromper, sans jamais perdre votre travail.**',
        ],
        sections: [
          {
            heading: 'Vos protections, à chaque étape',
            items: [
              ['Votre fichier d’origine n’est jamais touché :', 'vous travaillez sur une copie conservée en mémoire. Le fichier enregistré sur votre disque n’est pas écrasé pendant l’édition.'],
              ['Tout s’annule, tout se rétablit (Ctrl + Z / Ctrl + Y) :', 'un essai ne vous plaît pas ? Revenez en arrière d’un geste, et rétablissez-le si vous changez d’avis.'],
              ['Rien n’est appliqué sans votre accord :', 'chaque effet s’écoute d’abord en direct. Votre son ne change définitivement que lorsque vous validez.'],
              ['Un avertissement avant de quitter :', 'si votre travail n’est pas encore exporté, je vous préviens avant la fermeture pour vous éviter toute mauvaise surprise.'],
            ],
          },
        ],
        closing: [
          'Alors, respirez, expérimentez et laissez parler votre créativité : **à chaque étape, vous gardez le contrôle.**',
        ],
        outro: 'Créez l’esprit tranquille : Audio ToolZ veille sur votre travail !',
      },
      {
        alt: 'ZØNYX lève les pouces, très content',
        title: 'Sauvegardez dans la qualité de votre choix',
        intro: [
          'Votre son sonne exactement comme vous l’imaginiez ? **Bravo !** Il ne reste plus qu’à l’enregistrer : **vous choisissez le format et la qualité**, et je m’occupe du reste.',
          'Côté ouverture, **Audio ToolZ ne vous met aucune barrière** : il lit la quasi-totalité des formats audio courants, et même la piste audio de certaines vidéos.',
        ],
        sections: [
          {
            heading: 'À l’ouverture : 15 extensions prises en charge',
            items: [
              ['WAV :', '.wav'],
              ['MP3 :', '.mp3'],
              ['FLAC :', '.flac'],
              ['Ogg (Vorbis, Opus) :', '.ogg, .oga, .opus'],
              ['AAC et MPEG-4 :', '.aac, .m4a, .mp4'],
              ['AIFF :', '.aif, .aiff'],
              ['CAF (Apple) :', '.caf'],
              ['Matroska et WebM :', '.mka, .mkv, .webm (la piste audio d’une vidéo s’ouvre aussi)'],
              ['Décodeur de secours intégré :', 'si le décodeur habituel échoue, un second prend le relais. Dans de rares cas, le codec précis d’un fichier peut malgré tout ne pas être reconnu.'],
            ],
          },
          {
            heading: 'À l’export : vous gardez le choix',
            items: [
              ['WAV :', 'PCM 16 bits, PCM 24 bits ou flottant 32 bits, pour un rendu studio pur.'],
              ['MP3 :', '128, 192, 256 ou 320 kbit/s, pour partager facilement partout.'],
              ['FLAC :', 'compression sans perte (niveaux 0, 2 ou 5), pour archiver sans aucune dégradation.'],
              ['OGG Vorbis :', 'qualité réglable de 1 à 10, pour trouver le bon équilibre entre poids et fidélité.'],
            ],
          },
          {
            heading: 'Pour aller encore plus loin',
            items: [
              ['Traitement par lots :', 'appliquez d’un coup les mêmes réglages à toute une série de fichiers.'],
              ['Mixes et fichiers .cue :', 'assemblez vos pistes, importez ou exportez un .cue, détectez les silences (Auto-Cue) et découpez automatiquement en WAV.'],
              ['Enregistrement :', 'capturez directement depuis votre micro ou votre carte son.'],
            ],
          },
        ],
        outro: 'Votre rendu reste propre, fidèle et prêt à être partagé !',
      },
      {
        alt: 'ZØNYX vous montre du doigt en souriant',
        title: 'À vous de jouer !',
        intro: [
          'Vous êtes maintenant prêt à créer, découper, nettoyer et sublimer vos sons avec **Audio ToolZ**.',
          '**Gardez l’esprit serein** : votre fichier d’origine est toujours protégé, chaque effet s’écoute en direct et je reste disponible à tout moment derrière le bouton **« ? »**.',
        ],
        sections: [
          {
            heading: 'Vos 3 premiers réflexes',
            items: [
              ['Ouvrir ou créer (Ctrl+O / Ctrl+N) :', 'importez un fichier audio ou lancez un document vierge en une seconde.'],
              ['Découper, boucler, traiter :', 'détectez le BPM (Ctrl+B) pour caler vos coupes sur le temps, puis ouvrez un effet dans le menu Effets.'],
              ['Revenir me voir à tout moment :', 'Outils → Paramètres → « Afficher le didacticiel ».'],
            ],
          },
        ],
        linksHeading: 'Rejoindre l’aventure Audio ToolZ',
        linksText: 'Envie d’échanger avec la communauté, de suivre les nouveautés ou de soutenir un logiciel libre et indépendant ? Retrouvez-moi sur Telegram, laissez une étoile sur GitHub ou soutenez le projet sur PayPal.',
        outro: 'Excellente session, et à très vite dans votre studio ! ZØNYX',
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
          'Hi, I’m **ZØNYX**, your studio assistant!',
          'Congratulations on your choice! Welcome to **Audio ToolZ**, an **open-source** audio editor built to combine speed, precision, and creative flow.',
          '**What makes it so different?**',
          'Lightweight, portable, and running **100% locally**, **Audio ToolZ** launches in an instant and lets you work on a **non-destructive copy** of your audio files.',
          'Its standout strength is its **automatic BPM detection**, remarkably fast and accurate. It makes all the difference for **syncing loops**, locking onto the beat, and **slicing samples** with pinpoint precision while dramatically speeding up your workflow.',
          'And that’s not all!',
          'All **built-in effects** respond **live during playback**, giving you crisp control over how you shape your sound.',
          'Sculpt frequencies, tame dynamics, clean up recordings, or prepare a **studio-quality export**: everything happens right inside **Audio ToolZ**, with no complex setup or extra steps.',
          '**With Audio ToolZ, you go straight to what matters: sound, precision, and creativity.**',
        ],
        outro: 'Ready? Follow me!',
      },
      {
        alt: 'ZØNYX inspects your setup with a magnifying glass',
        title: 'Your setup',
        intro: [],
      },
      {
        alt: 'ZØNYX presents a graphics card for Bloom effects',
        title: 'GPU acceleration and Bloom effects',
        intro: [
          'Good news: the scan confirms your PC has a **GPU-acceleration compatible graphics card**!',
          'With **Bloom effects** enabled, your graphics card powers deeper neon halos, crisp glows, and richer UI animations. **Audio processing stays 100% smooth and isolated**, so you never get stutters or dropouts while editing.',
          '**You stay in complete control**: turn it on right here now, or toggle it anytime with a single click using the **GPU** badge at the top right.',
        ],
        outro: 'Pick whichever visual style feels best to you!',
      },
      {
        alt: 'ZØNYX adjusts the knobs',
        title: 'A complete workshop, built for precision',
        intro: ['Here, you are in control with zero pressure: **every tweak auditions live** during playback before anything is applied to your track. Feel free to experiment by ear!'],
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
            heading: 'Audio effects (alphabetical)',
            items: [
              ['Pop/Click:', 'automatically repairs clicks, crackles, and transient pops inside a selection without altering clean audio.'],
              ['Z-Chorus:', 'thickens and widens your sound using smooth multi-voice modulation, great for vocals, synths, and guitars.'],
              ['Z-Delay:', 'adds tempo-synced echoes in Mono, Stereo, or Ping-pong modes with feedback repeats and stereo panning.'],
              ['Z-Denoiser:', 'cleans background noise (hiss, hum, room tone) using spectral reduction guided by a captured noise profile.'],
              ['Z-Equalizer:', 'shapes your tonal balance across 7 bands (frequency, gain, Q width, filter shapes) with live input spectrum and response curve.'],
              ['Z-Fades:', 'smooths Fade In and Fade Out transitions using linear, exponential, or S-shaped curves tailored to your selection.'],
              ['Z-Flanger:', 'creates a sweeping resonant comb-filter shimmer to add movement and studio character to tracks and transitions.'],
              ['Z-Limit/Comp:', 'controls and tightens dynamics in COMP or LIMIT mode with live envelope, ceiling, and gain-reduction metering.'],
              ['Z-Pitcher:', 'adjusts playback speed and musical pitch independently with instant live audition before applying.'],
              ['Z-Reverb:', 'places tracks in a realistic acoustic space with independent Direct signal, early reflections, and reverb tail controls.'],
              ['Z-Stereo:', 'shapes stereo width across 4 independent bands with mono-compatible Stereoize, polar vectorscope, and live correlation metering.'],
            ],
          },
          {
            heading: 'Visual metering',
            items: [['Oscilloscope, spectrum, spectrogram, vectorscope, VU meter, and colored waveform:', 'monitor levels, frequencies, and stereo image in real time so you see everything you hear.']],
          },
        ],
        outro: 'Experiment freely: nothing is final until you confirm!',
      },
      {
        alt: 'ZØNYX holds a mouse and shows you how to create loops',
        title: 'Create loops with your mouse',
        intro: [
          'To slice a passage or build a loop in seconds, **everything happens right on the waveform with your mouse**: no menus needed!',
        ],
        sections: [
          {
            heading: 'The 3 essential mouse gestures',
            items: [
              ['Hold left button:', 'sets the start of your loop and drags the vertical start bar along the waveform.'],
              ['Hold right button:', 'sets the end of your loop and drags the vertical end bar with the right button.'],
              ['Mouse wheel:', 'zooms in and out smoothly on the waveform so you can line up every cut with pinpoint accuracy.'],
            ],
          },
        ],
        closing: [
          'Pair these gestures with **BPM detection (Ctrl+B)** and kick snapping for loops that lock right onto the beat!',
        ],
        outro: 'Left click, right click, scroll wheel: your loop is ready!',
      },
      {
        alt: 'ZØNYX guides you through the effects',
        title: 'I’m here to guide you',
        intro: [
          'New to an effect or curious about a technical control? **Don’t worry: I stay right beside you in every window of the app.**',
          'No need to memorize everything on day one: wherever you work, clear interactive guidance helps you move forward with confidence.',
        ],
        sections: [
          {
            heading: 'Built-in help right when you need it',
            items: [
              ['The “?” button in every effect:', 'click the top right of any effect window and I’ll walk you through every slider, knob, and switch step by step.'],
              ['Clear on-screen feedback:', 'hover any control to see what it does; faders and buttons glow clearly to confirm what you are adjusting.'],
              ['No intimidating jargon:', 'explore at your own pace, trust your ears, and stay in complete control.'],
            ],
          },
        ],
        outro: 'You’re never stuck: help is always one click away!',
      },
      {
        alt: 'ZØNYX scratches his head, looking confused',
        title: 'Don’t panic!',
        intro: [
          'A misclick or a setting pushed a bit too far? Don’t worry, even professionals make mistakes!',
          'With **Audio ToolZ**, you can experiment, test, and push your creative limits with complete peace of mind.',
        ],
        sections: [
          {
            heading: 'Your permanent safety net',
            items: [
              ['Your original file stays intact:', 'you always work on a copy held in memory. Your source file, saved on your disk, is never overwritten during your editing operations.'],
              ['Undo and redo as often as you like (Ctrl + Z / Ctrl + Y):', 'a test doesn’t feel right? Simply step back to the previous state. You can also bring back an undone change just as easily.'],
              ['Preview before applying:', 'take your time to test your effects and fine-tune your settings with live playback. Nothing is permanently applied until you decide to confirm your processing.'],
              ['Protection when closing:', 'about to leave Audio ToolZ while your work hasn’t been exported yet? I’ll warn you before closing so you avoid an unpleasant surprise.'],
            ],
          },
        ],
        closing: [
          'So breathe, experiment, and let your creativity run free!',
          '**With Audio ToolZ, your original files are protected. You can create with peace of mind!**',
        ],
      },
      {
        alt: 'ZØNYX gives a thumbs up, very happy',
        title: 'Save in the quality of your choice',
        intro: ['Sounds just the way you pictured it? **Awesome!** I’ll handle the technical export details while you keep full control over format and quality.'],
        sections: [
          {
            heading: 'When opening',
            items: [['Broad format support:', 'MP3, FLAC, WAV (PCM), AAC, ALAC, Vorbis… open your audio effortlessly, decoded right on your computer.']],
          },
          {
            heading: 'When exporting',
            items: [
              ['WAV:', '16-bit PCM, 24-bit PCM, or 32-bit float for pure studio fidelity.'],
              ['MP3:', '128, 192, 256, or 320 kbps for easy sharing anywhere.'],
              ['FLAC:', 'lossless compression, levels 0, 2, or 5 to archive with zero loss.'],
              ['OGG Vorbis:', 'adjustable quality from 1 to 10.'],
            ],
          },
          {
            heading: 'And to save even more time',
            items: [
              ['Batch processing:', 'apply the exact same settings to a whole folder of files in one pass.'],
              ['Mixes and .cue files:', 'join tracks seamlessly, import or export a .cue sheet, detect silences (Auto-Cue), and split cleanly to WAV.'],
              ['Recording:', 'capture audio straight from your microphone or sound card with ease.'],
            ],
          },
        ],
        outro: 'Your audio stays clean, faithful, and ready to share!',
      },
      {
        alt: 'ZØNYX points at you with a smile',
        title: 'Your turn!',
        intro: [
          'You’re all set to edit, slice, clean, and shape your tracks with **Audio ToolZ**.',
          '**Create with peace of mind**: your original file always stays protected, every effect auditions live, and I’m always waiting behind the **“?”** button whenever you need a hand.',
        ],
        sections: [
          {
            heading: 'Your first 3 steps',
            items: [
              ['Open or create (Ctrl+O / Ctrl+N):', 'load an audio file or start a blank project in a second.'],
              ['Slice, loop, process:', 'detect BPM (Ctrl+B) to snap cuts cleanly to the beat, then open any tool from the Effects menu.'],
              ['Visit me again anytime:', 'Tools → Settings → “Show tutorial”.'],
            ],
          },
        ],
        linksHeading: 'Join the Audio ToolZ community',
        linksText: 'Want to chat with other creators, follow upcoming releases, or support an independent open-source audio editor? Join me on Telegram, drop a star on GitHub, or support development via PayPal.',
        outro: 'Have a great session, and see you in your studio! ZØNYX',
      },
    ],
  },
  es: tutorialEs,
  de: tutorialDe,
  it: tutorialIt,
  pt: tutorialPt,
  nl: tutorialNl,
  ja: tutorialJa,
  zh: tutorialZh,
  ko: tutorialKo,
};
