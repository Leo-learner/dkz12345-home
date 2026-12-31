import { Activity, BookOpen, FolderOpen, UploadCloud } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useChatStore } from '../../stores/chatStore';

const STARTER_ITEMS = [
  {
    shortcutId: 'clawdrop-list-files',
    title: '查看 ClawDrop 文件',
    desc: '列出私有文件空间中的最新文件与下载链接（免 Key 直出）',
    icon: FolderOpen,
  },
  {
    shortcutId: 'clawdrop-upload',
    title: '上传文件并生成快传',
    desc: '打开上传卡片，拖拽文件直接传至 ClawDrop 并生成分享链接',
    icon: UploadCloud,
  },
  {
    shortcutId: 'hub-status',
    title: '检查 6 个子站状态',
    desc: '实时测试 dkz-hub MCP 下全部 6 个子站的连通状态',
    icon: Activity,
  },
  {
    shortcutId: 'plos-today',
    title: '查看今日 PLOS 学习计划',
    desc: '快速读取今日任务清单、精力安排与进度摘要',
    icon: BookOpen,
  },
] as const;

export function EmptyWelcome({ onFillPrompt }: { onFillPrompt: (text: string) => void }) {
  const user = useAuthStore((s) => s.user);
  const shortcuts = useChatStore((s) => s.shortcuts);
  const runShortcut = useChatStore((s) => s.runShortcut);
  const runningShortcutId = useChatStore((s) => s.runningShortcutId);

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
    <div className="empty-welcome anim-enter">
      <div>
        <h1 className="empty-title">你好，{displayName} — 今天想处理什么？</h1>
        <p className="empty-subtitle">
          单会话工作台 · 对话仅驻留内存，写操作均需你的二次确认
        </p>
      </div>

      <div className="starter-grid">
        {STARTER_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.shortcutId}
              type="button"
              className="starter-card glass-l2"
              disabled={Boolean(runningShortcutId)}
              onClick={() => handleCardClick(item.shortcutId, item.title)}
            >
              <div className="starter-card-head">
                <span className="starter-card-icon">
                  <Icon size={15} strokeWidth={1.9} />
                </span>
                <span>{item.title}</span>
              </div>
              <div className="starter-card-desc">{item.desc}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
