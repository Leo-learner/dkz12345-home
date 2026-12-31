import { AlertTriangle, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { useChatStore } from '../../stores/chatStore';
import type { ConfirmationCard as ConfirmationCardType } from '../../types/contract';
import { formatRemainingTime } from '../../utils/format';
import { GlassCard } from './GlassCard';

export const ConfirmationCard = memo(function ConfirmationCard({
  card,
}: {
  card: ConfirmationCardType;
}) {
  const isStreaming = useChatStore((s) => s.isStreaming);
  const isSubmitting = useChatStore((s) => Boolean(s.submittingConfirmationIds[card.confirmationId]));
  const resolveConfirmation = useChatStore((s) => s.resolveConfirmation);

  const [showArgs, setShowArgs] = useState(false);
  const [showNoteInput, setShowNoteInput] = useState(false);
  const [rejectNote, setRejectNote] = useState('');
  const [expiryInfo, setExpiryInfo] = useState(() => formatRemainingTime(card.expiresAt));

  useEffect(() => {
    if (card.status !== 'pending') return;
    const id = window.setInterval(() => {
      setExpiryInfo(formatRemainingTime(card.expiresAt));
    }, 30_000);
    return () => window.clearInterval(id);
  }, [card.expiresAt, card.status]);

  const effectiveStatus =
    card.status === 'pending' && expiryInfo.expired ? 'expired' : card.status;
  const isPending = effectiveStatus === 'pending';

  const variant =
    effectiveStatus === 'approved'
      ? 'success'
      : card.destructive
        ? 'danger'
        : 'amber';

  let statusClass = 'status-badge-warning';
  let statusText = '待确认';
  if (isSubmitting) {
    statusClass = 'status-badge-info';
    statusText = '执行中…';
  } else if (effectiveStatus === 'approved') {
    statusClass = 'status-badge-success';
    statusText = '已执行';
  } else if (effectiveStatus === 'rejected') {
    statusClass = 'status-badge-neutral';
    statusText = '已拒绝';
  } else if (effectiveStatus === 'expired') {
    statusClass = 'status-badge-neutral';
    statusText = '已过期';
  }

  const argKeys = Object.keys(card.arguments || {});

  return (
    <GlassCard variant={variant}>
      <div className="confirm-body">
        <div className="confirm-left">
          <div className="card-title-group" style={{ flexWrap: 'wrap' }}>
            <h3 className="card-title">{card.title}</h3>
            <span className={`status-badge ${statusClass}`}>
              {isSubmitting && <Loader2 size={11} className="anim-spin" />}
              {statusText}
            </span>
            {card.destructive && isPending && (
              <span className="status-badge status-badge-danger">
                <AlertTriangle size={11} strokeWidth={2} />
                高危操作
              </span>
            )}
            {isPending && expiryInfo.label && (
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{expiryInfo.label}</span>
            )}
          </div>
          <p className="confirm-summary">{card.summary}</p>
        </div>

        {isPending && (
          <div className="confirm-actions">
            <button
              type="button"
              className="pill-btn"
              disabled={isStreaming || isSubmitting}
              onClick={() => {
                if (showNoteInput) {
                  void resolveConfirmation(card.confirmationId, 'reject', rejectNote);
                } else {
                  void resolveConfirmation(card.confirmationId, 'reject');
                }
              }}
            >
              拒绝
            </button>
            <button
              type="button"
              className={`pill-btn ${card.destructive ? 'pill-btn-danger' : 'pill-btn-primary'}`}
              disabled={isStreaming || isSubmitting}
              onClick={() => void resolveConfirmation(card.confirmationId, 'approve')}
            >
              {card.destructive ? '确认高危执行' : '确认执行'}
            </button>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        {argKeys.length > 0 && (
          <button
            type="button"
            className="confirm-args-toggle"
            aria-expanded={showArgs}
            onClick={() => setShowArgs((v) => !v)}
          >
            {showArgs ? '收起参数' : `查看参数 (${argKeys.length})`}
            {showArgs ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        )}

        {isPending && (
          <button
            type="button"
            className="confirm-args-toggle"
            onClick={() => setShowNoteInput((v) => !v)}
          >
            {showNoteInput ? '收起拒绝说明' : '附带拒绝说明'}
          </button>
        )}
      </div>

      {showArgs && (
        <pre className="confirm-args-panel">{JSON.stringify(card.arguments, null, 2)}</pre>
      )}

      {isPending && showNoteInput && (
        <div className="confirm-note-row">
          <input
            type="text"
            className="confirm-note-input"
            placeholder="可选：说明拒绝原因，反馈给 AI（回车或点击拒绝提交）"
            value={rejectNote}
            maxLength={500}
            onChange={(e) => setRejectNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !isStreaming && !isSubmitting) {
                e.preventDefault();
                void resolveConfirmation(card.confirmationId, 'reject', rejectNote);
              }
            }}
          />
          <button
            type="button"
            className="pill-btn"
            style={{ height: 32 }}
            disabled={isStreaming || isSubmitting}
            onClick={() => void resolveConfirmation(card.confirmationId, 'reject', rejectNote)}
          >
            带理由拒绝
          </button>
        </div>
      )}
    </GlassCard>
  );
});
