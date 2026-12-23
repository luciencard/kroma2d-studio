# Piloter le studio avec une IA (MCP v3)

L'espace **MCP** démarre un serveur local sur `http://127.0.0.1:43210/mcp`. Il n'accepte que les connexions de cet ordinateur et propose 43 outils.

## Outils ajoutés en v6

- `ai_process` : détourer, agrandir, nettoyer, créer profondeur et normales, interpoler.
- `ai_status` : modèles, tailles, moteur et temps d'inférence.
- `manage_fluid` : simuler et baker un fluide.
- `manage_music` : composer, éditer et exporter un morceau.
- `manage_compositor` : construire le graphe et appliquer une LUT `.cube`.
- `manage_storyboard` : créer les cases, exporter le PDF ou l'animatic.
- `manage_paint` : peindre et composer une page de manga.
- `browse_vault` : parcourir et ouvrir le contenu du coffre.

## Exemple

```
{ "name": "manage_fluid", "arguments": { "action": "bake", "look": "explosion", "frames": 24, "fps": 24, "format": "sprite" } }
```
