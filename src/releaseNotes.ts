export const RELEASE_ADDITIONS = [
  "Nouvel effet Z-Reviver : modeleur de coffre, d’éclat et de chaleur harmonique temps réel (AudioWorkletNode + mode HQ suréchantillonné 4x), avec forme d’onde verte haute précision, halo violet et télémétrie en direct.",
  "Nouvel effet Z-Transient : modeleur d’attaques temps réel (Attaque, Pump, Sustain, Vitesse, Clip, Mix, Sortie) avec oscilloscope bipolaire haute précision 60 FPS défilant en direct sur grille blanche fine.",
  "Nouvel effet Z-Deesser : dé-esseur multibande temps réel avec spectre triangulaire lumineux, modes d’écoute Normal / Filtre / Diff et vumètre GR ultra-réactif.",
  "Nouvel effet Z-Stéréo : imageur stéréo 4 bandes Linkwitz-Riley M/S avec coupures déplaçables sur toute la hauteur du spectre, vectorscope polaire et Lissajous, corrélomètre de phase, historique de corrélation et Stereoize modes I & II.",
  "Refonte complète de Z-Chorus et Z-Flanger : interface structurée en 3 compartiments (Oscillateur, Modulation, Stéréo & Mix), oscilloscope LFO pleine largeur à halo Bloom et bouton Tempo sans redimensionnement de fenêtre.",
  "Moteur audio temps réel sans latence (AudioWorkletNode, ~2,6 ms) : Z-Égaliseur, Z-Limit/Comp, Z-Transient, Z-Deesser, Z-Chorus, Z-Flanger, Z-Reviver et Z-Stéréo répondent instantanément aux réglages, sans aucun délai de calcul ni coupure.",
  "Fluidité 60 FPS et précision des ondes : mise en cache hors-écran de la forme d’onde et de l’aperçu, Waveforme colorée haute précision dans Contrôle et ondes détaillées fidèles à la piste chargée sur tous les effets.",
  "Accélération GPU WebGL2 (Bloom néon) : détection automatique de la carte graphique, indicateur GPU dans la barre supérieure et halos lumineux fluides configurables.",
  "Nouvelle option Édition → Inverser : retourne temporellement la partie sélectionnée sur la forme d’onde, avec prise en charge complète de l’annulation Ctrl+Z.",
  "Didacticiel enrichi et premier lancement guidé : choix immédiat de la langue (Français / English) modifiable dans les Paramètres, traduction anglaise complète et nouvelle page dédiée aux boucles à la souris avec ZØNYX.",
  "Interface revisitée : accueil épuré avec bulles BD de ZØNYX blanc sur noir à contour vert, Paramètres uniformisés, thème Matrix (noir et vert phosphore) et interrupteur marche/arrêt sur les effets.",
  "Ouverture à zéro de tous les effets : chaque fenêtre d’effet démarre en position neutre pour laisser un contrôle total dès le premier réglage.",
  "Vie du studio : horloge temps réel, cycle d’humeurs 24h de ZØNYX et 7 easter eggs secrets chiffrés à découvrir (dont la séquence d’auto-destruction avec faux crash PC et redémarrage).",
  "Version affichée v2.0, logo rond détouré pour l’exécutable et le dossier, et distribution portable allégée (< 10 Mo) en archive ZIP sans installeur (Audio ToolZ.exe + Desktop.ini)."
];

export const RELEASE_FIXES = [
  "Performances audio et visuelles : suppression des lenteurs et délais de calcul sur Z-Transient, Z-Reviver, Z-Deesser, Z-Chorus, Z-Flanger, Z-Égaliseur, Z-Limit/Comp et Z-Stéréo ; défilement fluide à 60 FPS de l’oscilloscope Z-Transient pendant la lecture.",
  "Z-Égaliseur et onde À propos : spectre musical coloré rétabli (lecture, pause et sélections), surbrillance croisée au survol ou clic entre chaque fader et son point numéroté, et levée des plafonds FPS.",
  "Ergonomie et lisibilité des effets : suppression des préréglages sur Z-Chorus, Z-Flanger, Z-Reviver et Z-Transient avec télémétrie centrée ; boules Bloom sans traits verticaux et repères G/D alignés dans Z-Delay ; barre de lecture blanche sans aperçu dupliqué dans Z-Fondus ; Z-Reverbe réarrangé sans chevauchement avec Panoramique / Stéréo / Mono dynamiques ; Vitesse et Hauteur en vert dans Z-Pitcher.",
  "Optimisation sans perte visuelle : compression des médias en WebP haute qualité et chiffrement binaire sans extension des ressources secrètes de ZØNYX.",
  "Mascotte ZØNYX d’inactivité (bas gauche) : reste masquée lorsqu’une piste audio est chargée et attend 1 minute d’inactivité.",
  "Easter egg d’auto-destruction : coupe immédiatement la musique en cours de lecture et affiche une séquence de crash/reboot plus réaliste.",
  "Forme d’onde et BPM : attaques de kicks recalées avec précision, dégradés violet/vert affinés et lignes de temps à 10 %."
];
