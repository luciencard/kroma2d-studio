import React, { useEffect, useMemo, useState } from 'react';
import { Code2, Play, Plus, Save, Terminal, Trash2 } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { BUILTIN_SCRIPTS, executeKromaScript } from '../engine/scriptEngine';
import { applyAutoOutline, applyPaletteSwap } from '../engine/filters';
import {
  cloneImageData,
  createBlankImageData,
  drawEllipsePixels,
  drawLinePixels,
  drawRectPixels,
  hexToRgba,
  imageDataToDataURL,
} from '../engine/pixelOps';
import { generateParticleSpriteFrames } from '../engine/sceneRenderer';
import { LocalPluginRecord } from '../types/studio';
import { ProButton, ProIconButton } from './ui/ProControls';

/** Minimal monochrome neutral syntax highlighter (zero neon colors) */
function highlightMonochrome(code: string): React.ReactNode[] {
  const regex = /(\/\/[^\n]*|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|\b(?:const|let|var|function|return|for|if|else|while|true|false|null|interface|type|new)\b|\b\d+(?:\.\d+)?\b)/g;
  const out: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = regex.exec(code)) !== null) {
    if (m.index > last) out.push(<span key={key++}>{code.slice(last, m.index)}</span>);
    const tok = m[0];
    if (tok.startsWith('//')) out.push(<span key={key++} className="text-[#62626b] italic">{tok}</span>);
    else if (tok.startsWith("'") || tok.startsWith('"') || tok.startsWith('`')) out.push(<span key={key++} className="text-[#d4d4d8]">{tok}</span>);
    else if (/^\d/.test(tok)) out.push(<span key={key++} className="text-[#a1a1aa]">{tok}</span>);
    else out.push(<span key={key++} className="text-[#ffffff] font-semibold">{tok}</span>);
    last = m.index + tok.length;
  }
  if (last < code.length) out.push(<span key={key++}>{code.slice(last)}</span>);
  return out;
}

