import React from 'react';
import { FolderOpen, X } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';

export const ToastContainer: React.FC = () => {
  const toasts = useStudioStore((s) => s.toasts);
  const dismissToast = useStudioStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-8 right-3 z-[60] flex flex-col gap-1.5 max-w-xs">
      {toasts.map((t) => {
        const dotColor =
          t.type === 'success'
            ? 'bg-[#4ade80]'
            : t.type === 'error'
            ? 'bg-[#f87171]'
            : t.type === 'warning'
            ? 'bg-[#a1a1aa]'
            : 'bg-[#d4d4d8]';
        return (
          <div
            key={t.id}
            className="bg-[#222225] border border-[#424249] rounded-[3px] shadow-2xl px-2.5 py-2 flex items-start gap-2 text-[11px] text-[#e4e4e7]"
          >
            <span className={`w-[6px] h-[6px] rounded-full mt-1 shrink-0 ${dotColor}`} />
            <div className="flex-1 min-w-0">
              <div className="break-words">{t.text}</div>
              {t.filePath && window.kromaAPI && (
                <button
                  type="button"
                  onClick={() => window.kromaAPI?.openInExplorer(t.filePath!)}
                  className="mt-1 inline-flex items-center gap-1 text-[10px] text-[#a1a1aa] hover:text-white underline cursor-pointer"
                >
                  <FolderOpen size={10} /> Ouvrir dans l'Explorateur
                </button>
              )}
            </div>
            <button type="button" onClick={() => dismissToast(t.id)} className="text-[#71717a] hover:text-white cursor-pointer">
              <X size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
