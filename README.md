# PULSAR

Jeu de rythme en réalité virtuelle pour Meta Quest 2 (et 3). Deux lames, des blocs à trancher au tempo, le tout dans l'espace.
Le jeu écoute **tes** chansons et en fabrique des niveaux.

## Jouer

1. Dans le casque, ouvre le navigateur et va sur l'adresse du jeu.
2. **Ajouter mes chansons** : choisis ton dossier (par exemple `Music`). MP3, FLAC, OGG, WAV et M4A passent. Les morceaux restent dans le casque.
3. **Entrer en VR**, vise avec la manette, gâchette pour valider.

**Version installée** : `PULSAR-Quest-v1.1.0.apk` met une icône dans le casque et démarre directement en VR. L'appli ouvre ce site : chaque mise à jour du jeu arrive donc toute seule.

Sans casque, la page se joue aussi au doigt ou à la souris.

## Comment c'est rangé

Le jeu est écrit en JavaScript, sans étape de construction : ce que tu lis est ce qui tourne.

| Fichier | Rôle |
| --- | --- |
| `index.html` | La page d'accueil |
| `js/main.js` | Le chef d'orchestre : boucle d'affichage, manettes, VR |
| `js/settings.js` | Tous les réglages, mutateurs et trophées, sous forme de listes |
| `js/library.js` | La discothèque : lecture des dossiers, pochettes, stockage |
| `js/audio/analyzer.js` | L'oreille : tempo, batterie, mélodie, sections, drops |
| `js/audio/mapper.js` | Le chorégraphe : transforme l'analyse en blocs |
| `js/audio/engine.js`, `sfx.js` | Lecture synchronisée et bruitages calculés |
| `js/game/game.js` | Les règles : coupes, points, énergie, Supernova |
| `js/game/bot.js` | L'IA qui joue toute seule |
| `js/gfx/` | Le décor et les effets, un fichier par famille d'objets |
| `js/ui/` | Les menus |

## Trois choses faciles à modifier

- **Une palette de sabres** : ajoute une ligne dans `PALETTES`, dans `js/settings.js`.
- **La difficulté** : le tableau `DIFFICULTIES`, en haut de `js/audio/mapper.js`. `njs` = vitesse des blocs en mètres par seconde, `nps` = blocs par seconde.
- **Un message du commentateur** : l'objet `SAY`, dans `js/game/game.js`.

## Petit lexique

- **Frame** : une image. À 90 Hz, le casque en veut une toutes les 11 millisecondes.
- **Shader** : un mini-programme qui tourne sur la carte graphique.
- **Draw call** : un ordre de dessin. PULSAR en fait moins de trente par œil, tout est regroupé par *instancing*.
- **FFT** : le calcul qui transforme un son en liste de fréquences.
- **Onset** : une attaque, le moment précis où une note ou un coup démarre.
- **Parité** : après un coup vers le bas, le poignet est prêt pour un coup vers le haut. Les niveaux la respectent toujours.
- **Web Worker** : un calcul en parallèle, pour ne jamais figer l'image.

## Crédits

Code, décors, bruitages et musiques : créés pour PULSAR.
Moteur 3D : [Three.js](https://threejs.org) (licence MIT). Police : Oxanium (licence OFL, voir `fonts/OFL.txt`).
