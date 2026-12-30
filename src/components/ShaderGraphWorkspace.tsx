import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Code2, Copy, Film, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { registerViewportCapture, useV5Store } from '../store/useV5Store';
import {
  PORT_COLORS,
  SHADER_NODE_CATALOG,
  SHADER_PRESETS,
  WebGL2ShaderRunner,
  exportShaderCode,
  getNodeDef,
} from '../engine/shaderGraph';
import { generateNormalMap } from '../engine/filters';
import { ShaderExportTarget, ShaderNodeKind } from '../types/v5';
import {
  BlenderSlider,
  ProButton,
  ProColorButton,
  ProIconButton,
  ProSection,
  ProSegmented,
  ProSelect,
  ProToggle,
} from './ui/ProControls';

const NODE_W = 164;

export const ShaderGraphWorkspace: React.FC = () => {
  const s = useStudioStore();
  const v5 = useV5Store();
  const graph = v5.shaderGraph;
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const runnerRef = useRef<WebGL2ShaderRunner | null>(null);
  const [compileErr, setCompileErr] = useState<string | null>(null);
  const [pan, setPan] = useState({ x: 24, y: 24 });
  const [zoom, setZoom] = useState(1);
  const [exportTarget, setExportTarget] = useState<ShaderExportTarget>('glsl');
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [addKind, setAddKind] = useState<ShaderNodeKind>('dissolve');
  const [connecting, setConnecting] = useState<{ fromNode: string; fromPort: string } | null>(null);
  const dragNodeRef = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number } | null>(null);
  const panDragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null);
  const mouseUvRef = useRef({ x: 0.5, y: 0.5 });

  useEffect(() => {
    const c = glCanvasRef.current;
    if (!c) return;
    const runner = new WebGL2ShaderRunner(c);
    runnerRef.current = runner;
    const unreg = registerViewportCapture('shader', () => c.toDataURL('image/png'));
    return () => { unreg(); runnerRef.current = null; };
  }, []);

  // Upload active sprite + normal map whenever project changes
  useEffect(() => {
    const comp = s.getCompositeFrame(s.activeFrameIndex);
    const nm = generateNormalMap(comp, 2.5);
    runnerRef.current?.uploadTextures(comp, nm);
  }, [s.canvasVersion, s.activeFrameIndex]);

  // Recompile WebGL2 GLSL whenever graph changes
  useEffect(() => {
    const r = runnerRef.current;
    if (!r) return;
    const ok = r.compile(graph);
    setCompileErr(ok ? null : (r.lastError || 'Erreur GLSL'));
  }, [graph]);

  // 60 FPS live GPU shader preview loop
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      runnerRef.current?.render((now - t0) / 1000, mouseUvRef.current.x, mouseUvRef.current.y);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const selectedNode = graph.nodes.find((n) => n.id === v5.selectedShaderNodeId) || null;
  const exportedCode = useMemo(() => exportShaderCode(graph, exportTarget), [graph, exportTarget]);

  const handleBakeShaderFrames = () => {
    const r = runnerRef.current;
    if (!r) return;
    const framesCount = 8;
    const out: ImageData[] = [];
    for (let i = 0; i < framesCount; i++) {
      r.render(i * 0.25, 0.5, 0.5);
      out.push(r.captureToImageData(s.width, s.height));
    }
    s.openFramesInNewTab(`Shader_${graph.activePreset}`, out, 10, 'animate');
    s.addToast(`Shader baké en ${framesCount} frames animées`, 'success');
  };

  const getPortPos = (nodeId: string, portId: string, isOutput: boolean) => {
    const n = graph.nodes.find((x) => x.id === nodeId);
    if (!n) return { x: 0, y: 0 };
    const def = getNodeDef(n.kind);
    const list = isOutput ? def.outputs : def.inputs;
    const idx = Math.max(0, list.findIndex((p) => p.id === portId));
    return {
      x: n.x + (isOutput ? NODE_W : 0),
      y: n.y + 34 + idx * 20,
    };
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181a]">
      {/* Top Bar */}
      <div className="h-[34px] bg-[#222225] border-b border-[#333338] px-2.5 flex items-center justify-between gap-2 shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-2 shrink-0">
          <Sparkles size={13} className="text-[#a1a1aa]" />
          <span className="text-[11px] font-semibold text-[#e4e4e7]">Shader Graph 2D (WebGL2 / GLSL)</span>
          <ProSelect
            compact className="w-40" value={graph.activePreset}
            options={Object.entries(SHADER_PRESETS).map(([k, v]) => ({ value: k, label: `Preset: ${v.name}` }))}
            onChange={(v) => v5.loadShaderPreset(v)}
          />
          <ProSelect
            compact className="w-40" value={addKind}
            options={SHADER_NODE_CATALOG.filter((n) => n.kind !== 'output').map((n) => ({ value: n.kind, label: `${n.category}: ${n.label}` }))}
            onChange={(v) => setAddKind(v as ShaderNodeKind)}
          />
          <ProButton compact onClick={() => v5.addShaderNode(addKind, 180 + Math.round(Math.random() * 140), 120 + Math.round(Math.random() * 120))}>
            <Plus size={11} /> Nœud
          </ProButton>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <ProButton compact active={showCode} onClick={() => setShowCode((v) => !v)}>
            <Code2 size={11} /> Code Shader
          </ProButton>
          <ProButton compact variant="primary" onClick={handleBakeShaderFrames}>
            <Film size={11} /> Baker → Frames
          </ProButton>
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        {/* Infinite Nodal Graph Editor Canvas */}
        <div
          className="flex-1 relative overflow-hidden bg-[#141416] select-none"
          style={{
            backgroundImage: 'radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)',
            backgroundSize: `${20 * zoom}px ${20 * zoom}px`,
            backgroundPosition: `${pan.x}px ${pan.y}px`,
          }}
          onWheel={(e) => setZoom((z) => Math.max(0.45, Math.min(1.8, z * (e.deltaY < 0 ? 1.08 : 0.92))))}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              setConnecting(null);
              panDragRef.current = { sx: e.clientX, sy: e.clientY, ox: pan.x, oy: pan.y };
              e.currentTarget.setPointerCapture(e.pointerId);
            }
          }}
          onPointerMove={(e) => {
            if (dragNodeRef.current) {
              const d = dragNodeRef.current;
              v5.moveShaderNode(d.id, Math.round(d.ox + (e.clientX - d.sx) / zoom), Math.round(d.oy + (e.clientY - d.sy) / zoom));
            } else if (panDragRef.current) {
              const d = panDragRef.current;
              setPan({ x: d.ox + (e.clientX - d.sx), y: d.oy + (e.clientY - d.sy) });
            }
          }}
          onPointerUp={() => { dragNodeRef.current = null; panDragRef.current = null; }}
        >
          <div style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: '0 0' }} className="absolute inset-0">
            {/* Cubic Bézier Wires */}
            <svg className="absolute inset-0 w-[3000px] h-[2000px] pointer-events-none overflow-visible">
              {graph.edges.map((edge) => {
                const a = getPortPos(edge.fromNode, edge.fromPort, true);
                const b = getPortPos(edge.toNode, edge.toPort, false);
                const dx = Math.max(40, Math.abs(b.x - a.x) * 0.55);
                const d = `M ${a.x} ${a.y} C ${a.x + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x} ${b.y}`;
                return (
                  <path
                    key={edge.id}
                    d={d}
                    fill="none"
                    stroke="#a1a1aa"
                    strokeWidth={2}
                    className="pointer-events-auto cursor-pointer hover:stroke-white"
                    onClick={() => v5.deleteShaderEdge(edge.id)}
                  />
                );
              })}
            </svg>

            {/* Nodes */}
            {graph.nodes.map((node) => {
              const def = getNodeDef(node.kind);
              const sel = node.id === v5.selectedShaderNodeId;
              return (
                <div
                  key={node.id}
                  style={{ left: node.x, top: node.y, width: NODE_W }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    v5.setSelectedShaderNodeId(node.id);
                    dragNodeRef.current = { id: node.id, sx: e.clientX, sy: e.clientY, ox: node.x, oy: node.y };
                  }}
                  className={`absolute rounded-[3px] bg-[#222225] border shadow-xl cursor-move ${
                    sel ? 'border-[#e4e4e7]' : 'border-[#3a3a40]'
                  }`}
                >
                  <div className="h-[22px] px-2 bg-[#2a2a2f] border-b border-[#333338] flex items-center justify-between text-[10px] font-semibold text-[#e4e4e7]">
                    <span className="truncate">{node.label}</span>
                    {node.kind !== 'output' && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => v5.deleteShaderNode(node.id)}
                        className="text-[#71717a] hover:text-[#f87171] cursor-pointer"
                      >
                        <Trash2 size={9} />
                      </button>
                    )}
                  </div>

                  <div className="p-2 flex justify-between gap-2 text-[9px] text-[#a1a1aa]">
                    <div className="space-y-1.5">
                      {def.inputs.map((inp) => (
                        <button
                          key={inp.id}
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => {
                            if (connecting) {
                              v5.connectShaderPorts(connecting.fromNode, connecting.fromPort, node.id, inp.id);
                              setConnecting(null);
                            }
                          }}
                          className="flex items-center gap-1 hover:text-white cursor-pointer"
                        >
                          <span className="w-2.5 h-2.5 rounded-full border border-[#18181a]" style={{ backgroundColor: PORT_COLORS[inp.type] }} />
                          <span>{inp.name}</span>
                        </button>
                      ))}
                    </div>

                    <div className="space-y-1.5 text-right">
                      {def.outputs.map((outp) => {
                        const isActiveOut = connecting?.fromNode === node.id && connecting?.fromPort === outp.id;
                        return (
                          <button
                            key={outp.id}
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => setConnecting({ fromNode: node.id, fromPort: outp.id })}
                            className={`flex items-center gap-1 justify-end cursor-pointer ${isActiveOut ? 'text-white font-semibold' : 'hover:text-white'}`}
                          >
                            <span>{outp.name}</span>
                            <span className="w-2.5 h-2.5 rounded-full border border-[#18181a]" style={{ backgroundColor: isActiveOut ? '#ffffff' : PORT_COLORS[outp.type] }} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="absolute bottom-2 left-2.5 px-2 py-0.5 rounded-[2px] bg-[#18181a]/90 border border-[#333338] text-[10px] text-[#71717a]">
            {connecting ? 'Cliquez sur une entrée pour connecter le câble...' : 'Cliquez sortie → entrée pour câbler · Cliquer un câble pour supprimer · Molette = Zoom'}
          </div>
        </div>

        {/* Right Live WebGL2 Preview + Node Inspector + Code Export */}
        <aside className="w-[300px] bg-[#1e1e21] border-l border-[#333338] flex flex-col overflow-y-auto shrink-0">
          <div className="p-3 border-b border-[#333338] space-y-2">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-[#71717a] font-semibold">
              <span>Aperçu GPU Temps Réel</span>
              <span className="font-mono text-[#a1a1aa]">{compileErr ? 'ERR' : 'WebGL2 60fps'}</span>
            </div>
            <div
              className="h-48 checker-bg border border-[#333338] rounded-[3px] flex items-center justify-center overflow-hidden"
              onPointerMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                mouseUvRef.current = { x: (e.clientX - r.left) / Math.max(1, r.width), y: (e.clientY - r.top) / Math.max(1, r.height) };
              }}
            >
              <canvas ref={glCanvasRef} width={256} height={256} className="w-44 h-44 pixelated" />
            </div>
            {compileErr && (
              <div className="p-1.5 rounded-[2px] bg-[#2f1d20] border border-[#5f2b31] text-[9px] font-mono text-[#fca5a5] break-words">
                {compileErr}
              </div>
            )}
          </div>

          {selectedNode && (
            <ProSection title={`Paramètres — ${selectedNode.label}`}>
              {Object.entries(selectedNode.params).length === 0 ? (
                <div className="text-[10px] text-[#71717a]">Aucun paramètre éditable sur ce nœud.</div>
              ) : (
                Object.entries(selectedNode.params).map(([k, val]) => {
                  if (typeof val === 'boolean') {
                    return <ProToggle key={k} compact checked={val} onChange={(nv) => v5.updateShaderNodeParams(selectedNode.id, { [k]: nv })} label={k} />;
                  }
                  if (typeof val === 'number') {
                    const max = k === 'pixels' ? 128 : k === 'scanlines' ? 140 : k === 'scale' || k === 'freq' ? 24 : 5;
                    const step = max <= 5 ? 0.02 : 1;
                    return <BlenderSlider key={k} compact label={k} value={Number(val.toFixed(2))} min={0} max={max} step={step} onChange={(nv) => v5.updateShaderNodeParams(selectedNode.id, { [k]: nv })} />;
                  }
                  if (typeof val === 'string' && val.startsWith('#')) {
                    return (
                      <div key={k} className="flex items-center justify-between text-[10px] text-[#a1a1aa]">
                        <span>{k}</span>
                        <ProColorButton value={val} onChange={(nv) => v5.updateShaderNodeParams(selectedNode.id, { [k]: nv })} size={18} />
                      </div>
                    );
                  }
                  return (
                    <div key={k} className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="text-[#a1a1aa]">{k}</span>
                      <input
                        value={String(val)}
                        onChange={(e) => v5.updateShaderNodeParams(selectedNode.id, { [k]: e.target.value })}
                        className="w-28 h-[20px] px-1.5 bg-[#151517] border border-[#333338] rounded-[2px] text-[10px] outline-none"
                      />
                    </div>
                  );
                })
              )}
            </ProSection>
          )}

          {showCode && (
            <ProSection title="Export Code Shader">
              <div className="flex items-center gap-1">
                <ProSegmented
                  compact
                  className="flex-1"
                  value={exportTarget}
                  options={[
                    { value: 'glsl', label: 'GLSL' },
                    { value: 'godot', label: 'Godot' },
                    { value: 'unity', label: 'Unity' },
                    { value: 'pygame', label: 'Py' },
                  ]}
                  onChange={(v) => setExportTarget(v)}
                />
                <ProIconButton
                  size="sm"
                  onClick={() => {
                    navigator.clipboard.writeText(exportedCode);
                    setCopied(true);
                    s.addToast(`Shader ${exportTarget.toUpperCase()} copié`, 'success');
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? <Check size={11} /> : <Copy size={11} />}
                </ProIconButton>
              </div>
              <pre className="max-h-48 overflow-auto p-2 rounded-[2px] bg-[#151517] border border-[#333338] text-[9px] font-mono text-[#d4d4d8]">
                {exportedCode}
              </pre>
            </ProSection>
          )}
        </aside>
      </div>
    </div>
  );
};
