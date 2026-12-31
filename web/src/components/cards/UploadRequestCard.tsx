import { AlertCircle, CheckCircle2, CloudUpload, File as FileIcon, X } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { useChatStore } from '../../stores/chatStore';
import type { UploadRequestCard as UploadRequestCardType } from '../../types/contract';
import { formatBytes, formatRemainingTime } from '../../utils/format';
import { GlassCard } from './GlassCard';

export const UploadRequestCard = memo(function UploadRequestCard({
  card,
}: {
  card: UploadRequestCardType;
}) {
  const isFulfilled = useChatStore((s) => Boolean(s.fulfilledUploadRequestIds[card.requestId]));
  const fulfillUploadRequest = useChatStore((s) => s.fulfillUploadRequest);
  const shortcuts = useChatStore((s) => s.shortcuts);
  const runShortcut = useChatStore((s) => s.runShortcut);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [autoShare, setAutoShare] = useState<boolean>(card.autoShare);
  const [dragOver, setDragOver] = useState(false);
  const [status, setStatus] = useState<'idle' | 'uploading' | 'uploaded' | 'error'>(
    isFulfilled ? 'uploaded' : 'idle',
  );
  const [progress, setProgress] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [expiryInfo, setExpiryInfo] = useState(() => formatRemainingTime(card.expiresAt));

  useEffect(() => {
    if (isFulfilled) {
      setStatus('uploaded');
    }
  }, [isFulfilled]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setExpiryInfo(formatRemainingTime(card.expiresAt));
    }, 30_000);
    return () => window.clearInterval(id);
  }, [card.expiresAt]);

  const effectiveExpired = expiryInfo.expired && status !== 'uploaded' && !isFulfilled;
  const maxBytes = (card.maxSizeMb || 100) * 1024 * 1024;

  const handlePickFile = (file: File | null | undefined) => {
    if (!file || effectiveExpired || status === 'uploading' || status === 'uploaded') return;
    if (file.size > maxBytes) {
      setErrorText(`文件体积 (${formatBytes(file.size)}) 超过上限 ${card.maxSizeMb} MB`);
      setSelectedFile(null);
      return;
    }
    setErrorText(null);
    setSelectedFile(file);
  };

  const handleSubmit = async () => {
    if (!selectedFile || effectiveExpired || status === 'uploading') return;
    setStatus('uploading');
    setProgress(5);
    setErrorText(null);
    try {
      await fulfillUploadRequest({
        uploadRequestId: card.requestId,
        file: selectedFile,
        autoShare,
        onProgress: (pct) => setProgress(pct),
      });
      setStatus('uploaded');
      setProgress(100);
    } catch (err) {
      setStatus('error');
      setErrorText(err instanceof Error ? err.message : '文件上传失败，请重试');
    }
  };

  const handleRecreateUpload = () => {
    const uploadShortcut = shortcuts.find((s) => s.id === 'clawdrop-upload');
    if (uploadShortcut) {
      void runShortcut(uploadShortcut);
    }
  };

  let badgeClass = 'status-badge-info';
  let badgeText = '待上传';
  if (status === 'uploading') {
    badgeClass = 'status-badge-info';
    badgeText = `上传中 ${progress}%`;
  } else if (status === 'uploaded' || isFulfilled) {
    badgeClass = 'status-badge-success';
    badgeText = '已上传';
  } else if (effectiveExpired) {
    badgeClass = 'status-badge-neutral';
    badgeText = '已过期';
  }

  return (
    <GlassCard variant={status === 'uploaded' || isFulfilled ? 'success' : 'default'}>
      <div className="card-header">
        <div className="card-title-group">
          <h3 className="card-title">{card.title}</h3>
          <span className={`status-badge ${badgeClass}`}>{badgeText}</span>
        </div>
        {!effectiveExpired && status !== 'uploaded' && expiryInfo.label && (
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{expiryInfo.label}</span>
        )}
      </div>

      <p className="upload-prompt">{card.prompt}</p>

      {status === 'uploaded' || isFulfilled ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13.5,
            color: 'var(--status-success-text)',
          }}
        >
          <CheckCircle2 size={16} strokeWidth={2} />
          <span>文件已上传至 ClawDrop，下载与快传链接见下方卡片。</span>
        </div>
      ) : effectiveExpired ? (
        <div className="card-empty-state">
          <span>上传请求已过期，可重新触发上传。</span>
          <button type="button" className="pill-btn" onClick={handleRecreateUpload}>
            重新触发上传
          </button>
        </div>
      ) : (
        <>
          <input
            ref={fileInputRef}
            type="file"
            accept={card.accept || '*/*'}
            style={{ display: 'none' }}
            onChange={(e) => {
              handlePickFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <div
            role="button"
            tabIndex={0}
            aria-label="选择或拖拽要上传到 ClawDrop 的文件"
            className={`upload-dropzone${dragOver ? ' is-dragover' : ''}${status === 'uploading' ? ' is-disabled' : ''}`}
            onClick={() => status !== 'uploading' && fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && status !== 'uploading') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (status !== 'uploading') setDragOver(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragOver(false);
              handlePickFile(e.dataTransfer.files?.[0]);
            }}
          >
            <CloudUpload size={24} strokeWidth={1.7} color="var(--accent-primary)" />
            <div className="upload-dropzone-title">点击选择文件，或拖拽文件到此处</div>
            <div className="upload-dropzone-hint">
              单文件上限 {card.maxSizeMb} MB
              {card.accept && card.accept !== '*/*' ? ` · 支持 ${card.accept}` : ''}
            </div>
          </div>

          {selectedFile && (
            <div className="upload-selected-file">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <FileIcon size={16} strokeWidth={1.8} color="var(--accent-primary)" />
                <span
                  style={{
                    fontSize: 13.5,
                    fontWeight: 500,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {selectedFile.name}
                </span>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', flexShrink: 0 }}>
                  ({formatBytes(selectedFile.size)})
                </span>
              </div>
              {status !== 'uploading' && (
                <button
                  type="button"
                  className="staged-chip-remove"
                  aria-label="移除已选文件"
                  onClick={() => setSelectedFile(null)}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          )}

          {status === 'uploading' && (
            <div
              className="upload-progress-track"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="upload-progress-fill" style={{ width: `${progress}%` }} />
            </div>
          )}

          {errorText && (
            <div
              style={{
                marginTop: 10,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12.5,
                color: 'var(--status-danger-text)',
              }}
            >
              <AlertCircle size={14} strokeWidth={2} />
              <span>{errorText}</span>
            </div>
          )}

          <div className="upload-footer">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={autoShare}
                disabled={status === 'uploading'}
                onChange={(e) => setAutoShare(e.target.checked)}
              />
              上传后自动生成 24 小时快传链接
            </label>

            <button
              type="button"
              className="pill-btn pill-btn-primary"
              disabled={!selectedFile || status === 'uploading'}
              onClick={() => void handleSubmit()}
            >
              {status === 'uploading' ? '上传中…' : status === 'error' ? '重新上传' : '确认上传'}
            </button>
          </div>
        </>
      )}
    </GlassCard>
  );
});
