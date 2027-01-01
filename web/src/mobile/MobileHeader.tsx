import { ExternalLink, LogOut, Monitor, Settings, Trash2, User, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuthStore } from '../stores/authStore';
import { useChatStore } from '../stores/chatStore';
import { switchSiteVariant } from '../utils/deviceVariant';

export function MobileHeader({
  onScrollTop,
  onNavigateAdmin,
}: {
  onScrollTop: () => void;
  onNavigateAdmin: () => void;
}) {
  const messages = useChatStore((s) => s.messages);
  const pendingConfirmations = useChatStore((s) => s.pendingConfirmations);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const resetSession = useChatStore((s) => s.resetSession);

  const user = useAuthStore((s) => s.user);
  const authUrls = useAuthStore((s) => s.authUrls);
  const signOutLocal = useAuthStore((s) => s.signOutLocal);

  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountSheetOpen(false);
        setConfirmResetOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleClearClick = () => {
    if (isStreaming || messages.length === 0) return;
    if (pendingConfirmations.length > 0) {
      setConfirmResetOpen(true);
      return;
    }
    void resetSession();
  };

  return (
    <>
      <header className="m-header">
        <div className="m-header-left">
          <button type="button" className="m-brand-btn" onClick={onScrollTop}>
            dkz12345
          </button>
          <span
            className="m-session-badge"
            title="对话仅驻留服务端内存，清空或重启后销毁"
          >
            单会话
          </span>
        </div>

        <div className="m-header-actions">
          <button
            type="button"
            className="m-icon-btn"
            disabled={isStreaming || messages.length === 0}
            aria-label="清空会话"
            title="清空当前会话"
            onClick={handleClearClick}
          >
            <Trash2 size={18} strokeWidth={1.85} />
          </button>

          <button
            type="button"
            className="m-icon-btn"
            aria-label="后台管理"
            title="后台管理"
            onClick={onNavigateAdmin}
          >
            <Settings size={18.5} strokeWidth={1.85} />
          </button>

          {user && (
            <button
              type="button"
              className="m-icon-btn"
              aria-label="账号与视图"
              aria-expanded={accountSheetOpen}
              onClick={() => setAccountSheetOpen(true)}
            >
              <User size={18} strokeWidth={1.85} />
            </button>
          )}
        </div>
      </header>

      {/* Mobile Account & View Switcher Bottom Sheet */}
      {accountSheetOpen && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="账号与视图设置"
          onClick={() => setAccountSheetOpen(false)}
        >
          <div
            className="bottom-sheet glass-popover anim-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <div className="sheet-header">
              <div>
                <div className="m-sheet-title">{user?.name || user?.username || '站点主人'}</div>
                {user?.email && <div className="m-sheet-sub">{user.email}</div>}
              </div>
              <button
                type="button"
                className="m-icon-btn"
                aria-label="关闭菜单"
                onClick={() => setAccountSheetOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="m-sheet-list">
              <button
                type="button"
                className="m-sheet-row"
                onClick={() => {
                  setAccountSheetOpen(false);
                  switchSiteVariant('desktop');
                }}
              >
                <Monitor size={17} strokeWidth={1.8} />
                <div className="m-sheet-row-body">
                  <div className="m-sheet-row-label">切换到桌面版</div>
                  <div className="m-sheet-row-desc">以完整桌面布局浏览当前站点</div>
                </div>
              </button>

              {authUrls?.account && (
                <a
                  href={authUrls.account}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="m-sheet-row"
                  onClick={() => setAccountSheetOpen(false)}
                >
                  <ExternalLink size={17} strokeWidth={1.8} />
                  <div className="m-sheet-row-body">
                    <div className="m-sheet-row-label">管理 dkz-auth 账号</div>
                    <div className="m-sheet-row-desc">修改密码、通行密钥与登录设备</div>
                  </div>
                </a>
              )}

              <button
                type="button"
                className="m-sheet-row is-danger"
                onClick={() => {
                  setAccountSheetOpen(false);
                  signOutLocal();
                }}
              >
                <LogOut size={17} strokeWidth={1.8} />
                <div className="m-sheet-row-body">
                  <div className="m-sheet-row-label">清除本地登录态</div>
                  <div className="m-sheet-row-desc">移除当前内存令牌并重新鉴权</div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pending confirmations clear-session sheet */}
      {confirmResetOpen && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="m-reset-confirm-title"
          onClick={() => setConfirmResetOpen(false)}
        >
          <div
            className="bottom-sheet glass-popover anim-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <h2 id="m-reset-confirm-title" className="m-sheet-title" style={{ margin: '0 0 6px' }}>
              确认清空当前会话？
            </h2>
            <p className="m-sheet-sub" style={{ margin: '0 0 18px', fontSize: 13.5, lineHeight: 1.55 }}>
              当前还有 {pendingConfirmations.length} 项待确认的写操作。清空会话会销毁全部对话内容、待确认操作和暂存文件。
            </p>
            <div className="m-sheet-action-grid">
              <button
                type="button"
                className="pill-btn m-btn-tall"
                onClick={() => setConfirmResetOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="pill-btn pill-btn-danger m-btn-tall"
                onClick={() => {
                  setConfirmResetOpen(false);
                  void resetSession();
                }}
              >
                确认清空
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
