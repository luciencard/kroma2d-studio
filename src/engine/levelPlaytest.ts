import { LevelEntity, LevelProject, PlaytestMode } from '../types/v5';

/**
 * 47-Tile Blob Auto-Tiling Bitmask Engine (Wang / RPG / Platformer standard)
 * Bits: N=1, NE=2, E=4, SE=8, S=16, SW=32, W=64, NW=128
 * Corner bits are gated so a diagonal only activates if both adjacent cardinals are solid!
 */
export const BLOB47_BITMASK_TO_INDEX: Record<number, number> = {
  0: 0, 1: 1, 4: 2, 5: 3, 7: 4, 16: 5, 17: 6, 20: 7, 21: 8, 23: 9,
  28: 10, 29: 11, 31: 12, 64: 13, 65: 14, 68: 15, 69: 16, 71: 17, 80: 18, 81: 19,
  84: 20, 85: 21, 87: 22, 92: 23, 93: 24, 95: 25, 112: 26, 113: 27, 116: 28, 117: 29,
  119: 30, 124: 31, 125: 32, 127: 33, 193: 34, 197: 35, 199: 36, 209: 37, 213: 38, 215: 39,
  221: 40, 223: 41, 241: 42, 245: 43, 247: 44, 253: 45, 255: 46,
};

export function computeAutoTileBitmask(
  tiles: number[],
  cols: number,
  rows: number,
  tx: number,
  ty: number,
  tileType = 1
): { bitmask: number; blobIndex: number; n: boolean; e: boolean; s: boolean; w: boolean } {
  const has = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= cols || y >= rows) return true; // treat map borders as solid
    return tiles[y * cols + x] === tileType;
  };
  const n = has(tx, ty - 1);
  const e = has(tx + 1, ty);
  const s = has(tx, ty + 1);
  const w = has(tx - 1, ty);
  const ne = n && e && has(tx + 1, ty - 1);
  const se = s && e && has(tx + 1, ty + 1);
  const sw = s && w && has(tx - 1, ty + 1);
  const nw = n && w && has(tx - 1, ty - 1);

  const bitmask =
    (n ? 1 : 0) |
    (ne ? 2 : 0) |
    (e ? 4 : 0) |
    (se ? 8 : 0) |
    (s ? 16 : 0) |
    (sw ? 32 : 0) |
    (w ? 64 : 0) |
    (nw ? 128 : 0);

  return {
    bitmask,
    blobIndex: BLOB47_BITMASK_TO_INDEX[bitmask] ?? 0,
    n, e, s, w,
  };
}

export function createStarterLevel(): LevelProject {
  const cols = 28;
  const rows = 16;
  const tiles = new Array(cols * rows).fill(0);
  const decorTiles = new Array(cols * rows).fill(0);

  // Ground floor & border walls
  for (let x = 0; x < cols; x++) {
    tiles[(rows - 1) * cols + x] = 1;
    tiles[(rows - 2) * cols + x] = 1;
  }
  for (let y = 0; y < rows; y++) {
    tiles[y * cols + 0] = 1;
    tiles[y * cols + (cols - 1)] = 1;
  }
  // Stepped platforms
  for (let x = 5; x <= 10; x++) tiles[11 * cols + x] = 1;
  for (let x = 13; x <= 18; x++) tiles[8 * cols + x] = 1;
  for (let x = 20; x <= 25; x++) tiles[10 * cols + x] = 1;
  // Background pillars
  for (let y = 5; y < 14; y++) { decorTiles[y * cols + 7] = 3; decorTiles[y * cols + 21] = 3; }

  return {
    cols,
    rows,
    tileSize: 32,
    tiles,
    decorTiles,
    entities: [
      { id: 'ent-spawn', kind: 'spawn', name: 'Départ Joueur', x: 3 * 32, y: 12 * 32, w: 32, h: 32 },
      { id: 'ent-plat', kind: 'platform', name: 'Plateforme Mobile', x: 11 * 32, y: 6 * 32, w: 72, h: 14, patrolDx: 110, patrolDy: 0, speed: 1.4 },
      { id: 'ent-coin1', kind: 'coin', name: 'Pièce 1', x: 7 * 32, y: 9.5 * 32, w: 18, h: 18 },
      { id: 'ent-coin2', kind: 'coin', name: 'Pièce 2', x: 15 * 32, y: 6.5 * 32, w: 18, h: 18 },
      { id: 'ent-light', kind: 'light', name: 'Torche', x: 15 * 32, y: 7 * 32, w: 20, h: 20, color: '#e4e4e7' },
    ],
    playtestMode: 'platformer',
    gravity: 1180,
    moveSpeed: 230,
    jumpForce: 470,
    coyoteTimeMs: 120,
    showDebugOverlay: true,
    tileColor: '#2e2e34',
    tileTopColor: '#71717a',
    bgColor: '#141418',
  };
}

