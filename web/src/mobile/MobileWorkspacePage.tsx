import { ArrowDown } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AssistantTurn } from '../components/chat/AssistantTurn';
import { EmptyWelcome } from '../components/chat/EmptyWelcome';
import { UserBubble } from '../components/chat/UserBubble';
import { useChatStore } from '../stores/chatStore';
import { MobileComposerDock } from './MobileComposerDock';
import { MobileHeader } from './MobileHeader';
import { MobileSubsiteStrip } from './MobileSubsiteStrip';

export function MobileWorkspacePage({ onNavigateAdmin }: { onNavigateAdmin: () => void }) {
  const bootstrapWorkspace = useChatStore((s) => s.bootstrapWorkspace);
  const messages = useChatStore((s) => s.messages);
  const bootstrapped = useChatStore((s) => s.bootstrapped);
  const pendingConfirmations = useChatStore((s) => s.pendingConfirmations);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const resolveConfirmationBatch = useChatStore((s) => s.resolveConfirmationBatch);

  const [draft, setDraft] = useState('');
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    void bootstrapWorkspace();
  }, [bootstrapWorkspace]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distance <= 90;
    stickToBottomRef.current = atBottom;
    setShowScrollBottom(!atBottom && messages.length > 0);
  }, [messages.length]);

  const lastMessage = messages[messages.length - 1];
  const scrollTrigger = `${messages.length}:${lastMessage?.content.length || 0}:${lastMessage?.cards.length || 0}:${lastMessage?.tools?.length || 0}`;

  useEffect(() => {
    if (!stickToBottomRef.current) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [scrollTrigger]);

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

  const handleBatch = (decision: 'approve' | 'reject') => {
    if (isStreaming || pendingConfirmations.length === 0) return;
    void resolveConfirmationBatch(
      pendingConfirmations.map((c) => ({
        confirmationId: c.confirmationId,
        decision,
      })),
    );
  };

  return (
    <div className="m-shell">
      <MobileHeader onScrollTop={handleScrollTop} onNavigateAdmin={onNavigateAdmin} />

      <main
        ref={scrollContainerRef}
        className="m-stream-scroll"
        onScroll={handleScroll}
        aria-label="移动端对话流"
      >
        <div
          className="m-stream-inner"
          role="log"
          aria-live="polite"
          aria-relevant="additions text"
        >
          <MobileSubsiteStrip />

          {!bootstrapped && messages.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 12 }}>
              <div className="skeleton-shimmer" style={{ width: '62%', height: 22, borderRadius: 999 }} />
              <div className="skeleton-shimmer" style={{ width: '100%', height: 88, borderRadius: 16 }} />
              <div className="skeleton-shimmer" style={{ width: '100%', height: 88, borderRadius: 16 }} />
            </div>
          ) : messages.length === 0 ? (
            <EmptyWelcome onFillPrompt={handleFillPrompt} />
          ) : (
            <>
              {messages.map((msg) =>
                msg.role === 'user' ? (
                  <UserBubble key={msg.id} message={msg} />
                ) : (
                  <AssistantTurn
                    key={msg.id}
                    message={msg}
                    onNavigateAdmin={onNavigateAdmin}
                  />
                ),
              )}

              {pendingConfirmations.length >= 2 && (
                <div className="m-batch-confirm glass-card-amber anim-enter">
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--status-warning-text)' }}>
                    共 {pendingConfirmations.length} 项待确认写操作
                  </div>
                  <div className="m-sheet-action-grid">
                    <button
                      type="button"
                      className="pill-btn m-btn-tall"
                      disabled={isStreaming}
                      onClick={() => handleBatch('reject')}
                    >
                      全部拒绝
                    </button>
                    <button
                      type="button"
                      className="pill-btn pill-btn-primary m-btn-tall"
                      disabled={isStreaming}
                      onClick={() => handleBatch('approve')}
                    >
                      全部批准
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      <div className="m-dock-region">
        {showScrollBottom && (
          <button
            type="button"
            className="m-scroll-bottom-btn glass-popover anim-popover"
            aria-label="回到底部"
            onClick={handleScrollBottom}
          >
            <ArrowDown size={16} strokeWidth={2.1} />
          </button>
        )}

        <MobileComposerDock
          draft={draft}
          setDraft={setDraft}
          textareaRef={textareaRef}
          onNavigateAdmin={onNavigateAdmin}
          onScrollToPendingConfirm={handleScrollBottom}
        />
      </div>
    </div>
  );
}
