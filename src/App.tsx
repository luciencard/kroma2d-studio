import React, { useEffect } from 'react';
import { useStudioStore } from './store/useStudioStore';
import { TopBar } from './components/TopBar';
import { StatusBar } from './components/StatusBar';
import { openGroup, WorkspaceHost } from './components/apex/WorkspaceHost';
import { GROUPS } from './components/apex/modules';
import { importAny, projectJson } from './engine/projectIO';
import { startDiagnostics } from './engine/diagnostics';
import { startTimelapse } from './store/useTimelapse';
import './store/useApexStore';
import './store/useOmegaStore';
import { useV5Store } from './store/useV5Store';
import { NewProjectModal } from './components/NewProjectModal';
import { CommandPalette } from './components/CommandPalette';
import { PreferencesModal } from './components/PreferencesModal';
import { TransformModal } from './components/TransformModal';
import { AboutModal } from './components/AboutModal';
import { BatchProcessorModal } from './components/BatchProcessorModal';
import { CodeGenModal } from './components/CodeGenModal';
import { SnapshotCompareModal } from './components/SnapshotCompareModal';
import { ToastContainer } from './components/ToastContainer';
import { deserializeProject, runLiveSyncExport, saveBytesSmart } from './engine/exportEngine';
import { ModelsBanner } from './components/v6/ModelsPanel';
import { initMcpDispatcher } from './engine/mcpDispatcher';

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="h-screen w-screen bg-[#18181a] text-[#e4e4e7] flex items-center justify-center p-8">
          <div className="max-w-lg bg-[#222225] border border-[#424249] rounded-[4px] p-5 space-y-3">
            <h1 className="text-sm font-semibold">Erreur d'interface — Kroma2D Studio</h1>
            <pre className="text-[11px] bg-[#151517] p-3 rounded-[2px] border border-[#333338] overflow-auto text-[#a1a1aa]">
              {this.state.error.message}
            </pre>
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="px-3 py-1 rounded-[3px] bg-[#e4e4e7] text-[#18181a] text-xs font-semibold cursor-pointer"
            >
              Recharger
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

import './store/useV6Store';

