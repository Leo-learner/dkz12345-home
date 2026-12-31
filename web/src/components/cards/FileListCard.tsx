import { ArrowRight, Check, Copy, Download, Eye, RefreshCw, Upload } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { useChatStore } from '../../stores/chatStore';
import { useToastStore } from '../../stores/toastStore';
import type { FileListCard as FileListCardType } from '../../types/contract';
import { copyToClipboard, formatBytes, formatRelativeTime } from '../../utils/format';
import { FileTypeBadge } from '../common/FileTypeBadge';
import { GlassCard } from './GlassCard';

export const FileListCard = memo(function FileListCard({ card }: { card: FileListCardType }) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [ticketStale, setTicketStale] = useState(false);
  const shortcuts = useChatStore((s) => s.shortcuts);
  const runShortcut = useChatStore((s) => s.runShortcut);

  useEffect(() => {
    // Download/preview HMAC tickets expire after 10 minutes
    const timer = window.setTimeout(() => setTicketStale(true), 9.5 * 60_000);
    return () => window.clearTimeout(timer);
  }, [card.id]);

  const handleCopyShare = async (fileId: string, shareUrl: string) => {
    const ok = await copyToClipboard(shareUrl);
    if (ok) {
      setCopiedId(fileId);
      useToastStore.getState().push('快传链接已复制到剪贴板', 'success');
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === fileId ? null : cur));
      }, 2000);
    } else {
      useToastStore.getState().push('复制失败，请手动复制', 'error');
    }
  };

  const triggerShortcutById = (id: string) => {
    const found = shortcuts.find((s) => s.id === id);
    if (found) {
      void runShortcut(found);
    }
  };

  const storageCount =
    typeof card.storage?.fileCount === 'number' ? card.storage.fileCount : card.total;
  const storageUsed =
    typeof card.storage?.usedBytes === 'number' ? formatBytes(card.storage.usedBytes) : null;
  const quotaSummary =
    storageCount > 0 || storageUsed
      ? [storageCount ? `${storageCount} 个文件` : '', storageUsed || ''].filter(Boolean).join(' · ')
      : null;

  return (
    <GlassCard>
      <div className="card-header">
        <div className="card-title-group">
          <h3 className="card-title">{card.title}</h3>
        </div>
        {quotaSummary && <span className="status-badge status-badge-neutral">{quotaSummary}</span>}
      </div>

      {card.items.length === 0 ? (
        <div className="card-empty-state">
          <span>当前空间暂无文件</span>
          <button
            type="button"
            className="pill-btn"
            onClick={() => triggerShortcutById('clawdrop-upload')}
          >
            <Upload size={13} strokeWidth={1.8} />
            立即上传
          </button>
        </div>
      ) : (
        <div className="file-rows">
          {card.items.map((item) => {
            const relTime = formatRelativeTime(item.uploadedAt);
            const isCopied = copiedId === item.id;
            return (
              <div key={item.id} className="file-row">
                <div className="file-row-left">
                  <FileTypeBadge name={item.name} mimeType={item.mimeType} />
                  <div className="file-info">
                    <div className="file-name" title={item.name}>
                      {item.name}
                    </div>
                    <div className="file-meta">
                      <span>{formatBytes(item.size)}</span>
                      {relTime && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{relTime}</span>
                        </>
                      )}
                      {item.shareUrl && (
                        <span className="status-badge status-badge-success" style={{ padding: '1px 7px', fontSize: 11 }}>
                          已开启快传
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="file-actions">
                  {item.shareUrl && (
                    <button
                      type="button"
                      className="card-action-pill"
                      onClick={() => void handleCopyShare(item.id, item.shareUrl!)}
                    >
                      {isCopied ? <Check size={12.5} strokeWidth={2} /> : <Copy size={12.5} strokeWidth={1.8} />}
                      {isCopied ? '已复制' : '复制链接'}
                    </button>
                  )}
                  {item.previewUrl && (
                    <a
                      href={item.previewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="card-action-pill"
                    >
                      <Eye size={12.5} strokeWidth={1.8} />
                      预览
                    </a>
                  )}
                  <a href={item.downloadUrl} download={item.name} className="card-action-pill">
                    <Download size={12.5} strokeWidth={1.8} />
                    下载
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {(card.quickLink || ticketStale) && (
        <div className="card-footer-link">
          {card.quickLink ? (
            <a
              href={card.quickLink.url}
              target="_blank"
              rel="noopener noreferrer"
              className="blue-arrow-link"
            >
              {card.quickLink.label}
              <ArrowRight size={14} strokeWidth={1.9} />
            </a>
          ) : (
            <span />
          )}

          {ticketStale && (
            <button
              type="button"
              className="card-action-pill"
              onClick={() => triggerShortcutById('clawdrop-list-files')}
            >
              <RefreshCw size={12} strokeWidth={1.9} />
              链接可能已过期，刷新清单
            </button>
          )}
        </div>
      )}
    </GlassCard>
  );
});
