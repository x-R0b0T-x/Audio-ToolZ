# Journal des modifications

## 2.1

Cette mise à jour introduit le nouveau thème industriel **Foundry**, allège fortement l'exécutable portable Windows et apporte plusieurs corrections de confort et de cohérence visuelle. Les trois thèmes disponibles dans Audio ToolZ 2.1 sont **Studio Dark** (original par défaut), **Foundry** et **Matrix**. La version est alignée en `2.1.0` dans `package.json`, `src-tauri/tauri.conf.json` et `Cargo.toml`.

### Nouveautés et améliorations
- **Nouveau thème Foundry** : esthétique industrielle complète en fonte et acier noirci, plaques métalliques arrondies, vis fendues V2, plexiglas fissuré sur les écrans et la forme d'onde, boutons métalliques forgés (B5/B6/C3), potentiomètres crantés P5 avec crans incandescents orange, faders usinés, affichages digitaux orange (DSEG7/matrice de points), agencement en 3 monoblocs soudés (haut, waveform, bas) et déclinaison complète sur l'ensemble des effets, `Z-Mastering` et les illustrations ZØNYX.
- **Optimisation poussée de l'exécutable portable** : déduplication des encodeurs WASM (MP3 et OGG chargés une seule fois au lieu d'être dupliqués en base64 dans le bundle principal et le worker d'export), conversion WebP sans perte des textures Foundry, suppression de la pochette PNG `1600x1600` embarquée dans la piste tutoriel `ZØNYX.ogg`, nettoyage des ressources inutilisées et compilation Rust `opt-level = "z"` + `lto = "fat"`.
- **Sélection des thèmes épurée** : conservation des 3 thèmes finalisés (`Studio Dark`, `Foundry` et `Matrix`) dans les Paramètres (les autres thèmes en cours de travail sont archivés pour une prochaine version).

### Corrections
- **Boîtes de dialogue Z-Mastering en thème Foundry** : la fenêtre de confirmation de fermeture (`Fermer Z-Mastering ?`), ainsi que les fenêtres Préférences et Export de Z-Mastering, utilisent désormais le châssis fonte/acier et les vrais boutons métalliques forgés B5/B6 sans liseré orange.
- **Potards des modules embarqués dans Z-Mastering** : suppression des cadres carrés parasites autour des potentiomètres dans tous les modules ajoutés (`Z-Chorus`, `Z-Clipper`, `Z-Compresseur`, `Z-De-Esser`, `Z-Égaliseur`, `Z-Flanger`, `Z-Limiteur`, `Z-Réverbe`, `Z-Reviver`, `Z-Transient`, `Z-Multiband Monster`).
- **Z-Multiband Monster** : intégration complète des boutons métalliques Foundry B5/B6/C3 en mode autonome comme en mode embarqué dans Z-Mastering.
- **Finitions visuelles Foundry** : centrage optique des affichages digitaux, uniformisation de la couleur orange des 4 lectures de `Contrôle`, vis et vitre fissurée calées au début de l'onde musicale, et uniformisation des faders usinés dans tous les effets.

## 2.0

Cette version majeure regroupe l'ensemble des nouveautés, nouveaux effets, outils studio, refontes temps réel et traductions ajoutés depuis la 1.9 : studio **Z-Mastering**, processeurs **Z-Multiband Monster**, **Z-VoX**, **Z-Compressor**, **Z-Limiter**, **Z-Clipper**, **Z-Reviver**, **Z-Transient**, **Z-Deesser**, **Z-Stéréo**, **Z-Pop/Clic**, nouveaux outils **Z-Tag** (Lofty 0.26), **Z-Splitter** et **Z-Ripper**, moteur audio temps réel sans latence (`AudioWorkletNode`), accélération GPU WebGL2 et internationalisation complète en **10 langues**. La version est alignée en `2.0.0` dans `package.json`, `src-tauri/tauri.conf.json` et `Cargo.toml`.

### Nouveautés et changements

