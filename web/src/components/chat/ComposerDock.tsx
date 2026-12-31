import { AlertTriangle, ArrowUp, Loader2, Paperclip, Plus, Square, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useChatStore } from '../../stores/chatStore';
import { formatBytes } from '../../utils/format';
import { ModelSelector } from './ModelSelector';
import { ShortcutBar } from './ShortcutBar';

export function ComposerDock({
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
  const sendMessage = useChatStore((s) => s.sendMessage);
  const stopStreaming = useChatStore((s) => s.stopStreaming);
  const stageFile = useChatStore((s) => s.stageFile);
  const removeStagedAttachment = useChatStore((s) => s.removeStagedAttachment);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isComposing, setIsComposing] = useState(false);
  const [isMultiline, setIsMultiline] = useState(false);

  // Auto-resize textarea cleanly (1..6 lines)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 144);
    el.style.height = `${Math.max(24, nextHeight)}px`;
    setIsMultiline(nextHeight > 44);
  }, [draft, textareaRef]);

  const hasPendingConfirm = pendingConfirmations.length > 0;
  const hasUploadingAttachment = composerAttachments.some((a) => a.status === 'uploading');
  const canSend = Boolean(draft.trim()) && !isStreaming && !hasUploadingAttachment;
  const isExpanded = isMultiline || composerAttachments.length > 0;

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
    <div className="composer-container">
      {hasPendingConfirm && (
        <div className="lock-notice-bar anim-enter" role="status">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <AlertTriangle size={14} strokeWidth={2} />
            有 {pendingConfirmations.length} 项写操作待确认，处理后可继续发送新指令
          </span>
          <button
            type="button"
            className="card-action-pill"
            style={{ height: 26, fontSize: 12 }}
            onClick={onScrollToPendingConfirm}
          >
            定位确认卡片
          </button>
        </div>
      )}

      <ShortcutBar />

      <div className={`composer-dock glass-dock${isExpanded ? ' is-expanded' : ''}`}>
        {composerAttachments.length > 0 && (
          <div className="staged-chips-row">
            {composerAttachments.map((att) => (
              <span key={att.localId} className="staged-chip" title={`${att.name} (${formatBytes(att.size)})`}>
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

        <div className="composer-main-row">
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
            className="dock-plus-btn"
            aria-label="暂存附件"
            title="选择文件暂存到本次对话（也可直接拖拽到页面）"
            disabled={isStreaming}
            onClick={() => fileInputRef.current?.click()}
          >
            <Plus size={18} strokeWidth={2} />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            className="dock-textarea"
            placeholder={
              hasPendingConfirm
                ? '请先处理上方的写操作确认卡片…'
                : '输入指令，或拖入文件…（按 / 快速聚焦）'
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

          <div className="dock-right-controls">
            <ModelSelector onNavigateAdmin={onNavigateAdmin} />

            {isStreaming ? (
              <button
                type="button"
                className="send-btn is-stop"
                aria-label="停止生成"
                title="停止生成"
                onClick={stopStreaming}
              >
                <Square size={14} fill="currentColor" strokeWidth={0} />
              </button>
            ) : (
              <button
                type="button"
                className="send-btn"
                aria-label={hasPendingConfirm ? '定位待确认卡片' : '发送消息'}
                title={hasPendingConfirm ? '有待确认写操作，点击定位' : '发送 (Enter)'}
                disabled={!hasPendingConfirm && !canSend}
                onClick={handleSubmit}
              >
                <ArrowUp size={17} strokeWidth={2.2} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
