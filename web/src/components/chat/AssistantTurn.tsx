import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { memo, useState } from 'react';
import { useChatStore, type ChatMessageItem, type ToolExecutionEntry } from '../../stores/chatStore';
import { formatTokensCompact } from '../../utils/format';
import { CardRenderer } from '../cards/CardRenderer';
import { MarkdownView } from '../common/MarkdownView';

function ReasoningCollapse({
  text,
  streaming,
}: {
  text: string;
  streaming?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="reasoning-box">
      <button
        type="button"
        className="reasoning-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
          {streaming ? (
            <span
              className="anim-pulse-dot"
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: 'var(--accent-primary)',
                display: 'inline-block',
              }}
            />
          ) : (
            <Sparkles size={13} strokeWidth={1.8} />
          )}
          <span>{streaming ? '思考中…' : '思考过程'}</span>
        </span>
        {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {expanded && <div className="reasoning-body">{text}</div>}
    </div>
  );
}

function ToolExecutionPill({ tool }: { tool: ToolExecutionEntry }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="tool-pill">
      <button
        type="button"
        className="tool-pill-btn"
        aria-expanded={expanded}
        aria-busy={tool.status === 'running'}
        onClick={() => setExpanded((v) => !v)}
      >
        {tool.status === 'running' && (
          <Loader2 size={13} strokeWidth={2} className="anim-spin" color="var(--accent-primary)" />
        )}
        {tool.status === 'success' && (
          <Check size={13} strokeWidth={2.2} color="var(--status-success)" />
        )}
        {tool.status === 'error' && (
          <AlertCircle size={13} strokeWidth={2} color="var(--status-danger)" />
        )}
        <span>
          {tool.status === 'running'
            ? `${tool.summary}…`
            : tool.status === 'success'
              ? `${tool.summary}${typeof tool.durationMs === 'number' ? ` · ${tool.durationMs}ms` : ''}`
              : `工具执行失败：${tool.toolName}`}
        </span>
        {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
      </button>
      {expanded && (
        <div className="tool-pill-detail">
          <div>工具：{tool.toolName}</div>
          <div>摘要：{tool.summary}</div>
        </div>
      )}
    </div>
  );
}

export const AssistantTurn = memo(function AssistantTurn({
  message,
  onNavigateAdmin,
}: {
  message: ChatMessageItem;
  onNavigateAdmin: () => void;
}) {
  const retryMessage = useChatStore((s) => s.retryMessage);
  const isStreamingGlobal = useChatStore((s) => s.isStreaming);

  const showInitialTyping =
    message.isStreaming &&
    !message.content &&
    !message.reasoning &&
    (!message.tools || message.tools.length === 0) &&
    message.cards.length === 0;

  return (
    <article className="assistant-turn anim-enter" aria-label="AI 回复">
      {message.contextCompacted && (
        <div
          className="context-notice"
          title={`上下文处理前 ${formatTokensCompact(message.contextCompacted.beforeTokens)} tokens → 处理后 ${formatTokensCompact(message.contextCompacted.afterTokens)} tokens`}
        >
          <SlidersHorizontal size={12} strokeWidth={1.8} />
          <span>
            {message.contextCompacted.mode === 'rolling'
              ? `已自动清理早期上下文（滚动窗口，释放 ${message.contextCompacted.droppedMessages} 条消息）`
              : `已自动压缩早期上下文（${formatTokensCompact(message.contextCompacted.beforeTokens)} → ${formatTokensCompact(message.contextCompacted.afterTokens)} tokens）`}
          </span>
        </div>
      )}

      {message.reasoning && (
        <ReasoningCollapse text={message.reasoning} streaming={message.reasoningStreaming} />
      )}

      {message.tools && message.tools.length > 0 && (
        <div className="tool-pills-wrap">
          {message.tools.map((tool) => (
            <ToolExecutionPill key={tool.callId} tool={tool} />
          ))}
        </div>
      )}

      {showInitialTyping && (
        <div className="typing-indicator" aria-busy="true">
          <span className="typing-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span>思考与连接中…</span>
        </div>
      )}

      {message.isShortcutLoading && (
        <div
          className="portal-card glass-l2"
          aria-busy="true"
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <div className="skeleton-shimmer" style={{ width: '40%', height: 18, borderRadius: 999 }} />
          <div className="skeleton-shimmer" style={{ width: '100%', height: 42, borderRadius: 12 }} />
          <div className="skeleton-shimmer" style={{ width: '85%', height: 42, borderRadius: 12 }} />
        </div>
      )}

      {message.content && (
        <MarkdownView content={message.content} streaming={Boolean(message.isStreaming)} />
      )}

      {message.cards.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {message.cards.map((card) => (
            <CardRenderer key={card.id} card={card} />
          ))}
        </div>
      )}

      {message.error && (
        <div
          role="alert"
          className={`inline-alert-card ${
            message.error.isModelConfigError ? 'glass-card-amber' : 'glass-card-danger'
          }`}
        >
          <div className="inline-alert-content">
            {message.error.isModelConfigError ? (
              <AlertTriangle size={18} strokeWidth={1.9} color="var(--status-warning-text)" style={{ flexShrink: 0, marginTop: 2 }} />
            ) : (
              <AlertCircle size={18} strokeWidth={1.9} color="var(--status-danger-text)" style={{ flexShrink: 0, marginTop: 2 }} />
            )}
            <div>
              <div
                className="inline-alert-title"
                style={{
                  color: message.error.isModelConfigError
                    ? 'var(--status-warning-text)'
                    : 'var(--status-danger-text)',
                }}
              >
                {message.error.isModelConfigError ? '尚未配置可用 AI 模型' : '请求未能完成'}
              </div>
              <div className="inline-alert-desc">
                {message.error.isModelConfigError
                  ? '前往后台管理填写任意供应商 API Key 即可开启 AI 对话（底部的快捷指令与文件上传仍可免 Key 直接使用）。'
                  : message.error.message}
              </div>
            </div>
          </div>

          {message.error.isModelConfigError ? (
            <button type="button" className="pill-btn pill-btn-primary" onClick={onNavigateAdmin}>
              前往后台配置
              <ArrowRight size={14} />
            </button>
          ) : (
            message.error.retryPrompt && (
              <button
                type="button"
                className="pill-btn"
                disabled={isStreamingGlobal}
                onClick={() =>
                  void retryMessage(message.error!.retryPrompt!, message.error!.retryAttachments)
                }
              >
                <RotateCw size={13} />
                重试上一条
              </button>
            )
          )}
        </div>
      )}
    </article>
  );
});
