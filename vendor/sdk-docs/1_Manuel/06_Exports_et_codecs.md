# Exports

- **H.264** : partage et lecture partout.
- **H.265** : fichiers plus petits, lecture moins universelle.
- **AV1** : meilleure compression, encodage plus lent.
- **VP9 (WebM)** : transparence pour le web.
- **ProRes 4444 (MOV)** : montage professionnel avec transparence.
- **NVENC, QuickSync, AMF** : encodage matériel. Ces choix n'apparaissent que si un essai a réussi sur votre ordinateur.

## Sprite sheets

L'export écrit un PNG et un JSON. Le JSON contient, pour chaque image, `frame` (x, y, w, h), `duration` en millisecondes et les hitboxes. Les dossiers Unity, Godot, Phaser, PixiJS et Pygame de ce manuel lisent ce format directement.
