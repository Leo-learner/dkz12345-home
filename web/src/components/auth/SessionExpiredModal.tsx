import { Lock, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useAuthStore } from '../../stores/authStore';
import { useToastStore } from '../../stores/toastStore';

export function SessionExpiredModal() {
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const authUrls = useAuthStore((s) => s.authUrls);
  const retryAfterExpiry = useAuthStore((s) => s.retryAfterExpiry);
  const dismissSessionExpired = useAuthStore((s) => s.dismissSessionExpired);
  const [retrying, setRetrying] = useState(false);

  if (!sessionExpired) return null;

  const isReauth = sessionExpired.code === 'REAUTH_REQUIRED';
  const targetUrl = isReauth
    ? sessionExpired.reauthUrl || authUrls?.reauth
    : sessionExpired.signInUrl || authUrls?.signIn;

  const handleRetry = async () => {
    setRetrying(true);
    const ok = await retryAfterExpiry();
    setRetrying(false);
    if (ok) {
      useToastStore.getState().push('登录态已恢复，可继续操作', 'success');
    } else {
      useToastStore.getState().push('登录态仍未恢复，请先前往登录', 'warning');
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="expired-title">
      <div className="modal-card glass-popover anim-enter">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <span className="auth-icon-wrap" style={{ width: 38, height: 38, borderRadius: 12 }}>
            <Lock size={18} strokeWidth={1.9} />
          </span>
          <h2 id="expired-title" style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>
            {isReauth ? '需要重新验证密码' : '登录态已过期'}
          </h2>
        </div>
        <p style={{ margin: '0 0 18px', fontSize: 13.5, color: 'var(--text-secondary)' }}>
          {sessionExpired.message || '重新登录后即可继续当前对话，已显示的内容不会丢失。'}
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="pill-btn" onClick={dismissSessionExpired}>
            稍后处理
          </button>
          <button
            type="button"
            className="pill-btn"
            disabled={retrying}
            onClick={() => void handleRetry()}
          >
            <RefreshCw size={13} className={retrying ? 'anim-spin' : undefined} />
            重试
          </button>
          {targetUrl && (
            <a
              href={targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="pill-btn pill-btn-primary"
            >
              {isReauth ? '去重新验证' : '去登录'}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
