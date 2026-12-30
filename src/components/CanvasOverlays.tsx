import { makeSnapper } from '../engine/perspectiveTools';
import { useApexStore } from '../store/useApexStore';
import React, { useRef } from 'react';
import { celKey, useStudioStore } from '../store/useStudioStore';
import { VectorAnchor } from '../types/studio';

/** Interactive SVG Overlay rendered directly over the sprite canvas for Hitboxes/Sockets & Vector Bézier Pen */
export const CanvasOverlays: React.FC<{ width: number; height: number; zoom: number }> = ({ width, height, zoom }) => {
  const s = useStudioStore();
  const dragBoxRef = useRef<{ mode: 'draw' | 'move'; id?: string; sx: number; sy: number; ox?: number; oy?: number } | null>(null);
  const dragVecPtRef = useRef<{ shapeId: string; idx: number; kind: 'anchor' | 'c1' | 'c2' } | null>(null);

  const frame = s.frames[s.activeFrameIndex];
  const fId = frame?.id || '';
  const col = s.frameCollisions[fId] || { boxes: [], sockets: [] };
  const vKey = celKey(fId, s.activeLayerId);
  const vShapes = s.vectorShapes[vKey] || [];

  if (s.drawSubMode === 'pixel') return null;

  const toCanvasPx = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(width, ((e.clientX - rect.left) / Math.max(1, rect.width)) * width)),
      y: Math.max(0, Math.min(height, ((e.clientY - rect.top) / Math.max(1, rect.height)) * height)),
    };
  };

  // --- HITBOX / HURTBOX / COLLIDER / SOCKET MODE ---
  if (s.drawSubMode === 'hitbox') {
    const colorMap = {
      hitbox: { stroke: '#ef4444', fill: 'rgba(239,68,68,0.18)' },
      hurtbox: { stroke: '#22c55e', fill: 'rgba(34,197,94,0.18)' },
      collider: { stroke: '#e4e4e7', fill: 'rgba(228,228,231,0.15)' },
    };

    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="absolute inset-0 w-full h-full z-20 cursor-crosshair"
        onPointerDown={(e) => {
          e.stopPropagation();
          const p = toCanvasPx(e);
          const px = Math.round(p.x);
          const py = Math.round(p.y);
          if (s.activeCollisionKind === 'socket') {
            s.addSocket({ name: `socket_${col.sockets.length + 1}`, x: px, y: py });
            return;
          }
          const id = s.addCollisionBox({
            kind: s.activeCollisionKind,
            name: `${s.activeCollisionKind}_${col.boxes.length + 1}`,
            x: px,
            y: py,
            w: 1,
            h: 1,
          });
          dragBoxRef.current = { mode: 'draw', id, sx: px, sy: py };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = dragBoxRef.current;
          if (!d || !d.id) return;
          const p = toCanvasPx(e);
          const px = Math.round(p.x);
          const py = Math.round(p.y);
          if (d.mode === 'draw') {
            const x = Math.min(d.sx, px);
            const y = Math.min(d.sy, py);
            const w = Math.max(1, Math.abs(px - d.sx));
            const h = Math.max(1, Math.abs(py - d.sy));
            s.updateCollisionBox(d.id, { x, y, w, h });
          } else {
            s.updateCollisionBox(d.id, { x: (d.ox || 0) + (px - d.sx), y: (d.oy || 0) + (py - d.sy) });
          }
        }}
        onPointerUp={() => { dragBoxRef.current = null; }}
      >
        {col.boxes.map((b) => {
          const c = colorMap[b.kind];
          const sel = b.id === s.selectedCollisionId;
          return (
            <g key={b.id}>
              <rect
                x={b.x}
                y={b.y}
                width={b.w}
                height={b.h}
                fill={c.fill}
                stroke={sel ? '#ffffff' : c.stroke}
                strokeWidth={Math.max(0.25, 1.4 / Math.max(1, zoom))}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const rect = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                  const px = Math.round(((e.clientX - rect.left) / Math.max(1, rect.width)) * width);
                  const py = Math.round(((e.clientY - rect.top) / Math.max(1, rect.height)) * height);
                  s.setSelectedCollisionId(b.id);
                  dragBoxRef.current = { mode: 'move', id: b.id, sx: px, sy: py, ox: b.x, oy: b.y };
                  e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId);
                }}
              />
            </g>
          );
        })}

        {col.sockets.map((sk) => {
          const sel = sk.id === s.selectedCollisionId;
          const r = Math.max(0.5, 2.2 / Math.max(1, zoom / 4));
          return (
            <g key={sk.id} onPointerDown={(e) => { e.stopPropagation(); s.setSelectedCollisionId(sk.id); }}>
              <line x1={sk.x - r * 2} y1={sk.y} x2={sk.x + r * 2} y2={sk.y} stroke={sel ? '#ffffff' : '#facc15'} strokeWidth={r * 0.45} />
              <line x1={sk.x} y1={sk.y - r * 2} x2={sk.x} y2={sk.y + r * 2} stroke={sel ? '#ffffff' : '#facc15'} strokeWidth={r * 0.45} />
              <circle cx={sk.x} cy={sk.y} r={r * 0.7} fill="#18181a" stroke="#facc15" strokeWidth={r * 0.35} />
            </g>
          );
        })}
      </svg>
    );
  }

  // --- VECTOR BÉZIER PEN MODE ---
  const buildSvgD = (pts: VectorAnchor[], closed: boolean) => {
    if (pts.length === 0) return '';
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[i - 1];
      const p1 = pts[i];
      d += ` C ${p0.cx2} ${p0.cy2}, ${p1.cx1} ${p1.cy1}, ${p1.x} ${p1.y}`;
    }
    if (closed && pts.length > 1) {
      const last = pts[pts.length - 1];
      const first = pts[0];
      d += ` C ${last.cx2} ${last.cy2}, ${first.cx1} ${first.cy1}, ${first.x} ${first.y} Z`;
    }
    return d;
  };

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="absolute inset-0 w-full h-full z-20 cursor-crosshair"
      onPointerDown={(e) => {
        e.stopPropagation();
        let p = toCanvasPx(e);
        const open = vShapes.find((sh) => sh.id === s.selectedVectorShapeId && !sh.closed && sh.kind === 'path'), prev = open?.points[open.points.length - 1];
        if (prev && !e.altKey) p = makeSnapper(useApexStore.getState().guides, prev, width, height)(p); // la plume suit les guides (Alt : libre)
        const anchor: VectorAnchor = { x: p.x, y: p.y, cx1: p.x, cy1: p.y, cx2: p.x, cy2: p.y };
        const sel = vShapes.find((sh) => sh.id === s.selectedVectorShapeId && !sh.closed && sh.kind === 'path');
        if (sel) {
          s.updateVectorShape(sel.id, { points: [...sel.points, anchor] });
        } else {
          s.addVectorShape({
            kind: 'path',
            points: [anchor],
            closed: false,
            strokeColor: s.vectorStrokeColor,
            strokeWidth: s.vectorStrokeWidth,
            fillColor: s.vectorFillColor,
            fillEnabled: s.vectorFillEnabled,
          });
        }
      }}
      onPointerMove={(e) => {
        const d = dragVecPtRef.current;
        if (!d) return;
        const p = toCanvasPx(e);
        const sh = vShapes.find((x) => x.id === d.shapeId);
        if (!sh) return;
        const nextPts = sh.points.map((pt, idx) => {
          if (idx !== d.idx) return pt;
          if (d.kind === 'anchor') {
            const dx = p.x - pt.x, dy = p.y - pt.y;
            return { x: p.x, y: p.y, cx1: pt.cx1 + dx, cy1: pt.cy1 + dy, cx2: pt.cx2 + dx, cy2: pt.cy2 + dy };
          }
          if (d.kind === 'c1') return { ...pt, cx1: p.x, cy1: p.y };
          return { ...pt, cx2: p.x, cy2: p.y };
        });
        s.updateVectorShape(d.shapeId, { points: nextPts });
      }}
      onPointerUp={() => { dragVecPtRef.current = null; }}
    >
      {vShapes.map((sh) => {
        const sel = sh.id === s.selectedVectorShapeId;
        const sw = Math.max(0.25, sh.strokeWidth * 0.65);
        return (
          <g key={sh.id}>
            <path
              d={buildSvgD(sh.points, sh.closed)}
              fill={sh.fillEnabled && sh.closed ? sh.fillColor : 'none'}
              stroke={sh.strokeColor}
              strokeWidth={sw}
              strokeLinecap="round"
              strokeLinejoin="round"
              onPointerDown={(e) => { e.stopPropagation(); s.setSelectedVectorShapeId(sh.id); }}
            />
            {sel && sh.points.map((pt, idx) => {
              const hr = Math.max(0.45, 3.2 / Math.max(1, zoom * 0.45));
              return (
                <g key={idx}>
                  <line x1={pt.x} y1={pt.y} x2={pt.cx1} y2={pt.cy1} stroke="#a1a1aa" strokeWidth={hr * 0.25} />
                  <line x1={pt.x} y1={pt.y} x2={pt.cx2} y2={pt.cy2} stroke="#a1a1aa" strokeWidth={hr * 0.25} />
                  <circle
                    cx={pt.cx1} cy={pt.cy1} r={hr * 0.6} fill="#71717a"
                    onPointerDown={(e) => { e.stopPropagation(); dragVecPtRef.current = { shapeId: sh.id, idx, kind: 'c1' }; e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId); }}
                  />
                  <circle
                    cx={pt.cx2} cy={pt.cy2} r={hr * 0.6} fill="#71717a"
                    onPointerDown={(e) => { e.stopPropagation(); dragVecPtRef.current = { shapeId: sh.id, idx, kind: 'c2' }; e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId); }}
                  />
                  <rect
                    x={pt.x - hr * 0.65} y={pt.y - hr * 0.65} width={hr * 1.3} height={hr * 1.3} fill="#e4e4e7" stroke="#18181a" strokeWidth={hr * 0.2}
                    onPointerDown={(e) => { e.stopPropagation(); dragVecPtRef.current = { shapeId: sh.id, idx, kind: 'anchor' }; e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId); }}
                  />
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
};
