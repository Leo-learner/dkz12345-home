import { useCallback, useEffect, useRef } from 'react';
import { useChatStore } from '../../stores/chatStore';
import { AssistantTurn } from './AssistantTurn';
import { EmptyWelcome } from './EmptyWelcome';
import { UserBubble } from './UserBubble';

export function MessageStream({
  scrollContainerRef,
  onNavigateAdmin,
  onFillPrompt,
  onShowScrollBottomChange,
}: {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  onNavigateAdmin: () => void;
  onFillPrompt: (text: string) => void;
  onShowScrollBottomChange: (show: boolean) => void;
}) {
  const messages = useChatStore((s) => s.messages);
  const bootstrapped = useChatStore((s) => s.bootstrapped);
  const pendingConfirmations = useChatStore((s) => s.pendingConfirmations);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const resolveConfirmationBatch = useChatStore((s) => s.resolveConfirmationBatch);

  const stickToBottomRef = useRef(true);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distance <= 80;
    stickToBottomRef.current = atBottom;
    onShowScrollBottomChange(!atBottom);
  }, [scrollContainerRef, onShowScrollBottomChange]);

  const lastMessage = messages[messages.length - 1];
  const scrollTrigger = `${messages.length}:${lastMessage?.content.length || 0}:${lastMessage?.cards.length || 0}:${lastMessage?.tools?.length || 0}`;

  useEffect(() => {
    if (!stickToBottomRef.current) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [scrollTrigger, scrollContainerRef]);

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
    <main
      ref={scrollContainerRef}
      className="stream-scroll"
      onScroll={handleScroll}
      aria-label="对话消息流"
    >
      <div
        className="stream-inner"
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
      >
        {!bootstrapped && messages.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingTop: 24 }}>
            <div className="skeleton-shimmer" style={{ width: '56%', height: 26, borderRadius: 999, alignSelf: 'center' }} />
            <div className="skeleton-shimmer" style={{ width: '100%', height: 110, borderRadius: 20 }} />
          </div>
        ) : messages.length === 0 ? (
          <EmptyWelcome onFillPrompt={onFillPrompt} />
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
              <div className="batch-confirm-bar glass-card-amber anim-enter">
                <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--status-warning-text)' }}>
                  共 {pendingConfirmations.length} 项待确认写操作
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="pill-btn"
                    disabled={isStreaming}
                    onClick={() => handleBatch('reject')}
                  >
                    全部拒绝
                  </button>
                  <button
                    type="button"
                    className="pill-btn pill-btn-primary"
                    disabled={isStreaming}
                    onClick={() => handleBatch('approve')}
                  >
                    全部批准执行
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
