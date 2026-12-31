import crypto from 'node:crypto';
import type { DownloadTicketSigner } from '../auth/dkzGate.js';
import type {
  FileCardItem,
  FileListCard,
  McpCallResult,
  PortalCard,
  QuickLinkItem,
  QuickLinksCard,
  ShortcutDefinition,
  SiteId,
  StatusSummaryCard,
} from '../types.js';

export interface SubSiteInfo {
  site: SiteId;
  name: string;
  label: string;
  url: string;
  description: string;
  pages: Array<{ label: string; url: string }>;
}

export const SUB_SITES: readonly SubSiteInfo[] = [
  {
    site: 'nbd',
    name: 'NBD',
    label: 'NBD 没什么大不了',
    url: 'https://nbd.dkz12345.com',
    description: '回看记下的焦虑时刻、规律洞察与沉淀经验',
    pages: [
      { label: '记录主页', url: 'https://nbd.dkz12345.com/' },
    ],
  },
  {
    site: 'games',
    name: 'Game Hub',
    label: 'Game Hub 游戏大厅',
    url: 'https://games.dkz12345.com',
    description: '查看已上架文字游戏、版本与玩家状态',
    pages: [
      { label: '游戏大厅', url: 'https://games.dkz12345.com/' },
    ],
  },
  {
    site: 'uf',
    name: 'Unfortunately',
    label: 'Unfortunately 求职日志',
    url: 'https://unfortunately.dkz12345.com',
    description: '查看求职投递列表、统计图表与公开留言板',
    pages: [
      { label: '投递总览', url: 'https://unfortunately.dkz12345.com/' },
    ],
  },
  {
    site: 'clawdrop',
    name: 'ClawDrop',
    label: 'ClawDrop 空间快传',
    url: 'https://clawdrop.dkz12345.com',
    description: '查看私有文件空间、分享链接与空间配额',
    pages: [
      { label: '文件空间', url: 'https://clawdrop.dkz12345.com/' },
    ],
  },
  {
    site: 'plos',
    name: 'PLOS',
    label: 'PLOS 个人学习系统',
    url: 'https://plos.dkz12345.com',
    description: '查看今日学习安排、月度进度与晚间复盘',
    pages: [
      { label: '今日学习', url: 'https://plos.dkz12345.com/' },
    ],
  },
  {
    site: 'algomind',
    name: 'AlgoMind',
    label: 'AlgoMind 决策算法库',
    url: 'https://algomind.dkz12345.com',
    description: '浏览决策思维模型与使用记录',
    pages: [
      { label: '模型库', url: 'https://algomind.dkz12345.com/' },
    ],
  },
] as const;

export const SUB_SITE_MAP: ReadonlyMap<SiteId, SubSiteInfo> = new Map(SUB_SITES.map((s) => [s.site, s]));

/**
 * Fallback classification for the 19 compact dkz-hub MCP tools.
 * Unknown tools fail closed (treated as write / requires confirmation).
 */
export const COMPACT_TOOL_META: Readonly<
  Record<string, { site: SiteId | 'hub'; requiresWrite: boolean; destructive?: boolean }>
> = {
  dkz_hub_status: { site: 'hub', requiresWrite: false },
  nbd_get_context: { site: 'nbd', requiresWrite: false },
  nbd_query: { site: 'nbd', requiresWrite: false },
  nbd_record_moment: { site: 'nbd', requiresWrite: true },
  nbd_follow_up: { site: 'nbd', requiresWrite: true },
  games_query: { site: 'games', requiresWrite: false },
  games_manage_game: { site: 'games', requiresWrite: true },
  games_admin: { site: 'games', requiresWrite: true, destructive: true },
  uf_query: { site: 'uf', requiresWrite: false },
  uf_manage_application: { site: 'uf', requiresWrite: true },
  uf_manage_comment: { site: 'uf', requiresWrite: true },
  clawdrop_query: { site: 'clawdrop', requiresWrite: false },
  clawdrop_manage_file: { site: 'clawdrop', requiresWrite: true, destructive: true },
  clawdrop_share: { site: 'clawdrop', requiresWrite: true },
  plos_query: { site: 'plos', requiresWrite: false },
  plos_manage: { site: 'plos', requiresWrite: true },
  algomind_get_context: { site: 'algomind', requiresWrite: false },
  algomind_query: { site: 'algomind', requiresWrite: false },
  algomind_save_draft: { site: 'algomind', requiresWrite: true },
};

