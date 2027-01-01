import { ArrowDown } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AssistantTurn } from '../components/chat/AssistantTurn';
import { UserBubble } from '../components/chat/UserBubble';
import { useChatStore } from '../stores/chatStore';
import type { ShortcutItem } from '../types/contract';
import { MobileComposerDock } from './MobileComposerDock';
import { MobileEmptyWelcome } from './MobileEmptyWelcome';
import { MobileHeader } from './MobileHeader';
import { MobileShortcutsTab } from './MobileShortcutsTab';
import { MobileSubsitesTab } from './MobileSubsitesTab';
import { MobileTabBar, type MobileTabId } from './MobileTabBar';

export function MobileWorkspacePage({ onNavigateAdmin }: { onNavigateAdmin: () => void }) {
  const bootstrapWorkspace = useChatStore((s) => s.bootstrapWorkspace);
  const messages = useChatStore((s) => s.messages);
  const bootstrapped = useChatStore((s) => s.bootstrapped);
  const pendingConfirmations = useChatStore((s) => s.pendingConfirmations);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const shortcuts = useChatStore((s) => s.shortcuts);
  const runShortcut = useChatStore((s) => s.runShortcut);
  const resolveConfirmationBatch = useChatStore((s) => s.resolveConfirmationBatch);

  const [activeTab, setActiveTab] = useState<MobileTabId>('chat');
  const [draft, setDraft] = useState('');
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const chatScrollRef = useRef<HTMLDivElement>(null);
  const pageScrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    void bootstrapWorkspace();
  }, [bootstrapWorkspace]);

  const handleChatScroll = useCallback(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distance <= 90;
    stickToBottomRef.current = atBottom;
    setShowScrollBottom(!atBottom && messages.length > 0);
  }, [messages.length]);

  const lastMessage = messages[messages.length - 1];
  const scrollTrigger = `${activeTab}:${messages.length}:${lastMessage?.content.length || 0}:${lastMessage?.cards.length || 0}:${lastMessage?.tools?.length || 0}`;

  useEffect(() => {
    if (activeTab !== 'chat') return;
    if (!stickToBottomRef.current) return;
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [activeTab, scrollTrigger]);

  const handleBrandClick = useCallback(() => {
    if (activeTab === 'chat') {
      chatScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      pageScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [activeTab]);

  const handleScrollBottom = useCallback(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, []);

  const handleFillPrompt = useCallback((text: string) => {
    setDraft(text);
    setActiveTab('chat');
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }, []);

  const handleExecuteShortcut = useCallback(
    (shortcut: ShortcutItem) => {
      stickToBottomRef.current = true;
      setActiveTab('chat');
      void runShortcut(shortcut);
    },
    [runShortcut],
  );

  const handleCheckAllStatus = useCallback(() => {
    const hubShortcut = shortcuts.find((s) => s.id === 'hub-status') || {
      id: 'hub-status',
      label: '检查全部子站状态',
      description: '查看 6 个子站的实时连通状态与可用工具数',
      site: 'hub' as const,
      kind: 'read_mcp' as const,
      prompt: '帮我检查一下全部 6 个子站的连通状态',
    };
    stickToBottomRef.current = true;
    setActiveTab('chat');
    void runShortcut(hubShortcut);
  }, [shortcuts, runShortcut]);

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
      <MobileHeader onBrandClick={handleBrandClick} onNavigateAdmin={onNavigateAdmin} />

      {activeTab === 'chat' ? (
        <>
          <main
            ref={chatScrollRef}
            className="m-stream-scroll"
            onScroll={handleChatScroll}
            aria-label="移动端对话流"
          >
            <div
              className="m-stream-inner"
              role="log"
              aria-live="polite"
              aria-relevant="additions text"
            >
              {!bootstrapped && messages.length === 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 12 }}>
                  <div className="skeleton-shimmer" style={{ width: '58%', height: 22, borderRadius: 999 }} />
                  <div className="skeleton-shimmer" style={{ width: '100%', height: 84, borderRadius: 16 }} />
                  <div className="skeleton-shimmer" style={{ width: '100%', height: 84, borderRadius: 16 }} />
                </div>
              ) : messages.length === 0 ? (
                <MobileEmptyWelcome onFillPrompt={handleFillPrompt} />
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
                      <div className="m-dialog-actions">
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

          <div className="m-composer-float-region">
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
              onScrollToPendingConfirm={handleScrollBottom}
            />
          </div>
        </>
      ) : (
        <main
          ref={pageScrollRef}
          className="m-stream-scroll"
          aria-label={activeTab === 'subsites' ? '子站导航' : '快捷指令'}
        >
          {activeTab === 'subsites' ? (
            <MobileSubsitesTab onCheckAllStatus={handleCheckAllStatus} />
          ) : (
            <MobileShortcutsTab
              onExecuteShortcut={handleExecuteShortcut}
              onJumpToChat={() => setActiveTab('chat')}
            />
          )}
        </main>
      )}

      <MobileTabBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        hasPendingConfirm={pendingConfirmations.length > 0}
      />
    </div>
  );
}
