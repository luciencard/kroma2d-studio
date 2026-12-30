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

## Construire depuis la source

```
npm ci
npm run typecheck
npm test
npm run build
npm start
```

- `src/` : interface et moteurs, en TypeScript et React
- `electron/` : application de bureau, moteur IA local, serveur MCP
- `scripts/` : tests et préparation des ressources
- `dist/` : interface compilée ; GitHub vérifie à chaque envoi qu'elle vient bien de `src/`
- `ci/` et `.github/` : construction et essais des installateurs sur les trois systèmes

## Licences

Le code de Kroma2D Studio est sous [licence MIT](LICENSE.txt) à partir de la version 9.0.2. Le nom et le logo ne sont pas compris : une version modifiée doit porter un autre nom. Vos créations vous appartiennent.

Les bibliothèques d'autres auteurs gardent leur licence ([liste](LICENCES-TIERS.txt)), ainsi que les palettes connues (PICO-8, Sweetie 16, Endesga 32, Resurrect, SLSO8), créditées dans `src/assets/palettes.ts`. FFmpeg est fourni comme programme séparé sous GPL 3.0, sources sur [ffmpeg.org](https://ffmpeg.org/download.html). eSpeak NG, lancé à part pour la prononciation, est fourni sous GPL 3.0, sources sur [GitHub](https://github.com/espeak-ng/espeak-ng). Chaque ressource garde sa licence, listée avec son auteur dans `vendor/manifest-*.json` et dans l'application (Coffre, « Crédits et licences »).