export function inferSiteFromToolName(toolName: string): SiteId | 'hub' | 'portal' {
  const known = COMPACT_TOOL_META[toolName];
  if (known) return known.site;
  if (toolName.startsWith('portal_')) return 'portal';
  if (toolName.startsWith('nbd_')) return 'nbd';
  if (toolName.startsWith('games_')) return 'games';
  if (toolName.startsWith('uf_')) return 'uf';
  if (toolName.startsWith('clawdrop_')) return 'clawdrop';
  if (toolName.startsWith('plos_')) return 'plos';
  if (toolName.startsWith('algomind_')) return 'algomind';
  return 'hub';
}

export function getSiteDisplayName(site: SiteId | 'hub' | 'portal'): string {
  if (site === 'hub') return 'DKZ MCP Hub';
  if (site === 'portal') return '主站入口';
  return SUB_SITE_MAP.get(site)?.label || site;
}

export const PORTAL_SHORTCUTS: readonly ShortcutDefinition[] = [
  {
    id: 'clawdrop-list-files',
    label: '列出 ClawDrop 文件',
    description: '查看私有文件空间中的最新文件与下载链接卡片',
    site: 'clawdrop',
    kind: 'read_mcp',
    prompt: '请列出我 ClawDrop 里的文件并提供下载链接',
    mcpTool: 'clawdrop_query',
    defaultArgs: { action: 'list_files', sort: 'newest', page: 1, pageSize: 20 },
  },
  {
    id: 'clawdrop-upload',
    label: '上传文件到 ClawDrop',
    description: '立即弹出文件上传卡片，选择文件后自动上传到 ClawDrop',
    site: 'clawdrop',
    kind: 'upload_request',
    prompt: '我要上传一个文件到 ClawDrop',
  },
  {
    id: 'hub-status',
    label: '检查全部子站状态',
    description: '查看 6 个子站的实时连通状态与可用工具数',
    site: 'hub',
    kind: 'read_mcp',
    prompt: '帮我检查一下全部 6 个子站的连通状态',
    mcpTool: 'dkz_hub_status',
    defaultArgs: {},
  },
  {
    id: 'plos-today',
    label: '查看今日学习计划 (PLOS)',
    description: '读取 PLOS 今日任务、精力配置与完成进度',
    site: 'plos',
    kind: 'read_mcp',
    prompt: '帮我看看今天 PLOS 的学习计划',
    mcpTool: 'plos_query',
    defaultArgs: { action: 'get_today' },
  },
  {
    id: 'uf-stats',
    label: '查看求职投递统计 (Unfortunately)',
    description: '查看求职投递总数、面试转化率与状态分布',
    site: 'uf',
    kind: 'read_mcp',
    prompt: '帮我查看 Unfortunately 的求职投递统计',
    mcpTool: 'uf_query',
    defaultArgs: { action: 'get_application_stats' },
  },
  {
    id: 'nbd-recent',
    label: '查看近期 NBD 记录',
    description: '检索最近在 NBD 记下的时刻与情绪强度',
    site: 'nbd',
    kind: 'read_mcp',
    prompt: '帮我看看最近在 NBD 记下的几件事',
    mcpTool: 'nbd_query',
    defaultArgs: { action: 'search_moments', limit: 10 },
  },
  {
    id: 'algomind-catalog',
    label: '浏览 AlgoMind 模型目录',
    description: '列出决策算法库中的所有思维模型目录',
    site: 'algomind',
    kind: 'read_mcp',
    prompt: '帮我列出 AlgoMind 的决策模型目录',
    mcpTool: 'algomind_query',
    defaultArgs: { action: 'get_catalog' },
  },
  {
    id: 'games-status',
    label: '查看 Game Hub 状态',
    description: '检查游戏大厅服务健康状态与统计摘要',
    site: 'games',
    kind: 'read_mcp',
    prompt: '帮我查看 Game Hub 的运行状态',
    mcpTool: 'games_query',
    defaultArgs: { action: 'get_site_status' },
  },
] as const;

