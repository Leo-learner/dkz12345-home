import { ArrowUpRight } from 'lucide-react';
import { memo } from 'react';
import type { StatusSummaryCard as StatusSummaryCardType } from '../../types/contract';
import { GlassCard } from './GlassCard';

export const StatusSummaryCard = memo(function StatusSummaryCard({
  card,
}: {
  card: StatusSummaryCardType;
}) {
  const total = card.sites.length;
  const okCount = card.sites.filter((s) => s.ok).length;
  const allOk = total > 0 && okCount === total;

  return (
    <GlassCard>
      <div className="card-header">
        <h3 className="card-title">{card.title}</h3>
        <span className={`status-badge ${allOk ? 'status-badge-success' : 'status-badge-warning'}`}>
          {okCount}/{total} 正常
        </span>
      </div>

      <div className="status-sites-grid">
        {card.sites.map((site) => {
          const count =
            typeof site.toolCount === 'number'
              ? `${site.toolCount} 个工具`
              : typeof site.operationCount === 'number'
                ? `${site.operationCount} 项能力`
                : site.ok
                  ? '连通正常'
                  : '连接异常';
          return (
            <a
              key={site.site}
              href={site.url}
              target="_blank"
              rel="noopener noreferrer"
              className="status-site-cell"
              title={site.error || `${site.name} · ${count}`}
            >
              <div className="status-site-top">
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                  <span className={`status-dot ${site.ok ? 'is-ok' : 'is-err'}`} />
                  <span
                    style={{
                      fontSize: 13.5,
                      fontWeight: 600,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {site.name}
                  </span>
                </div>
                <ArrowUpRight size={13} strokeWidth={1.8} color="var(--text-muted)" />
              </div>
              <div style={{ fontSize: 12, color: site.ok ? 'var(--text-muted)' : 'var(--status-danger-text)' }}>
                {site.ok ? count : site.error ? site.error.slice(0, 36) : '连接异常'}
              </div>
            </a>
          );
        })}
      </div>
    </GlassCard>
  );
});
