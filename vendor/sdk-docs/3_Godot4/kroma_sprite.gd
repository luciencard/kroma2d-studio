extends AnimatedSprite2D
## Construit les animations d'un sprite sheet exporté par Kroma2D Studio (JSON générique).

@export var sheet: Texture2D
@export_file("*.json") var json_path: String
@export var autoplay_tag := ""

func _ready() -> void:
	var parsed = JSON.parse_string(FileAccess.get_file_as_string(json_path))
	if sheet == null or typeof(parsed) != TYPE_DICTIONARY:
		push_error("Planche ou JSON Kroma2D manquant")
		return
	var frames: Array = parsed["frames"]
	var tags: Array = parsed.get("tags", [])
	if tags.is_empty():
		tags = [{"name": "default", "from": 0, "to": frames.size() - 1}]
	var lib := SpriteFrames.new()
	for tag in tags:
		var anim := str(tag["name"])
		if not lib.has_animation(anim):
			lib.add_animation(anim)
		lib.set_animation_speed(anim, 1.0)
		lib.set_animation_loop(anim, true)
		for i in range(int(tag["from"]), mini(int(tag["to"]), frames.size() - 1) + 1):
			var r: Dictionary = frames[i]["frame"]
			var region := AtlasTexture.new()
			region.atlas = sheet
			region.region = Rect2(r["x"], r["y"], r["w"], r["h"])
			# À 1 image/s, la durée relative est directement la durée en secondes.
			lib.add_frame(anim, region, float(frames[i]["duration"]) / 1000.0)
	sprite_frames = lib
	play(autoplay_tag if lib.has_animation(autoplay_tag) else str(tags[0]["name"]))
