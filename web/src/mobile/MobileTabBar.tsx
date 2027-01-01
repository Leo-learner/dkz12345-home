import { LayoutGrid, MessageCircle, Zap } from 'lucide-react';

export type MobileTabId = 'chat' | 'subsites' | 'shortcuts';

const TABS: ReadonlyArray<{
  id: MobileTabId;
  label: string;
  icon: typeof MessageCircle;
}> = [
  { id: 'chat', label: '对话', icon: MessageCircle },
  { id: 'subsites', label: '子站', icon: LayoutGrid },
  { id: 'shortcuts', label: '快捷', icon: Zap },
];

export function MobileTabBar({
  activeTab,
  onSelectTab,
  hasPendingConfirm,
}: {
  activeTab: MobileTabId;
  onSelectTab: (tab: MobileTabId) => void;
  hasPendingConfirm?: boolean;
}) {
  return (
    <nav className="m-tabbar" role="tablist" aria-label="主导航">
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const active = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={`m-tab-btn${active ? ' is-active' : ''}`}
            onClick={() => onSelectTab(tab.id)}
          >
            <span className="m-tab-icon-wrap">
              <Icon size={21} strokeWidth={active ? 2.1 : 1.75} />
              {tab.id === 'chat' && hasPendingConfirm && !active && (
                <span className="m-tab-badge-dot" aria-label="有待确认操作" />
              )}
            </span>
            <span className="m-tab-label">{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
