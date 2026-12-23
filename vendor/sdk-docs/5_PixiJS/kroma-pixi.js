import { AnimatedSprite, Assets, Rectangle, Texture } from 'pixi.js';

/** Renvoie une fonction qui crée un AnimatedSprite pour un tag de la planche Kroma2D. */
export async function loadKroma(pngUrl, jsonUrl) {
  const [sheet, data] = await Promise.all([Assets.load(pngUrl), fetch(jsonUrl).then((r) => r.json())]);
  sheet.source.scaleMode = 'nearest';
  const frames = data.frames.map((f) => ({
    texture: new Texture({ source: sheet.source, frame: new Rectangle(f.frame.x, f.frame.y, f.frame.w, f.frame.h) }),
    time: f.duration,
  }));
  return (tagName) => {
    const tag = data.tags.find((t) => t.name === tagName);
    const sprite = new AnimatedSprite(tag ? frames.slice(tag.from, tag.to + 1) : frames);
    sprite.anchor.set(0.5, 1);
    sprite.play();
    return sprite;
  };
}

/* Exemple :
import { Application } from 'pixi.js';
const app = new Application();
await app.init({ width: 480, height: 270, background: '#222225' });
document.body.appendChild(app.canvas);
const hero = (await loadKroma('/hero.png', '/hero.json'))('Marche');
hero.position.set(240, 200);
hero.scale.set(4);
app.stage.addChild(hero);
*/
