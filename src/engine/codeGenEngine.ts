import { AnimationTag, FrameCollisionData } from '../types/studio';

export type CodeGenTarget = 'unity' | 'godot' | 'phaser' | 'pygame';

export interface CodeGenInput {
  projectName: string;
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  frameIds: string[];
  tags: AnimationTag[];
  frameCollisions: Record<string, FrameCollisionData>;
}

function safeIdent(name: string): string {
  const clean = name.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^_+/, '');
  return clean ? (clean[0].match(/\d/) ? `Sprite_${clean}` : clean) : 'KromaSprite';
}

export function generateIntegrationCode(target: CodeGenTarget, data: CodeGenInput): string {
  const base = safeIdent(data.projectName);
  const fileBase = data.projectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'asset';
  const tags = data.tags.length > 0 ? data.tags : [{ id: 'default', name: 'Idle', from: 0, to: Math.max(0, data.frameCount - 1), color: '#a1a1aa', direction: 'forward' as const }];

  const firstFrameCol = data.frameIds.length > 0 ? data.frameCollisions[data.frameIds[0]] : undefined;
  const sockets = firstFrameCol?.sockets || [];
  const hitboxes = firstFrameCol?.boxes.filter((b) => b.kind === 'hitbox') || [];

  if (target === 'unity') {
    const tagEnums = tags.map((t) => `        ${safeIdent(t.name)}`).join(',\n');
    const tagCases = tags.map((t) => `            AnimState.${safeIdent(t.name)} => (${t.from}, ${t.to}),`).join('\n');
    const sockLines = sockets.map((sk) => `        ["${sk.name}"] = new Vector2(${sk.x}f, ${sk.y}f),`).join('\n');
    const hitLines = hitboxes.map((b) => `        new Rect(${b.x}f, ${b.y}f, ${b.w}f, ${b.h}f),`).join('\n');

    return `// Généré automatiquement par Kroma2D Studio v4.0
using System.Collections.Generic;
using UnityEngine;

public class ${base}Controller : MonoBehaviour
{
    public SpriteRenderer spriteRenderer;
    public Sprite[] frames; // Importer ${fileBase}_sheet.png (${data.width}x${data.height})
    public float fps = ${data.fps}f;

    public enum AnimState
    {
${tagEnums}
    }

    public AnimState currentState = AnimState.${safeIdent(tags[0].name)};
    private float timer;
    private int currentFrame;

    public static readonly Dictionary<string, Vector2> Sockets = new()
    {
${sockLines || '        // Aucun socket défini'}
    };

    public static readonly Rect[] ActiveHitboxes = new[]
    {
${hitLines || '        // Aucune hitbox définie'}
    };

    void Update()
    {
        if (frames == null || frames.Length == 0) return;
        var (from, to) = currentState switch
        {
${tagCases}
            _ => (0, frames.Length - 1)
        };
        timer += Time.deltaTime;
        if (timer >= 1f / Mathf.Max(1f, fps))
        {
            timer = 0f;
            currentFrame = (currentFrame < from || currentFrame >= to) ? from : currentFrame + 1;
            spriteRenderer.sprite = frames[Mathf.Clamp(currentFrame, 0, frames.Length - 1)];
        }
    }
}
`;
  }

  if (target === 'godot') {
    const animLines = tags
      .map((t) => `\t"${t.name.toLowerCase()}": {"from": ${t.from}, "to": ${t.to}, "fps": ${data.fps}},`)
      .join('\n');
    const sockLines = sockets.map((sk) => `\t"${sk.name}": Vector2(${sk.x}, ${sk.y}),`).join('\n');
    const boxLines = hitboxes.map((b) => `\tRect2(${b.x}, ${b.y}, ${b.w}, ${b.h}),`).join('\n');

    return `# Généré automatiquement par Kroma2D Studio v4.0 (Godot 4 GDScript)
extends AnimatedSprite2D
class_name ${base}

const SHEET_PATH := "res://${fileBase}_sheet.png"
const FRAME_SIZE := Vector2i(${data.width}, ${data.height})
const ANIM_TAGS := {
${animLines}
}

const SOCKETS := {
${sockLines || '\t# Aucun socket défini'}
}

const HITBOXES := [
${boxLines || '\t# Aucune hitbox définie'}
]

func play_tag(tag_name: String) -> void:
\tif sprite_frames and sprite_frames.has_animation(tag_name):
\t\tplay(tag_name)

func get_socket_world(socket_name: String) -> Vector2:
\treturn global_position + SOCKETS.get(socket_name, Vector2.ZERO)
`;
  }

  if (target === 'phaser') {
    const animBlocks = tags
      .map(
        (t) => `    this.anims.create({
      key: '${t.name.toLowerCase()}',
      frames: this.anims.generateFrameNames('${fileBase}', { start: ${t.from}, end: ${t.to}, zeroPad: 2, prefix: '${fileBase}_', suffix: '.png' }),
      frameRate: ${data.fps},
      repeat: -1,
    });`
      )
      .join('\n\n');

    return `// Généré automatiquement par Kroma2D Studio v4.0 (Phaser 3 / TypeScript)
export const ${base}Meta = {
  size: { w: ${data.width}, h: ${data.height} },
  fps: ${data.fps},
  sockets: ${JSON.stringify(sockets)},
  hitboxes: ${JSON.stringify(hitboxes)},
} as const;

export function preload${base}(scene: Phaser.Scene) {
  scene.load.atlas('${fileBase}', '${fileBase}_sheet.png', '${fileBase}_sheet_phaser3.json');
}

export function create${base}Anims(scene: Phaser.Scene) {
  scene.anims.createFromAseprite('${fileBase}');
${animBlocks}
}
`;
  }

  // Python Pygame
  const pyTags = tags.map((t) => `    "${t.name.toLowerCase()}": (${t.from}, ${t.to}),`).join('\n');
  const pySocks = sockets.map((sk) => `    "${sk.name}": (${sk.x}, ${sk.y}),`).join('\n');
  const pyBoxes = hitboxes.map((b) => `    pygame.Rect(${b.x}, ${b.y}, ${b.w}, ${b.h}),`).join('\n');

  return `# Généré automatiquement par Kroma2D Studio v4.0 (Python / Pygame)
import pygame

FRAME_W, FRAME_H = ${data.width}, ${data.height}
FPS = ${data.fps}
ANIM_TAGS = {
${pyTags}
}
SOCKETS = {
${pySocks || '    # Aucun socket défini'}
}
HITBOXES = [
${pyBoxes || '    # Aucune hitbox définie'}
]

def load_frames(sheet_path="${fileBase}_sheet.png"):
    sheet = pygame.image.load(sheet_path).convert_alpha()
    frames = []
    cols = max(1, sheet.get_width() // FRAME_W)
    for i in range(${data.frameCount}):
        rect = pygame.Rect((i % cols) * FRAME_W, (i // cols) * FRAME_H, FRAME_W, FRAME_H)
        frames.append(sheet.subsurface(rect).copy())
    return frames
`;
}
