/** Charge une planche Kroma2D (PNG + JSON générique) et crée une animation Phaser 3 par tag. */
export function preloadKroma(scene, key, png, json) {
  scene.load.image(key, png);
  scene.load.json(`${key}-data`, json);
}

export function createKroma(scene, key) {
  const data = scene.cache.json.get(`${key}-data`);
  const texture = scene.textures.get(key);
  texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
  data.frames.forEach((f, i) => texture.add(i, 0, f.frame.x, f.frame.y, f.frame.w, f.frame.h));
  const tags = data.tags.length ? data.tags : [{ name: 'default', from: 0, to: data.frames.length - 1 }];
  for (const tag of tags) {
    const frames = [];
    for (let i = tag.from; i <= Math.min(tag.to, data.frames.length - 1); i++) {
      frames.push({ key, frame: i, duration: data.frames[i].duration });
    }
    // Phaser ajoute `duration` au temps de base : une cadence très haute rend la durée exacte.
    scene.anims.create({ key: `${key}-${tag.name}`, frames, frameRate: 1000, repeat: -1 });
  }
  return tags.map((t) => `${key}-${t.name}`);
}
