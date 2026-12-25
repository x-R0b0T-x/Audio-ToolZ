const shared=[
 ['Appliquer','Validez le traitement pour modifier votre document audio. Vous pouvez ensuite utiliser Annuler dans le menu Édition pour revenir en arrière.'],
 ['Annuler','Fermez la fenêtre sans appliquer les réglages en cours au document.'],
 ['Fermer','Fermez la fenêtre d’effet sans valider les réglages en cours.'],
 ['Redimensionner la fenêtre d’effet','Faites glisser le triangle en bas à droite ; utilisez les flèches lorsqu’il est sélectionné pour ajuster la taille.']
];
const gestures=['Gestes de réglage','Double-clic sur un potard, un fader, un point ou un sélecteur : retour à sa valeur d’origine. Maj pendant un glissé, avec la molette ou avec les flèches : réglage fin, environ dix fois plus précis. Molette sur la plupart des potards et des faders : réglage pas à pas. Ctrl pendant le glissé d’un point de l’égaliseur ou d’une ligne de Z-Limit/Comp : aimantation. Alt pendant le glissé d’un point de l’égaliseur : verrouillage de l’axe.'];

const reverb=[
 ['Taille','Modifiez les dimensions acoustiques de la pièce et sa représentation. Une petite taille donne un espace resserré ; une grande taille espace les réflexions. Réglez séparément la Décroissance pour choisir leur durée.'],
 ['Décroissance','Choisissez en secondes la durée de décroissance de la réverbération. Augmentez-la pour une traîne plus longue ; diminuez-la pour préserver la netteté des passages rapides.'],
 ['Prédélai','Choisissez le délai en millisecondes avant l’arrivée du signal réverbéré. Augmentez-le pour séparer davantage l’attaque originale de la réverbération.'],
 ['Diffusion','Réglez la dispersion de la réverbération tardive. Augmentez-la pour modifier sa densité et sa texture ; comparez le résultat en préécoute.'],
 ['Coupe-bas','Atténuez les graves qui entrent dans la réverbération. Augmentez la fréquence pour alléger la traîne, sans filtrer le signal Direct.'],
 ['Amortissement aigu','Réglez la fréquence du filtrage aigu de la réverbération. Abaissez-la pour un rendu plus sombre et des aigus qui persistent moins longtemps.'],
 ['Modulation','Réglez la profondeur des petites variations des retards internes. Augmentez-la pour une texture plus mobile ; gardez une valeur modérée pour un espace discret.'],
 ['Vitesse de modulation','Choisissez en hertz la vitesse de ces variations. Une valeur faible donne un mouvement lent ; une valeur plus élevée accélère ce mouvement.'],
 ['Direct','Réglez le niveau du signal original dans la zone traitée. À 100 %, vous conservez son amplitude originale ; à 0 %, vous n’entendez que les composantes réverbérées activées.'],
 ['Réflexions','Réglez le niveau des premières réflexions, qui donnent une impression de proximité et de dimensions. À 0 %, vous les coupez.'],
 ['Réverbération','Réglez le niveau de la réverbération tardive. Augmentez-le pour rendre la traîne plus présente. Surveillez le dépassement de 0 dBFS lorsque vous mélangez les niveaux.'],
 ['Largeur','Réglez l’écartement stéréo du signal réverbéré. À 0 %, il est centré ; à 100 %, vous conservez sa largeur maximale prévue. Ce réglage ne modifie pas la largeur du signal Direct et n’agit pas sur une piste mono.'],
 ['Préécouter avec la queue','Écoutez la zone traitée et sa queue de réverbération sans les appliquer au document. Si vous modifiez un réglage pendant cette écoute, le rendu est recalculé puis la préécoute repart du début.'],
 ['Arrêter','Arrêtez la préécoute sans fermer la fenêtre ni appliquer l’effet.'],
 ['Queue et export','Après application, la queue se mélange à l’audio suivant sans le décaler ; le document est prolongé si nécessaire. Exportez le document entier pour tout conserver : un export limité à la sélection peut couper la queue.'],
 ['Pièce et halo violet','La géométrie suit uniquement Taille. En préécoute, le halo suit le niveau du signal réverbéré rendu à la position de lecture, puis s’éteint progressivement. Il ne suit ni le BPM ni les kicks.']
];
const delay=[

 ['Temps','Choisissez une division musicale par rapport au BPM détecté, parmi 18 graduations : triolet, droite ou pointée, de 1/32 à 1/1. Un intervalle court rapproche les répétitions ; un intervalle long les espace.'],
 ['Répétitions','Choisissez le nombre d’échos, de 0 à 16. À zéro, vous n’ajoutez aucune répétition.'],
 ['Volume de l’effet','Dosez le niveau des échos ajoutés au signal original. À zéro, vous n’ajoutez aucun écho.'],
 ['Mono','Choisissez des répétitions en mode mono. Comparez leur placement avec les modes Stéréo et Ping-pong.'],
 ['Stéréo','Choisissez le mode de répétition stéréo. Écoutez les canaux gauche et droit pour régler l’espace.'],
 ['Ping-pong','Faites alterner les répétitions entre la gauche et la droite. Choisissez leur côté de départ avec Panoramique de départ.'],
 ['Off','Désactivez le delay sans changer les autres valeurs.'],
 ['Panoramique de départ','Choisissez le placement de départ des échos : valeurs négatives à gauche, positives à droite, zéro au centre. Le signal original ne change pas de position.']
];
const eq=[
 ['Fréquence','Déplacez horizontalement un point de bande dans le graphique pour choisir la zone du spectre à traiter, des graves à gauche vers les aigus à droite. Les flèches gauche et droite d’un point sélectionné déplacent la fréquence, avec Maj pour un pas fin.'],
 ['Gain','Réglez le fader de la bande, ou déplacez son point verticalement : une valeur positive renforce la zone, une valeur négative l’atténue. Certains types de filtre n’utilisent pas le gain. Maj règle le fader au centième de dB.'],
 ['Largeur Q','Utilisez la molette sur un point du graphique pour modifier sa largeur Q. Un Q élevé cible une zone étroite ; un Q faible couvre une zone plus large. Maintenez Maj pour un réglage fin.'],
 ['Forme du filtre','Choisissez la forme de chaque bande : cloche pour une zone ciblée, plateau pour une extrémité du spectre, coupe-bas ou coupe-haut pour atténuer un côté du spectre.'],
 ['Pente','Choisissez la pente en dB/octave pour les formes compatibles. Une pente plus élevée rend la transition plus abrupte. La commande est désactivée pour les formes non compatibles.'],
 ['Aimantation et axe','Pendant le glissé d’un point : Maj règle finement, Ctrl aimante la fréquence sur la grille (20, 50, 100 Hz…) et le gain par pas de 3 dB, Alt verrouille le déplacement sur l’axe dominant, fréquence seule ou gain seul.'],
 ['Bandes 1 à 7','Chaque bande possède ses propres réglages. Commencez par une correction modérée, puis comparez le résultat. Le spectre montre le contenu du signal et la courbe représente les corrections. Toutes les bandes s’ouvrent à 0 dB : le son n’est pas modifié avant votre premier réglage.']
];
const dynamics=[
 ['LIMIT','Choisissez le limiteur pour contrôler les crêtes par rapport au Plafond. Il travaille sur les crêtes d’échantillons et ne garantit pas un plafond true peak.'],
 ['COMP','Choisissez le compresseur pour réduire l’écart de niveau au-dessus du Seuil selon le Ratio, avec les temps d’Attaque et de Relâch. Il s’ouvre à 1:1 : aucune compression tant que vous n’augmentez pas le Ratio.'],
 ['Gain','Réglez le gain d’entrée en dB. Augmentez-le pour envoyer davantage de signal dans le traitement ; surveillez la réduction de gain et la sortie.'],
 ['Plafond','Réglez le niveau maximal visé en dBFS. Abaissez-le pour garder davantage de marge sous 0 dBFS.'],
 ['Seuil','En mode COMP, choisissez à partir de quel niveau le signal doit être comprimé. Un seuil plus bas fait travailler le compresseur sur une plus grande partie du signal.'],
 ['Ratio','En mode COMP, choisissez la force de compression au-dessus du seuil. À 1:1, vous n’appliquez pas de compression par le ratio ; une valeur plus élevée réduit davantage les écarts.'],
 ['Coude','Adoucissez l’entrée en compression autour du seuil. Une valeur faible donne une transition plus franche ; une valeur élevée la rend plus progressive.'],
 ['Compens.','Compensez en dB le niveau après compression. Comparez à niveau d’écoute similaire et évitez de pousser inutilement la sortie.'],
 ['Attaque','Réglez le temps de réaction en millisecondes. Une attaque courte contrôle plus vite les transitoires ; une attaque longue en laisse davantage passer.'],
 ['Relâch.','Réglez le temps de relâchement après la réduction de gain. Un temps court réagit vite ; un temps long rend le retour au niveau normal plus lent.'],
 ['Défilement','Réglez le défilement de l’affichage du graphique. Cette commande concerne la visualisation, pas le niveau sonore.'],
 ['Lignes du graphique','Faites glisser avec la souris la ligne orange (Gain), la ligne verte (Plafond) ou la ligne bleue en pointillés (Seuil, mode COMP). Maj règle finement, Ctrl aimante par pas de 3 dB. Quand deux lignes se superposent, la priorité va au Seuil, puis au Plafond, puis au Gain.'],
 ['Graphique et réduction de gain','Comparez l’entrée et la sortie. Le violet montre la réduction de gain et la ligne verte le seuil ou le plafond. Les couleurs de niveau vous aident à repérer les passages forts.']
];
const fade=[
 ['Entrée','Augmentez progressivement le niveau du début vers la fin de la zone pour créer un fondu d’entrée. Choisissez Entrée ou Sortie pour activer le fondu : Appliquer reste grisé tant que rien n’est choisi.'],
 ['Sortie','Diminuez progressivement le niveau dans la zone pour créer un fondu de sortie.'],
 ['Linéaire','Choisissez une progression linéaire du gain. Observez la courbe puis écoutez le résultat.'],
 ['Exponentielle','Choisissez une progression exponentielle pour répartir différemment la variation de niveau dans le temps.'],
 ['Courbe en S','Choisissez une transition en S, plus douce aux extrémités. La longueur du fondu dépend de la zone traitée.']
];
const pitch=[
 ['Vitesse','Réglez le rapport de vitesse : 1× correspond à la vitesse originale. Une valeur supérieure accélère le passage ; une valeur inférieure le ralentit. Vérifiez la durée et la sélection après application.'],
 ['Hauteur','Réglez la transposition en demi-tons. Une valeur positive monte la tonalité ; une valeur négative la descend. Zéro conserve la hauteur demandée sans transposition.']
];
const noise=[
 ['Capturer le profil','Sélectionnez dans la forme d’onde un passage qui contient seulement le bruit (souffle, bourdonnement), ouvrez Z-Denoiser et cliquez sur Capturer le profil. Le profil reste mémorisé quand vous fermez la fenêtre : sélectionnez ensuite la zone à nettoyer et rouvrez l’effet.'],
 ['Recapturer le profil','Remplacez le profil mémorisé par celui de la zone actuellement sélectionnée.'],
 ['Atténuation','Choisissez la réduction de bruit en dB, de 0 à 36. Augmentez-la progressivement ; une réduction trop forte peut altérer le signal utile. Ce fader apparaît quand un profil est mémorisé et démarre à 0 dB.'],
 ['Sans profil','Tant qu’aucun profil n’est mémorisé, l’atténuation est masquée et Appliquer reste grisé : Z-Denoiser n’estime plus le bruit à partir de la zone traitée.'],
 ['Bruit constant','Z-Denoiser traite un bruit régulier. Il convient moins aux bruits qui changent au cours du temps.']
];
const chorus=[
 ['Vitesse','Réglez en hertz la vitesse de l’oscillateur qui fait varier le retard des copies. Une valeur basse donne un mouvement lent ; une valeur élevée un effet proche du vibrato. Avec Tempo actif, ce réglage est remplacé par Temps.'],
 ['Temps','Avec Tempo actif, choisissez la durée d’un cycle de l’oscillateur parmi les 18 divisions musicales, les mêmes que Z-Delay (triolet, droite, pointée, de 1/32 à 1/1).'],
 ['Tempo','Synchronisez l’oscillateur sur le BPM déjà détecté. Détectez d’abord le tempo dans Audio ToolZ (Outils ou Ctrl+B) : le bouton reste grisé sans BPM. Cette commande ne lance aucune analyse.'],
 ['Profondeur','Réglez l’amplitude de la variation du retard, de 0 à 100 %. À 0 %, le retard ne bouge pas ; une valeur élevée donne un effet plus marqué.'],
 ['Retard','Réglez en millisecondes le retard moyen des copies, de 5 à 30 ms. Un retard court donne un épaississement discret ; un retard long, un effet plus audible.'],
 ['Voix','Choisissez le nombre de copies, de 1 à 4. Chaque copie est décalée dans le cycle de l’oscillateur pour un rendu plus large.'],
 ['Largeur stéréo','Décalez l’oscillateur entre les canaux gauche et droit. À 0 %, ils sont identiques ; à 100 %, ils sont en opposition. Sans effet sur une piste mono.'],
 ['Mix','Dosez les copies par rapport au son original. À 0 %, vous entendez l’original ; à 100 %, uniquement les copies. L’effet s’ouvre à 0 % : Appliquer s’active après votre premier réglage.'],
 ['Schéma de l’oscillateur','Le dessin montre deux cycles de l’oscillateur. Le texte dessous indique la plage de retard parcourue et la vitesse en hertz.']
];
const flanger=[
 ['Vitesse','Réglez en hertz la vitesse de balayage de l’effet. Une valeur basse donne un balayage lent et ample ; une valeur élevée, un effet plus vibrant. Avec Tempo actif, ce réglage est remplacé par Temps.'],
 ['Temps','Avec Tempo actif, choisissez la durée d’un cycle de balayage parmi les 18 divisions musicales, les mêmes que Z-Delay (triolet, droite, pointée, de 1/32 à 1/1).'],
 ['Tempo','Synchronisez le balayage sur le BPM déjà détecté. Détectez d’abord le tempo dans Audio ToolZ (Outils ou Ctrl+B) : le bouton reste grisé sans BPM. Cette commande ne lance aucune analyse.'],
 ['Profondeur','Réglez l’étendue du balayage du retard, de 0 à 100 %. À 100 %, le retard varie de zéro jusqu’au double du Retard central.'],
 ['Retard','Réglez en millisecondes le retard central, de 0,1 à 10 ms. Un retard court donne un son métallique ; un retard plus long, un effet plus creux.'],
 ['Réinjection','Renvoyez une partie du signal retardé vers l’entrée, de −95 % à +95 %. Une valeur positive accentue les résonances ; une valeur négative donne un timbre différent, plus creux. À 0 %, l’effet est doux.'],
 ['Through-zero','Désactivé par défaut. Activé, le son original est lui-même retardé du Retard central : le balayage passe de part et d’autre du son original, ce qui donne l’effet de jet caractéristique des flangers à bande. La zone traitée est alors décalée de ce retard.'],
 ['Largeur stéréo','Décalez le balayage entre les canaux gauche et droit. À 0 %, ils sont identiques ; à 100 %, ils sont en opposition. Sans effet sur une piste mono.'],
 ['Mix','Dosez le signal balayé par rapport au son original. À 0 %, vous entendez l’original ; à 50 %, les deux à égalité pour un effet de peigne marqué. L’effet s’ouvre à 0 % : Appliquer s’active après votre premier réglage.'],
 ['Schéma de l’oscillateur','Le dessin montre deux cycles du balayage. Le texte dessous indique la plage de retard parcourue et la vitesse en hertz.']
];
const stereo=[
 ['Spectre Centre / Côtés et coupures','Visualisez l’énergie au centre (haut) et sur les côtés (bas) dans quatre bandes de fréquences. Glissez les trois poignées de coupure (120 Hz, 1,0 kHz, 5,0 kHz par défaut) pour délimiter les Graves, Médiums, Médiums aigus et Aigus. Double-cliquez sur une poignée pour la réinitialiser.'],
 ['Faders de largeur (−100 % à +100 %)','Réglez la largeur stéréo indépendamment sur chaque bande. À −100 %, la bande est ramenée en mono pur (idéal pour centrer les graves). À 0 %, l’image reste neutre. Vers +100 %, l’ouverture latérale est élargie.'],
 ['Lier les bandes','Déplacez simultanément les quatre faders de largeur en conservant leurs écarts relatifs.'],
 ['Stereoize et Quantité','Créez une largeur stéréo naturelle et 100 % compatible mono, même à partir d’une piste mono ou étroite. Quantité dose l’intensité de 0 à 100 %.'],
 ['Mode I et Délai','Décorrélation stéréo par micro-retard réglable via le potard Délai (0,5 à 20,0 ms), pour une largeur ample au caractère classique.'],
 ['Mode II','Décorrélation moderne par réseau passe-tout sans filtrage en peigne, très transparente lors d’une écoute en mono.'],
 ['Vectorscope polaire et corrélomètre','Vérifiez la répartition G / M / D et la phase en temps réel. Cliquez sur le bouton sous le vectorscope pour alterner entre Polaire (niveau), Polaire (échantillon) et Lissajous. La jauge verticale et l’historique de corrélation passent au rouge lorsque des composantes hors phase apparaissent.']
];
const transient=[
 ['Attaque (−100 % à +100 %)','Renforcez ou adoucissez l’impact initial de chaque transitoire (clic de kick, claquement de caisse claire, attaque de corde). Une valeur positive donne du punch ; une valeur négative arrondit les attaques trop sèches.'],
 ['Pump (−100 % à +100 %)','Creusez (valeurs positives) ou relevez (valeurs négatives) brièvement le niveau juste après l’attaque. Le mode positif fait ressortir l’impact des percussions sans augmenter le niveau crête maximal.'],
 ['Sustain (−100 % à +100 %)','Allongez ou resserrez le corps et la résonance qui suivent l’attaque. Une valeur positive met en avant la pièce et la tenue ; une valeur négative nettoie et rend le son plus sec.'],
 ['Vitesse (10 % à 200 %)','Ajustez la réactivité de détection des transitoires. Une vitesse élevée suit précisément les percussions rapides ; une vitesse plus faible donne des courbes plus douces pour les instruments soutenus.'],
 ['Clip (Plafond 0 dBFS)','Activez le limiteur-clipper de sécurité à 0 dBFS pour empêcher toute saturation numérique lorsque vous poussez fortement l’Attaque ou le Sustain.'],
 ['Sortie et Mix','Compensez le volume de sortie (−12 à +12 dB) pour comparer à niveau égal, et dosez le mélange parallèle avec Mix (0 à 100 %).'],
 ['Oscilloscope de gain','La silhouette grise montre le signal d’entrée, la forme verte ou orange la sortie traitée, et la courbe centrale l’action dynamique en décibels en temps réel.']
];
const reviver=[
 ['Entrée (0 à 100 %)','Dosez la saturation analogique douce compensée en gain pour ajouter du corps, de l’épaisseur et des harmoniques chaudes sans faire exploser le niveau général.'],
 ['Forme (0 à 100 %)','Sculptez dynamiquement l’équilibre tonal : renforce l’assise dans les graves, nettoie le bas-médium voilé (effet « derrière une porte ») et ouvre la présence dans le haut du spectre.'],
 ['Vie (0 à 100 %)','Restaurez les micro-transitoires et enrichissez les hautes fréquences grâce à l’excitateur harmonique pour redonner du punch, du claquant et de l’air.'],
 ['Mix et Sortie','Mix mélange le signal revitalisé avec l’original (0 à 100 %). Sortie ajuste précisément le niveau final (−12 à +12 dB) avec limiteur de sécurité doux.'],
 ['4x OS (Suréchantillonnage 4×)','Activez le suréchantillonnage 4× sur les étages harmoniques pour préserver la pureté des aigus sans repliement numérique.'],
 ['Cadre onde audio','Visualisez en temps réel la silhouette d’origine en retrait et l’onde éclaircie au premier plan : sa luminosité suit le gain de clarté et d’aération.']
];
const deesser=[
 ['Bande ciblée','Choisissez la zone d’analyse parmi quatre plages précises : Low-Hi (1 à 4 kHz), Mid-Hi (2 à 4 kHz), High (5 à 10 kHz, idéal pour les « S » vocaux) et Hi-End (5 à 20 kHz, pour les cymbales et l’air).'],
 ['Traitement (0 à 100 %)','Le grand cadran central règle la sensibilité du dé-esseur. À 0 %, le son reste neutre ; augmentez-le jusqu’à voir la jauge de réduction de gain réagir uniquement sur les sibilances.'],
 ['Intensité (0 à 100 %)','Dosez la force d’atténuation appliquée dès qu’une sibilance dépasse le seuil : faible pour un adoucissement transparent, élevée pour un contrôle plus ferme.'],
 ['Netteté (0 à 100 %)','Réglez la progressivité du coude et la vitesse d’attaque. Une valeur basse garde un rendu soyeux ; une valeur élevée capture instantanément les pics très brefs.'],
 ['Mode d’écoute (Normal, Filtre, Diff)','Filtre isole uniquement la bande de fréquences analysée pour repérer les sibilances. Diff fait entendre uniquement ce qui est retiré afin de vérifier que la voix reste intacte. Le bouton Appliquer valide toujours le signal complet normal.'],
 ['Mix et réduction de gain','Mix dose le traitement en parallèle (sans filtrage en peigne). L’onde verte montre le signal en lecture et la partie violette met en évidence la zone dé-essée et la réduction de gain en décibels.']
];
const multiband=[
 ['Organisation des bandes (3B, 4B, 5B)','Choisissez 3, 4 ou 5 bandes en haut à droite : en 3B vous disposez de Graves, Médiums et Aigus ; en 4B de Graves, Bas-Médiums (B-Méd), Haut-Médiums (H-Méd) et Aigus ; en 5B s’ajoute Sub. Cliquez sur un bouton de bande à gauche (ou utilisez la molette) pour l’éditer. Ajustez les fréquences de coupure F1 à F4 avec les potards de la carte Crossover & Master ou en faisant glisser les barres verticales blanches dans la vue BANDS. Un double-clic sur un potard F1 à F4 restaure sa fréquence d’usine.'],
 ['Courbe de transfert, Envelope et LMH','Le graphique de gauche trace la courbe dynamique entrée (IN) vers sortie (OUT) autour de la diagonale neutre 1:1. Glissez un point pour régler le seuil et la compression (descendante sous la diagonale ou ascendante au-dessus), glissez le petit point central d’un segment pour courber la transition, double-cliquez ou faites clic droit pour ajouter/supprimer un point. Copier, Coller et 1:1 gèrent la courbe ; FRZ verrouille les points et SNP les aimante au dB. La carte ENVELOPE règle ATT (attaque), REL (relâchement principal), SUSTAIN (maintien), REL 2 (relâchement secondaire), PEAK/RMS et RMS WIN. La carte LMH règle DELAY (lookahead de 0 à 10 ms) et LMH MIX (dosage parallèle des bandes avant l’étage Master).'],
 ['Commandes individuelles par bande','Chaque bande possède ses propres réglages : PRE et POST (±12 dB), BAND MIX (Wet/Dry parallèle aligné en phase), STÉRÉO M/S (de −100 % mono à +100 % élargi), saturation SAT (cliquez sur le badge pour alterner OFF, SOFT ou HARD) avec son seuil THRES, et UPFLOOR (plancher entre −72 et −36 dB empêchant d’amplifier le souffle en compression ascendante). Les états ON, COMP OFF (désactive la courbe dynamique tout en gardant gain/sat/stéréo), MUTED et OFF (bypass de la bande) ainsi que SOLO permettent de sculpter et isoler chaque bande. Le moniteur affiche en temps réel IN, OUT, GR et les calques LEVEL, GAIN et ALL.'],
 ['Section MASTER et True Peak 4x','Après la recombinaison des bandes, l’étage MASTER applique son propre traitement dynamique, sa saturation, son post-gain MASTER et le protecteur True Peak 4x (TP 4x) calé sur CEILING (−12 à 0 dBTP). Dans le bandeau du moniteur, TP affiche la véritable mesure True Peak 4x de la sortie finale (avec maintien de crête 2 s, cliquable pour réinitialiser), CEIL indique le plafond configuré et TP GR montre la réduction effectivement appliquée par le limiteur True Peak. Le sélecteur STD / HQ et l’option Suréchantillonnage 2x Sat. (menu ⚙) ajustent la précision anti-aliasing.'],
 ['Mode autonome et Z-Mastering','En mode autonome dans Audio ToolZ, la pastille vert/rouge en bas à droite active ou désactive l’effet sans clic, le potard GLOBAL dose le mélange Wet/Dry général et Appliquer rend le traitement sur la sélection avec compensation exacte de latence (Solo est automatiquement neutralisé à l’export). Lorsqu’il est inséré dans le rack Z-Mastering, le fader Mix du slot Z-Mastering devient l’unique source de vérité du Wet/Dry : le potard interne GLOBAL est alors volontairement désactivé (« Contrôlé par Mix du slot ») afin d’éviter tout double traitement Wet/Dry.'],
 ['Presets d’usine et personnels','La liste déroulante en haut à gauche propose 45 presets d’usine classés par catégories (Neutre, Mastering, Styles musicaux, Traitements techniques), protégés contre toute modification ou suppression. Cliquez sur Sauver pour enregistrer vos propres réglages en tant que preset personnel. Lorsqu’un preset personnel est sélectionné, les boutons Renommer et Supprimer apparaissent discrètement pour gérer votre bibliothèque sans toucher aux presets d’usine.']
];
const normalize=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const kindOf=name=>name.includes('multiband')?'multiband':name.includes('master')?'mastering':name.includes('transient')?'transient':name.includes('reviv')?'reviver':name.includes('deess')?'deesser':name.includes('stereo')?'stereo':name.includes('reverb')?'reverb':name.includes('chorus')?'chorus':name.includes('flanger')?'flanger':name.includes('delay')?'delay':name.includes('egaliseur')?'eq':/limit|compress/.test(name)?'dynamics':name.includes('fondu')?'fade':/pitch|vitesse|hauteur/.test(name)?'pitch':/bruit|denoiser/.test(name)?'noise':'';
const entries={multiband,reverb,delay,eq,dynamics,fade,pitch,noise,chorus,flanger,stereo,transient,deesser,reviver};
const intro={
 multiband:'Sculptez la dynamique, la couleur et l’image stéréo de votre audio sur 3, 4 ou 5 bandes indépendantes suivies d’un étage MASTER et d’une protection True Peak 4x.',
 reverb:'Ajoutez une impression d’espace avec des premières réflexions et une traîne. Réglez le mélange Direct / Réflexions / Réverbération en préécoute.',
 delay:'Ajoutez des échos rythmiques et choisissez leur placement. Détectez le BPM avant d’activer les répétitions musicales.',
 eq:'Équilibrez le son avec sept bandes pour renforcer ou atténuer les zones utiles.',
 dynamics:'Contrôlez la dynamique et les crêtes. Choisissez LIMIT pour le plafond ou COMP pour une compression réglable.',
 fade:'Adoucissez le début ou la fin de la zone avec un fondu.',
 pitch:'Modifiez la vitesse ou la hauteur du passage, puis vérifiez le résultat avant de valider.',
 noise:'Atténuez un bruit constant à partir d’un profil capturé et écoutez les éventuels artefacts.',
 chorus:'Épaississez un son avec des copies légèrement décalées dont le retard varie. Idéal sur une voix, une guitare ou une nappe.',
 flanger:'Balayez un retard très court pour créer un effet de peigne mobile. Réglez la réinjection pour accentuer les résonances.',
 stereo:'Sculptez l’image stéréo sur quatre bandes de fréquences indépendantes avec synthèse Stereoize compatible mono, vectorscope polaire et suivi de corrélation.',
 transient:'Sculptez le punch, le creux post-transitoire (Pump) et le sustain de vos percussions ou instruments grâce à un détecteur double enveloppe et une courbe de gain temps réel.',
 deesser:'Maîtrisez les sibilances vocales (« S », « Ch », « T ») et les aigus agressifs sans ternir le reste du spectre grâce au traitement split-band transparent et aux modes d’écoute Filtre et Diff.',
 reviver:'Redonnez du coffre, de la clarté et de l’air à un morceau terne ou voilé grâce à une saturation analogique compensée, un contour tonal dynamique et un excitateur d’harmoniques.',
 mastering:'Finalisez votre piste complète en une seule console : gain d’entrée, trims G/D, largeur Stéréo/Mono, rack hiérarchique d’effets réordonnables, oscilloscope lumineux et vumètres Master LUFS / LRA / dBFS avec maintien de crête.'
};
const live=['Aperçu en direct','Pendant la lecture dans la fenêtre, vos réglages s’entendent en temps réel. L’interrupteur marche/arrêt de l’effet compare le son traité et le son d’origine à niveau égal. Appliquer écrit le résultat dans le document (Édition puis Annuler permet de revenir en arrière) ; Annuler ou Fermer abandonne les réglages en cours.'];
const richIntro={
 multiband:'Processeur dynamique multibande complet : contrairement à un compresseur global qui réagit à tout le mix en même temps (par exemple un kick qui fait pomper les aigus), Z-Multiband Monster sépare le signal en 3, 4 ou 5 bandes de fréquences indépendantes à recombinaison plate (LR4 24 dB/oct), applique une courbe dynamique multipoints dédiée à chaque bande, puis recombine le tout vers un étage MASTER avec protection True Peak 4x.',
 reverb:'Place le son dans un espace : petites réflexions rapprochées qui donnent la taille de la pièce, puis traîne diffuse qui s’éteint. Utile pour intégrer une voix sèche, donner de l’air à une percussion ou créer une ambiance. Réglez le mélange Direct / Réflexions / Réverbération en préécoute, et gardez la réverbération discrète sur la parole.',
 delay:'Répète le son sous forme d’échos calés sur le tempo du morceau. Utile pour une voix qui a besoin d’espace sans noyer le texte, un lead ou un effet rythmique. Détectez le BPM d’abord (Outils ou Ctrl+B) pour que les temps musicaux soient justes.',
 eq:'Rééquilibre le spectre avec sept bandes paramétriques : cloche, plateaux, coupe-bas et coupe-haut. Utile pour retirer un grondement, dégager une voix, adoucir des aigus durs ou faire de la place entre instruments. Préférez de petites corrections de 1 à 4 dB.',
 dynamics:'Contrôle les écarts de niveau. LIMIT plaque les crêtes sous un plafond pour gagner en volume sans écrêtage ; COMP réduit l’écart entre passages faibles et forts pour un rendu plus régulier (voix, podcast, mix). Les deux affichent la réduction de gain en direct.',
 fade:'Fait monter (Entrée) ou descendre (Sortie) le niveau sur la zone traitée pour éviter les départs et fins abrupts, ou pour enchaîner deux passages sans clic. Choisissez la forme de la courbe selon l’effet voulu.',
 pitch:'Change la vitesse de lecture et la hauteur, ensemble ou séparément selon les réglages de la fenêtre. Utile pour corriger une voix un peu trop grave ou aiguë, caler un échantillon sur une tonalité ou ralentir un passage pour l’étudier.',
 noise:'Atténue un bruit constant (souffle, ronflement, ventilateur) à partir d’un profil capturé sur un passage qui ne contient que ce bruit. Utile pour nettoyer une voix ou un enregistrement de terrain avant montage.',
 chorus:'Superpose des copies légèrement retardées dont le retard oscille, ce qui épaissit et élargit le son. Utile sur une voix de choeur, une guitare, des nappes ou une basse synthétique. Plus la profondeur et le nombre de voix augmentent, plus l’effet est marqué.',
 flanger:'Mélange le son avec une copie dont le retard très court est balayé, ce qui crée un effet de peigne mobile, en jet. Utile sur guitares, batterie, synthés et effets de transition. La réinjection renforce les résonances.',
 stereo:'Ajuste la largeur stéréo séparément sur quatre bandes de fréquences. Utile pour centrer les graves, élargir les aigus d’un mix, ou donner de la largeur à une source mono avec Stereoize, sans perdre la compatibilité mono. Surveillez le corrélomètre.',
 transient:'Sculpte l’attaque, le pump et le sustain des transitoires. Utile pour donner du punch à une batterie, assécher une pièce trop présente, adoucir des attaques trop dures ou redonner de la vie à un instrument écrasé par la compression.',
 deesser:'Atténue les sibilances (S, Ch, T) et les aigus agressifs d’une voix en ne réduisant que la bande ciblée, au moment où elle dépasse. Utile après une compression ou une égalisation qui a accentué les S. Réglez par petites touches pour éviter un chuintement.',
 reviver:'Lève le voile d’un enregistrement terne en combinant chaleur harmonique compensée, correction dynamique des graves et du bas-médium, restauration des transitoires et éclat dans les aigus. Utile sur une vieille piste, un bus de synthés ou un mix un peu étouffé.',
 mastering:'Console de mastering complète appliquée à toute la piste. Réglez d’abord le gain d’entrée, les trims G/D et l’image Panoramique (Stéréo à gauche, neutre au centre, Mono à droite), puis empilez vos effets dans le Rack hiérarchique avec dosage individuel et comparaison A/B instantanée.'
};
const extras={
 reverb:[
  ['Valeurs de départ','Voix parlée : Taille moyenne, Décroissance 0,8 à 1,5 s, Prédélai 20 à 40 ms, Réverbération 10 à 20 %, Coupe-bas vers 200 Hz. Batterie : Décroissance 1 à 2 s, Réflexions plus présentes. Ambiance ample : Décroissance 3 s et plus, Amortissement aigu abaissé.'],
  ['Pièges courants','Trop de réverbération rend la parole floue ; un Prédélai court la rapproche de l’auditeur, un long la sépare. Une queue très longue sur un morceau dense s’ajoute aux autres éléments : coupez les graves de la réverbération pour garder un mix net.']
 ],
 delay:[
  ['Valeurs de départ','Voix : Temps 1/4 ou 1/8 pointée, Répétitions 2 à 3, Volume de l’effet 10 à 20 %. Lead ou guitare : 1/8 pointée avec Ping-pong. Écho rythmique marqué : Répétitions 6 et plus, Volume 30 %.'],
  ['Pièges courants','Des répétitions trop nombreuses ou trop fortes encombrent le mix et masquent les mots suivants. Sans BPM détecté, les divisions musicales ne correspondent pas au morceau.'],
  live
 ],
 eq:[
  ['Cas d’usage','Voix : coupe-bas vers 80 à 100 Hz pour retirer les grondements, léger creux vers 250 à 400 Hz contre l’effet de boîte, plateau aigu vers 10 kHz pour l’air. Batterie : bosse du kick vers 60 à 100 Hz, claquement de caisse claire vers 3 à 5 kHz. Mix : creusez un peu un instrument pour faire place à un autre.'],
  ['Valeurs de départ','Commencez par un Q de 1 pour un réglage large et naturel, et un Q de 4 à 8 pour traquer une résonance précise. Cherchez une résonance en renforçant fortement une bande étroite, balayez la fréquence, puis atténuez à l’endroit gênant.'],
  ['Pièges courants','Renforcer beaucoup fait monter le niveau et peut écrêter : compensez par un gain négatif ailleurs. Atténuer vaut souvent mieux que renforcer. Comparez toujours avec l’interrupteur marche/arrêt pour juger à niveau égal.'],
  live
 ],
 dynamics:[
  ['Valeurs de départ','Limiteur : Plafond −1 dBFS, Gain pour approcher le volume voulu sans que la réduction de gain dépasse 3 à 6 dB. Compresseur voix : Seuil −20 dB, Ratio 3:1 à 4:1, Attaque 10 à 30 ms, Relâch. 80 à 150 ms, Coude moyen.'],
  ['Cas d’usage','Podcast ou voix : compression douce pour un niveau régulier, puis limiteur final. Batterie : attaque lente pour garder le claquement. Mix complet : limiteur en dernier maillon, avec une marge sous 0 dBFS.'],
  ['Pièges courants','Une attaque très courte écrase les transitoires et rend le son plat ; un relâchement trop court fait pomper. Un limiteur trop poussé distord. Le mode LIMIT ne garantit pas un true peak : gardez de la marge avant export en format compressé.'],
  live
 ],
 fade:[
  ['Valeurs de départ','Pour un fondu naturel de musique, essayez Courbe en S ou Exponentielle sur 2 à 5 s. Pour une voix, un fondu Linéaire court suffit à retirer un clic. Sélectionnez exactement la zone qui doit monter ou descendre.'],
  ['Pièges courants','Le fondu s’étend sur toute la zone traitée : sans sélection, il couvre le document entier. Choisissez Entrée ou Sortie, sinon Appliquer reste grisé.'],
  live
 ],
 pitch:[
  ['Valeurs de départ','Correction de voix : ±1 à ±2 demi-tons restent naturels. Au-delà de 4 demi-tons, le timbre devient artificiel. Pour ralentir un passage à étudier, une vitesse de 0,5× à 0,8× est lisible.'],
  ['Pièges courants','Changer la vitesse modifie la durée du passage : vérifiez la sélection après application. De fortes transpositions créent des artefacts sur les consonnes et les transitoires.'],
  live
 ],
 noise:[
  ['Valeurs de départ','Capturez 1 à 2 s de bruit pur, sans voix ni respiration. Commencez avec une Atténuation de 6 à 12 dB et augmentez peu à peu. Au-delà de 20 dB, les artefacts (voix métallique, effet d’eau) deviennent probables.'],
  ['Cas d’usage','Voix de podcast avec souffle de micro, enregistrement de terrain avec ronflement, vieille cassette numérisée. Pour les clics, utilisez plutôt Pop/Clic avant de capturer le profil.'],
  ['Pièges courants','Un profil qui contient un peu de signal utile le détruira à l’application. Un bruit qui varie (passage de voiture, vent) n’est pas bien traité. Écoutez le résultat et comparez avec le son d’origine à l’aide de l’interrupteur.'],
  live
 ],
 chorus:[
  ['Valeurs de départ','Épaississement discret : Vitesse 0,5 Hz, Profondeur 30 %, Retard 15 ms, Voix 2, Largeur 50 %, Mix 25 %. Effet ample sur nappe : Voix 4, Profondeur 60 %, Mix 40 %. Effet lent et rêveur : Vitesse 0,2 Hz.'],
  ['Pièges courants','Un Mix élevé sur une voix la rend lointaine ou instable. Sur une piste mono, la Largeur stéréo n’a aucun effet. Vérifiez la compatibilité mono : des copies en opposition peuvent creuser le son.'],
  live
 ],
 flanger:[
  ['Valeurs de départ','Flanger classique : Vitesse 0,3 Hz, Profondeur 70 %, Retard 2 ms, Réinjection 50 %, Mix 50 %. Effet subtil : Réinjection 0 à 20 %, Mix 25 %. Jet de bande : activez Through-zero.'],
  ['Pièges courants','Une forte réinjection crée des résonances aiguës et un niveau qui monte : surveillez les crêtes. Un Mix de 50 % donne un effet de peigne très marqué, qui sonne artificiel sur une voix parlée.'],
  live
 ],
 stereo:[
  ['Valeurs de départ','Mix à élargir : Graves −100 % (mono), Médiums 0 à +20 %, Médiums aigus +20 à +40 %, Aigus +30 à +60 %. Source mono : activez Stereoize avec Quantité 30 à 50 %.'],
  ['Pièges courants','Une largeur excessive creuse le son en mono (téléphone, enceinte Bluetooth) : écoutez en mono avant de valider et surveillez que le corrélomètre reste positif. Les graves doivent rester centrés pour un mix solide.'],
  live
 ],
 transient:[
  ['Valeurs de départ','Batterie : Attaque +30 à +50 %, Sustain −10 à −30 %. Pièce trop présente : Sustain négatif. Guitare acoustique trop dure : Attaque −30 %. Gardez Mix à 100 % sauf pour un traitement parallèle.'],
  ['Pièges courants','Une forte attaque positive fait monter les crêtes : laissez Clip actif ou baissez la Sortie. Un Sustain très négatif coupe la fin des notes. Sur un mix complet, les réglages agissent sur tout le contenu ; préférez les pistes isolées.'],
  live
 ],
  deesser:[
  ['Valeurs de départ','Voix masculine : bande Mid-Hi ou High. Voix féminine ou chuchotée : High. Cymbales ou air : Hi-End. Commencez avec Traitement vers 30 %, Intensité 50 %, puis augmentez jusqu’à ce que la réduction de gain ne réagisse que sur les S.'],
  ['Méthode conseillée','Passez en mode Filtre pour repérer la bonne bande, puis en Diff pour entendre ce qui est retiré : si vous entendez des consonnes ou des voyelles, réduisez le traitement. Revenez en Normal avant de valider.'],
  ['Pièges courants','Un traitement excessif donne un chuintement. Des S encore forts après un compresseur se corrigent mieux en dé-esseur avant la compression.'],
  live
 ],
 reviver:[
  ['Valeurs de départ','Piste terne ou ancienne : Entrée 35 %, Forme 55 %, Vie 55 %, 4x OS actif. Sur un master complet : gardez Forme et Vie entre 25 et 45 % pour ouvrir le son avec subtilité.'],
  ['Pièges courants','Pousser Forme et Vie au maximum sur un mix déjà très brillant peut rendre les cymbales agressives : baissez légèrement Mix ou activez 4x OS pour adoucir le haut du spectre.'],
  live
 ],
 mastering:[
  ['Piste audio (G/D & Panoramique)','Le fader règle le gain d’entrée (-∞ à +12 dB). Les potards G et D équilibrent chaque canal (±12 dB). Le potard Panoramique est neutre au centre : vers la gauche il élargit la stéréo, vers la droite il resserre progressivement vers le mono.'],
  ['Rack d’effets hiérarchique','Cliquez sur un emplacement ou sur le bouton vert + pour choisir ou retirer un effet. L’ordre de haut en bas est hiérarchique : glissez la poignée ☰ pour réorganiser la chaîne. Chaque effet dispose de son interrupteur vert et de son potard de dosage (%).'],
  ['Master, Peak Hold & A/B','Les vumètres Master G/D affichent une barre de maintien de crête (Peak Hold) et les mesures BS.1770 (LUFS intégré, Court terme, LRA, Crête). L’interrupteur vert en bas compare instantanément le son brut et le master traité.'],
  live
 ],
 multiband:[
  ['Conseils pratiques de mastering','Commencez par un preset proche de votre style ou par l’état Neutre en 3B. Visez une réduction de gain modérée (1 à 3 dB par bande) pour gagner en densité sans écraser la dynamique. Resserrez légèrement STÉRÉO sur les graves (−15 à −40 %) pour une assise solide, et élargissez doucement les aigus (+10 à +20 %).'],
  ['Préserver la dynamique et éviter l’écrêtage','Gardez ATT entre 10 et 30 ms sur les graves et médiums pour laisser passer l’impact des transitoires. Activez TP 4x avec un plafond CEILING à −0,3 dBTP (ou −1,0 dBTP pour le streaming) et vérifiez que TP GR reste modérée pour préserver la clarté.'],
  live
 ]
};
export function getEffectHelp(title){
 const kind=kindOf(normalize(title));
 return {title:String(title),topics:[['À quoi sert cet effet ?',(richIntro[kind]??intro[kind])??'Consultez les commandes de cette fenêtre avant de valider le traitement.'],...(entries[kind]??[]),...(extras[kind]??[]).map(t=>[...t]),['Zone traitée','Avec une sélection non vide, vous traitez cette zone. Sans sélection, ces effets ciblent le document entier. Vérifiez la zone avant de cliquer sur Appliquer.'],gestures,...shared]};
}
