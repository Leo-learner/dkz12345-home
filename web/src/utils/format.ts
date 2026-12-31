import type { SiteId, SubSiteInfo } from '../types/contract';

export const FALLBACK_SUB_SITES: readonly SubSiteInfo[] = [
  {
    site: 'clawdrop',
    name: 'ClawDrop',
    label: 'ClawDrop 空间快传',
    url: 'https://clawdrop.dkz12345.com',
    description: '查看私有文件空间、分享链接与空间配额',
    pages: [{ label: '文件空间', url: 'https://clawdrop.dkz12345.com/' }],
  },
  {
    site: 'nbd',
    name: 'NBD',
    label: 'NBD 没什么大不了',
    url: 'https://nbd.dkz12345.com',
    description: '回看记下的焦虑时刻、规律洞察与沉淀经验',
    pages: [{ label: '记录主页', url: 'https://nbd.dkz12345.com/' }],
  },
  {
    site: 'plos',
    name: 'PLOS',
    label: 'PLOS 个人学习系统',
    url: 'https://plos.dkz12345.com',
    description: '查看今日学习安排、月度进度与晚间复盘',
    pages: [{ label: '今日学习', url: 'https://plos.dkz12345.com/' }],
  },
  {
    site: 'games',
    name: 'Game Hub',
    label: 'Game Hub 游戏大厅',
    url: 'https://games.dkz12345.com',
    description: '查看已上架文字游戏、版本与玩家状态',
    pages: [{ label: '游戏大厅', url: 'https://games.dkz12345.com/' }],
  },
  {
    site: 'algomind',
    name: 'AlgoMind',
    label: 'AlgoMind 决策算法库',
    url: 'https://algomind.dkz12345.com',
    description: '浏览决策思维模型与使用记录',
    pages: [{ label: '模型库', url: 'https://algomind.dkz12345.com/' }],
  },
  {
    site: 'uf',
    name: 'Unfortunately',
    label: 'Unfortunately 求职日志',
    url: 'https://unfortunately.dkz12345.com',
    description: '查看求职投递列表、统计图表与公开留言板',
    pages: [{ label: '投递总览', url: 'https://unfortunately.dkz12345.com/' }],
  },
];

export const HEADER_SITE_ORDER: readonly SiteId[] = ['clawdrop', 'nbd', 'plos', 'games', 'algomind', 'uf'];

export function sortHeaderSites(sites: readonly SubSiteInfo[]): SubSiteInfo[] {
  const rank = new Map<SiteId, number>(HEADER_SITE_ORDER.map((id, idx) => [id, idx]));
  return [...sites].sort((a, b) => (rank.get(a.site) ?? 99) - (rank.get(b.site) ?? 99));
}

export function formatBytes(bytes: number | undefined | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, exp);
  return `${val >= 100 || exp === 0 ? Math.round(val) : val.toFixed(1)} ${units[exp]}`;
}

export function formatRelativeTime(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return '刚刚';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatRemainingTime(expiresAt?: string): { expired: boolean; label: string } {
  if (!expiresAt) return { expired: false, label: '' };
  const ts = Date.parse(expiresAt);
  if (!Number.isFinite(ts)) return { expired: false, label: '' };
  const diffMs = ts - Date.now();
  if (diffMs <= 0) return { expired: true, label: '已过期' };
  const mins = Math.ceil(diffMs / 60_000);
  if (mins < 60) return { expired: false, label: `剩余 ${mins} 分钟` };
  const hrs = Math.floor(mins / 60);
  return { expired: false, label: `剩余 ${hrs} 小时` };
}

export function formatTokensCompact(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}k`;
  return String(tokens);
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
