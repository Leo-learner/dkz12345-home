import { AlertCircle, Paperclip, RotateCw } from 'lucide-react';
import { memo } from 'react';
import { useChatStore, type ChatMessageItem } from '../../stores/chatStore';
import { formatBytes } from '../../utils/format';

export const UserBubble = memo(function UserBubble({ message }: { message: ChatMessageItem }) {
  const retryMessage = useChatStore((s) => s.retryMessage);
  const isStreaming = useChatStore((s) => s.isStreaming);

  return (
    <div className="user-row anim-enter">
      {message.sendStatus === 'failed' && (
        <button
          type="button"
          className="pill-btn"
          style={{ height: 28, padding: '0 10px', fontSize: 12, color: 'var(--status-danger-text)' }}
          disabled={isStreaming}
          onClick={() =>
            void retryMessage(
              message.content,
              message.attachments?.map((a) => a.id),
            )
          }
          title="发送失败，点击重试"
        >
          <AlertCircle size={13} />
          <RotateCw size={12} />
          重试
        </button>
      )}
      <div className={`user-bubble${message.sendStatus === 'sending' ? ' is-sending' : ''}`}>
        {message.attachments && message.attachments.length > 0 && (
          <div className="user-attachments">
            {message.attachments.map((att) => (
              <a
                key={att.id}
                href={att.downloadUrl}
                download={att.originalName}
                className="attachment-chip-link"
                title={`${att.originalName} (${formatBytes(att.size)})`}
              >
                <Paperclip size={12} strokeWidth={1.9} />
                <span>{att.originalName}</span>
                <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>
                  {formatBytes(att.size)}
                </span>
              </a>
            ))}
          </div>
        )}
        <div>{message.content}</div>
      </div>
    </div>
  );
});
