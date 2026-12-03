import type { Lang } from './index';

const fr = {
  checking: 'Analyse de votre carte graphique...',
  detected: 'Carte graphique détectée',
  unknownGpu: 'Carte graphique non identifiée',
  vramDedicated: (gb: number) => `${gb.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} Go dédiés`,
  vramShared: (gb: number) => `${gb.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} Go partagés`,
  compatible: 'Bonne carte graphique détectée : compatible avec les effets Bloom.',
  incompatible: 'Carte graphique trop modeste ou pilote basique : les effets Bloom restent désactivés pour préserver la fluidité.',
  enableBtn: 'Activer le GPU et les effets Bloom',
  enabledBtn: 'GPU et effets Bloom activés',
  disabledBtn: 'Accélération GPU indisponible',
  activeHint: 'Regardez en haut à droite de la fenêtre : le badge GPU est maintenant illuminé en vert.',
  inactiveHint: 'Activez cette option pour illuminer le badge GPU et renforcer les halos lumineux.',
  recheck: 'Vérifier à nouveau',
  settingsLabel: 'Accélération GPU et effets Bloom',
  settingsHelpCapable: (name: string) => `Carte détectée : ${name}. Active un rendu lumineux Bloom renforcé.`,
  settingsHelpUnavailable: 'Nécessite une carte graphique compatible détectée sur votre PC.',
};

const en: typeof fr = {
  checking: 'Checking your graphics card...',
  detected: 'Detected graphics card',
  unknownGpu: 'Unidentified graphics card',
  vramDedicated: (gb: number) => `${gb.toLocaleString('en-US', { maximumFractionDigits: 2 })} GB dedicated`,
  vramShared: (gb: number) => `${gb.toLocaleString('en-US', { maximumFractionDigits: 2 })} GB shared`,
  compatible: 'Capable graphics card detected: compatible with Bloom effects.',
  incompatible: 'Graphics card too limited or basic driver: Bloom effects stay off to keep the interface smooth.',
  enableBtn: 'Enable GPU and Bloom effects',
  enabledBtn: 'GPU and Bloom effects enabled',
  disabledBtn: 'GPU acceleration unavailable',
  activeHint: 'Look at the top right of the app: the GPU badge is now lit up in green.',
  inactiveHint: 'Turn this on to light up the GPU badge and enhance neon Bloom halos.',
  recheck: 'Check again',
  settingsLabel: 'GPU acceleration and Bloom effects',
  settingsHelpCapable: (name: string) => `Detected GPU: ${name}. Enables enhanced neon Bloom lighting.`,
  settingsHelpUnavailable: 'Requires a compatible graphics card detected on your PC.',
};

export const gpuText: Record<Lang, typeof fr> = { fr, en };
