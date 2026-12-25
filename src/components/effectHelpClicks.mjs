import {getEffectHelp as baseHelp} from './effectHelpContent.mjs';
const normalize=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const popClick=[
 ['À quoi sert cet outil ?','Réparez les clics et les pops causés par la poussière et les rayures d’un disque vinyle. Pop/Clic repère chaque défaut, puis reconstruit le son manquant à partir de ce qui l’entoure.'],
 ['Sélection requise','Sélectionnez sur la forme d’onde la portion qui contient des pics, de 0,1 s à 60 s. Le bouton Pop/Clic reste grisé sans sélection.'],
 ['Niveaux de nettoyage','Choisissez un niveau : Prudent (2000 %), Standard (1000 %), Sensible (700 %), Fort (500 %) ou Très fort (300 %). Commencez par Standard, puis passez à un niveau plus sensible seulement si des clics restent audibles. Sous 500 %, gardez des sélections courtes : des sons secs, comme une baguette de batterie, peuvent être touchés.'],
 ['Tolérance','Réglez finement le seuil, de 100 % à 5000 %. Une valeur haute ne retient que les changements très brusques ; une valeur basse repère davantage de défauts.'],
 ['Taille maximale','Choisissez la durée maximale d’un défaut réparé, de 1 à 20 ms. Un défaut plus long est considéré comme de la musique et reste intact.'],
 ['Repères rouges','Le dessin montre votre sélection en violet et chaque clic repéré par un trait rouge. Le trait vert suit la lecture.'],
 ['Avant Z-Denoiser','Réparez d’abord les clics, puis capturez le profil de bruit : des clics dans le profil dégraderaient la réduction de bruit.'],
 ['Limites','Pop/Clic repère les défauts brusques. Un souffle continu se traite avec Z-Denoiser. Écoutez toujours le résultat avant de valider.']
];
const ripper=[
 ['À quoi sert Z-Ripper ?','Extrait les pistes de vos CD Audio en qualité bit-exacte (WAV 16/24/32-bit, FLAC sans perte, MP3 128 à 320 kbps avec tags ID3v2 ou OGG), génère un fichier .cue complet et récupère automatiquement les titres et jaquettes.'],
 ['Lecture du lecteur CD','Insérez un CD Audio dans votre lecteur CD/DVD Windows puis cliquez sur Actualiser. L’accès direct au lecteur physique fonctionne dans l’application bureau Windows (.exe) et calcule automatiquement le DiscID du CD.'],
 ['Tags automatiques','Cliquez sur Auto DiscID (MusicBrainz) pour identifier exactement le pressage du CD, ou utilisez Apple Music (gratuit, sans compte, avec jaquettes HD) ou Discogs (avec jeton personnel gratuit optionnel).'],
 ['Jaquettes HD & import PC','Cliquez sur Jaquettes HD sous la pochette pour parcourir et appliquer en 1 clic des pochettes 1200×1200 directement dans Z-Ripper (sans navigateur externe ni pisteur), ou cliquez sur Importer du PC pour choisir une image locale.'],
 ['Fichier .cue & formats','Choisissez Pistes séparées ou Image album unique + .cue, sélectionnez le format et la qualité en bas, puis cliquez sur Extraire le CD. Vous pouvez aussi cocher Ouvrir dans Audio ToolZ pour charger directement l’audio extrait dans l’éditeur.'],
 ['Confidentialité & Internet','La connexion Internet est utilisée uniquement lorsque vous lancez une recherche de tags ou de jaquettes (MusicBrainz, Apple Music ou Discogs). Aucune donnée personnelle, aucun fichier audio et aucune télémétrie ne sont collectés ni envoyés à un serveur.']
];
export function getEffectHelp(title){
 const norm=normalize(title);
 if(norm.includes('ripper'))return {title:'Z-Ripper',topics:ripper};
 const help=baseHelp(title);
 if(!norm.includes('clic'))return help;
 return {...help,topics:[...popClick,...help.topics.slice(1).filter(([label])=>label!=='Zone traitée')]};
}
