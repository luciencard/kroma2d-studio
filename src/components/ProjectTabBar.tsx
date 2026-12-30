import React from 'react';
import { Plus, X } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';

export const ProjectTabBar: React.FC = () => {
  const tabs = useStudioStore((s) => s.tabs);
  const activeTabId = useStudioStore((s) => s.activeTabId);
  const projectName = useStudioStore((s) => s.projectName);
  const width = useStudioStore((s) => s.width);
  const height = useStudioStore((s) => s.height);
  const dirty = useStudioStore((s) => s.dirty);
  const switchTab = useStudioStore((s) => s.switchTab);
  const closeTab = useStudioStore((s) => s.closeTab);
  const setModal = useStudioStore((s) => s.setModal);

  return (
    <div className="h-[24px] bg-[#18181a] border-b border-[#333338] flex items-center px-1 gap-[2px] overflow-x-auto no-scrollbar shrink-0 select-none">
      {tabs.map((tab) => {
        const active = tab.id === activeTabId;
        const label = active ? projectName : tab.projectName;
        const dims = active ? `${width}×${height}` : `${tab.width}×${tab.height}`;
        const isDirty = active ? dirty : tab.dirty;
        return (
          <div
            key={tab.id}
            onClick={() => switchTab(tab.id)}
            className={`group h-[20px] px-2 rounded-t-[2px] inline-flex items-center gap-1.5 text-[10px] border border-b-0 cursor-pointer transition-colors max-w-[190px] ${
              active
                ? 'bg-[#222225] border-[#424249] text-[#e4e4e7] font-medium'
                : 'bg-[#1c1c1f] border-transparent text-[#71717a] hover:bg-[#222225] hover:text-[#d4d4d8]'
            }`}
          >
            <span className="truncate">{label}</span>
            <span className="text-[9px] font-mono text-[#71717a] shrink-0">{dims}</span>
            {isDirty && <span className="w-[5px] h-[5px] rounded-full bg-[#a1a1aa] shrink-0" title="Modifications non enregistrées" />}
            {tabs.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.id);
                }}
                className="opacity-50 hover:opacity-100 hover:text-white cursor-pointer shrink-0"
                title="Fermer l'onglet"
              >
                <X size={10} />
              </button>
            )}
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => setModal('showNewProjectModal', true)}
        title="Nouvel onglet projet (Ctrl+N)"
        className="w-[20px] h-[20px] rounded-[2px] flex items-center justify-center text-[#71717a] hover:text-[#e4e4e7] hover:bg-[#2a2a2e] cursor-pointer shrink-0"
      >
        <Plus size={11} />
      </button>
    </div>
  );
};