export interface PlayerControllerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  facing: 1 | -1;
  grounded: boolean;
  coyoteTimerMs: number;
  attackTimerMs: number;
  state: 'idle' | 'run' | 'jump' | 'fall' | 'attack';
  score: number;
  collectedIds: string[];
}

export interface PlaytestInput {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jump: boolean;
  attack: boolean;
}

export function createInitialPlayerState(level: LevelProject): PlayerControllerState {
  const spawn = level.entities.find((e) => e.kind === 'spawn');
  return {
    x: spawn ? spawn.x : level.tileSize * 2,
    y: spawn ? spawn.y : level.tileSize * 4,
    vx: 0,
    vy: 0,
    w: 24,
    h: 30,
    facing: 1,
    grounded: false,
    coyoteTimerMs: 0,
    attackTimerMs: 0,
    state: 'idle',
    score: 0,
    collectedIds: [],
  };
}

function isSolidTileAt(level: LevelProject, px: number, py: number): boolean {
  const tx = Math.floor(px / level.tileSize);
  const ty = Math.floor(py / level.tileSize);
  if (tx < 0 || ty < 0 || tx >= level.cols || ty >= level.rows) return true;
  return level.tiles[ty * level.cols + tx] === 1;
}

/** Step playable 2D character controller (Platformer with Coyote Time OR Top-Down 8-dir) */
export function stepPlaytestController(
  player: PlayerControllerState,
  level: LevelProject,
  input: PlaytestInput,
  dtSec: number,
  timeSec: number
): { next: PlayerControllerState; jumped: boolean; attacked: boolean; pickedCoin: boolean } {
  const dt = Math.max(0.002, Math.min(0.033, dtSec));
  const p = { ...player, collectedIds: [...player.collectedIds] };
  let jumped = false;
  let attacked = false;
  let pickedCoin = false;

  const moveX = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (moveX !== 0) p.facing = moveX > 0 ? 1 : -1;

  if (input.attack && p.attackTimerMs <= 0) {
    p.attackTimerMs = 260;
    attacked = true;
  }
  if (p.attackTimerMs > 0) p.attackTimerMs = Math.max(0, p.attackTimerMs - dt * 1000);

  if (level.playtestMode === 'topdown') {
    const moveY = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    const len = Math.hypot(moveX, moveY) || 1;
    p.vx = (moveX / len) * level.moveSpeed;
    p.vy = (moveY / len) * level.moveSpeed;

    const nx = p.x + p.vx * dt;
    if (!isSolidTileAt(level, nx, p.y) && !isSolidTileAt(level, nx + p.w, p.y) && !isSolidTileAt(level, nx, p.y + p.h) && !isSolidTileAt(level, nx + p.w, p.y + p.h)) {
      p.x = nx;
    }
    const ny = p.y + p.vy * dt;
    if (!isSolidTileAt(level, p.x, ny) && !isSolidTileAt(level, p.x + p.w, ny) && !isSolidTileAt(level, p.x, ny + p.h) && !isSolidTileAt(level, p.x + p.w, ny + p.h)) {
      p.y = ny;
    }
    p.grounded = true;
    p.state = p.attackTimerMs > 0 ? 'attack' : (Math.abs(p.vx) > 5 || Math.abs(p.vy) > 5 ? 'run' : 'idle');
  } else {
    // Platformer 2D with Coyote Time
    p.vx = moveX * level.moveSpeed;
    p.vy = Math.min(900, p.vy + level.gravity * dt);

    if (p.grounded) p.coyoteTimerMs = level.coyoteTimeMs;
    else p.coyoteTimerMs = Math.max(0, p.coyoteTimerMs - dt * 1000);

    if (input.jump && p.coyoteTimerMs > 0) {
      p.vy = -level.jumpForce;
      p.grounded = false;
      p.coyoteTimerMs = 0;
      jumped = true;
    }

    // Horizontal move + collision
    const nx = p.x + p.vx * dt;
    if (!isSolidTileAt(level, nx, p.y + 2) && !isSolidTileAt(level, nx + p.w, p.y + 2) && !isSolidTileAt(level, nx, p.y + p.h - 2) && !isSolidTileAt(level, nx + p.w, p.y + p.h - 2)) {
      p.x = nx;
    } else {
      p.vx = 0;
    }

    // Vertical move + tile & moving platform collision
    const ny = p.y + p.vy * dt;
    p.grounded = false;
    if (p.vy >= 0) {
      if (isSolidTileAt(level, p.x + 2, ny + p.h) || isSolidTileAt(level, p.x + p.w - 2, ny + p.h)) {
        p.y = Math.floor((ny + p.h) / level.tileSize) * level.tileSize - p.h;
        p.vy = 0;
        p.grounded = true;
      } else {
        p.y = ny;
      }
      // Check moving platforms
      for (const ent of level.entities) {
        if (ent.kind !== 'platform') continue;
        const px = ent.x + Math.sin(timeSec * (ent.speed || 1.4)) * (ent.patrolDx || 0);
        const py = ent.y + Math.sin(timeSec * (ent.speed || 1.4)) * (ent.patrolDy || 0);
        if (p.x + p.w > px && p.x < px + ent.w && p.y + p.h >= py && p.y + p.h <= py + ent.h + 10) {
          p.y = py - p.h;
          p.vy = 0;
          p.grounded = true;
        }
      }
    } else {
      if (isSolidTileAt(level, p.x + 2, ny) || isSolidTileAt(level, p.x + p.w - 2, ny)) {
        p.y = (Math.floor(ny / level.tileSize) + 1) * level.tileSize;
        p.vy = 0;
      } else {
        p.y = ny;
      }
    }

    p.state = p.attackTimerMs > 0 ? 'attack' : !p.grounded ? (p.vy < 0 ? 'jump' : 'fall') : (Math.abs(p.vx) > 8 ? 'run' : 'idle');
  }

  // Collectibles pickup
  for (const ent of level.entities) {
    if (ent.kind !== 'coin' || p.collectedIds.includes(ent.id)) continue;
    if (p.x + p.w > ent.x && p.x < ent.x + ent.w && p.y + p.h > ent.y && p.y < ent.y + ent.h) {
      p.collectedIds.push(ent.id);
      p.score += 100;
      pickedCoin = true;
    }
  }

  return { next: p, jumped, attacked, pickedCoin };
}

