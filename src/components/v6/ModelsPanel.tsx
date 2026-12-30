import React, { useEffect, useState } from 'react';
import { create } from 'zustand';
import { Cpu, Download, FolderInput, X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import type { ModelsStatus } from '../../types/studio';
import { fmtBytes, pretty } from '../../engine/v6/vault';
import { ProButton } from '../ui/ProControls';
import { Hint, Progress } from './shared';

/** État partagé : le bandeau d'accueil et le Coffre suivent la même installation. */
const useModels = create<{ st: ModelsStatus | null; prog: { done: number; total: number; name: string } | null; hidden: boolean }>(() => ({ st: null, prog: null, hidden: false }));
let wired = false;
const wire = () => {
  const api = window.kromaAPI;
  if (!api) return;
  if (!wired) { wired = true; api.onModelsProgress((prog) => useModels.setState({ prog })); }
  api.modelsStatus().then((st) => useModels.setState(st.busy ? { st } : { st, prog: null })).catch(() => {});
};
const install = async (how: 'download' | 'import', done?: () => void) => {
  const api = window.kromaAPI, toast = useStudioStore.getState().addToast;
  if (!api || useModels.getState().prog) return;
  if (how === 'download') useModels.setState({ prog: { done: 0, total: useModels.getState().st?.missingBytes || 1, name: '' } });
  const r = how === 'download' ? await api.modelsDownload() : await api.modelsImport();
  useModels.setState({ st: r, prog: null });
  if (r.error) toast(r.error, 'error');
  else if (r.ready) toast('Modèles IA installés, ils fonctionnent maintenant sans internet', 'success');
  else if (r.ok) toast(`Il manque encore ${r.missing} modèle(s) IA`, 'warning');
  done?.();
};
const cancel = () => { void window.kromaAPI?.modelsCancel(); };

export const ModelsBanner: React.FC = () => {
  const { st, prog, hidden } = useModels();
  useEffect(wire, []);
  if (!st || st.ready || (hidden && !prog)) return null;
  return (
    <div className="h-[30px] bg-[#2a2a2f] border-b border-[#4a4a52] px-3 flex items-center gap-2 text-[11px] text-[#e4e4e7] shrink-0">
      <Cpu size={13} className="shrink-0 text-[#a1a1aa]" />
      {prog ? <>
        <span className="font-mono text-[10px] whitespace-nowrap">Modèles IA : {fmtBytes(prog.done)} sur {fmtBytes(prog.total)}</span>
        <div className="flex-1 min-w-0"><Progress value={prog.done / prog.total} /></div>
        <ProButton compact onClick={cancel}>Mettre en pause</ProButton>
      </> : <>
        <span className="flex-1 min-w-0 truncate">Les outils d’IA ont besoin de leurs modèles ({fmtBytes(st.missingBytes)}, une seule fois). Le reste de l’application marche déjà.</span>
        <ProButton compact variant="primary" onClick={() => void install('download')}><Download size={11} /> Télécharger</ProButton>
        <ProButton compact onClick={() => void install('import')}><FolderInput size={11} /> Depuis un dossier…</ProButton>
        <button type="button" aria-label="Plus tard" title="Plus tard" onClick={() => useModels.setState({ hidden: true })} className="text-[#a1a1aa] hover:text-white cursor-pointer"><X size={13} /></button>
      </>}
    </div>
  );
};

export const ModelsPanel: React.FC<{ items: { path: string; bytes: number }[]; onDone: () => void }> = ({ items, onDone }) => {
  const { st, prog } = useModels(), [credits, setCredits] = useState<Record<string, string>>({});
  useEffect(() => { wire(); window.kromaAPI?.vaultCredits().then((l) => setCredits(Object.fromEntries(l.filter((c) => c.file.startsWith('ai-models/')).map((c) => [c.file.slice(10), `${c.author} (${c.license})`])))).catch(() => {}); }, []);
  if (!st) return <div className="p-4"><Hint>Lecture…</Hint></div>;
  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
      <div className="max-w-[640px] bg-[#222225] border border-[#333338] rounded-[3px] p-3 space-y-2">
        <div className="text-[12px] text-[#e4e4e7]">{st.ready ? `Les ${st.total} fichiers de modèles sont installés (${fmtBytes(st.totalBytes)})` : `${st.total - st.missing} fichiers sur ${st.total} installés, reste ${fmtBytes(st.missingBytes)}`}</div>
        <Hint>Tout le calcul se fait sur cet ordinateur. Vos images ne sont envoyées nulle part.</Hint>
        {prog && <Progress value={prog.done / prog.total} label={`${prog.name} · ${fmtBytes(prog.done)} sur ${fmtBytes(prog.total)} ·`} />}
        {!st.ready && <div className="flex gap-1.5">{prog ? <ProButton compact onClick={cancel}>Mettre en pause</ProButton> : <>
          <ProButton compact variant="primary" onClick={() => void install('download', onDone)}><Download size={11} /> Télécharger</ProButton>
          <ProButton compact onClick={() => void install('import', onDone)}><FolderInput size={11} /> Depuis un dossier…</ProButton></>}</div>}
        <div className="font-mono text-[10px] text-[#71717a] break-all">{st.dir}</div>
      </div>
      <div className="max-w-[640px]">{items.map((i) => { const n = i.path.split('/').pop()!; return <div key={i.path} className="flex justify-between gap-3 py-1 border-t border-[#2a2a2e] text-[11px]"><span className="text-[#e4e4e7]">{pretty(i.path)}</span><span className="text-[#8b8b94] flex-1 truncate">{credits[n]}</span><span className="font-mono text-[10px] text-[#a1a1aa]">{fmtBytes(i.bytes)}</span></div>; })}</div>
    </div>
  );
};
