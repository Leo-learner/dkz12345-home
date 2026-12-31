import type { ReactNode } from 'react';

export type GlassCardVariant = 'default' | 'amber' | 'danger' | 'success';

export function GlassCard({
  variant = 'default',
  className = '',
  children,
}: {
  variant?: GlassCardVariant;
  className?: string;
  children: ReactNode;
}) {
  const variantClass =
    variant === 'amber'
      ? 'glass-card-amber'
      : variant === 'danger'
        ? 'glass-card-danger'
        : variant === 'success'
          ? 'glass-card-success'
          : 'glass-l2';

  return <section className={`portal-card ${variantClass} anim-enter ${className}`}>{children}</section>;
}
