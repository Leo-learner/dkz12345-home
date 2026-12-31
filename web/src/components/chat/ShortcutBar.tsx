import { ChevronDown, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useChatStore } from '../../stores/chatStore';
import type { ShortcutItem } from '../../types/contract';

const PRIMARY_SHORTCUT_IDS = [
  'clawdrop-list-files',
  'clawdrop-upload',
  'hub-status',
  'plos-today',
];

const SHORT_LABEL_MAP: Record<string, string> = {
  'clawdrop-list-files': '列出 ClawDrop 文件',
  'clawdrop-upload': '上传文件',
  'hub-status': '查看全站状态',
  'plos-today': '今日学习计划',
};

export function ShortcutBar() {
  const shortcuts = useChatStore((s) => s.shortcuts);
  const runningShortcutId = useChatStore((s) => s.runningShortcutId);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const runShortcut = useChatStore((s) => s.runShortcut);

  const [moreOpen, setMoreOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);

  const primaryList = useMemo(() => {
    const byId = new Map(shortcuts.map((s) => [s.id, s]));
    const ordered: ShortcutItem[] = [];
    for (const id of PRIMARY_SHORTCUT_IDS) {
      const found = byId.get(id);
      if (found) ordered.push(found);
    }
    return ordered.length > 0 ? ordered : shortcuts.slice(0, 4);
  }, [shortcuts]);

  useEffect(() => {
    if (!moreOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
        moreBtnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen]);

  if (shortcuts.length === 0) return null;

  const disabled = Boolean(runningShortcutId) || isStreaming;

  return (
    <div className="shortcut-bar-wrap" ref={wrapRef}>
      <div className="shortcut-strip" role="toolbar" aria-label="快捷指令">
        {primaryList.map((sc) => {
          const isRunning = runningShortcutId === sc.id;
          return (
            <button
              key={sc.id}
              type="button"
              className="shortcut-pill glass-l1"
              disabled={disabled}
              title={sc.description}
              onClick={() => void runShortcut(sc)}
            >
              {isRunning && <Loader2 size={12.5} className="anim-spin" />}
              <span>{SHORT_LABEL_MAP[sc.id] || sc.label}</span>
            </button>
          );
        })}

        {shortcuts.length > primaryList.length && (
          <button
            ref={moreBtnRef}
            type="button"
            className="shortcut-pill glass-l1"
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            disabled={disabled}
            onClick={() => setMoreOpen((v) => !v)}
          >
            <span>更多</span>
            <ChevronDown size={13} strokeWidth={2} />
          </button>
        )}
      </div>

      {moreOpen && (
        <div
          className="popover-panel shortcut-more-popover glass-popover anim-popover"
          role="menu"
          aria-label="全部快捷指令"
        >
          {shortcuts.map((sc) => (
            <button
              key={sc.id}
              type="button"
              role="menuitem"
              className="shortcut-menu-item"
              disabled={disabled}
              onClick={() => {
                setMoreOpen(false);
                void runShortcut(sc);
              }}
            >
              <span className="shortcut-menu-label">{sc.label}</span>
              <span className="shortcut-menu-desc">{sc.description}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
