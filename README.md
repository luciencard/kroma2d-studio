# Kroma2D Studio

Studio 2D complet et hors ligne pour Windows, macOS et Linux : dessin pixel et HD, animation, squelettes, 3D vers 2D, effets, musique, storyboard, vidéo et IA locale.

Version 9 : vrai montage vidéo à plusieurs pistes avec voix off et sous-titres mot à mot, laboratoire de couleurs, pinceaux Photoshop (.abr), modificateurs et booléens 3D, mouvement secondaire des squelettes, décors à plusieurs plans et nouveaux blocs de jeu, serveur MCP de 74 outils.

**Télécharger : https://kroma2d.web.app**

| Système | Fichier |
| --- | --- |
| Windows 10 et 11 (64 bits) | `Kroma2D-Studio-Setup.exe` |
| macOS 14 ou plus récent, puce Apple | `Kroma2D-Studio-mac-arm64.dmg` |
| Linux 64 bits | `Kroma2D-Studio-linux-x86_64.AppImage` ou `Kroma2D-Studio-linux-amd64.deb` |

L'application contient ses sons, ses modèles 3D, ses textures et FFmpeg. Les modèles d'IA et les voix (1,46 Go) s'installent une seule fois depuis l'application, puis tout fonctionne sans internet. Pour un ordinateur sans connexion, copiez `Kroma2D-pack-IA.zip` et `Kroma2D-pack-voix.zip` (release [contenu-v6](https://github.com/luciencard/kroma2d-studio/releases/tag/contenu-v6)), extrayez-les, puis choisissez « Depuis un dossier… ».

## Contenu de ce dépôt

- `electron/` : application de bureau, moteur IA local, serveur MCP
- `dist/` : interface compilée
- `ci/` et `.github/` : construction et essais des installateurs sur les trois systèmes

## Licences

© 2026 Kroma2D Studio, tous droits réservés, à partir de la version 9.0.1 ([texte complet](LICENSE.txt)). L'utilisation est gratuite et vos créations vous appartiennent. Copier, revendre, modifier ou renommer l'application est interdit sans accord écrit. Les bibliothèques d'autres auteurs gardent leur licence ([liste](LICENCES-TIERS.txt)). FFmpeg est fourni sous GPL 3.0, sources sur [ffmpeg.org](https://ffmpeg.org/download.html). eSpeak NG, lancé à part pour la prononciation, est fourni sous GPL 3.0, sources sur [GitHub](https://github.com/espeak-ng/espeak-ng). Chaque ressource garde sa licence, listée avec son auteur dans `vendor/manifest-*.json` et dans l'application (Coffre, « Crédits et licences »).
