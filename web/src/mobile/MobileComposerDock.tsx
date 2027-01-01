import {
  AlertTriangle,
  ArrowUp,
  Check,
  ChevronDown,
  Loader2,
  Paperclip,
  Plus,
  Square,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useChatStore } from '../stores/chatStore';
import type { PublicModelOption, ShortcutItem } from '../types/contract';
import { formatBytes } from '../utils/format';

const PRIMARY_MOBILE_SHORTCUT_IDS = [
  'clawdrop-list-files',
  'clawdrop-upload',
  'hub-status',
  'plos-today',
];

const MOBILE_SHORTCUT_LABELS: Record<string, string> = {
  'clawdrop-list-files': '列出文件',
  'clawdrop-upload': '上传文件',
  'hub-status': '全站状态',
  'plos-today': '今日计划',
};

export function MobileComposerDock({
  draft,
  setDraft,
  textareaRef,
  onNavigateAdmin,
  onScrollToPendingConfirm,
}: {
  draft: string;
  setDraft: (v: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onNavigateAdmin: () => void;
  onScrollToPendingConfirm: () => void;
}) {
  const isStreaming = useChatStore((s) => s.isStreaming);
  const pendingConfirmations = useChatStore((s) => s.pendingConfirmations);
  const composerAttachments = useChatStore((s) => s.composerAttachments);
  const shortcuts = useChatStore((s) => s.shortcuts);
  const runningShortcutId = useChatStore((s) => s.runningShortcutId);
  const models = useChatStore((s) => s.models);
  const hasEnabledProvider = useChatStore((s) => s.hasEnabledProvider);
  const selectedModelKey = useChatStore((s) => s.selectedModelKey);

  const setSelectedModelKey = useChatStore((s) => s.setSelectedModelKey);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const stopStreaming = useChatStore((s) => s.stopStreaming);
  const runShortcut = useChatStore((s) => s.runShortcut);
  const stageFile = useChatStore((s) => s.stageFile);
  const removeStagedAttachment = useChatStore((s) => s.removeStagedAttachment);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isComposing, setIsComposing] = useState(false);
  const [modelSheetOpen, setModelSheetOpen] = useState(false);
  const [shortcutsSheetOpen, setShortcutsSheetOpen] = useState(false);

  // Auto-resize textarea (1..5 lines on mobile)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 120);
    el.style.height = `${Math.max(24, nextHeight)}px`;
  }, [draft, textareaRef]);

  useEffect(() => {
    if (!modelSheetOpen && !shortcutsSheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModelSheetOpen(false);
        setShortcutsSheetOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [modelSheetOpen, shortcutsSheetOpen]);

  const primaryShortcuts = useMemo(() => {
    const byId = new Map(shortcuts.map((s) => [s.id, s]));
    const ordered: ShortcutItem[] = [];
    for (const id of PRIMARY_MOBILE_SHORTCUT_IDS) {
      const found = byId.get(id);
      if (found) ordered.push(found);
    }
    return ordered.length > 0 ? ordered : shortcuts.slice(0, 4);
  }, [shortcuts]);

  const groupedModels = useMemo(() => {
    const map = new Map<string, PublicModelOption[]>();
    for (const m of models) {
      const list = map.get(m.providerLabel) || [];
      list.push(m);
      map.set(m.providerLabel, list);
    }
    return [...map.entries()];
  }, [models]);

  const selectedModel = useMemo(
    () => models.find((m) => m.key === selectedModelKey) || models[0] || null,
    [models, selectedModelKey],
  );

  const hasPendingConfirm = pendingConfirmations.length > 0;
  const hasUploadingAttachment = composerAttachments.some((a) => a.status === 'uploading');
  const canSend = Boolean(draft.trim()) && !isStreaming && !hasUploadingAttachment;
  const shortcutDisabled = Boolean(runningShortcutId) || isStreaming;

  const handleSubmit = () => {
    if (isStreaming) {
      stopStreaming();
      return;
    }
    if (hasPendingConfirm) {
      onScrollToPendingConfirm();
      return;
    }
    if (!canSend) return;
    const text = draft;
    setDraft('');
    void sendMessage(text);
  };

  return (
    <>
      <div className="m-dock">
        {hasPendingConfirm && (
          <div className="m-lock-banner anim-enter" role="status">
            <span className="m-lock-banner-text">
              <AlertTriangle size={14} strokeWidth={2} />
              <span>有 {pendingConfirmations.length} 项写操作待确认</span>
            </span>
            <button
              type="button"
              className="card-action-pill"
              style={{ height: 28, fontSize: 12 }}
              onClick={onScrollToPendingConfirm}
            >
              定位卡片
            </button>
          </div>
        )}

        {/* Row 1: Horizontally scrollable shortcut chips */}
        {shortcuts.length > 0 && (
          <div className="m-shortcut-strip" role="toolbar" aria-label="快捷指令">
            {primaryShortcuts.map((sc) => {
              const isRunning = runningShortcutId === sc.id;
              return (
                <button
                  key={sc.id}
                  type="button"
                  className="m-shortcut-pill"
                  disabled={shortcutDisabled}
                  onClick={() => void runShortcut(sc)}
                >
                  {isRunning && <Loader2 size={12.5} className="anim-spin" />}
                  <span>{MOBILE_SHORTCUT_LABELS[sc.id] || sc.label}</span>
                </button>
              );
            })}

            {shortcuts.length > primaryShortcuts.length && (
              <button
                type="button"
                className="m-shortcut-pill"
                aria-haspopup="dialog"
                aria-expanded={shortcutsSheetOpen}
                disabled={shortcutDisabled}
                onClick={() => setShortcutsSheetOpen(true)}
              >
                <span>更多</span>
                <ChevronDown size={13} strokeWidth={2} />
              </button>
            )}
          </div>
        )}

        {/* Row 2: Model selector pill (cleanly above input, matching mockup 06) */}
        <div className="m-meta-row">
          {!hasEnabledProvider || models.length === 0 ? (
            <button
              type="button"
              className="m-model-pill is-empty"
              onClick={onNavigateAdmin}
            >
              <AlertTriangle size={13} strokeWidth={2} />
              <span>未配置模型 · 去后台</span>
            </button>
          ) : (
            <button
              type="button"
              className="m-model-pill"
              aria-haspopup="dialog"
              aria-expanded={modelSheetOpen}
              aria-label="选择对话模型"
              onClick={() => setModelSheetOpen(true)}
            >
              <span className="m-model-pill-text">{selectedModel?.label || '选择模型'}</span>
              <ChevronDown size={13.5} strokeWidth={2} />
            </button>
          )}
        </div>

        {/* Staged file chips (if any) */}
        {composerAttachments.length > 0 && (
          <div className="m-staged-row">
            {composerAttachments.map((att) => (
              <span key={att.localId} className="staged-chip">
                {att.status === 'uploading' ? (
                  <Loader2 size={12} className="anim-spin" color="var(--accent-primary)" />
                ) : (
                  <Paperclip size={12} color="var(--accent-primary)" />
                )}
                <span className="staged-chip-name">{att.name}</span>
                <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>
                  {att.status === 'uploading' ? `${att.progress}%` : formatBytes(att.size)}
                </span>
                <button
                  type="button"
                  className="staged-chip-remove"
                  aria-label={`移除附件 ${att.name}`}
                  onClick={() => removeStagedAttachment(att.localId)}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Row 3: Rounded pill input bar */}
        <div className="m-input-pill">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              for (const f of files) {
                void stageFile(f);
              }
              e.target.value = '';
            }}
          />

          <button
            type="button"
            className="m-plus-btn"
            aria-label="添加附件"
            disabled={isStreaming}
            onClick={() => fileInputRef.current?.click()}
          >
            <Plus size={20} strokeWidth={2} />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            className="m-textarea"
            placeholder={
              hasPendingConfirm ? '请先处理上方写操作确认卡片…' : '输入指令或上传文件…'
            }
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onCompositionStart={() => setIsComposing(true)}
            onCompositionEnd={() => setIsComposing(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !isComposing && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSubmit();
              }
            }}
          />

          {isStreaming ? (
            <button
              type="button"
              className="m-send-btn is-stop"
              aria-label="停止生成"
              onClick={stopStreaming}
            >
              <Square size={14} fill="currentColor" strokeWidth={0} />
            </button>
          ) : (
            <button
              type="button"
              className="m-send-btn"
              aria-label={hasPendingConfirm ? '定位待确认卡片' : '发送消息'}
              disabled={!hasPendingConfirm && !canSend}
              onClick={handleSubmit}
            >
              <ArrowUp size={18} strokeWidth={2.3} />
            </button>
          )}
        </div>
      </div>

      {/* Mobile Model Picker Bottom Sheet */}
      {modelSheetOpen && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="选择对话模型"
          onClick={() => setModelSheetOpen(false)}
        >
          <div
            className="bottom-sheet glass-popover anim-sheet m-picker-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <div className="sheet-header">
              <div>
                <div className="m-sheet-title">选择对话模型</div>
                <div className="m-sheet-sub">仅展示后台已启用的模型</div>
              </div>
              <button
                type="button"
                className="m-icon-btn"
                aria-label="关闭模型选择"
                onClick={() => setModelSheetOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="m-sheet-scroll">
              {groupedModels.map(([providerLabel, list]) => (
                <div key={providerLabel} className="m-model-group">
                  <div className="m-model-group-label">{providerLabel}</div>
                  {list.map((option) => {
                    const isSelected = option.key === selectedModel?.key;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        className={`m-model-option${isSelected ? ' is-selected' : ''}`}
                        onClick={() => {
                          setSelectedModelKey(option.key);
                          setModelSheetOpen(false);
                        }}
                      >
                        <span className="m-model-option-main">
                          <span className="m-model-option-name">{option.label}</span>
                          {option.isDefault && <span className="model-default-tag">默认</span>}
                        </span>
                        {isSelected && <Check size={16} strokeWidth={2.3} />}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Mobile All Shortcuts Bottom Sheet */}
      {shortcutsSheetOpen && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="全部快捷指令"
          onClick={() => setShortcutsSheetOpen(false)}
        >
          <div
            className="bottom-sheet glass-popover anim-sheet m-picker-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <div className="sheet-header">
              <div>
                <div className="m-sheet-title">全部快捷指令</div>
                <div className="m-sheet-sub">读操作与上传卡片免模型 Key 直出</div>
              </div>
              <button
                type="button"
                className="m-icon-btn"
                aria-label="关闭快捷指令"
                onClick={() => setShortcutsSheetOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="m-sheet-scroll">
              <div className="m-sheet-list">
                {shortcuts.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    className="m-sheet-row"
                    disabled={shortcutDisabled}
                    onClick={() => {
                      setShortcutsSheetOpen(false);
                      void runShortcut(sc);
                    }}
                  >
                    <div className="m-sheet-row-body">
                      <div className="m-sheet-row-label">{sc.label}</div>
                      <div className="m-sheet-row-desc">{sc.description}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