export function buildClawdropFileCardItem(
  raw: Record<string, unknown>,
  opts: {
    userId: string;
    ticketSigner: DownloadTicketSigner;
    clawdropOrigin: string;
    shareUrlOverride?: string | null;
  },
): FileCardItem | null {
  const id = String(raw.id || '').trim();
  if (!id) return null;
  const name = String(raw.originalName || raw.fileName || raw.name || id);
  const size = Number(raw.size || 0);
  const mimeType = String(raw.mimeType || 'application/octet-stream');
  const uploadedAt = typeof raw.uploadedAt === 'string' ? raw.uploadedAt : undefined;
  const ticket = opts.ticketSigner.mint('clawdrop', id, opts.userId);
  const encodedId = encodeURIComponent(id);

  let shareUrl = opts.shareUrlOverride ?? null;
  if (!shareUrl && typeof raw.shareUrl === 'string' && raw.shareUrl) {
    shareUrl = raw.shareUrl;
  } else if (!shareUrl && typeof raw.url === 'string' && raw.url.includes('/s/')) {
    shareUrl = raw.url;
  }

  return {
    id,
    name,
    size,
    mimeType,
    ...(uploadedAt ? { uploadedAt } : {}),
    downloadUrl: `/api/files/clawdrop/${encodedId}/download?ticket=${encodeURIComponent(ticket)}`,
    previewUrl: `/api/files/clawdrop/${encodedId}/preview?ticket=${encodeURIComponent(ticket)}`,
    shareUrl,
    siteUrl: opts.clawdropOrigin,
  };
}

export function extractStructuredPayload(result: McpCallResult): Record<string, unknown> | null {
  if (result.structuredContent && typeof result.structuredContent === 'object') {
    return result.structuredContent;
  }
  const textPart = result.content.find((c) => c.type === 'text' && typeof c.text === 'string')?.text;
  if (!textPart) return null;
  try {
    const parsed = JSON.parse(textPart);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Plain text result
  }
  return null;
}

export function buildQuickLinksCard(sites: SiteId[], title = '前往子站查看'): QuickLinksCard | null {
  const unique = [...new Set(sites)];
  const links: QuickLinkItem[] = [];
  for (const s of unique) {
    const info = SUB_SITE_MAP.get(s);
    if (!info) continue;
    links.push({
      site: info.site,
      name: info.name,
      label: `打开 ${info.label}`,
      url: info.url,
      description: info.description,
    });
  }
  if (links.length === 0) return null;
  return {
    type: 'quick_links',
    id: `card_${crypto.randomUUID().slice(0, 12)}`,
    title,
    links,
  };
}