export const ScriptStudioWorkspace: React.FC = () => {
  const s = useStudioStore();
  const [plugins, setPlugins] = useState<LocalPluginRecord[]>([]);
  const [activeName, setActiveName] = useState(BUILTIN_SCRIPTS[0].name);
  const [code, setCode] = useState(BUILTIN_SCRIPTS[0].code);
  const [logs, setLogs] = useState<{ text: string; type: 'log' | 'ok' | 'err' }[]>([]);
  const [lastDuration, setLastDuration] = useState<number | null>(null);

  useEffect(() => {
    window.kromaAPI?.listPlugins().then(setPlugins).catch(() => {});
  }, []);

  const lineCount = useMemo(() => code.split('\n').length, [code]);
  const previewUrl = useMemo(() => {
    try { return imageDataToDataURL(s.getCompositeFrame(s.activeFrameIndex), 4); } catch { return ''; }
  }, [s.canvasVersion, s.activeFrameIndex]);

  const handleRun = () => {
    const work = cloneImageData(s.getActiveCel() || createBlankImageData(s.width, s.height));
    const res = executeKromaScript(code, {
      width: work.width,
      height: work.height,
      frameCount: s.frames.length,
      activeFrameIndex: s.activeFrameIndex,
      setPixel: (x, y, hex) => {
        const px = Math.floor(x), py = Math.floor(y);
        if (px < 0 || py < 0 || px >= work.width || py >= work.height) return;
        const i = (py * work.width + px) * 4;
        const c = hexToRgba(hex, 255);
        work.data[i] = c.r; work.data[i + 1] = c.g; work.data[i + 2] = c.b; work.data[i + 3] = c.a;
      },
      getPixel: (x, y) => {
        const px = Math.floor(x), py = Math.floor(y);
        if (px < 0 || py < 0 || px >= work.width || py >= work.height) return '#000000';
        const i = (py * work.width + px) * 4;
        return `#${work.data[i].toString(16).padStart(2, '0')}${work.data[i + 1].toString(16).padStart(2, '0')}${work.data[i + 2].toString(16).padStart(2, '0')}`;
      },
      clear: (hex) => {
        if (!hex) { work.data.fill(0); return; }
        const c = hexToRgba(hex, 255);
        for (let i = 0; i < work.data.length; i += 4) { work.data[i] = c.r; work.data[i + 1] = c.g; work.data[i + 2] = c.b; work.data[i + 3] = c.a; }
      },
      drawLine: (x0, y0, x1, y1, hex, sz = 1) => drawLinePixels(work, x0, y0, x1, y1, hexToRgba(hex, 255), { size: sz, shape: 'square' }),
      drawRect: (x, y, w, h, hex, filled = true) => drawRectPixels(work, x, y, x + w, y + h, hexToRgba(hex, 255), filled, { size: 1, shape: 'square' }),
      drawEllipse: (cx, cy, rx, ry, hex, filled = true) => drawEllipsePixels(work, cx - rx, cy - ry, cx + rx, cy + ry, hexToRgba(hex, 255), filled, { size: 1, shape: 'square' }),
      applyOutline: (hex = '#0a0a0c', th = 1) => {
        const out = applyAutoOutline(work, hexToRgba(hex, 255), th === 2 ? 2 : 1, 4, false);
        work.data.set(out.data);
      },
      paletteSwap: (fromHex, toHex, tol = 12) => {
        const out = applyPaletteSwap(work, [{ from: fromHex, to: toHex }], tol);
        work.data.set(out.data);
      },
      addFrame: (dup) => useStudioStore.getState().addFrame(dup),
      selectFrame: (idx) => useStudioStore.getState().setActiveFrameIndex(idx),
      generateParticles: (preset, color = '#e4e4e7', frames = 8) => {
        const seq = generateParticleSpriteFrames({ preset, width: work.width, height: work.height, frames, color });
        useStudioStore.getState().openFramesInNewTab(`FX_${preset}`, seq, 10, 'animate');
      },
      addHitbox: (name, x, y, w, h) => useStudioStore.getState().addCollisionBox({ kind: 'hitbox', name, x, y, w, h }),
    });

    setLastDuration(res.durationMs);
    if (res.ok) {
      s.commitActiveCel(work, `Script: ${activeName}`);
      setLogs([
        ...res.logs.map((text) => ({ text, type: 'log' as const })),
        { text: `Exécution terminée en ${res.durationMs}ms`, type: 'ok' as const },
      ]);
      s.addToast(`Script exécuté (${res.durationMs}ms)`, 'success');
    } else {
      setLogs([
        ...res.logs.map((text) => ({ text, type: 'log' as const })),
        { text: `Erreur: ${res.error}`, type: 'err' as const },
      ]);
      s.addToast('Erreur dans le script', 'error');
    }
  };

  const handleSavePlugin = async () => {
    const rec: LocalPluginRecord = {
      id: `plugin-${Date.now()}`,
      name: activeName.trim() || 'Plugin Perso',
      description: 'Plugin local Kroma2D',
      code,
      createdAt: Date.now(),
    };
    if (window.kromaAPI) {
      await window.kromaAPI.savePlugin(rec);
      const list = await window.kromaAPI.listPlugins();
      setPlugins(list);
    } else {
      setPlugins((p) => [rec, ...p]);
    }
    s.addToast(`Plugin "${rec.name}" sauvegardé`, 'success');
  };

  const handleDeletePlugin = async (id: string) => {
    if (window.kromaAPI) {
      await window.kromaAPI.deletePlugin(id);
      setPlugins(await window.kromaAPI.listPlugins());
    } else {
      setPlugins((p) => p.filter((x) => x.id !== id));
    }
  };

  return (
    <div className="flex flex-1 min-h-0 bg-[#18181a]">
      {/* Left Scripts & Plugins List */}
      <aside className="w-[220px] bg-[#1e1e21] border-r border-[#333338] flex flex-col shrink-0">
        <div className="h-[32px] px-2.5 bg-[#222225] border-b border-[#333338] flex items-center justify-between">
          <span className="text-[11px] font-semibold text-[#e4e4e7] flex items-center gap-1.5"><Code2 size={12} /> Scripts</span>
          <ProIconButton size="sm" onClick={() => { setActiveName('Nouveau Script'); setCode('// API: kroma.width, kroma.setPixel, kroma.fbm2D...\nkroma.log("Prêt");'); }} title="Nouveau script">
            <Plus size={11} />
          </ProIconButton>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-3">
          <div>
            <div className="text-[9px] uppercase tracking-wider text-[#71717a] px-1 mb-1 font-semibold">Exemples Intégrés</div>
            <div className="space-y-0.5">
              {BUILTIN_SCRIPTS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => { setActiveName(p.name); setCode(p.code); }}
                  className="w-full text-left px-2 py-1.5 rounded-[2px] hover:bg-[#2a2a2e] cursor-pointer"
                >
                  <div className="text-[11px] text-[#e4e4e7] truncate">{p.name}</div>
                  <div className="text-[9px] text-[#71717a] truncate">{p.description}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[9px] uppercase tracking-wider text-[#71717a] px-1 mb-1 font-semibold">Plugins Locaux ({plugins.length})</div>
            {plugins.length === 0 ? (
              <div className="text-[10px] text-[#71717a] px-1">Aucun plugin sauvegardé.</div>
            ) : (
              <div className="space-y-0.5">
                {plugins.map((pl) => (
                  <div key={pl.id} className="flex items-center justify-between px-2 py-1 rounded-[2px] hover:bg-[#2a2a2e]">
                    <button type="button" onClick={() => { setActiveName(pl.name); setCode(pl.code); }} className="text-[11px] text-[#d4d4d8] truncate flex-1 text-left cursor-pointer">
                      {pl.name}
                    </button>
                    <ProIconButton size="sm" onClick={() => handleDeletePlugin(pl.id)} className="hover:text-[#f87171]"><Trash2 size={10} /></ProIconButton>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Center Code Editor */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="h-[32px] px-2.5 bg-[#222225] border-b border-[#333338] flex items-center justify-between gap-2">
          <input
            value={activeName}
            onChange={(e) => setActiveName(e.target.value)}
            className="bg-[#151517] border border-[#333338] rounded-[2px] px-2 h-[22px] text-[11px] text-[#e4e4e7] outline-none w-56"
          />
          <div className="flex items-center gap-1.5">
            {lastDuration !== null && <span className="text-[10px] font-mono text-[#71717a]">{lastDuration}ms</span>}
            <ProButton compact onClick={handleSavePlugin}><Save size={11} /> Sauver Plugin</ProButton>
            <ProButton compact variant="primary" onClick={handleRun}><Play size={11} /> Exécuter (Ctrl+Enter)</ProButton>
          </div>
        </div>

        <div className="flex-1 flex min-h-0 bg-[#151517] relative overflow-auto font-mono text-[12px] leading-[20px]">
          <div className="w-10 py-3 px-2 bg-[#18181a] border-r border-[#2a2a2e] text-right text-[10px] text-[#62626b] select-none shrink-0">
            {Array.from({ length: lineCount }, (_, i) => <div key={i}>{i + 1}</div>)}
          </div>
          <div className="relative flex-1 min-h-full">
            <pre
              aria-hidden
              className="p-3 m-0 pointer-events-none whitespace-pre-wrap break-words text-[#a1a1aa]"
            >
              {highlightMonochrome(code)}
              {'\n'}
            </pre>
            <textarea
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); handleRun(); } }}
              spellCheck={false}
              className="absolute inset-0 w-full h-full p-3 bg-transparent text-transparent caret-[#e4e4e7] resize-none outline-none whitespace-pre-wrap break-words"
            />
          </div>
        </div>
      </div>

      {/* Right Preview + Console */}
      <aside className="w-[260px] bg-[#1e1e21] border-l border-[#333338] flex flex-col shrink-0">
        <div className="p-3 border-b border-[#333338]">
          <div className="text-[10px] uppercase tracking-wider text-[#71717a] mb-1.5 font-semibold">Aperçu Sprite ({s.width}×{s.height})</div>
          <div className="h-36 rounded-[3px] checker-bg border border-[#333338] flex items-center justify-center">
            {previewUrl && <img src={previewUrl} alt="preview" className="max-w-full max-h-28 pixelated object-contain" />}
          </div>
        </div>

        <div className="h-[26px] px-2.5 bg-[#222225] border-b border-[#333338] flex items-center justify-between text-[10px] text-[#a1a1aa] font-semibold">
          <span className="flex items-center gap-1.5"><Terminal size={11} /> Console</span>
          <button type="button" onClick={() => setLogs([])} className="text-[#71717a] hover:text-white cursor-pointer">Vider</button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1 font-mono text-[10px]">
          {logs.length === 0 ? (
            <div className="text-[#71717a] font-sans text-[11px] py-4 text-center">Cliquez sur Exécuter pour tester votre script.</div>
          ) : (
            logs.map((l, i) => (
              <div key={i} className={`px-1.5 py-1 rounded-[2px] border ${l.type === 'err' ? 'bg-[#2f1d20] border-[#5f2b31] text-[#fca5a5]' : l.type === 'ok' ? 'bg-[#1f2f24] border-[#33553c] text-[#86efac]' : 'bg-[#18181a] border-[#2a2a2e] text-[#d4d4d8]'}`}>
                {l.text}
              </div>
            ))
          )}
        </div>

        <div className="p-2 border-t border-[#333338] bg-[#18181a] text-[9px] font-mono text-[#71717a] leading-relaxed">
          API: width, height, setPixel, getPixel, clear, drawLine, drawRect, drawEllipse, noise2D, fbm2D, applyOutline, paletteSwap, addFrame, addHitbox, log
        </div>
      </aside>
    </div>
  );
};