/** Export Level to Tiled (.tmj JSON) format */
export function exportLevelToTiledTMJ(level: LevelProject, name = 'kroma_level'): string {
  const tmj = {
    compressionlevel: -1,
    height: level.rows,
    width: level.cols,
    infinite: false,
    orientation: 'orthogonal',
    renderorder: 'right-down',
    tiledversion: '1.10.2',
    tileheight: level.tileSize,
    tilewidth: level.tileSize,
    type: 'map',
    version: '1.10',
    layers: [
      {
        id: 1,
        name: 'Decor',
        type: 'tilelayer',
        width: level.cols,
        height: level.rows,
        opacity: 1,
        visible: true,
        x: 0,
        y: 0,
        data: level.decorTiles.map((t) => (t ? 49 : 0)),
      },
      {
        id: 2,
        name: 'Collision_AutoTile',
        type: 'tilelayer',
        width: level.cols,
        height: level.rows,
        opacity: 1,
        visible: true,
        x: 0,
        y: 0,
        data: level.tiles.map((t, idx) => {
          if (t !== 1) return t === 2 ? 48 : t ? 49 : 0;
          const x = idx % level.cols, y = Math.floor(idx / level.cols);
          return computeAutoTileBitmask(level.tiles, level.cols, level.rows, x, y, 1).blobIndex + 1;
        }),
      },
      {
        id: 3,
        name: 'Entities',
        type: 'objectgroup',
        opacity: 1,
        visible: true,
        x: 0,
        y: 0,
        objects: level.entities.map((e, i) => ({
          id: i + 1,
          name: e.name,
          type: e.kind,
          x: e.x,
          y: e.y,
          width: e.w,
          height: e.h,
          rotation: 0,
          visible: true,
          properties: (['patrolDx', 'patrolDy', 'speed'] as const).filter((k) => typeof e[k] === 'number').map((k) => ({ name: k, type: 'float', value: e[k] })),
        })),
      },
    ],
    // Image à côté de la carte : tiledSheet() la dessine (47 murs raccordés, 48 = traversante, 49 = décor).
    tilesets: [{ firstgid: 1, name: `${name}_tileset`, image: `${name}_tuiles.png`, imagewidth: level.tileSize * 8, imageheight: level.tileSize * 7, margin: 0, spacing: 0, tilewidth: level.tileSize, tileheight: level.tileSize, tilecount: 49, columns: 8, tiles: [{ id: 47, type: 'oneway' }, { id: 48, type: 'decor' }] }],
  };
  return JSON.stringify(tmj, null, 2);
}

