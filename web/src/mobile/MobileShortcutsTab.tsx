import {
  Activity,
  AlertTriangle,
  Brain,
  Briefcase,
  ChevronRight,
  CloudUpload,
  FileText,
  Gamepad2,
  ListChecks,
  Loader2,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useMemo } from 'react';
import { useChatStore } from '../stores/chatStore';
import type { ShortcutItem } from '../types/contract';

type Tone = 'blue' | 'sky' | 'emerald' | 'amber' | 'purple' | 'pink' | 'teal' | 'indigo';

interface ShortcutDisplayMeta {
  title: string;
  subtitle: string;
  tone: Tone;
  icon: typeof FileText;
}

const SHORTCUT_DISPLAY: Record<string, ShortcutDisplayMeta> = {
  'clawdrop-list-files': {
    title: '列出 ClawDrop 文件',
    subtitle: '查看最新文件与下载链接',
    tone: 'blue',
    icon: FileText,
  },
  'clawdrop-upload': {
    title: '上传文件到 ClawDrop',
    subtitle: '弹出上传卡片并自动上传',
    tone: 'sky',
    icon: CloudUpload,
  },
  'hub-status': {
    title: '检查全部子站状态',
    subtitle: '查看 6 个子站连通状态',
    tone: 'emerald',
    icon: Activity,
  },
  'plos-today': {
    title: '查看今日学习计划',
    subtitle: 'PLOS · 今日任务与进度',
    tone: 'amber',
    icon: ListChecks,
  },
  'uf-stats': {
    title: '查看求职投递统计',
    subtitle: 'Unfortunately · 投递与转化',
    tone: 'purple',
    icon: Briefcase,
  },
  'nbd-recent': {
    title: '查看近期 NBD 记录',
    subtitle: 'NBD · 最近时刻与情绪强度',
    tone: 'pink',
    icon: Sparkles,
  },
  'algomind-catalog': {
    title: '浏览 AlgoMind 模型目录',
    subtitle: 'AlgoMind · 思维模型列表',
    tone: 'teal',
    icon: Brain,
  },
  'games-status': {
    title: '查看 Game Hub 状态',
    subtitle: 'Game Hub · 健康与统计',
    tone: 'indigo',
    icon: Gamepad2,
  },
};

const GROUP_ONE_IDS = ['clawdrop-list-files', 'clawdrop-upload', 'hub-status'] as const;
const GROUP_TWO_IDS = [
  'plos-today',
  'uf-stats',
  'nbd-recent',
  'algomind-catalog',
  'games-status',
] as const;

export function MobileShortcutsTab({
  onExecuteShortcut,
  onJumpToChat,
}: {
  onExecuteShortcut: (shortcut: ShortcutItem) => void;
  onJumpToChat: () => void;
}) {
  const shortcuts = useChatStore((s) => s.shortcuts);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const runningShortcutId = useChatStore((s) => s.runningShortcutId);
  const pendingConfirmations = useChatStore((s) => s.pendingConfirmations);

  const hasPendingConfirm = pendingConfirmations.length > 0;
  const disabled = isStreaming || Boolean(runningShortcutId) || hasPendingConfirm;

  const { filesAndHub, subsiteQueries } = useMemo(() => {
    const byId = new Map(shortcuts.map((s) => [s.id, s]));
    const used = new Set<string>();

    const g1: ShortcutItem[] = [];
    for (const id of GROUP_ONE_IDS) {
      const found = byId.get(id);
      if (found) {
        g1.push(found);
        used.add(id);
      }
    }

    const g2: ShortcutItem[] = [];
    for (const id of GROUP_TWO_IDS) {
      const found = byId.get(id);
      if (found) {
        g2.push(found);
        used.add(id);
      }
    }

    for (const sc of shortcuts) {
      if (!used.has(sc.id)) {
        g2.push(sc);
      }
    }

    return { filesAndHub: g1, subsiteQueries: g2 };
  }, [shortcuts]);

  const renderGroup = (heading: string, list: ShortcutItem[]) => {
    if (list.length === 0) return null;
    return (
      <section className="m-shortcut-section" aria-label={heading}>
        <div className="m-shortcut-group-heading">
          {heading} ({list.length})
        </div>
        <div className="m-shortcut-group-card glass-l2">
          {list.map((sc) => {
            const meta = SHORTCUT_DISPLAY[sc.id];
            const Icon = meta?.icon || Zap;
            const tone: Tone = meta?.tone || 'blue';
            const title = meta?.title || sc.label;
            const subtitle = meta?.subtitle || sc.description;
            const isRunning = runningShortcutId === sc.id;

            return (
              <button
                key={sc.id}
                type="button"
                className="m-shortcut-row"
                disabled={disabled}
                onClick={() => onExecuteShortcut(sc)}
              >
                <span className={`m-icon-tile m-icon-tile-sm is-${tone}`} aria-hidden="true">
                  {isRunning ? (
                    <Loader2 size={17} strokeWidth={2} className="anim-spin" />
                  ) : (
                    <Icon size={17} strokeWidth={1.85} />
                  )}
                </span>
                <span className="m-shortcut-row-text">
                  <span className="m-shortcut-row-title">{title}</span>
                  <span className="m-shortcut-row-sub">{subtitle}</span>
                </span>
                <ChevronRight size={17} strokeWidth={1.8} className="m-shortcut-chevron" />
              </button>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <div className="m-tab-page anim-enter">
      <div className="m-page-head">
        <h1 className="m-page-title">快捷指令</h1>
        <span className="m-page-pill">免模型 Key 直出</span>
      </div>

      {hasPendingConfirm && (
        <div className="m-lock-banner" role="status">
          <span className="m-lock-banner-text">
            <AlertTriangle size={14} strokeWidth={2} />
            <span>有 {pendingConfirmations.length} 项写操作待确认，处理后可执行快捷指令</span>
          </span>
          <button
            type="button"
            className="card-action-pill"
            style={{ height: 28, fontSize: 12, flexShrink: 0 }}
            onClick={onJumpToChat}
          >
            回对话
          </button>
        </div>
      )}

      {shortcuts.length === 0 ? (
        <div className="m-shortcut-group-card glass-l2" style={{ padding: 16 }}>
          <div className="skeleton-shimmer" style={{ width: '55%', height: 16, borderRadius: 999 }} />
          <div
            className="skeleton-shimmer"
            style={{ width: '100%', height: 48, borderRadius: 12, marginTop: 12 }}
          />
          <div
            className="skeleton-shimmer"
            style={{ width: '100%', height: 48, borderRadius: 12, marginTop: 8 }}
          />
        </div>
      ) : (
        <>
          {renderGroup('文件与全站', filesAndHub)}
          {renderGroup('子站查询', subsiteQueries)}
        </>
      )}
    </div>
  );
}