#### Studio Z-Mastering et nouveaux processeurs
- **Z-Mastering** : console de mastering dédiée en 3 colonnes (Piste audio avec fader de précision +6 à -18 dB, trim G/D et largeur M/S Stéréo/Mono ; Rack d'effets réorganisable par glisser-déposer avec presets par module et par chaîne ; bus Master avec limiteur de sécurité brickwall à 0 dBFS, volumètres LED avec mémoire de crête rouge et mesures LUFS / dBFS / RMS / LRA), visualiseur 60 FPS (spectre 3D RMS, oscilloscope stéréo, transport dédié) et trois modules natifs intégrés : **Z-Maximizer**, **Z-Bass Control** et **Z-Unlimiter**.
- **Z-Multiband Monster** : processeur dynamique multibande configurable en **3 / 4 / 5 bandes** avec fréquences de coupure déplaçables, courbes de dynamique interactives, étage Master indépendant, mesure **True Peak 4x** réelle en direct, 45 presets d'usine, gestion de presets personnels et fiche d'aide ZØNYX dédiée.
- **Z-VoX** : chaîne vocale complète à 4 colonnes (*Dynamics* compression + de-esser, *Tone* égaliseur vocal avec *AIR+*, *Space* réverbération et délai synchronisé BPM / Ping-Pong, *SFX* avec 8 moteurs créatifs), commandes numériques compactes pilotées à la molette avec illumination progressive assortie à chaque bloc (rose Dynamics, vert foncé Space), presets globaux et indépendants par bloc, et historique Undo/Redo.
- **Z-Compressor & Z-Limiter** : séparation en deux processeurs dédiés avec courbe de transfert interactive, Lookahead, détection crête/RMS et protection True Peak 4x.
- **Z-Clipper** : écrêteur musical et saturation douce/dure (modes Soft, Warm, Tight et Hard), suréchantillonnage et alignement exact de la latence hors ligne.
- **Z-Reviver** : modeleur de coffre, d'éclat et de chaleur harmonique temps réel (`AudioWorkletNode` + mode HQ suréchantillonné 4x), forme d'onde verte haute précision, halo lumineux violet et télémétrie en direct.
- **Z-Transient** : modeleur de transitoires temps réel (Attaque, Sustain, Relâchement, Mix, Sortie) avec oscilloscope bipolaire haute précision 60 FPS défilant en direct.
- **Z-Deesser** : dé-esseur multibande temps réel avec sélection de bande ciblée, spectre lumineux, modes d'écoute Normal / Filtre / Diff et vumètre GR dédié.
- **Z-Stéréo** : imageur stéréo 4 bandes Linkwitz-Riley M/S avec coupures déplaçables, faders par bande, vectorscope polaire et Lissajous, corrélomètre de phase, historique de corrélation et Stereoize modes I et II.
- **Z-Pop/Clic** : restauration des clics, pops et crépitements vinyle par prédiction linéaire LSAR/LPC, détection stéréo corrélée, écoute Diff et worker dédié.
- **Z-Delay & Z-Reverb modernisés** : ajout du Wow/Flutter, du Ping-Pong alterné et de la synchronisation rythmique étendue sur Z-Delay ; ajout du mode Spring et du moteur FDN 8x8 Hadamard sur Z-Reverb.
- **Z-Chorus & Z-Flanger** : refonte complète en 3 compartiments (Oscillateur, Modulation, Stéréo & Mix), mode Through-Zero préservé en phase, oscilloscope LFO à halo Bloom et bouton Tempo stable.
- **Édition → Inverser** : retourne temporellement la plage sélectionnée, avec historique complet `Ctrl+Z` / `Ctrl+Y`.
- **Ouverture à zéro** : toutes les fenêtres d'effet s'ouvrent en position neutre afin de construire ses réglages dès le départ.

#### Nouveaux outils studio (CD Audio, métadonnées, CUE, mix et traitement par lots)
- **Z-Ripper (Extraction CD Audio)** : extraction de CD Audio physiques en pistes individuelles ou en image complète avec feuille `.cue`, encodage direct en WAV, FLAC, MP3 ou OGG, identification automatique par DiscID (MusicBrainz), recherche sur Apple Music / iTunes et Discogs, et récupération intégrée de pochettes HD.
- **Z-Tag (Éditeur de métadonnées)** : édition complète des tags par lot avec écriture atomique sécurisée, sauvegardes et restauration sur 8 formats (`MP3`, `FLAC`, `WAV`, `AIFF`, `M4A`, `OGG`, `OPUS`, `APE`) propulsé par **Lofty 0.26.0**, champs personnalisés, conversion de casse, numérotation automatique, synchronisation bidirectionnelle noms de fichiers ↔ tags et recherche de pochettes HD.
- **Z-Splitter (Découpe `.cue` sans perte)** : découpage précis de fichiers audio à partir de feuilles `.cue` simples ou multi-fichiers sur 8 extensions prises en charge (`WAV`, `AIF`/`AIFF`, `FLAC`, `MP3`, `M4A`/`MP4`, `OGG` ; `OPUS`, `APE` et `WMA` ne sont pas pris en charge dans Z-Splitter v2.0), gestion des pregaps, détection et extraction des pistes cachées (HTOA), modèles de nommage personnalisables et écriture automatique des métadonnées et pochettes.
- **Joindre des fichiers (Mix / `.cue`)** : assemblage de plusieurs fichiers audio ou des onglets ouverts en un mix continu avec harmonisation des fréquences d'échantillonnage, réordonnancement des pistes, édition des titres et artistes, aperçu en direct et génération/export automatique du fichier `.cue`.
- **Auto-Cue et gestion complète `.cue`** : détection automatique des silences (**Auto-Cue**) pour placer les repères de pistes en un clic, import d'un fichier `.cue` sur la piste active, extraction du `.cue` du mix et découpe directe par repères (`.cue → WAV`).
- **Traitement par lots (Batch)** : application automatisée d'une chaîne DSP sur une file complète de fichiers audio avec export direct en WAV, FLAC, MP3 ou OGG.
- **Détecteur de BPM et aimant sur les kicks** : analyse précise des attaques de kicks (65 à 300 BPM), affichage de la grille rythmique et magnétisation des sélections sur les temps.

#### Accueil international et traduction complète en 10 langues
- **Nouvel écran d'accueil ZØNYX** : choix immédiat de la langue au premier lancement via **10 boutons à drapeaux vectoriels SVG couleur** cliquables (`Français`, `English`, `Español`, `Deutsch`, `Italiano`, `Português`, `Nederlands`, `日本語`, `中文`, `한국어`), avec aperçu instantané au survol et changement possible à tout moment dans les Paramètres.
- **Traduction intégrale de l'interface** : menus, modales d'effets, presets, Z-Mastering, Z-Tag, Z-Splitter, Z-Ripper, Paramètres, didacticiel 9 étapes, vérification matérielle, fiches d'aide ZØNYX, humeurs et bulles BD disponibles dans les 10 langues.

#### Moteur temps réel, performances 60 FPS et identité visuelle
- **Moteur audio hybride (14 `AudioWorkletNode`, Web Workers & C++/WASM)** : traitement temps réel sans coupure pendant le réglage des effets (~2,6 ms pour les `AudioWorkletNode`), avec parité vérifiée entre lecture en direct et export hors ligne.
- **60 FPS généralisé & GPU WebGL2 (Bloom néon)** : mise en cache hors-écran de la forme d'onde, détection matérielle automatique de la carte graphique, badge GPU dans la barre supérieure et halos configurables.
- **Identité graphique harmonisée** : palette violette métallique unifiée en 6 nuances cohérentes autour du violet signature `#b34dff` (avec préservation de `#40136a` sur les couronnes de potentiomètres et intégrité totale de toutes les couleurs fonctionnelles), titres de tous les effets uniformisés dans un cadre métallique à liseré violet/vert animé, thème **Matrix** (noir et vert phosphore), interrupteur marche/arrêt sur les effets autonomes, fenêtre Contrôle avec **Waveforme colorée** par défaut, didacticiel enrichi (Souris & Boucles).
- **Vie du studio** : horloge temps réel, cycle d'humeurs 24h de ZØNYX, neige animée en décembre et 8 easter eggs secrets protégés dans un coffre chiffré.

#### Distribution
- Exécutable Windows portable autonome (`audio-toolz.exe`, ~11,8 Mo, sans installeur) avec nouvelle icône haute définition multi-résolutions intégrant les deux boules blanches, et compression WebP haute qualité sans perte visuelle.

### Corrections

- **Contrat Wet/Dry dans Z-Mastering** : suppression du double mélange sur Z-Delay, Z-Reverb, Z-Chorus et Z-Flanger, conservation exacte de la phase en Flanger Through-Zero et désactivation visuelle explicite des potentiomètres Mix internes en mode rack (« Contrôlé par Mix du slot »).
- **Parité temps réel / export** : correction de la latence hors ligne de Z-Clipper, correction de l'initialisation des délais sur Z-Delay, bypass sans clic et neutralité bit-exacte à l'état neutre.
- **Métadonnées & stabilité** : migration vers **Lofty 0.26.0** corrigeant la gestion FLAC, WAV, AIFF, MP4, OGG et ID3v2 tout en vérifiant la préservation bit-exacte des flux audio.
- **Latence et fluidité** : suppression des lenteurs de calcul sur les effets temps réel, levée des plafonds FPS et défilement fluide à 60 FPS des oscilloscopes et spectres.
- **Z-Égaliseur** : spectre musical coloré rétabli (lecture, pause et sélections) et surbrillance croisée au survol ou clic entre chaque fader et sa pastille numérotée.
- **Ergonomie et finitions** : séparation claire des commandes de bypass (pastille sur effets autonomes, bouton dédié dans Z-Mastering), harmonisation des fenêtres de confirmation, mascotte ZØNYX d'inactivité masquée lorsqu'une piste est chargée et recalage précis des attaques de kicks sur la forme d'onde.
- **Textes** : tirets longs retirés de l'ensemble des textes de l'application.

### Interne

- Suite automatisée étendue (288 tests TypeScript, 231 tests JavaScript et 28 tests Rust) couvrant le DSP, la parité Worklet/export, Lofty 0.26.0, Z-Tag, Z-Splitter et la couverture 10 langues.
- Suppression complète des modules expérimentaux non retenus afin de conserver un logiciel 100 % clé en main sans dépendance externe.
- Mise à jour ciblée des dépendances compatibles (`@types/node`, `lofty 0.26.0`, `tokio`, `plist`, `ordered-stream`).

## 1.8

La version 1.8 ajoute trois nouveaux effets (Z-Chorus, Z-Flanger, Z-Denoiser refondu) et l'outil Pop/Clic pour nettoyer les disques vinyles. Tous les effets se règlent désormais en temps réel pendant la lecture, et l'interface gagne en lumière et en précision de réglage.

### Nouveautés

#### Effets et outils

- Z-Chorus : épaissit le son avec de une à quatre copies légèrement décalées et modulées. Vitesse en hertz ou Temps calé sur le BPM détecté, profondeur, retard de 5 à 30 ms, largeur stéréo et mix. Une onde animée montre l'oscillateur.
- Z-Flanger : balayage d'un retard très court (0,1 à 10 ms), avec vitesse ou Temps calé sur le BPM, profondeur, réinjection de −95 % à +95 %, mode Through-zero, largeur stéréo et mix. Même onde animée que le Chorus.
- Pop/Clic : nouveau bouton dans la barre d'outils, après Z-Pitcher, pour réparer les clics et les pops d'un disque vinyle. Sélectionnez une portion de 0,1 à 60 s, puis choisissez un niveau : Prudent (2000 %), Standard (1000 %), Sensible (700 %), Fort (500 %) ou Très fort (300 %). Un réglage fin de la tolérance (100 à 5000 %) et de la taille maximale du défaut (1 à 20 ms) complète la fenêtre. Chaque clic repéré est marqué en rouge sur la forme d'onde de la sélection, la préécoute joue le résultat réparé et Appliquer reprend ce même résultat. Le bouton reste grisé sans sélection.
- Z-Denoiser : refonte complète. Le profil de bruit se capture obligatoirement (plus de profil automatique), reste mémorisé à la fermeture de la fenêtre, et le bouton de capture est toujours visible. Atténuation de 0 à 36 dB, oscilloscope en lecture, entrée dans le menu Effets.
- Z-Fondus : courbe à points modifiables, avec une boule lumineuse qui suit le sommet de l'arrondi et une tête de lecture verte sur une grille blanche.
- Z-Limit/Comp : le compresseur s'ouvre en position neutre (ratio 1:1), sans compression tant que vous n'augmentez pas le ratio.
- Z-Delay : la détection du BPM travaille sur 45 s autour de la lecture (ou du milieu de la sélection), avec une limite de 30 s, pour rester légère sur les longs fichiers.

#### Préécoute et réglages

- Préécoute en temps réel, fenêtre par fenêtre, pour Z-Reverbe, Z-Égaliseur, Z-Limit/Comp, Z-Pitcher, Z-Chorus et Z-Flanger. Z-Reverbe est plus rapide et s'entend dès le premier potard.
- Effets neutres à l'ouverture : Z-Reverbe, Z-Fondus, Z-Denoiser, Z-Chorus et Z-Flanger s'ouvrent sans rien modifier, et Appliquer reste inactif tant qu'un réglage n'a pas bougé.
- Réglage fin avec Maj sur les faders, les potards et les gains de l'égaliseur. Sur les points de l'égaliseur et les lignes de Z-Limit/Comp : Ctrl aimante, Alt verrouille l'axe.
- Menu Effets classé par ordre alphabétique, avec une aide « ? » complète pour chaque effet, y compris Pop/Clic.

#### Interface

- Fenêtre de confirmation à la fermeture : « Vous me quittez déjà ? », avec Quitter sans sauvegarder, Sauvegarder et fermer, ou Annuler. Elle s'affiche dans le même violet que les autres fenêtres.
- Logo du haut qui tourne à 33 tours par minute.
- Ondes et arcs électriques autour du titre, réactifs au niveau de chaque canal (volume, balance) et au spectre. Pulsation sur la grille BPM.
- Barres de défilement lumineuses, halos tournants vert et violet sur les boutons et les titres d'effets, icônes de la barre d'outils lumineuses et menus qui passent au vert au survol.
- Faders et points de l'égaliseur : cercle blanc et halo de la couleur de la bande au survol du bouton et pendant le glissement. Potards : cran sélectionné et crans voisins qui s'allument comme des diodes.
- Onde audio lissée, taille minimale des fenêtres d'effets et fenêtre de contrôle lumineuse.
- Palette de couleurs centralisée dans un seul fichier.

### Corrections

- Z-Reverbe : l'alerte 0 dBFS est retirée.
- Faders : le halo ne s'allume plus qu'au survol du bouton ou pendant le glissement, plus au survol du fader entier ni au clavier. Halos parasites supprimés.
- Z-Pitcher : calcul par fenêtre, sans boucle ni BPM.
- Z-Flanger : ondes fantômes supprimées. Aide des effets : croix de fermeture en blanc.
- Z-Chorus et Z-Flanger : onde centrée.
- Barres de défilement vertes partout et halo corrigé.
- Spectrogramme coloré à deux canaux.
- Vérification de la configuration plus rapide et musique du didacticiel discrète pendant la lecture.
- Lecture : Play fonctionne de nouveau après une lecture arrière.
- Finitions visuelles de la 1.7 : triangle de redimensionnement, boutons, faders et aide.
- Fenêtre de fermeture : points d'interrogation du titre et du bouton, titre sans halo, ZØNYX agrandi.
- Journal des modifications de l'application mis à jour.

### Interne

- Compilation Windows validée aussi sur la branche de développement ; la validation Signalsmith ne bloque plus que main.
- Nouveaux tests automatiques pour Pop/Clic (clics de 1 à 150 échantillons, signal propre, souffle, attaques de batterie, stéréo) et son propre workflow de vérification, qui publie trois fichiers WAV à écouter.
- README refondu avec captures et description de chaque réglage.
- Numéro de version : 1.8.0.

## 1.7

### Mises à jour

- Nouveau moteur audio pour Z-Pitcher : Signalsmith Stretch règle la vitesse (0,5× à 2×) et la hauteur (−12 à +12 demi-tons) indépendamment, avec une préécoute et une application cohérentes, sur deux faders horizontaux gradués.
- Décodeur audio de secours mis à jour vers Symphonia 0.6.1.
- Z-Reverbe : niveaux Direct, Réflexions et Réverbération, réglage Stéréo de 0 à 100 % et prédélai calé sur le tempo.
- Z-Delay : fenêtre rectangulaire et sélecteur cranté Mono / Stéréo / Ping-pong / Off.
- Barre d'espace : Play/Stop.
- Interface : crans des potards lumineux au repos, libellés de position qui s'illuminent progressivement, bandeau des effets en fondu de 1,5 seconde et triangle de redimensionnement vert.
- Didacticiel : nouvelle page de vérification de la configuration (matériel, audio et temps de traitement indicatif) et page « Je suis là pour vous guider ».
- Écran « Ouverture en cours » lors de l'ouverture d'un fichier.
- Version 1.7.0.

### Corrections

- Z-Pitcher : résultats périmés rejetés, annulation qui préserve l'original et plus de repli silencieux vers l'ancien moteur.
- Barre d'espace : fin du comportement Pause/Reprise ; la lecture redémarre au début de la boucle.
- Z-Reverbe : la fermeture restaure le signal original ; niveaux limités à 100 %, bouton Tempo et molette Stéréo corrigés.
- Aides des effets : rubriques inutiles retirées et couleurs harmonisées.
- Libellés Curseur et Sélection de l'écran de chargement en vert.

## 1.6 : Une grosse mise à jour

La v1.6 marque une évolution importante d’Audio ToolZ : une chaîne de traitement enrichie, un égaliseur paramétrique à sept bandes, une interface retravaillée et un didacticiel accompagné par ZØNYX, la mascotte.

## Les nouveautés phares

- Égaliseur paramétrique à sept bandes indépendantes, en remplacement des trois bandes de la v1.5 : fréquence, gain, largeur Q, formes et pentes compatibles, spectre d’entrée et courbe de réponse globale.
- Compresseur et limiteur réunis dans une fenêtre dédiée : modes COMP et LIMIT, gain d’entrée, plafond, attaque, relâchement, enveloppe et visualisation de la réduction de gain. Le limiteur traite les crêtes d’échantillons ; il ne revendique pas de limitation true peak suréchantillonnée.
- Didacticiel intégré avec ZØNYX pour accompagner la prise en main, avec accès à Telegram, Github et Paypal sur la dernière page.
- Refonte graphique violet et vert néon : potards gradués, indicateurs lumineux, boutons harmonisés, accueil illustré et fenêtre À propos réorganisée.
- Six visualisations : Oscilloscope, Spectre, Waveforme colorée, Vectorscope stéréo, Spectrogramme et Vumètre à aiguille stéréo. Le dernier choix est mémorisé ; sans préférence, l’oscilloscope est utilisé. Le vumètre indique un niveau RMS en dBFS avec inertie visuelle, pas un instrument VU analogique calibré.

## Effets, Delay et lecture

- Préécoute et application des effets pendant la lecture normale, sans boucle obligatoire, sur la sélection ou le morceau entier. Ouvrir un effet ne lance pas la lecture.
- Reprise des derniers réglages de préécoute au démarrage de la lecture.
- Delay musical compact : temps musicaux, répétitions, volume d’effet, panoramique et modes Mono / Stéréo / Ping-pong / Off. Détection BPM en arrière-plan dans le panneau, sans modifier les réglages.
- Delay initialisé sur Off, zéro répétition, volume d’effet nul et panoramique centré ; aucune durée libre en millisecondes dans l’interface finale. Le BPM sert aux temps musicaux du Delay, pas au compresseur, au limiteur ni à l’égaliseur.
- Routage ping-pong conservé : panoramique décentré pour choisir le premier côté ; répétitions mono identiques au centre.
- Navigation de l’aperçu indépendante de la boucle, largeur à la molette et reprise de lecture au point choisi après la boucle.
- Bornes de boucle ajustables pendant la lecture ; aimantation conservée. Raccourci Espace disponible dans les fenêtres d’effets via les commandes de transport existantes.
- Balance par atténuation des canaux, sans sommation du canal opposé.

### Dernières finitions v1.6

- Onde électrique vert néon attachée de chaque côté du titre, en courbes continues. Son amplitude suit uniquement le niveau RMS stéréo de sortie, sans BPM ni kicks. Elle s’atténue vers ses extrémités ; aucun signal en pause, à l’arrêt ou dans le silence.
- Survol du bouton « ? » : seul le point d’interrogation s’illumine, sans cadre ni halo vert autour du bouton.
- Titre vert « Changlog depuis la v1.5 » dans À propos ; robot et trois liens conservés. La pulsation du robot reste distincte de l’onde et suit le tempo lorsque celui-ci est exploitable.
- Boutons du didacticiel violets avec contour lumineux vert au survol.

### Visualisations et finitions graphiques v1.6

Accueil avec illustration ajustée à ses pixels visibles ; panneau Contrôle sans illustration ni anciens vumètres séparés, analyseur conservé. Identité Audio blanc, Tool vert et Z violet. Les préférences de réduction des animations sont respectées.

## Compatibilité et nettoyage

Tauri v2, Symphonia 0.5, les formats audio, les fichiers CUE, l’assemblage, l’enregistrement et les traitements par lots sont conservés depuis la v1.5. Les fenêtres autonomes Volume/Gain et Normalisation sont retirées ; le volume général, les gains internes et les traitements par lots restent disponibles.

## Distribution finale v1.6

Un seul téléchargement : `Audio ToolZ v1.6.zip`. Après extraction, le dossier `Audio ToolZ` contient `Audio ToolZ.exe`, `logo.ico` et `desktop.ini`. Les empreintes SHA-256 de l’exécutable et du ZIP figurent dans le résumé de compilation, pas dans un téléchargement séparé.

## Finalisation du candidat v1.6

Cette dernière révision doit passer les tests audio et UI, le contrôle TypeScript, la compilation Windows et les contrôles du ZIP. Les validations de versions antérieures ne valent pas validation de cette nouvelle onde. Le passage dans main intervient après validation de la chaîne ; aucun tag ni aucune release officielle ne sont créés par cette préparation.

## 1.5

### Nouveautés et allègement
- Distribution Windows portable allégée sous **Tauri v2** (WebView2 natif, sans Electron).
- **Formats audio pris en charge** :
  - **Import / Ouverture** (moteur Web Audio + décodeur **Symphonia**) : **WAV**, **MP3**, **FLAC**, **OGG** (`.ogg`, `.oga`), **Opus** (`.opus`), **AAC**, **ALAC**, **M4A / MP4** (`.m4a`, `.mp4`), **AIFF** (`.aif`, `.aiff`), **CAF** (`.caf`), **Matroska** (`.mka`, `.mkv`), **WebM** (`.webm`) et **PCM**.
  - **Export** : **WAV** (16-bit PCM, 24-bit PCM, 32-bit Float), **MP3** (128, 192, 256, 320 kbps), **FLAC** (compression Rapide 0, Standard 2, Maximale 5) et **OGG Vorbis** (qualité 1 à 10).
  - **Repères & mix** : import, extraction et découpe automatique via fichiers **`.cue`**.
- Nouveaux effets studio en écoute directe : égaliseur 3 bandes, filtre fréquentiel, compresseur + Auto-Gain, réduction de bruit spectrale avec capture de profil, et délai musical synchronisé au BPM (mono, stéréo, ping-pong G/D).
- Traitement par lots, Auto-Cue et découpe WAV automatique par repères.
- Faders verticaux, potards gradués, molette et double-clic de réinitialisation.

### Ergonomie et correctifs
- Menus déroulants fermés sur tout clic extérieur avec navigation au survol.
- Fenêtre de contrôle ancrée au-dessus de la règle temporelle et waveform colorée détaillée ralentie.
- Lecture et boucle préservées après Appliquer ou Annuler.
- Fenêtre À propos v1.5 centrée, déplaçable et redimensionnable.
- Halo vert sur l’onglet au survol, bouton `?` déplacé dans la barre de fenêtre, chronomètre centré, indicateurs « Stéréo » / « Durée » en vert.
- Lecture arrière en boucle infinie sur la sélection, détection BPM affinée sans doublement ×2, et délai synchronisé avec panoramique continu L/C/R et fader vert.

## 1.4

### Navigation et lecture

- Déplacement des bornes de sélection vers l’avant ou l’arrière, même lorsque la borne opposée est hors écran. La vue défile aux bords sans modifier le zoom ni déplacer l’autre borne.
- Zoom et dézoom indépendants de la sélection. Les bornes restent ajustables pendant la lecture en boucle.
- Défilement ralenti de la forme d’onde dans l’analyseur, sans changement de la vitesse de lecture.

### Historique et aide

- Le menu « Fichier » mémorise les dix derniers fichiers ouverts, sans doublons. Effacer l’historique ne supprime aucun fichier audio.
- Le bouton « ? » donne accès à la [communauté Telegram](https://t.me/Audio_ToolZ).

### Distribution Windows

- Version portable pour Windows 64 bits, sans installation. Extrayez le ZIP, copiez le dossier complet `Audio ToolZ` sur une clé USB, puis lancez `Audio ToolZ.exe` depuis ce dossier.
- Les réglages et l’historique restent dans `user-data`, à côté de l’exécutable. Ce dossier est créé à l’usage et n’est pas livré dans le ZIP.
- Exécutable non signé numériquement.

## 1.3

- Paquet portable pour Windows 64 bits, avec icône intégrée et moteur configuré en français.
- Licences Electron et Chromium regroupées dans `resources/licenses`. Somme de contrôle SHA-256 fournie séparément.
- README enrichi avec les fonctions audio, les formats et la prise en main.
