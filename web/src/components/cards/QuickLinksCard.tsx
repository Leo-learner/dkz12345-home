import { ArrowUpRight } from 'lucide-react';
import { memo } from 'react';
import type { QuickLinksCard as QuickLinksCardType } from '../../types/contract';
import { SiteIcon } from '../common/SiteIcon';
import { GlassCard } from './GlassCard';

export const QuickLinksCard = memo(function QuickLinksCard({
  card,
}: {
  card: QuickLinksCardType;
}) {
  return (
    <GlassCard>
      <div className="card-header">
        <h3 className="card-title">{card.title}</h3>
      </div>

      <div className={`quick-links-grid${card.links.length <= 1 ? ' is-single' : ''}`}>
        {card.links.map((link) => (
          <a
            key={`${link.site}_${link.url}`}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="quick-link-subcard"
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0 }}>
              <span
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  background: 'var(--accent-soft-bg)',
                  color: 'var(--accent-primary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <SiteIcon site={link.site} size={16} />
              </span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                  {link.label || link.name}
                </div>
                {link.description && (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2, lineHeight: 1.4 }}>
                    {link.description}
                  </div>
                )}
              </div>
            </div>
            <ArrowUpRight size={15} strokeWidth={1.8} color="var(--text-muted)" style={{ flexShrink: 0 }} />
          </a>
        ))}
      </div>
    </GlassCard>
  );
});
