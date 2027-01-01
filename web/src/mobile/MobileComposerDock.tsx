import {
  AlertTriangle,
  ArrowUp,
  Camera,
  FileText,
  Image,
  Loader2,
  Paperclip,
  Plus,
  Square,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useChatStore } from '../stores/chatStore';
import { formatBytes } from '../utils/format';

export function MobileComposerDock({
  draft,
  setDraft,
  textareaRef,
  onScrollToPendingConfirm,
}: {
  draft: string;
  setDraft: (v: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onScrollToPendingConfirm: () => void;
}) {
  const isStreaming = useChatStore((s) => s.isStreaming);
  const pendingConfirmations = useChatStore((s) => s.pendingConfirmations);
  const composerAttachments = useChatStore((s) => s.composerAttachments);

  const sendMessage = useChatStore((s) => s.sendMessage);
  const stopStreaming = useChatStore((s) => s.stopStreaming);
  const stageFile = useChatStore((s) => s.stageFile);
  const removeStagedAttachment = useChatStore((s) => s.removeStagedAttachment);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const albumInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const plusWrapRef = useRef<HTMLDivElement>(null);

  const [isComposing, setIsComposing] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);

  // Auto-resize textarea (1..5 lines on mobile)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 120);
    el.style.height = `${Math.max(24, nextHeight)}px`;
  }, [draft, textareaRef]);

  useEffect(() => {
    if (!plusOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPlusOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (plusWrapRef.current && target && !plusWrapRef.current.contains(target)) {
        setPlusOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [plusOpen]);

  const hasPendingConfirm = pendingConfirmations.length > 0;
  const hasUploadingAttachment = composerAttachments.some((a) => a.status === 'uploading');
  const canSend = Boolean(draft.trim()) && !isStreaming && !hasUploadingAttachment;

  const handleFilesSelected = (fileList: FileList | null) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    setPlusOpen(false);
    for (const f of files) {
      void stageFile(f);
    }
  };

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
    setPlusOpen(false);
    const text = draft;
    setDraft('');
    void sendMessage(text);
  };

  return (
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
            style={{ height: 28, fontSize: 12, flexShrink: 0 }}
            onClick={onScrollToPendingConfirm}
          >
            定位卡片
          </button>
        </div>
      )}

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

      {/* Hidden file inputs for 拍照 / 相册 / 文件 (all stage as conversation attachments) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={albumInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Floating Pill Input Capsule */}
      <div className="m-input-capsule-wrap" ref={plusWrapRef}>
        {plusOpen && (
          <div
            className="m-plus-popover glass-popover anim-popover"
            role="menu"
            aria-label="添加附件"
          >
            <button
              type="button"
              role="menuitem"
              className="m-plus-popover-item"
              onClick={() => {
                setPlusOpen(false);
                cameraInputRef.current?.click();
              }}
            >
              <Camera size={18} strokeWidth={1.85} />
              <span>拍照</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="m-plus-popover-item"
              onClick={() => {
                setPlusOpen(false);
                albumInputRef.current?.click();
              }}
            >
              <Image size={18} strokeWidth={1.85} />
              <span>相册</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="m-plus-popover-item"
              onClick={() => {
                setPlusOpen(false);
                fileInputRef.current?.click();
              }}
            >
              <FileText size={18} strokeWidth={1.85} />
              <span>文件</span>
            </button>
          </div>
        )}

        <div className="m-input-pill glass-dock">
          <button
            type="button"
            className={`m-plus-btn${plusOpen ? ' is-open' : ''}`}
            aria-label={plusOpen ? '关闭附件菜单' : '添加附件'}
            aria-haspopup="menu"
            aria-expanded={plusOpen}
            disabled={isStreaming}
            onClick={() => setPlusOpen((v) => !v)}
          >
            {plusOpen ? <X size={18} strokeWidth={2.2} /> : <Plus size={19} strokeWidth={2.1} />}
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            className="m-textarea"
            placeholder={
              hasPendingConfirm ? '请先处理上方写操作确认卡片…' : '发消息...'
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
              <Square size={13} fill="currentColor" strokeWidth={0} />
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
    </div>
  );
}