export function synthesizeCardsFromToolResult(opts: {
  toolName: string;
  args: Record<string, unknown>;
  result: McpCallResult;
  userId: string;
  ticketSigner: DownloadTicketSigner;
  clawdropOrigin: string;
}): PortalCard[] {
  if (opts.result.isError) return [];
  const data = extractStructuredPayload(opts.result);
  const cards: PortalCard[] = [];

  // 1. ClawDrop file list / file detail / share link -> FileListCard
  if (opts.toolName === 'clawdrop_query' && data) {
    const action = String(opts.args.action || '');
    if (action === 'list_files' && Array.isArray(data.items)) {
      const items = (data.items as Array<Record<string, unknown>>)
        .map((row) =>
          buildClawdropFileCardItem(row, {
            userId: opts.userId,
            ticketSigner: opts.ticketSigner,
            clawdropOrigin: opts.clawdropOrigin,
          }),
        )
        .filter((x): x is FileCardItem => Boolean(x));

      const card: FileListCard = {
        type: 'file_list',
        id: `card_${crypto.randomUUID().slice(0, 12)}`,
        title: 'ClawDrop 文件清单',
        site: 'clawdrop',
        total: Number(data.total ?? items.length),
        ...(data.storage && typeof data.storage === 'object'
          ? { storage: data.storage as Record<string, unknown> }
          : {}),
        items,
        quickLink: {
          site: 'clawdrop',
          label: '前往 ClawDrop 查看',
          url: opts.clawdropOrigin,
        },
      };
      cards.push(card);
    } else if (action === 'get_file' && data.file && typeof data.file === 'object') {
      const item = buildClawdropFileCardItem(data.file as Record<string, unknown>, {
        userId: opts.userId,
        ticketSigner: opts.ticketSigner,
        clawdropOrigin: opts.clawdropOrigin,
      });
      if (item) {
        cards.push({
          type: 'file_list',
          id: `card_${crypto.randomUUID().slice(0, 12)}`,
          title: 'ClawDrop 文件详情',
          site: 'clawdrop',
          total: 1,
          items: [item],
          quickLink: {
            site: 'clawdrop',
            label: '前往 ClawDrop 查看',
            url: opts.clawdropOrigin,
          },
        });
      }
    }
  } else if (opts.toolName === 'clawdrop_share' && data) {
    const shareObj = (data.share && typeof data.share === 'object' ? data.share : data) as Record<string, unknown>;
    const shareUrl =
      typeof shareObj.url === 'string'
        ? shareObj.url
        : typeof shareObj.shareUrl === 'string'
          ? shareObj.shareUrl
          : typeof shareObj.token === 'string'
            ? `${opts.clawdropOrigin}/s/${shareObj.token}`
            : null;
    const fileId = String(opts.args.id || shareObj.fileId || '');
    if (fileId) {
      const item = buildClawdropFileCardItem(
        {
          id: fileId,
          originalName: shareObj.originalName || shareObj.fileName || fileId,
          size: shareObj.size || 0,
          mimeType: shareObj.mimeType || 'application/octet-stream',
        },
        {
          userId: opts.userId,
          ticketSigner: opts.ticketSigner,
          clawdropOrigin: opts.clawdropOrigin,
          shareUrlOverride: shareUrl,
        },
      );
      if (item) {
        cards.push({
          type: 'file_list',
          id: `card_${crypto.randomUUID().slice(0, 12)}`,
          title: 'ClawDrop 分享与下载链接',
          site: 'clawdrop',
          total: 1,
          items: [item],
          quickLink: {
            site: 'clawdrop',
            label: '前往 ClawDrop 查看',
            url: opts.clawdropOrigin,
          },
        });
      }
    }
  } else if (opts.toolName === 'clawdrop_manage_file' && data) {
    const action = String(opts.args.action || '');
    if (action === 'upload_text_file') {
      const fileObj = (data.file && typeof data.file === 'object' ? data.file : data) as Record<string, unknown>;
      const item = buildClawdropFileCardItem(fileObj, {
        userId: opts.userId,
        ticketSigner: opts.ticketSigner,
        clawdropOrigin: opts.clawdropOrigin,
      });
      if (item) {
        cards.push({
          type: 'file_list',
          id: `card_${crypto.randomUUID().slice(0, 12)}`,
          title: '已上传到 ClawDrop',
          site: 'clawdrop',
          total: 1,
          items: [item],
          quickLink: {
            site: 'clawdrop',
            label: '前往 ClawDrop 查看',
            url: opts.clawdropOrigin,
          },
        });
      }
    }
  } else if (opts.toolName === 'dkz_hub_status' && data) {
    const rawSites = Array.isArray(data.sites) ? (data.sites as Array<Record<string, unknown>>) : [];
    const sites: StatusSummaryCard['sites'] = rawSites
      .map((row) => {
        const siteId = String(row.id || row.site || '') as SiteId;
        const meta = SUB_SITE_MAP.get(siteId);
        if (!meta) return null;
        return {
          site: siteId,
          name: meta.name,
          ok: Boolean(row.ok),
          ...(typeof row.toolCount === 'number' ? { toolCount: row.toolCount } : {}),
          ...(typeof row.operationCount === 'number' ? { operationCount: row.operationCount } : {}),
          url: meta.url,
          ...(typeof row.error === 'string' && row.error ? { error: row.error } : {}),
        };
      })
      .filter((x): x is StatusSummaryCard['sites'][number] => Boolean(x));

    if (sites.length > 0) {
      cards.push({
        type: 'status_summary',
        id: `card_${crypto.randomUUID().slice(0, 12)}`,
        title: 'dkz12345 子站连通状态',
        sites,
      });
    }
  }

  // Always attach a quick link card when operating on a non-clawdrop sub-site (since sub-sites are for viewing)
  const site = inferSiteFromToolName(opts.toolName);
  if (site !== 'hub' && site !== 'portal' && site !== 'clawdrop') {
    const qCard = buildQuickLinksCard([site]);
    if (qCard) cards.push(qCard);
  }

  return cards;
}
