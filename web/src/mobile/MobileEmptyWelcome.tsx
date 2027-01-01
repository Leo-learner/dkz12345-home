import { Activity, BookOpen, FolderOpen, UploadCloud } from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import { useChatStore } from '../stores/chatStore';

const MOBILE_STARTERS = [
  {
    shortcutId: 'clawdrop-list-files',
    title: '查看 ClawDrop 文件',
    desc: '最新文件与下载链接',
    tone: 'blue' as const,
    icon: FolderOpen,
  },
  {
    shortcutId: 'clawdrop-upload',
    title: '上传文件到 ClawDrop',
    desc: '选择文件并生成快传',
    tone: 'sky' as const,
    icon: UploadCloud,
  },
  {
    shortcutId: 'hub-status',
    title: '检查全部子站状态',
    desc: '6 个子站实时连通状态',
    tone: 'emerald' as const,
    icon: Activity,
  },
  {
    shortcutId: 'plos-today',
    title: '查看今日学习计划',
    desc: 'PLOS 任务清单与进度',
    tone: 'amber' as const,
    icon: BookOpen,
  },
];

export function MobileEmptyWelcome({
  onFillPrompt,
}: {
  onFillPrompt: (text: string) => void;
}) {
  const user = useAuthStore((s) => s.user);
  const shortcuts = useChatStore((s) => s.shortcuts);
  const runShortcut = useChatStore((s) => s.runShortcut);
  const runningShortcutId = useChatStore((s) => s.runningShortcutId);
  const isStreaming = useChatStore((s) => s.isStreaming);

  const displayName = user?.name || user?.username || '主人';

  const handleCardClick = (shortcutId: string, fallbackTitle: string) => {
    const sc = shortcuts.find((s) => s.id === shortcutId);
    if (sc) {
      void runShortcut(sc);
    } else {
      onFillPrompt(fallbackTitle);
    }
  };

  return (
    <div className="m-empty-welcome anim-enter">
      <div className="m-empty-head">
        <h1 className="m-empty-title">你好，{displayName}</h1>
        <p className="m-empty-subtitle">直接发消息，或点下方卡片快速开始</p>
      </div>

      <div className="m-starter-list">
        {MOBILE_STARTERS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.shortcutId}
              type="button"
              className="m-starter-row glass-l2"
              disabled={Boolean(runningShortcutId) || isStreaming}
              onClick={() => handleCardClick(item.shortcutId, item.title)}
            >
              <span className={`m-icon-tile m-icon-tile-sm is-${item.tone}`} aria-hidden="true">
                <Icon size={17} strokeWidth={1.85} />
              </span>
              <span className="m-starter-text">
                <span className="m-starter-title">{item.title}</span>
                <span className="m-starter-desc">{item.desc}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
