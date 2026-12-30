import React, { useEffect, useRef } from 'react';
import { Activity } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import { useV5Store } from '../store/useV5Store';

export const StatusBar: React.FC = () => {
  const s = useStudioStore();
  const v5 = useV5Store();
  const tel = v5.telemetry;
  const activeLayer = s.layers.find((l) => l.id === s.activeLayerId);
  const fpsAccRef = useRef({ frames: 0, last: performance.now() });

  // Live 60 FPS & RAM/GPU Telemetry Monitor
  useEffect(() => {
    if (!tel.enabled) return;
    let raf = 0;
    const tick = (now: number) => {
      fpsAccRef.current.frames++;
      const elapsed = now - fpsAccRef.current.last;
      if (elapsed >= 750) {
        const fps = Math.round((fpsAccRef.current.frames * 1000) / elapsed);
        const frameTimeMs = Number((elapsed / Math.max(1, fpsAccRef.current.frames)).toFixed(1));
        fpsAccRef.current = { frames: 0, last: now };
        const perfMem = (performance as any).memory;
        const fallbackRam = perfMem ? Math.round(perfMem.usedJSHeapSize / (1024 * 1024)) : 0;
        useV5Store.getState().updateTelemetry({
          fps,
          frameTimeMs,
          ...(fallbackRam > 0 ? { ramMb: fallbackRam } : {}),
          gpuCacheCount: s.frames.length * s.layers.length,
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    const memTimer = window.setInterval(() => {
      window.kromaAPI?.getSystemMemory().then((m) => {
        if (m?.rssMb) useV5Store.getState().updateTelemetry({ ramMb: m.rssMb });
      }).catch(() => {});
    }, 3000);

    return () => { cancelAnimationFrame(raf); window.clearInterval(memTimer); };
  }, [tel.enabled, s.frames.length, s.layers.length]);

  const activeLights = (s.sceneProject.lights || []).filter((l) => l.enabled).length;

  return (
    <footer className="h-[22px] bg-[#1e1e21] border-t border-[#333338] px-2.5 flex items-center justify-between text-[10px] text-[#a1a1aa] select-none shrink-0 font-mono">
      <div className="flex items-center gap-3 truncate">
        <span className="text-[#e4e4e7] font-sans font-medium truncate max-w-[160px]">
          {s.projectName}
        </span>
        <span className="text-[#71717a]">|</span>
        <span>{s.width}×{s.height}px</span>
        <span>{Math.round(s.zoom * 100)}%</span>
        <span>F{s.activeFrameIndex + 1}/{s.frames.length}</span>
        {activeLayer && (
          <span className="text-[#71717a] font-sans truncate max-w-[150px]">
            {s.editingMaskLayerId ? `Masque: ${activeLayer.name}` : activeLayer.name}
          </span>
        )}
        <span className="hidden xl:inline text-[#71717a] font-sans">
          F5: Playtest · Ctrl+K: Commandes
        </span>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {/* Live GPU/CPU Telemetry Toggle */}
        <button
          type="button"
          onClick={() => v5.updateTelemetry({ enabled: !tel.enabled })}
          title="Activer / masquer le moniteur de performances GPU/CPU"
          className="flex items-center gap-1.5 hover:text-[#e4e4e7] cursor-pointer"
        >
          <Activity size={10} className={tel.enabled ? 'text-[#e4e4e7]' : 'text-[#62626b]'} />
          {tel.enabled ? (
            <span>
              {tel.fps}fps · {tel.frameTimeMs}ms{tel.ramMb > 0 ? ` · ${tel.ramMb}MB` : ''} · L:{activeLights}
            </span>
          ) : (
            <span className="text-[#71717a]">Perf OFF</span>
          )}
        </button>

        {v5.collab.running && (
          <button
            type="button"
            onClick={() => s.setWorkspace('collab')}
            className="flex items-center gap-1 text-[#e4e4e7] cursor-pointer"
          >
            <span className="w-[6px] h-[6px] rounded-full bg-[#4ade80]" />
            Co-op ({v5.collab.peers.length})
          </button>
        )}

        <span className="flex items-center gap-1" title={s.ffmpegAvailable ? 'FFmpeg H.264/H.265/VP9/Audio actif' : 'Fallback WebCodecs'}>
          <span className={`w-[6px] h-[6px] rounded-full ${s.ffmpegAvailable ? 'bg-[#4ade80]' : 'bg-[#71717a]'}`} />
          FFmpeg
        </span>
        <button
          type="button"
          onClick={() => s.setWorkspace('mcp')}
          className="flex items-center gap-1 hover:text-[#e4e4e7] cursor-pointer"
          title="Ouvrir le panneau MCP & IA"
        >
          <span className={`w-[6px] h-[6px] rounded-full ${s.mcpRunning ? 'bg-[#4ade80]' : 'bg-[#71717a]'}`} />
          MCP {s.mcpRunning ? `:${s.mcpPort}` : 'OFF'}
        </button>
      </div>
    </footer>
  );
};