/** Export Level to LDtk (.ldtk JSON) format */
export function exportLevelToLDtk(level: LevelProject, name = 'KromaWorld'): string {
  const ldtk = {
    __header__: { fileType: 'LDtk Project JSON', app: 'Kroma2D Studio v6.0', schema: '1.5.3' },
    jsonVersion: '1.5.3',
    defaultGridSize: level.tileSize,
    bgColor: level.bgColor,
    levels: [
      {
        identifier: name.replace(/[^a-zA-Z0-9_]/g, '_'),
        uid: 0,
        worldX: 0,
        worldY: 0,
        pxWid: level.cols * level.tileSize,
        pxHei: level.rows * level.tileSize,
        layerInstances: [
          {
            __identifier: 'AutoTiles',
            __type: 'IntGrid',
            __cWid: level.cols,
            __cHei: level.rows,
            __gridSize: level.tileSize,
            intGridCsv: level.tiles,
          },
          {
            __identifier: 'Entities',
            __type: 'Entities',
            __cWid: level.cols,
            __cHei: level.rows,
            __gridSize: level.tileSize,
            entityInstances: level.entities.map((e: LevelEntity) => ({
              __identifier: e.kind,
              px: [Math.round(e.x), Math.round(e.y)],
              width: e.w,
              height: e.h,
              fieldInstances: [{ __identifier: 'name', __value: e.name }],
            })),
          },
        ],
      },
    ],
  };
  return JSON.stringify(ldtk, null, 2);
}

export function exportLevelUniversalJSON(level: LevelProject, projectName: string): string {
  return JSON.stringify({ app: 'Kroma2D Studio v6.0', projectName, level }, null, 2);
}
