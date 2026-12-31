import { ArrowDown, CloudUpload } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ComposerDock } from '../components/chat/ComposerDock';
import { MessageStream } from '../components/chat/MessageStream';
import { FloatingHeader } from '../components/layout/FloatingHeader';
import { useChatStore } from '../stores/chatStore';

export function WorkspacePage({ onNavigateAdmin }: { onNavigateAdmin: () => void }) {
  const bootstrapWorkspace = useChatStore((s) => s.bootstrapWorkspace);
  const stageFile = useChatStore((s) => s.stageFile);

  const [draft, setDraft] = useState('');
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    void bootstrapWorkspace();
  }, [bootstrapWorkspace]);

  // Global "/" shortcut to focus composer textarea
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) {
        return;
      }
      e.preventDefault();
      textareaRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleScrollTop = useCallback(() => {
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleScrollBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, []);

  const handleFillPrompt = useCallback((text: string) => {
    setDraft(text);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }, []);

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFiles(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFiles(false);
    const files = Array.from(e.dataTransfer.files || []);
    for (const file of files) {
      void stageFile(file);
    }
  };

  return (
    <div
      className="workspace-shell"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <FloatingHeader
        onScrollTop={handleScrollTop}
        onNavigateAdmin={onNavigateAdmin}
      />

      <MessageStream
        scrollContainerRef={scrollContainerRef}
        onNavigateAdmin={onNavigateAdmin}
        onFillPrompt={handleFillPrompt}
        onShowScrollBottomChange={setShowScrollBottom}
      />

      <div className="composer-region">
        <div className="composer-container">
          {showScrollBottom && (
            <button
              type="button"
              className="scroll-bottom-btn glass-popover anim-popover"
              aria-label="回到底部"
              title="回到底部"
              onClick={handleScrollBottom}
            >
              <ArrowDown size={16} strokeWidth={2} />
            </button>
          )}

          <ComposerDock
            draft={draft}
            setDraft={setDraft}
            textareaRef={textareaRef}
            onNavigateAdmin={onNavigateAdmin}
            onScrollToPendingConfirm={handleScrollBottom}
          />
        </div>
      </div>

      {isDraggingFiles && (
        <div className="drag-overlay anim-enter" aria-live="polite">
          <CloudUpload size={38} strokeWidth={1.6} color="var(--accent-primary)" />
          <div style={{ fontSize: 17, fontWeight: 600 }}>释放文件以暂存到本次对话</div>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            文件将暂存于当前内存会话，可随下一条消息交由 AI 上传至 ClawDrop
          </div>
        </div>
      )}
    </div>
  );
}
