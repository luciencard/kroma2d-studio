import React from 'react';
import { History, RotateCcw } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';

export const HistoryPanel: React.FC = () => {
  const history = useStudioStore((s) => s.history);
  const historyIndex = useStudioStore((s) => s.historyIndex);
  const jumpToHistory = useStudioStore((s) => s.jumpToHistory);

  return (
    <div className="flex flex-col h-full bg-[#1e1e21]">
      <div className="h-[24px] px-2 border-b border-[#333338] bg-[#222225] flex items-center justify-between text-[10px] text-[#a1a1aa]">
        <span className="flex items-center gap-1 font-semibold uppercase tracking-wider">
          <History size={11} /> Historique ({history.length})
        </span>
        <button
          type="button"
          onClick={() => jumpToHistory(0)}
          title="Revenir à l'état initial"
          className="hover:text-[#e4e4e7] flex items-center gap-1 cursor-pointer"
        >
          <RotateCcw size={10} /> Origine
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-1 space-y-[1px]">
        {history.map((entry, idx) => {
          const isCurrent = idx === historyIndex;
          const isFuture = idx > historyIndex;
          const timeStr = new Date(entry.timestamp).toLocaleTimeString('fr-FR', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => jumpToHistory(idx)}
              className={`w-full px-2 py-1 rounded-[2px] flex items-center justify-between gap-2 text-left text-[11px] cursor-pointer transition-colors ${
                isCurrent
                  ? 'bg-[#3a3a40] text-[#ffffff] border border-[#52525b]'
                  : isFuture
                  ? 'text-[#71717a] hover:bg-[#2a2a2e] border border-transparent'
                  : 'text-[#d4d4d8] hover:bg-[#2a2a2e] border border-transparent'
              }`}
            >
              <span className="flex items-center gap-1.5 truncate">
                <span className="text-[9px] font-mono text-[#71717a] w-4 text-right shrink-0">
                  {idx + 1}
                </span>
                <span className="truncate">{entry.label}</span>
              </span>
              <span className="text-[9px] font-mono text-[#71717a] shrink-0">{timeStr}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
