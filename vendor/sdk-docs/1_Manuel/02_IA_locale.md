# IA locale

Aucune image ne quitte l'ordinateur. L'espace **IA locale** montre les modèles embarqués, leur taille réelle, le moteur actif et le temps d'inférence.

## Processeur graphique ou processeur

L'application essaie DirectML sur la carte graphique. Si un modèle échoue, elle repasse sur le processeur et l'indique dans le gestionnaire. Le premier lancement d'un modèle sur la carte graphique peut prendre une vingtaine de secondes : le pilote compile ses programmes.

## Détourer

- **Dessins et sprites** : pour les personnages dessinés et le pixel art.
- **Photos, rapide** : pour un objet ou une personne.
- **Détails fins (BiRefNet)** : pour les cheveux et les contours difficiles, plus lent.
- Le bouton « Toute l'animation » traite chaque image de la timeline.

## Agrandir et nettoyer

- **×2 et ×4** : super-résolution pour les dessins HD.
- **Pixel-Art Smart Clean** : retrouve la grille d'une image floue, puis la réduit en vrai pixel art avec une palette limitée.

## Profondeur et normales

Une image plate donne une carte de profondeur 16 bits et une normal map. Envoyez la profondeur au Compositeur pour obtenir une profondeur de champ.

## Fluidifier

RIFE calcule les images intermédiaires. Depuis la timeline : **Fluidifier…**, puis 24, 30 ou 60 FPS.

## Capture de mouvement

L'espace **Mocap** suit 33 points du corps et le visage depuis la webcam ou une vidéo. Reliez chaque articulation à un os, puis transformez la capture en clés du rig.
