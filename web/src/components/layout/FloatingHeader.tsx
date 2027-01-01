import {
  ArrowUpRight,
  ChevronDown,
  ExternalLink,
  Grid2x2,
  LogOut,
  RotateCcw,
  Settings,
  Smartphone,
  User,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../../stores/authStore';
import { useChatStore } from '../../stores/chatStore';
import { switchSiteVariant } from '../../utils/deviceVariant';
import { SiteIcon } from '../common/SiteIcon';

export function FloatingHeader({
  onScrollTop,
  onNavigateAdmin,
}: {
  onScrollTop: () => void;
  onNavigateAdmin: () => void;
}) {
  const quickLinks = useChatStore((s) => s.quickLinks);
  const messages = useChatStore((s) => s.messages);
  const pendingConfirmations = useChatStore((s) => s.pendingConfirmations);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const resetSession = useChatStore((s) => s.resetSession);

  const user = useAuthStore((s) => s.user);
  const authUrls = useAuthStore((s) => s.authUrls);
  const signOutLocal = useAuthStore((s) => s.signOutLocal);

  const [compactOpen, setCompactOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const compactWrapRef = useRef<HTMLDivElement>(null);
  const accountWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (compactOpen && compactWrapRef.current && !compactWrapRef.current.contains(target)) {
        setCompactOpen(false);
      }
      if (accountOpen && accountWrapRef.current && !accountWrapRef.current.contains(target)) {
        setAccountOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCompactOpen(false);
        setMobileSheetOpen(false);
        setAccountOpen(false);
        setConfirmResetOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [compactOpen, accountOpen]);

  const handleClearClick = () => {
    if (isStreaming || messages.length === 0) return;
    if (pendingConfirmations.length > 0) {
      setConfirmResetOpen(true);
      return;
    }
    void resetSession();
  };

  const handleCompactSitesClick = () => {
    if (window.innerWidth < 768) {
      setMobileSheetOpen(true);
    } else {
      setCompactOpen((v) => !v);
    }
  };

  return (
    <>
      <header className="header-wrap">
        <div className="floating-header glass-bar">
          <div className="header-left">
            <button type="button" className="brand-btn" onClick={onScrollTop}>
              dkz12345
            </button>
            <span
              className="session-badge"
              title="对话仅驻留服务端内存，刷新可恢复当前会话，清空或重启后销毁"
            >
              单会话 · 不存历史
            </span>
          </div>

          <nav className="header-sites-desktop" aria-label="子站快速链接">
            {quickLinks.map((site) => (
              <a
                key={site.site}
                href={site.url}
                target="_blank"
                rel="noopener noreferrer"
                className="site-pill"
                title={site.description}
              >
                <SiteIcon site={site.site} size={14} />
                <span>{site.name}</span>
              </a>
            ))}
          </nav>

          <div className="header-sites-compact" ref={compactWrapRef}>
            <button
              type="button"
              className="pill-btn"
              aria-expanded={compactOpen || mobileSheetOpen}
              aria-haspopup="menu"
              onClick={handleCompactSitesClick}
            >
              <Grid2x2 size={14} strokeWidth={1.8} />
              <span>子站导航</span>
              <ChevronDown size={13} strokeWidth={1.9} />
            </button>

            {compactOpen && (
              <div className="popover-panel subsite-grid-popover glass-popover anim-popover" role="menu">
                {quickLinks.map((site) => (
                  <a
                    key={site.site}
                    href={site.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="subsite-tile"
                    role="menuitem"
                    onClick={() => setCompactOpen(false)}
                  >
                    <SiteIcon site={site.site} size={16} />
                    <div style={{ minWidth: 0 }}>
                      <div className="subsite-tile-title">
                        <span>{site.name}</span>
                        <ArrowUpRight size={12} color="var(--text-muted)" />
                      </div>
                      <div className="subsite-tile-desc">{site.description}</div>
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>

          <div className="header-right">
            <button
              type="button"
              className="pill-btn"
              disabled={isStreaming || messages.length === 0}
              onClick={handleClearClick}
              aria-label="清空会话"
              title="清空当前内存会话"
            >
              <RotateCcw size={13.5} strokeWidth={1.85} />
              <span className="clear-btn-text">清空会话</span>
            </button>

            <button
              type="button"
              className="icon-circle-btn"
              aria-label="后台管理"
              title="后台管理（模型供应商、思考强度与上下文策略）"
              onClick={onNavigateAdmin}
            >
              <Settings size={16} strokeWidth={1.8} />
            </button>

            {user && (
              <div style={{ position: 'relative' }} ref={accountWrapRef}>
                <button
                  type="button"
                  className="icon-circle-btn"
                  aria-label="账号菜单"
                  aria-expanded={accountOpen}
                  title={user.name || user.username}
                  onClick={() => setAccountOpen((v) => !v)}
                >
                  <User size={15.5} strokeWidth={1.8} />
                </button>
                {accountOpen && (
                  <div className="popover-panel account-popover glass-popover anim-popover" role="menu">
                    <div className="account-meta">
                      <div className="account-name">{user.name || user.username}</div>
                      {user.email && <div className="account-email">{user.email}</div>}
                    </div>
                    <button
                      type="button"
                      className="account-menu-item"
                      role="menuitem"
                      onClick={() => {
                        setAccountOpen(false);
                        switchSiteVariant('mobile');
                      }}
                    >
                      <Smartphone size={14} strokeWidth={1.8} />
                      <span>切换到移动专版</span>
                    </button>
                    {authUrls?.account && (
                      <a
                        href={authUrls.account}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="account-menu-item"
                        role="menuitem"
                        onClick={() => setAccountOpen(false)}
                      >
                        <ExternalLink size={14} strokeWidth={1.8} />
                        <span>管理 dkz-auth 账号</span>
                      </a>
                    )}
                    <button
                      type="button"
                      className="account-menu-item"
                      role="menuitem"
                      onClick={() => {
                        setAccountOpen(false);
                        signOutLocal();
                      }}
                    >
                      <LogOut size={14} strokeWidth={1.8} />
                      <span>清除本地登录态</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Bottom Sheet for Sub-sites */}
      {mobileSheetOpen && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="子站快速链接"
          onClick={() => setMobileSheetOpen(false)}
        >
          <div
            className="bottom-sheet glass-popover anim-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" />
            <div className="sheet-header">
              <div>
                <div style={{ fontSize: 15, fontWeight: 600 }}>子站快速链接</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>单会话 · 不存历史</div>
              </div>
              <button
                type="button"
                className="icon-circle-btn"
                aria-label="关闭子站导航"
                onClick={() => setMobileSheetOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="sheet-grid">
              {quickLinks.map((site) => (
                <a
                  key={site.site}
                  href={site.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="subsite-tile"
                  onClick={() => setMobileSheetOpen(false)}
                >
                  <SiteIcon site={site.site} size={16} />
                  <div style={{ minWidth: 0 }}>
                    <div className="subsite-tile-title">
                      <span>{site.name}</span>
                      <ArrowUpRight size={12} color="var(--text-muted)" />
                    </div>
                    <div className="subsite-tile-desc">{site.description}</div>
                  </div>
                </a>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Secondary confirm modal when pending write confirmations exist */}
      {confirmResetOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-confirm-title"
          onClick={() => setConfirmResetOpen(false)}
        >
          <div
            className="modal-card glass-popover anim-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="reset-confirm-title" style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 600 }}>
              确认清空当前会话？
            </h2>
            <p style={{ margin: '0 0 18px', fontSize: 13.5, color: 'var(--text-secondary)' }}>
              当前还有 {pendingConfirmations.length} 项待确认的写操作。清空会话会销毁全部对话内容、待确认操作和暂存文件。
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="pill-btn" onClick={() => setConfirmResetOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className="pill-btn pill-btn-danger"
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
