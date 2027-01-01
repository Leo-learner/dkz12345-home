import {
  ArrowUpRight,
  ChevronRight,
  LogOut,
  Monitor,
  MoreHorizontal,
  SlidersHorizontal,
  Trash2,
  User,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../stores/authStore';
import { useChatStore } from '../stores/chatStore';
import { switchSiteVariant } from '../utils/deviceVariant';

export function MobileHeader({
  onBrandClick,
  onNavigateAdmin,
}: {
  onBrandClick: () => void;
  onNavigateAdmin: () => void;
}) {
  const messages = useChatStore((s) => s.messages);
  const pendingConfirmations = useChatStore((s) => s.pendingConfirmations);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const resetSession = useChatStore((s) => s.resetSession);

  const user = useAuthStore((s) => s.user);
  const authUrls = useAuthStore((s) => s.authUrls);
  const signOutLocal = useAuthStore((s) => s.signOutLocal);

  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen && !confirmResetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setConfirmResetOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (!menuOpen) return;
      const target = e.target as Node | null;
      if (menuWrapRef.current && target && !menuWrapRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [menuOpen, confirmResetOpen]);

  const canClearSession = !isStreaming && messages.length > 0;
  const displayName = user?.name || user?.username || 'dkz12345';
  const avatarInitial = displayName.trim().slice(0, 1).toUpperCase() || 'D';

  const handleClearClick = () => {
    if (!canClearSession) return;
    setMenuOpen(false);
    if (pendingConfirmations.length > 0) {
      setConfirmResetOpen(true);
      return;
    }
    void resetSession();
  };

  return (
    <>
      <header className="m-header">
        <button type="button" className="m-brand-btn" onClick={onBrandClick}>
          dkz12345
        </button>

        <div className="m-menu-anchor" ref={menuWrapRef}>
          <button
            type="button"
            className={`m-more-btn${menuOpen ? ' is-open' : ''}`}
            aria-label="更多菜单"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <MoreHorizontal size={19} strokeWidth={2.1} />
          </button>

          {menuOpen && (
            <div
              className="m-header-popover glass-popover anim-popover"
              role="menu"
              aria-label="工作台菜单"
            >
              <div className="m-menu-account">
                <div className="m-menu-avatar" aria-hidden="true">
                  {avatarInitial}
                </div>
                <div className="m-menu-account-info">
                  <div className="m-menu-account-name">{displayName}</div>
                  {user?.email && <div className="m-menu-account-email">{user.email}</div>}
                </div>
              </div>

              <div className="m-menu-group">
                <button
                  type="button"
                  role="menuitem"
                  className="m-menu-item"
                  disabled={!canClearSession}
                  onClick={handleClearClick}
                >
                  <Trash2 size={17} strokeWidth={1.8} className="m-menu-item-icon" />
                  <span className="m-menu-item-label">清空会话</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  className="m-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigateAdmin();
                  }}
                >
                  <SlidersHorizontal size={17} strokeWidth={1.8} className="m-menu-item-icon" />
                  <span className="m-menu-item-label">后台管理 (/admin)</span>
                  <ChevronRight size={16} strokeWidth={1.8} className="m-menu-item-trailing" />
                </button>

                <button
                  type="button"
                  role="menuitem"
                  className="m-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    switchSiteVariant('desktop');
                  }}
                >
                  <Monitor size={17} strokeWidth={1.8} className="m-menu-item-icon" />
                  <span className="m-menu-item-label">切换到桌面版</span>
                  <ChevronRight size={16} strokeWidth={1.8} className="m-menu-item-trailing" />
                </button>
              </div>

              <div className="m-menu-group">
                {authUrls?.account && (
                  <a
                    role="menuitem"
                    href={authUrls.account}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="m-menu-item"
                    onClick={() => setMenuOpen(false)}
                  >
                    <User size={17} strokeWidth={1.8} className="m-menu-item-icon" />
                    <span className="m-menu-item-label">管理 dkz-auth 账号</span>
                    <ArrowUpRight size={16} strokeWidth={1.8} className="m-menu-item-trailing" />
                  </a>
                )}

                <button
                  type="button"
                  role="menuitem"
                  className="m-menu-item is-danger"
                  onClick={() => {
                    setMenuOpen(false);
                    signOutLocal();
                  }}
                >
                  <LogOut size={17} strokeWidth={1.8} className="m-menu-item-icon" />
                  <span className="m-menu-item-label">清除本地登录态</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Secondary confirmation modal when clearing session with pending write confirmations */}
      {confirmResetOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="m-reset-confirm-title"
          onClick={() => setConfirmResetOpen(false)}
        >
          <div
            className="modal-card glass-popover anim-popover"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="m-reset-confirm-title" className="m-dialog-title">
              确认清空当前会话？
            </h2>
            <p className="m-dialog-desc">
              当前还有 {pendingConfirmations.length} 项待确认的写操作。清空会话会销毁全部对话内容、待确认操作和暂存文件。
            </p>
            <div className="m-dialog-actions">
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