export const App: React.FC = () => {
  const recoveryAvailable = useStudioStore((s) => s.recoveryAvailable);
  const setRecoveryAvailable = useStudioStore((s) => s.setRecoveryAvailable);
  const preferences = useStudioStore((s) => s.preferences);
  const setAppEnv = useStudioStore((s) => s.setAppEnv);

  // Boot environment, preferences, recovery check & MCP dispatcher
  useEffect(() => {
    const api = window.kromaAPI;
    if (api) {
      api.getAppInfo().then((info) => {
        setAppEnv({ isElectron: info.isElectron, ffmpegAvailable: info.ffmpegAvailable, ffmpegPath: info.ffmpegPath });
      }).catch(() => {});

      api.prefsRead().then((saved) => {
        if (saved) useStudioStore.getState().updatePreferences(saved);
      }).catch(() => {});

      api.autosaveRead().then((rec) => {
        if (rec.exists && rec.content) {
          setRecoveryAvailable({ timestamp: rec.timestamp || Date.now(), content: rec.content });
        }
      }).catch(() => {});
    }
    startDiagnostics();
    const stopTimelapse = startTimelapse();
    const disposeMcp = initMcpDispatcher();
    return () => { disposeMcp(); stopTimelapse(); };
  }, [setAppEnv, setRecoveryAvailable]);

  // Background Auto-Save loop
  useEffect(() => {
    if (!preferences.autoSaveEnabled || !window.kromaAPI) return;
    const ms = Math.max(15000, preferences.autoSaveIntervalSec * 1000);
    const timer = window.setInterval(() => {
      const st = useStudioStore.getState();
      if (!st.dirty) return;
      const json = projectJson();
      window.kromaAPI?.autosaveWrite(json).catch(() => {});
    }, ms);
    return () => window.clearInterval(timer);
  }, [preferences.autoSaveEnabled, preferences.autoSaveIntervalSec]);

  // Keyboard shortcuts (customizable from Preferences)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const st = useStudioStore.getState();
      const kb = st.preferences.keybindings;
      const k = e.key.toLowerCase();

      // Global F5 Playtest shortcut!
      if (e.key === 'F5') {
        e.preventDefault();
        const v5 = useV5Store.getState();
        if (st.workspace !== 'playtest') {
          st.setWorkspace('playtest');
          v5.setPlaytestActive(true);
        } else {
          v5.setPlaytestActive(!v5.playtestActive);
        }
        return;
      }

      if (e.ctrlKey && e.altKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); openGroup(GROUPS[Number(e.key) - 1].id); return; }
      if (e.ctrlKey || e.metaKey) {
        if (k === 'k') { e.preventDefault(); st.setModal('showCommandPalette', !st.showCommandPalette); }
        else if (k === ',') { e.preventDefault(); st.setModal('showPreferencesModal', true); }
        else if (k === 't') { e.preventDefault(); st.setModal('showTransformModal', true); }
        else if (k === 'z' && !e.shiftKey) { e.preventDefault(); st.undo(); }
        else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); st.redo(); }
        else if (k === 'a') { e.preventDefault(); st.selectAll(); }
        else if (k === 'd') { e.preventDefault(); st.setSelection(null); }
        else if (k === 'i' && e.shiftKey) { e.preventDefault(); st.invertSelection(); }
        else if (k === 'c') { e.preventDefault(); st.copySelection(); }
        else if (k === 'x') { e.preventDefault(); st.cutSelection(); }
        else if (k === 'v') { e.preventDefault(); st.pasteClipboard(); }
        else if (k === 'n') { e.preventDefault(); st.setShowNewProjectModal(true); }
        else if (k === 's') {
          e.preventDefault();
          const json = projectJson();
          const safeName = `${st.projectName.replace(/[^a-zA-Z0-9_-]/g, '_')}.k2d`;
          saveBytesSmart(json, safeName, [{ name: 'Projet Kroma2D Studio', extensions: ['k2d', 'json'] }], 'application/json')
            .then(async (res) => {
              if (res.saved) {
                st.markClean();
                if (st.liveSync.enabled && st.liveSync.targetFolder) {
                  const sync = await runLiveSyncExport({
                    config: st.liveSync, projectName: st.projectName, frames: st.getAllCompositeFrames(),
                    frameIds: st.frames.map((f) => f.id), frameDurations: st.frames.map((f) => f.durationMs),
                    tags: st.tags, layers: st.layers, frameCollisions: st.frameCollisions,
                  });
                  st.addToast(sync.ok ? `Projet sauvé + Live-Sync (${sync.count} fichiers)` : `Sauvé (Live-Sync: ${sync.error})`, sync.ok ? 'success' : 'warning', res.filePath);
                } else {
                  st.addToast(`Projet enregistré (${safeName})`, 'success', res.filePath);
                }
              }
            });
        }
        return;
      }

      if (k === kb.pencil) st.setActiveTool('pencil');
      else if (k === kb.eraser) st.setActiveTool('eraser');
      else if (k === kb.bucket) st.setActiveTool('bucket');
      else if (k === kb.eyedropper) st.setActiveTool('eyedropper');
      else if (k === kb.line) st.setActiveTool('line');
      else if (k === kb.rect) st.setActiveTool('rect');
      else if (k === kb.ellipse) st.setActiveTool('ellipse');
      else if (k === kb.dither) st.setActiveTool('dither');
      else if (k === kb.shade) st.setActiveTool('shade');
      else if (k === kb.gradient) st.setActiveTool('gradient');
      else if (k === kb.customBrush) st.setActiveTool('customBrush');
      else if (k === kb.tileStamp) st.setActiveTool('tileStamp');
      else if (k === kb.selectRect) st.setActiveTool('selectRect');
      else if (k === kb.magicWand) st.setActiveTool('magicWand');
      else if (k === kb.move) st.setActiveTool('move');
      else if (k === kb.swapColors) st.swapColors();
      else if (k === '[') st.setBrushSize(st.brushSize - 1);
      else if (k === ']') st.setBrushSize(st.brushSize + 1);
      else if (k === '+' || k === '=') st.setZoom(st.zoom * 1.2);
      else if (k === '-') st.setZoom(st.zoom / 1.2);
      else if (k === ',') st.setActiveFrameIndex(st.activeFrameIndex - 1);
      else if (k === '.') st.setActiveFrameIndex(st.activeFrameIndex + 1);
      else if (e.key === 'Delete' && st.selection) st.deleteSelection();
      else if (e.key === 'Escape') st.setSelection(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleDrop = async (e: React.DragEvent) => {
    if (e.defaultPrevented) return; // déjà pris en charge par un module (planche de références…)
    e.preventDefault();
    for (const f of Array.from(e.dataTransfer.files || [])) {
      await importAny(f.name, new Uint8Array(await f.arrayBuffer())).catch((err) => useStudioStore.getState().addToast(`Import de ${f.name} : ${err.message}`, 'error'));
    }
  };

  return (
    <ErrorBoundary>
      <div onDragOver={(e) => e.preventDefault()} onDrop={handleDrop} className="w-screen h-screen flex flex-col bg-[#18181a] text-[#e4e4e7] overflow-hidden">
        <TopBar />

        {recoveryAvailable && (
          <div className="h-[26px] bg-[#2a2a2f] border-b border-[#4a4a52] px-3 flex items-center justify-between text-[11px] shrink-0">
            <span className="text-[#e4e4e7]">
              Sauvegarde automatique détectée ({new Date(recoveryAvailable.timestamp).toLocaleString('fr-FR')}). Restaurer ?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const data = await deserializeProject(recoveryAvailable.content);
                    useStudioStore.getState().loadProjectData(data);
                    useStudioStore.getState().addToast('Projet récupéré', 'success');
                  } catch {
                    useStudioStore.getState().addToast('Erreur récupération', 'error');
                  }
                  setRecoveryAvailable(null);
                  window.kromaAPI?.autosaveClear();
                }}
                className="px-2 py-0.5 rounded-[2px] bg-[#e4e4e7] text-[#18181a] font-semibold cursor-pointer"
              >
                Restaurer
              </button>
              <button
                type="button"
                onClick={() => { setRecoveryAvailable(null); window.kromaAPI?.autosaveClear(); }}
                className="text-[#a1a1aa] hover:text-white cursor-pointer"
              >
                Ignorer
              </button>
            </div>
          </div>
        )}

        <ModelsBanner />

        <WorkspaceHost />

        <StatusBar />
        <NewProjectModal />
        <CommandPalette />
        <PreferencesModal />
        <TransformModal />
        <BatchProcessorModal />
        <CodeGenModal />
        <SnapshotCompareModal />
        <AboutModal />
        <ToastContainer />
      </div>
    </ErrorBoundary>
  );
};

export default App;
