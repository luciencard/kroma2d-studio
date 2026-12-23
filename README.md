# Kroma2D Studio

Studio 2D complet et hors ligne pour Windows, macOS et Linux : dessin pixel et HD, animation, squelettes, 3D vers 2D, effets, musique, storyboard, vidéo et IA locale.

Version 7, « Apex Edition » : espaces de travail, toile 8K, maillage 2.5D, machine à états, scène 2.5D, forge procédurale, suivi vidéo, extensions et serveur MCP de 56 outils.

**Télécharger : https://kroma2d.web.app**

| Système | Fichier |
| --- | --- |
| Windows 10 et 11 (64 bits) | `Kroma2D-Studio-Setup.exe` |
| macOS 14 ou plus récent, puce Apple | `Kroma2D-Studio-mac-arm64.dmg` |
| Linux 64 bits | `Kroma2D-Studio-linux-x86_64.AppImage` ou `Kroma2D-Studio-linux-amd64.deb` |

L'application contient ses sons, ses modèles 3D, ses textures et FFmpeg. Les modèles d'IA (1,05 Go) s'installent une seule fois depuis l'application, puis tout fonctionne sans internet. Pour un ordinateur sans connexion, copiez `Kroma2D-pack-IA.zip` (release [contenu-v6](https://github.com/luciencard/kroma2d-studio/releases/tag/contenu-v6)), extrayez-le, puis choisissez « Depuis un dossier… ».

## Contenu de ce dépôt

- `electron/` : application de bureau, moteur IA local, serveur MCP
- `dist/` : interface compilée
- `ci/` et `.github/` : construction et essais des installateurs sur les trois systèmes

## Licences

Kroma2D Studio est sous licence MIT. FFmpeg est fourni sous GPL 3.0, sources sur [ffmpeg.org](https://ffmpeg.org/download.html). Chaque ressource garde sa licence, listée avec son auteur dans `vendor/manifest-*.json` et dans l'application (Coffre, « Crédits et licences »).
