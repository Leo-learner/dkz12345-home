import { Clock, Lock, RefreshCw, ShieldAlert, Wrench } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';

export function AuthGateScreen() {
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const authUrls = useAuthStore((s) => s.authUrls);
  const errorMessage = useAuthStore((s) => s.errorMessage);
  const initialize = useAuthStore((s) => s.initialize);

  if (status === 'loading') {
    return (
      <main className="auth-gate-screen">
        <div className="auth-gate-card glass-l2 anim-enter" aria-busy="true">
          <div
            className="skeleton-shimmer"
            style={{ width: 52, height: 52, borderRadius: 16 }}
          />
          <div
            className="skeleton-shimmer"
            style={{ width: 180, height: 22, borderRadius: 999 }}
          />
          <div
            className="skeleton-shimmer"
            style={{ width: '86%', height: 14, borderRadius: 999 }}
          />
          <div
            className="skeleton-shimmer"
            style={{ width: 120, height: 36, borderRadius: 999, marginTop: 8 }}
          />
        </div>
      </main>
    );
  }

  let icon = <Lock size={24} strokeWidth={1.8} />;
  let title = '登录 dkz12345 工作台';
  let desc = '请使用你的 dkz12345 账号登录，以开启 AI 对话与全站操作。';
  let actionHref: string | null = authUrls?.signIn || null;
  let actionLabel = '前往登录';
  let isRetry = false;

  if (status === 'needs_reauth') {
    icon = <Clock size={24} strokeWidth={1.8} />;
    title = '请重新验证身份';
    desc = '登录已超过安全有效期，重新确认密码后即可继续操作。';
    actionHref = authUrls?.reauth || null;
    actionLabel = '重新验证';
  } else if (status === 'not_owner') {
    icon = <ShieldAlert size={24} strokeWidth={1.8} />;
    title = '仅限站点主人访问';
    desc = `当前登录账号（${user?.username || user?.email || '未知账号'}）无权操作私有子站工作台。`;
    actionHref = authUrls?.account || null;
    actionLabel = '切换账号';
  } else if (status === 'auth_not_configured') {
    icon = <Wrench size={24} strokeWidth={1.8} />;
    title = '服务尚未完成初始化';
    desc = '后端尚未配置 dkz-auth 公钥或 OWNER_USER_ID，请检查服务端环境变量。';
    actionHref = null;
    actionLabel = '重试连接';
    isRetry = true;
  } else if (status === 'error') {
    icon = <RefreshCw size={24} strokeWidth={1.8} />;
    title = '暂时无法连接服务';
    desc = errorMessage || '后端服务未响应，请确认服务已启动后重试。';
    actionHref = null;
    actionLabel = '重试连接';
    isRetry = true;
  }

  return (
    <main className="auth-gate-screen">
      <section className="auth-gate-card glass-l2 anim-enter" aria-labelledby="auth-gate-heading">
        <div className="auth-icon-wrap" aria-hidden="true">
          {icon}
        </div>
        <h1 id="auth-gate-heading" className="auth-gate-title">
          {title}
        </h1>
        <p className="auth-gate-desc">{desc}</p>

        <div style={{ display: 'flex', gap: 10, marginTop: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
          {actionHref ? (
            <a href={actionHref} className="pill-btn pill-btn-primary">
              {actionLabel}
            </a>
          ) : (
            <button
              type="button"
              className="pill-btn pill-btn-primary"
              onClick={() => void initialize()}
            >
              {actionLabel}
            </button>
          )}
          {!isRetry && (
            <button type="button" className="pill-btn" onClick={() => void initialize()}>
              刷新登录状态
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
