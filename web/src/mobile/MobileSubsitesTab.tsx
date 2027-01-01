import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Brain,
  Briefcase,
  CloudUpload,
  Gamepad2,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { useMemo } from 'react';
import { useChatStore } from '../stores/chatStore';
import type { SiteId, SubSiteInfo } from '../types/contract';
import { FALLBACK_SUB_SITES } from '../utils/format';

const MOBILE_SITE_ORDER: readonly SiteId[] = [
  'nbd',
  'games',
  'uf',
  'clawdrop',
  'plos',
  'algomind',
];

const MOBILE_SITE_META: Record<
  SiteId,
  {
    subtitle: string;
    tone: 'indigo' | 'emerald' | 'amber' | 'sky' | 'teal' | 'violet';
    icon: typeof Activity;
  }
> = {
  nbd: {
    subtitle: '焦虑时刻与规律洞察',
    tone: 'indigo',
    icon: Activity,
  },
  games: {
    subtitle: '文字游戏与玩家状态',
    tone: 'emerald',
    icon: Gamepad2,
  },
  uf: {
    subtitle: '求职投递与统计图表',
    tone: 'amber',
    icon: Briefcase,
  },
  clawdrop: {
    subtitle: '私有文件与空间快传',
    tone: 'sky',
    icon: CloudUpload,
  },
  plos: {
    subtitle: '今日学习与晚间复盘',
    tone: 'teal',
    icon: BookOpen,
  },
  algomind: {
    subtitle: '决策模型与使用记录',
    tone: 'violet',
    icon: Brain,
  },
};

export function MobileSubsitesTab({
  onCheckAllStatus,
}: {
  onCheckAllStatus: () => void;
}) {
  const quickLinks = useChatStore((s) => s.quickLinks);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const runningShortcutId = useChatStore((s) => s.runningShortcutId);
  const pendingConfirmations = useChatStore((s) => s.pendingConfirmations);

  const orderedSites = useMemo(() => {
    const source: readonly SubSiteInfo[] =
      quickLinks.length > 0 ? quickLinks : FALLBACK_SUB_SITES;
    const rank = new Map<SiteId, number>(MOBILE_SITE_ORDER.map((id, idx) => [id, idx]));
    return [...source].sort((a, b) => (rank.get(a.site) ?? 99) - (rank.get(b.site) ?? 99));
  }, [quickLinks]);

  const checkDisabled =
    isStreaming || Boolean(runningShortcutId) || pendingConfirmations.length > 0;
  const checkingStatus = runningShortcutId === 'hub-status';

  return (
    <div className="m-tab-page anim-enter">
      <div className="m-page-head">
        <h1 className="m-page-title">子站</h1>
        <span className="m-page-pill">{orderedSites.length} 个站点</span>
      </div>

      <div className="m-subsite-grid">
        {orderedSites.map((site) => {
          const meta = MOBILE_SITE_META[site.site];
          const Icon = meta?.icon || Sparkles;
          const tone = meta?.tone || 'indigo';
          const subtitle = meta?.subtitle || site.description;

          return (
            <a
              key={site.site}
              href={site.url}
              target="_blank"
              rel="noopener noreferrer"
              className="m-subsite-card glass-l2"
            >
              <div className="m-subsite-card-top">
                <span className={`m-icon-tile is-${tone}`} aria-hidden="true">
                  <Icon size={20} strokeWidth={1.85} />
                </span>
                <ArrowUpRight size={17} strokeWidth={1.8} className="m-subsite-arrow" />
              </div>
              <div className="m-subsite-name">{site.name}</div>
              <div className="m-subsite-desc">{subtitle}</div>
            </a>
          );
        })}
      </div>

      <button
        type="button"
        className="m-subsite-check-btn"
        disabled={checkDisabled}
        onClick={onCheckAllStatus}
      >
        {checkingStatus ? (
          <Loader2 size={17} strokeWidth={2} className="anim-spin" />
        ) : (
          <Activity size={17} strokeWidth={2} />
        )}
        <span>检查全部子站状态</span>
      </button>
    </div>
  );
}
