import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useToastStore } from '../../stores/toastStore';

export function ToastHost() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div className="toast-host" aria-live="polite">
      {toasts.map((toast) => {
        const isAlert = toast.kind === 'error';
        return (
          <div
            key={toast.id}
            role={isAlert ? 'alert' : 'status'}
            className="toast-item glass-popover anim-enter"
          >
            {toast.kind === 'success' && (
              <CheckCircle2 size={16} strokeWidth={2} color="var(--status-success)" />
            )}
            {toast.kind === 'error' && (
              <AlertCircle size={16} strokeWidth={2} color="var(--status-danger)" />
            )}
            {toast.kind === 'warning' && (
              <AlertCircle size={16} strokeWidth={2} color="var(--status-warning)" />
            )}
            {toast.kind === 'info' && (
              <Info size={16} strokeWidth={2} color="var(--accent-primary)" />
            )}
            <span style={{ flex: 1 }}>{toast.message}</span>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="关闭提示"
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--text-muted)',
                display: 'inline-flex',
                padding: 2,
              }}
            >
              <X size={14} strokeWidth={2} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
