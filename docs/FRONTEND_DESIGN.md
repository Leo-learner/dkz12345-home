# dkz12345 主站前端完整设计方案（轻玻璃拟态悬浮卡片版）

> 版本：`v1.0.0`
> 视觉基准：[mockups/05-soft-glass-floating.png](../mockups/05-soft-glass-floating.png)
> 后端契约：[docs/API_CONTRACT.md](./API_CONTRACT.md)（`v2.0.0-draft`）
> 定位：基于「轻玻璃拟态悬浮卡片（Soft Glass Floating）」方向的完整前端设计、交互、接口对接与工程实施规范。本文档可直接用于前端研发落地。

---

## 目录

1. [设计语言与视觉规范](#1-设计语言与视觉规范)
2. [页面结构与响应式布局](#2-页面结构与响应式布局)
3. [组件清单与状态机设计](#3-组件清单与状态机设计)
4. [与后端 API 及 SSE 的对接映射](#4-与后端-api-及-sse-的对接映射)
5. [dkz-auth SSO 鉴权流程与前端呈现](#5-dkz-auth-sso-鉴权流程与前端呈现)
6. [技术选型、目录结构与部署衔接](#6-技术选型目录结构与部署衔接)
7. [无障碍（A11y）与性能规范](#7-无障碍a11y与性能规范)
8. [分阶段实施计划](#8-分阶段实施计划)

---

## 1. 设计语言与视觉规范

核心美学：**空气感（Airy）、克制（Restrained）、轻悬浮（Soft Floating）**。
以低饱和度冰蓝与淡薰衣草柔光画布为底，通过高透白毛玻璃、内侧高光描边与极柔和的弥散阴影构建清晰的 Z 轴层级；界面不堆砌复杂边框与重色块，让对话内容与结构化操作卡片成为绝对主角。

### 1.1 色彩系统（Design Tokens）

所有颜色统一以 CSS Custom Properties 定义在 `:root` 中：

```css
:root {
  /* === 画布与背景氛围 === */
  --bg-canvas-base: #F6F8FC;
  --bg-glow-blue: rgba(196, 221, 255, 0.55);      /* 左下/左上冰蓝柔光 */
  --bg-glow-lavender: rgba(226, 212, 255, 0.48);  /* 右上/右下淡紫柔光 */
  --bg-glow-ivory: rgba(255, 255, 255, 0.85);     /* 中央阅读区提亮 */

  /* === 毛玻璃材质表面 === */
  --glass-bg-bar: rgba(255, 255, 255, 0.72);      /* 悬浮顶栏 */
  --glass-bg-card: rgba(255, 255, 255, 0.78);     /* 结构化卡片 */
  --glass-bg-dock: rgba(255, 255, 255, 0.84);     /* 底部输入坞 */
  --glass-bg-pill: rgba(255, 255, 255, 0.68);     /* 子站链接/快捷指令胶囊 */
  --glass-bg-pill-hover: rgba(255, 255, 255, 0.94);
  --glass-bg-user-bubble: rgba(235, 243, 255, 0.84); /* 用户消息气泡 */
  --glass-bg-popover: rgba(255, 255, 255, 0.92);  /* 模型选择器/菜单浮层 */

  /* === 语义毛玻璃表面（卡片状态） === */
  --glass-bg-amber: rgba(255, 247, 235, 0.84);    /* 待确认写操作卡片 */
  --glass-border-amber: rgba(245, 158, 11, 0.24);
  --glass-bg-danger: rgba(254, 242, 242, 0.86);   /* 高危/破坏性写操作卡片 */
  --glass-border-danger: rgba(239, 68, 68, 0.26);
  --glass-bg-success: rgba(236, 253, 245, 0.84);  /* 已执行/成功反馈 */
  --glass-border-success: rgba(16, 185, 129, 0.24);

  /* === 描边与分割线 === */
  --border-glass-highlight: rgba(255, 255, 255, 0.90); /* 玻璃内高光 */
  --border-glass-outer: rgba(15, 23, 42, 0.07);        /* 极细外轮廓 */
  --border-pill: rgba(15, 23, 42, 0.09);
  --border-divider: rgba(15, 23, 42, 0.06);
  --border-focus: rgba(91, 112, 245, 0.45);

  /* === 文本色（均满足浅色毛玻璃下 WCAG AA 对比度） === */
  --text-primary: #111827;     /* 主标题、正文、品牌字标 (对比度 > 13:1) */
  --text-secondary: #475569;   /* 卡片副标题、按钮次要文字 (对比度 > 6.5:1) */
  --text-muted: #64748B;       /* 文件大小、时间戳、占位符 (对比度 >= 4.6:1) */
  --text-disabled: #94A3B8;    /* 禁用态 */
  --text-on-accent: #FFFFFF;   /* 主色按钮文字 */

  /* === 品牌强调色（Periwinkle Indigo） === */
  --accent-primary: #5B70F5;
  --accent-primary-hover: #4A5FE8;
  --accent-primary-active: #3D52D5;
  --accent-gradient: linear-gradient(135deg, #687CFA 0%, #5267F2 100%);
  --accent-soft-bg: rgba(91, 112, 245, 0.10);
  --accent-link: #4B63EB;

  /* === 语义状态色 === */
  --status-success: #10B981;
  --status-success-bg: rgba(16, 185, 129, 0.12);
  --status-success-text: #047857;
  --status-warning: #F59E0B;
  --status-warning-bg: rgba(245, 158, 11, 0.16);
  --status-warning-text: #B45309;
  --status-danger: #EF4444;
  --status-danger-bg: rgba(239, 68, 68, 0.12);
  --status-danger-text: #B91C1C;
  --status-info: #3B82F6;

  /* === 文件类型图标徽章色 === */
  --file-pdf-bg: #F26B6B;      /* 珊瑚红（与示意图一致） */
  --file-doc-bg: #5B8AF5;      /* 科技蓝 */
  --file-code-bg: #8896AB;     /* 蓝灰（Markdown/代码） */
  --file-image-bg: #8B7CF6;    /* 淡紫 */
  --file-archive-bg: #E5993E;  /* 琥珀 */
  --file-default-bg: #64748B;
}
```

**画布柔光背景实现**：
使用单层固定背景（`background-attachment: fixed` 或独立 `position: fixed; inset: 0; z-index: -1; pointer-events: none` 层），避免滚动时重绘大面积渐变：

```css
.ambient-canvas {
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background-color: var(--bg-canvas-base);
  background-image:
    radial-gradient(60% 55% at 12% 18%, var(--bg-glow-blue), transparent 70%),
    radial-gradient(55% 50% at 88% 16%, var(--bg-glow-lavender), transparent 68%),
    radial-gradient(65% 55% at 15% 88%, var(--bg-glow-lavender), transparent 72%),
    radial-gradient(60% 55% at 85% 84%, var(--bg-glow-blue), transparent 70%),
    radial-gradient(50% 45% at 50% 45%, var(--bg-glow-ivory), transparent 75%);
}
```

### 1.2 亮色主题策略（是否预留暗色）

- **MVP 仅交付亮色主题**：与选定的 `05-soft-glass-floating.png` 视觉基准完全一致，避免首期在暗色毛玻璃对比度与阴影适配上分散精力。
- **架构层预留暗色扩展能力**：
  - 严禁在组件内硬编码十六进制色值，100% 消费语义化 CSS 变量（`--glass-bg-*`、`--text-*`、`--border-*`）。
  - 在 `<html>` 预留 `data-theme="light"` 属性契约，后续迭代只需新增 `[data-theme="dark"]` 变量表（深灰蓝画布 `#0B0F19` + 暗色毛玻璃 `rgba(22, 28, 42, 0.76)` + 顶部微亮描边 `rgba(255, 255, 255, 0.10)`），无需修改组件逻辑。

### 1.3 字体与排版层级

优先使用系统高性能无衬线与中文回退栈，兼顾中英文混排清晰度与零字体闪烁（FOIT）：

```css
:root {
  --font-sans: 'Inter', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB',
               'Microsoft YaHei', 'Noto Sans SC', system-ui, sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace;
}
```

> 说明：`Inter` 与 `JetBrains Mono` 可选自托管子集（woff2）或直接走系统字体栈；为了首屏零外部字体阻塞，建议生产环境仅加载系统栈或自托管本地 woff2，不依赖 Google Fonts 外链。

| 层级 | 字号 | 字重 | 行高 | 字距 | 适用场景 |
| --- | --- | --- | --- | --- | --- |
| Brand Wordmark | `17px` (`1.0625rem`) | `700` | `1.2` | `-0.02em` | 顶栏 `dkz12345` 字标 |
| Page / Empty Title | `24px` (`1.5rem`) | `600` | `1.3` | `-0.02em` | 空状态欢迎语、登录引导标题 |
| Card Title | `15px` (`0.9375rem`) | `600` | `1.4` | `-0.01em` | 结构化卡片标题（如「ClawDrop 文件清单」） |
| Body / Chat Text | `15px` (`0.9375rem`) | `400` | `1.65` | `0` | 用户气泡、AI 回复 Markdown 正文 |
| UI Control / Pill | `13px` (`0.8125rem`) | `500` | `1.2` | `0` | 子站链接胶囊、快捷指令、按钮、模型选择器 |
| Caption / Meta | `12px` (`0.75rem`) | `400` | `1.4` | `0` | 文件大小、状态徽章、`单会话 · 不存历史` 标签 |
| Code / JSON | `13px` (`0.8125rem`) | `400` | `1.55` | `0` | Markdown 代码块、写操作参数预览 |

### 1.4 间距、圆角与阴影体系

- **间距基准**：`4px` 栅格体系（`--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-5: 20px`, `--space-6: 24px`, `--space-8: 32px`）。
- **圆角体系**：
  - `--radius-pill: 9999px`：顶栏外框、底部输入坞（单行态）、子站胶囊、快捷指令胶囊、按钮、状态徽章。
  - `--radius-dock-multi: 24px`：底部输入坞多行展开态（有暂存附件或输入多行时平滑过渡）。
  - `--radius-card: 20px`：全部 5 类结构化悬浮卡片、浮层菜单、模态对话框。
  - `--radius-bubble: 20px`：用户消息气泡（单行接近胶囊，多行保持 `20px` 柔和圆角）。
  - `--radius-icon-badge: 10px`：文件类型图标圆角方块（`36px × 36px`）。
  - `--radius-inner: 12px`：卡片内部嵌套面板（如拖拽上传区、参数代码块）。
- **阴影体系（冷灰蓝低透明度弥散阴影）**：

```css
:root {
  --shadow-bar:
    0 1px 0 0 var(--border-glass-highlight) inset,
    0 4px 20px -4px rgba(15, 23, 42, 0.06),
    0 1px 3px 0 rgba(15, 23, 42, 0.04);
  --shadow-card:
    0 1px 0 0 var(--border-glass-highlight) inset,
    0 10px 30px -10px rgba(30, 41, 59, 0.08),
    0 2px 6px -1px rgba(30, 41, 59, 0.04);
  --shadow-dock:
    0 1px 0 0 var(--border-glass-highlight) inset,
    0 12px 36px -8px rgba(30, 41, 59, 0.11),
    0 2px 8px -2px rgba(30, 41, 59, 0.05);
  --shadow-popover:
    0 1px 0 0 var(--border-glass-highlight) inset,
    0 16px 40px -8px rgba(15, 23, 42, 0.14),
    0 4px 12px -2px rgba(15, 23, 42, 0.06);
  --shadow-accent-btn:
    0 4px 14px -2px rgba(91, 112, 245, 0.42),
    0 1px 2px 0 rgba(91, 112, 245, 0.20);
}
```

### 1.5 玻璃拟态核心参数

为保证清晰度与渲染性能的平衡，全站统一使用三档玻璃参数，**严禁在嵌套子元素上重复叠加 `backdrop-filter`**：

| 层级 | 背景透明度 | 模糊与饱和度 | 边框组合 |
| --- | --- | --- | --- |
| **L1 胶囊/轻量层**（快捷指令、子站链接、工具状态胶囊） | `rgba(255,255,255,0.68)` | `blur(12px) saturate(140%)` | `1px solid var(--border-pill)` |
| **L2 悬浮卡片/顶栏**（顶栏、5 类结构化卡片、用户气泡） | `rgba(255,255,255,0.72~0.78)` | `blur(18px) saturate(160%)` | `1px solid var(--border-glass-outer)` + `inset 0 1px 0 var(--border-glass-highlight)` |
| **L3 悬浮操作层**（底部输入坞、下拉浮层、模态框） | `rgba(255,255,255,0.84~0.92)` | `blur(22px) saturate(170%)` | `1px solid rgba(15,23,42,0.08)` + `inset 0 1px 0 #fff` |

**不支持 `backdrop-filter` 的降级规则**：

```css
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  :root {
    --glass-bg-bar: rgba(255, 255, 255, 0.94);
    --glass-bg-card: rgba(255, 255, 255, 0.96);
    --glass-bg-dock: rgba(255, 255, 255, 0.98);
    --glass-bg-popover: #FFFFFF;
  }
}
```

### 1.6 动效原则

- **物理直觉与克制**：仅对 `transform`、`opacity` 和极少量 `background-color`/`border-color` 做过渡，不做 `height`/`width`/`blur` 动画以防触发布局重排与掉帧。
- **统一时长与缓动**：
  - 微交互（按钮/胶囊 hover、焦点环）：`150ms cubic-bezier(0.2, 0, 0, 1)`
  - 卡片/消息入场：`260ms cubic-bezier(0.16, 1, 0.3, 1)`（`translateY(8px) scale(0.99)` → `translateY(0) scale(1)`，`opacity: 0 → 1`）
  - 浮层展开（模型下拉、快捷指令抽屉）：`180ms cubic-bezier(0.16, 1, 0.3, 1)`（`scale(0.97) translateY(4px)` → `1`）
  - 按钮点击反馈：`active { transform: scale(0.97); }`
- **减弱动效适配**：`@media (prefers-reduced-motion: reduce)` 下全局将过渡与动画时长降为 `0.01ms`，禁用入场位移与流式呼吸闪烁。

---

## 2. 页面结构与响应式布局

### 2.1 整体视觉骨架（桌面端）

页面采用 **单列沉浸式悬浮工作台**，分为三个固定/滚动区域，视觉上完全贴合 `05-soft-glass-floating.png`：

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│  [16px 顶部留白]                                                            │
│  ╭───────────────────────────────────────────────────────────────────────╮  │
│  │ dkz12345 [单会话·不存历史]  (ClawDrop)(NBD)(PLOS)(GameHub)(Algo)(UF) [清空会话] (⚙) │  ← 悬浮顶栏 (max-w: 1120px, h: 56px)
│  ╰───────────────────────────────────────────────────────────────────────╯  │
│                                                                             │
│                 ┌─────────────────────────────────────────┐                 │
│                 │                                         │                 │
│                 │           主消息流滚动区                │                 │
│                 │         (max-w: 760px, 居中)            │                 │
│                 │                                         │                 │
│                 │                  [ 用户消息气泡 ]       │                 │
│                 │   AI 回复文本...                        │                 │
│                 │   ╭─────────────────────────────────╮   │                 │
│                 │   │  结构化悬浮卡片 (file_list 等)   │   │                 │
│                 │   ╰─────────────────────────────────╯   │                 │
│                 │   ╭─────────────────────────────────╮   │                 │
│                 │   │  写操作确认卡片 (amber glass)    │   │                 │
│                 │   ╰─────────────────────────────────╯   │                 │
│                 │                                         │                 │
│                 └─────────────────────────────────────────┘                 │
│                                                                             │
│                 (列出 ClawDrop 文件) (上传文件) (查看全站状态) (更多 ▾)     │  ← 快捷指令胶囊行
│               ╭─────────────────────────────────────────────╮               │
│               │ (+)  输入指令，或拖入文件...  [DeepSeek Chat▾] (↑) │         │  ← 悬浮输入坞 (max-w: 760px)
│               ╰─────────────────────────────────────────────╯               │
│  [20px 底部留白 / safe-area-inset-bottom]                                   │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 响应式断点规范

| 断点名 | 视口宽度 | 顶栏策略 | 子站快速链接 | 消息流宽度 | 输入坞与快捷指令 |
| --- | --- | --- | --- | --- | --- |
| **Desktop Wide** | `>= 1180px` | 单行完整悬浮胶囊（`max-width: 1120px`，左右留白 `>= 24px`） | 6 个子站图标+名称胶囊全部水平展开 | `max-width: 760px`，居中 | 快捷指令居中一行展示 4 个高频 +「更多」；输入坞 `max-width: 760px` |
| **Desktop Compact / Tablet** | `768px ~ 1179px` | 单行悬浮胶囊（`width: calc(100% - 32px)`） | 折叠为「子站导航 ▾」玻璃下拉按钮（点击展开 2×3 网格浮层），避免顶栏挤压换行 | `max-width: 720px`，左右 `20px` 内边距 | 快捷指令支持横向滑动（无滚动条）；输入坞同宽 |
| **Mobile** | `< 768px` | 顶部悬浮条（`top: 8px`，`margin: 0 12px`，`height: 48px`）；隐藏「单会话 · 不存历史」副标签（移入菜单内） | 顶栏中间/右侧收敛为「子站」图标按钮，点击弹出底部 Sheet（Bottom Sheet）展示 6 个子站 | `width: 100%`，左右 `14px` 内边距 | 快捷指令横向滑动胶囊条；输入坞贴底悬浮（`padding-bottom: max(12px, env(safe-area-inset-bottom))`），模型选择器仅保留简短模型名（截断最大宽度 `120px`） |

### 2.3 核心区域详细设计

1. **悬浮顶栏（Floating Header）**
   - `position: sticky; top: 16px; z-index: 30;`（或 flex 容器顶部固定区，消息区独立 `overflow-y: auto`，推荐使用 `100dvh` Flex 纵向布局，使滚动条仅出现在消息区内部，避免顶栏与输入坞在移动端软键盘弹出时抖动）。
   - **左侧**：
     - `dkz12345` 字标（点击平滑滚动至消息顶部）。
     - `单会话 · 不存历史` 胶囊徽章（悬停 tooltip 说明「对话仅驻留服务端内存，刷新可恢复当前会话，清空或重启后销毁」）。
   - **中部**：6 个子站快速链接胶囊，数据来自 `GET /api/quick-links`（静态兜底同后端 `SUB_SITES`），外链统一 `target="_blank" rel="noopener noreferrer"`：
     - `ClawDrop`、`NBD`、`PLOS`、`Game Hub`、`AlgoMind`、`Unfortunately`，各自配 14px 线框图标（Lucide Icons：`Box` / `CalendarHeart` / `BookOpen` / `Gamepad2` / `GitBranch` / `Globe`）。
   - **右侧**：
     - `清空会话` 胶囊按钮（空闲态可用，流式输出中禁用；若当前无消息则置灰；点击直接触发 `POST /api/chat/reset`——若存在未处理的 `pendingConfirmations` 则弹出轻量二次确认）。
     - 后台管理入口图标按钮 `⚙`（`aria-label="后台管理"`）：跳转至 `/admin` 独立路由视图（或前端 Hash/History 路由 `/admin`），**绝不在前台弹窗里混入后台参数**，确保前台工作台视觉纯净、职责严格隔离。
     - 账号头像/状态点（可选合并入 `⚙` 旁的极简用户菜单，点击展示当前主人名 `Leo`、跳转 `accounts.dkz12345.com/account`、退出登录）。

2. **消息流区域（Message Stream）**
   - `flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;`
   - 内部容器 `max-width: 760px; margin: 0 auto; padding: 24px 16px 32px; display: flex; flex-direction: column; gap: 20px;`
   - **智能自动滚动（Smart Auto-Scroll）**：
     - 当用户处于底部阈值内（距底 `<= 80px`）时，流式增量到来自动滚底；
     - 用户主动向上滚看历史时暂停自动滚底，并在输入坞右上方浮现一个小型毛玻璃圆按钮「↓ 回到底部」。

3. **底部悬浮输入坞（Floating Composer Dock）**
   - 固定在 Flex 底部，上方紧贴快捷指令胶囊条（`gap: 10px`），整体居中 `max-width: 760px`。
   - **附件暂存条（条件渲染）**：当用户通过 `+` 按钮或拖拽选择了待暂存附件时，在输入坞内部输入框上方平滑展开一排附件芯片（文件名、大小、上传进度圈、删除 `×`）。
   - **主输入行**：
     - 左侧：`+` 圆形图标按钮（`36px × 36px`），点击打开文件选择器（暂存附件，走 `POST /api/files/upload` with `target="stage"`）；同时整个视口支持文件拖拽（拖入时出现全屏轻毛玻璃虚线提示层「释放文件以暂存到本次对话」）。
     - 中间：自适应高度 `<textarea>`（最小 1 行 `24px`，最大 6 行 `144px` 后内部滚动）；`Enter` 发送，`Shift+Enter` 换行；中文输入法组合态（`isComposing`）下 `Enter` 不触发发送。
     - 右侧：
       - **模型选择器胶囊**（详见 2.4）。
       - **发送/停止圆按钮**（`36px × 36px`）：空闲有内容时为品牌蓝渐变 `↑`；无内容时柔和半透明不可点；流式输出中切换为深灰停止按钮 `■`（点击 `AbortController.abort()` 中断前端接收并提示状态）。

4. **模型选择器（Model Selector — 前台唯一模型控制项）**
   - 位于输入坞右侧、发送按钮左侧，形如 `[DeepSeek Chat ▾]` 的紧凑胶囊。
   - 点击向上弹出毛玻璃浮层菜单（`max-height: 320px`，按 `providerLabel` 分组，例如「DeepSeek 官方」下展示 `DeepSeek Chat`、`DeepSeek Reasoner`），当前选中项带品牌蓝勾选标记，默认模型带极小 `默认` 标签。
   - 选中值持久化在 `localStorage('dkz_selected_model_key')`，页面加载时与 `GET /api/models` 返回列表比对，若不存在则回退到 `defaultModelKey`。
   - **严格红线**：模型选择器浮层内**绝不出现**思考强度、API Key、上下文模式、上下文阈值、Base URL 等任何后台配置项。
   - 若 `hasEnabledProvider === false`（尚未配置任何 Key）：胶囊显示为琥珀提示态 `未配置模型`，点击引导前往 `/admin` 配置供应商 Key（同时快捷指令仍可免 Key 执行）。

---

## 3. 组件清单与状态机设计

### 3.1 消息气泡与 AI 输出组合

| 组件 | 视觉与布局 | 状态与交互 |
| --- | --- | --- |
| **UserMessageBubble** | 右对齐，`max-width: 82%`，`background: var(--glass-bg-user-bubble)`，`border-radius: 20px`，`padding: 11px 16px`，`backdrop-filter: blur(14px)`，内高光描边。若有 `attachments`，气泡顶部展示紧凑附件芯片列表（点击可调用 `/api/files/staged/:fileId/download`）。 | 正常态 / 发送中（轻透明 `0.75`） / 发送失败（右侧红叹号 +「重试」按钮） |
| **AssistantTurn** | 左对齐，无厚重外框（正文直接排版在柔和画布上，避免「卡片套卡片」的视觉臃肿），由以下子块按时间顺序垂直堆叠（`gap: 12px`）：<br>1. `ContextCompactedNotice`（可选）<br>2. `ReasoningCollapse`（可选）<br>3. `ToolExecutionPills`（可选）<br>4. `MarkdownProse`（正文）<br>5. `PortalCard[]`（结构化悬浮卡片） | 流式态（增量渲染 + 光标指示） / 等待确认态 / 等待上传态 / 完成态 / 错误态 |
| **ContextCompactedNotice** | 极轻量居中/左对齐细胶囊：`已自动清理早期上下文（滚动窗口，释放 3 条消息）` 或 `已自动压缩早期上下文（12.4k → 4.1k tokens）`；仅作状态告知，不提供阈值修改入口。 | 静态提示（可悬停看 `beforeTokens → afterTokens` 详情） |
| **ReasoningCollapse** | 收到 `reasoning_delta` 时出现，默认**折叠**态的淡灰玻璃条：`思考过程 ▾`（流式思考中显示柔和脉冲点 `思考中…`）。点击展开查看等宽/柔和灰色的思考文本，仅只读展示，**无思考强度调节控件**。 | `streaming` / `collapsed` / `expanded` |
| **ToolExecutionPill** | 收到 `tool_start` 时生成紧凑胶囊：`[旋转微光点] 正在读取 ClawDrop 文件…`；收到 `tool_result` 后平滑变为：`[✓] 已读取 ClawDrop 文件 · 240ms`（失败为 `[!] 工具执行失败`）。点击可展开查看简短 `summary`。 | `running` / `success` / `error` |

### 3.2 五类结构化悬浮卡片（`PortalCard`）

所有卡片共享基础容器 `GlassCard`（`border-radius: 20px`，`padding: 18px 20px`，`var(--glass-bg-card)`，`var(--shadow-card)`，`backdrop-filter: blur(18px) saturate(160%)`）。

#### 1) `file_list`（文件清单与下载链接卡片）
- **视觉结构**（严格对标 `05-soft-glass-floating.png`）：
  - 顶栏：左侧加粗标题（`card.title`），右侧可选配额摘要胶囊（如 `2 个文件 · 100 KB`，来自 `card.storage`）。
  - 文件行列表（每行 `padding: 10px 0`，行间无重线，hover 轻微提亮背景 `rgba(15,23,42,0.025)`）：
    - 左：`36px × 36px` 圆角文件类型色块图标（按 `mimeType`/后缀映射 PDF/Doc/Code/Image/Archive/Default）。
    - 中：文件名（`font-weight: 500`，单行省略 + `title` 完整提示）+ 副行（格式化体积 `2.4 MB` · 相对上传时间；若存在 `shareUrl` 则显示小绿标签 `已开启快传`）。
    - 右：胶囊按钮组：
      - `复制链接`（仅当 `item.shareUrl` 非空时显示，点击复制后 2 秒内变为 `已复制 ✓`）
      - `预览`（`<a href={item.previewUrl} target="_blank" rel="noopener noreferrer">`，直连带 `?ticket=` 票据）
      - `下载`（`<a href={item.downloadUrl} download>`，直连带 `?ticket=` 票据）
  - 底栏（有 `card.quickLink` 时）：`1px solid var(--border-divider)` 上分割线 + 蓝色文字外链 `打开 ClawDrop →`。
- **边界状态**：
  - `items.length === 0`：展示轻空态「当前空间暂无文件」+「立即上传」快捷触发按钮。
  - 票据过期处理：若卡片生成超过 10 分钟，前端可标注「链接可能已过期，点击刷新文件清单」快捷触发 `clawdrop-list-files`。

#### 2) `upload_request`（文件上传请求卡片）
- **视觉结构**：
  - 顶栏：标题（`card.title`）+ 状态标签（`待上传` 蓝 / `上传中` 蓝脉冲 / `已上传` 绿 / `已过期` 灰）。
  - 提示语：`card.prompt`。
  - 拖拽/选择区（`border: 1.5px dashed rgba(91, 112, 245, 0.32)`，`border-radius: 12px`，`background: rgba(91, 112, 245, 0.03)`）：
    - 图标 + 「点击选择文件，或拖拽文件到此处」
    - 限制说明：`单文件上限 {maxSizeMb} MB`（若 `accept !== '*/*'` 则展示支持格式）。
  - 底部选项行：
    - 复选框：`上传后自动生成 24 小时快传链接`（初始值取 `card.autoShare`）。
    - 右侧主按钮：`确认上传`（选定文件后激活）。
- **交互与状态机**：
  - `idle` → 选文件后 `ready`（展示已选文件名与体积，前置校验大小超过 `maxSizeMb` 立即红字拦截不发请求）→ 点击上传进入 `uploading`（基于 `XMLHttpRequest` 上传事件展示真实百分比进度条）→ 成功 `uploaded`（卡片锁定为完成态，并在下方自动追加响应返回的 `file_list` 卡片，含下载与快传链接）；失败 `error`（展示错误文案与「重新上传」按钮）。
  - 若当前时间超过 `card.expiresAt`：自动变为 `expired` 禁用态并提示「上传请求已过期，可重新触发上传」。

#### 3) `confirmation`（写操作确认卡片）
- **视觉结构**（严格对标 `05-soft-glass-floating.png`）：
  - **常规写操作**（`destructive: false`）：暖琥珀轻玻璃（`var(--glass-bg-amber)`，`var(--glass-border-amber)`）。
  - **高危/破坏性写操作**（`destructive: true`，如 `games_admin`、删除文件）：浅玫瑰红轻玻璃（`var(--glass-bg-danger)`，`var(--glass-border-danger)`），主按钮变为危险红 `#EF4444` 并标明「高危操作」。
  - 头部行：加粗标题（`card.title`）+ 状态胶囊（`待确认` 琥珀 / `已执行` 绿 / `已拒绝` 灰 / `已过期` 灰 / `执行中…` 蓝）。
  - 摘要行：`card.summary`。
  - 参数详情折叠区（默认收起或单行精简展示，点击「查看参数 ▾」展开）：以键值对表格/格式化 JSON 只读展示 `card.arguments`，让用户确认写入内容准确无误。
  - 操作区（仅 `status === 'pending'` 显示）：
    - 可选展开的轻量备注输入框（点击「拒绝」时可快捷填写拒绝理由 `note` 反馈给 AI，或直接点拒绝快速取消）。
    - 按钮组：白底玻璃胶囊 `拒绝` + 品牌蓝渐变胶囊 `确认执行`（高危为红）。
- **批量待确认场景**：
  - 当同一轮次产生 `>= 2` 张 `status === 'pending'` 确认卡片时，在最后一张卡片下方浮现一条轻量批量操作条：`共 N 项待确认操作` + `全部拒绝` + `全部批准执行`（调用 `POST /api/chat/confirmations/batch`）。
- **输入锁联动**：
  - 当会话存在 `pendingConfirmations` 时，后端对新消息会返回 `409 CONFLICT`。前端在输入坞上方显示柔和提示条「有 N 项写操作待确认，处理后可继续发送新指令」，并将发送按钮置为提示态（点击可平滑滚动定位到待确认卡片）。

#### 4) `quick_links`（子站快速跳转卡片）
- **视觉结构**：
  - 标题（`card.title`，如「前往子站查看」）。
  - 链接列表（单条横向通栏，多条 2 列网格，移动端单列）：每项为可点击的轻白内嵌子卡（`border-radius: 12px`，`padding: 12px 14px`），包含子站图标、名称与 `label`、`description` 副文、右上角外链箭头 `↗`。
  - 全部使用 `<a href={link.url} target="_blank" rel="noopener noreferrer">`。

#### 5) `status_summary`（全站状态卡片）
- **视觉结构**：
  - 标题（`card.title`）+ 汇总徽章（如 `6/6 正常` 绿，或 `5/6 正常` 琥珀）。
  - 2×3 网格（移动端 2 列紧凑网格）：每个子站单元格显示状态绿/红圆点、子站名、`{toolCount} 个工具`、点击可跳转 `site.url`。

### 3.3 快捷指令系统（Shortcuts）

数据来自 `GET /api/shortcuts`（后端内置 8 个快捷指令），分为两层呈现：
1. **常驻高频 4 胶囊**（紧贴输入坞上方，与示意图一致）：
   - `列出 ClawDrop 文件`（`clawdrop-list-files`）
   - `上传文件`（`clawdrop-upload`）
   - `查看全站状态`（`hub-status`）
   - `今日学习计划`（`plos-today`）
   - 末尾附加 `+ 更多` 胶囊：点击弹出毛玻璃浮层展示全部 8 个指令（含 `uf-stats`、`nbd-recent`、`algomind-catalog`、`games-status`）及其 `description`。
2. **双模执行机制**：
   - 所有只读与上传类快捷指令（`kind: "read_mcp" | "upload_request"`）默认调用 `POST /api/shortcuts/:id/execute`（`injectIntoSession: true`），**毫秒级直出卡片、不消耗 LLM Token、未配置 API Key 也能直接使用**。
   - 执行时在消息流追加对应用户意图气泡（或轻量指令标题）+ 加载骨架卡片，返回后渲染 `summary` 与 `cards`。

### 3.4 文件上传双链路交互

| 链路 | 触发方式 | 接口调用 | UI 呈现 |
| --- | --- | --- | --- |
| **A. 响应 AI 上传请求** | AI 发出 `upload_request` 卡片，或用户点击「上传文件」快捷指令 | `POST /api/files/upload`（`file` + `uploadRequestId` + `autoShare`） | 卡片内拖拽/选文件 → 实时进度条 → 直传 ClawDrop → 卡片变绿 + 追加 `file_list` 结果卡片（含下载/快传链接） |
| **B. 对话前暂存附件** | 点击输入坞 `+` 按钮，或直接拖拽文件到页面/输入坞 | `POST /api/files/upload`（`file` + `target="stage"`） | 输入坞上方出现暂存附件芯片（带进度与移除 `×`）→ 发送消息时自动将 `stagedFile.id` 填入 `attachments: string[]` |

### 3.5 流式输出呈现（打字机 / 增量渲染）

- **增量渲染策略**：
  - 使用 `fetch` + `ReadableStream` 读取 SSE（因 `POST` 请求且需带 `Authorization: Bearer` 头，**不使用原生 `EventSource`**）。
  - 文本增量（`text_delta`）存入缓冲区，按 `requestAnimationFrame`（约 60fps / 每帧合批一次）刷新到 Markdown 渲染器，避免每个 token 触发一次整段重解析。
  - Markdown 渲染支持：GFM 表格、列表、行内代码、围栏代码块（带语言标签 + 一键复制按钮）、外链安全属性（`target="_blank" rel="noopener noreferrer"`），**严禁直接渲染未消毒的原始 HTML（防 XSS）**。
  - 正在输出的正文末尾显示一个柔和的 `6px` 品牌蓝呼吸圆点作为流式光标；收到 `done` 事件后淡出。
- **中断与异常恢复**：
  - 点击「停止」中断流后，保留已收到的正文，在末尾追加柔和标注「（已停止生成）」。
  - 若中途网络断开或收到 `event: error`，保留已输出内容，并在下方渲染内联错误提示卡（含错误文案与「重试上一条」按钮）。

### 3.6 空状态、加载状态与错误状态

- **空状态（首次进入或清空会话后）**：
  - 消息区垂直居中展示轻盈欢迎区：
    - 简洁问候语（如「你好，Leo — 今天想处理什么？」）
    - 副文案：`单会话工作台 · 对话仅驻留内存，写操作均需你的二次确认`
    - 4 张轻玻璃「推荐起步卡片」（2×2 网格，点击直接执行对应快捷指令或填入示例指令：查看 ClawDrop 文件 / 上传文件并生成快传 / 检查 6 个子站状态 / 查看今日 PLOS 学习计划）。
- **加载状态**：
  - 页面初始化（鉴权 + 拉取会话/模型/快捷指令）：顶栏与输入坞骨架微光（`shimmer`），不阻塞页面框架渲染。
  - 发出消息等待首包（TTFT）：AI 位置显示三点轻柔呼吸指示器（`思考与连接中…`）。
  - 快捷指令执行中：对应胶囊显示微旋转指示器，消息流底部显示对应高度的毛玻璃骨架卡片。
- **错误状态分类处理**：
  - **全局 Toast**（右上角悬浮毛玻璃条，4 秒自动消失）：网络瞬断、复制成功、清空会话成功、文件超限（`413 PAYLOAD_TOO_LARGE`）。
  - **对话内联错误卡**（淡玫瑰玻璃条）：`502 UPSTREAM_LLM_ERROR`、`502 UPSTREAM_MCP_ERROR`、`502 UPSTREAM_CLAWDROP_ERROR`、`500 INTERNAL_ERROR`，附带可读错误信息与「重试」按钮。
  - **引导操作卡**（淡琥珀玻璃卡）：`422 NO_MODEL_AVAILABLE` / `PROVIDER_NOT_ENABLED` 时，提示「尚未配置可用模型，前往后台填写任意供应商 API Key 即可开启 AI 对话（快捷指令仍可免 Key 使用）」+「前往后台配置 →」按钮。

### 3.7 后台管理页（`/admin`，与前台严格隔离）

后台管理页沿用同一套轻玻璃视觉语言，但作为**独立路由视图**（通过顶栏 `⚙` 进入，左上角提供 `← 返回工作台` 按钮），覆盖 `API_CONTRACT.md` 4.6 节全部能力：
1. **全局模型策略卡**：
   - 默认模型选择（仅从已启用供应商模型中选择）
   - 思考强度分段选择器（`off` / `low` / `medium` / `high`）
   - 上下文处理模式单选卡片（`rolling` 滚动窗口默认 vs `compaction` 压缩模式可选开关，展示后端返回说明）
   - 上下文阈值档位分段选择器（`8k` 默认 / `16k` / `32k` / `128k`）
2. **8 个预设供应商配置列表**（`deepseek` / `openai` / `anthropic` / `gemini` / `openrouter` / `opencode` / `custom_openai` / `custom_anthropic`）：
   - 展示状态徽章（`已启用` / `未启用`）、密钥来源标签（`环境变量` / `后台加密保存` / `未配置`）与脱敏掩码（`apiKeyMasked`，**永不回显明文**）。
   - 展开编辑：密码框输入新 `apiKey`（留空不修改）、`baseUrl`、`models` 模型清单编辑器；提供「保存配置」与「删除后台 Key」按钮。
3. **MCP 连通性状态卡**：
   - 调用 `GET /api/admin/mcp/status`，展示连通状态、刷新测试按钮及 19 个工具列表（标注「只读」蓝标签 /「需确认写入」琥珀标签）。

---

## 4. 与后端 API 及 SSE 的对接映射

### 4.1 端点映射总表

| UI 元素 / 触发时机 | HTTP 方法与端点 | 鉴权头要求 | 请求/响应与前端处理 |
| --- | --- | --- | --- |
| 应用启动初始化 | `GET /api/auth/session` | 可匿名 / Bearer | 获取 `authenticated`、`isOwner`、`needsReauth`、`user`、`authUrls`，决定进入工作台或鉴权引导页 |
| 顶栏 6 个子站胶囊 | `GET /api/quick-links` | Bearer | 渲染 6 个子站外链胶囊（失败时回退内置常量） |
| 输入坞模型选择器 | `GET /api/models` | Bearer | 仅渲染已启用模型列表与 `defaultModelKey`；**前台不请求 `/api/admin/config`** |
| 页面刷新恢复当前会话 | `GET /api/chat/session` | Bearer | 恢复 `messages`、`pendingConfirmations`、`pendingUploadRequests`、`stagedFiles` |
| 顶栏「清空会话」按钮 | `POST /api/chat/reset` | **Bearer Only** | 清空前端状态，切换为空状态欢迎页，Toast 提示「会话已清空」 |
| 快捷指令胶囊加载 | `GET /api/shortcuts` | Bearer | 渲染高频 4 胶囊与「更多」8 指令菜单 |
| 点击只读/上传快捷指令 | `POST /api/shortcuts/:id/execute` | **Bearer Only** | 传 `{ injectIntoSession: true }`，直接渲染返回的 `summary` 与 `cards`（免 LLM Key） |
| 输入坞发送消息 | `POST /api/chat/messages` | **Bearer Only** | 仅传 `{ content, modelKey?, attachments? }`，**严禁传思考强度/上下文模式/阈值/Key**；消费 SSE 流 |
| 确认卡片「确认执行 / 拒绝」 | `POST /api/chat/confirmations/:id` | **Bearer Only** | 传 `{ decision: 'approve' \| 'reject', note? }`；消费 SSE 流继续本轮回复 |
| 批量确认条「全部批准 / 拒绝」 | `POST /api/chat/confirmations/batch` | **Bearer Only** | 传 `{ decisions: [...] }`；消费 SSE 流 |
| `upload_request` 卡片提交 | `POST /api/files/upload` | **Bearer Only** | `multipart/form-data`：`file` + `uploadRequestId` + `autoShare`；返回 `file_list` 卡片 |
| 输入坞 `+` / 拖拽暂存附件 | `POST /api/files/upload` | **Bearer Only** | `multipart/form-data`：`file` + `target="stage"`；返回 `stagedFile` 芯片 |
| `file_list` 卡片「下载 / 预览」 | `GET /api/files/clawdrop/:id/download`<br>`GET /api/files/clawdrop/:id/preview` | `?ticket=` 票据 | 直接使用卡片返回的 `downloadUrl` / `previewUrl`，浏览器原生下载/新标签预览 |
| 暂存附件芯片点击下载 | `GET /api/files/staged/:fileId/download` | Bearer / Cookie | 下载当前会话暂存文件 |
| 后台页读取配置（仅 `/admin`） | `GET /api/admin/config` | **Bearer Only** | 渲染全局策略与 8 供应商脱敏配置 |
| 后台页保存全局策略 | `PATCH /api/admin/config` | **Bearer Only** | 提交 `defaultModelKey`、`reasoningEffort`、`contextMode`、`compactionThreshold` |
| 后台页保存供应商 | `PUT /api/admin/providers/:providerId` | **Bearer Only** | 提交 `apiKey` / `baseUrl` / `models` |
| 后台页清除供应商 Key | `DELETE /api/admin/providers/:providerId/key` | **Bearer Only** | 停用后台 Key 并刷新 `keySource` |
| 后台页测试 MCP 连通性 | `GET /api/admin/mcp/status` | **Bearer Only** | 展示连通结果与 19 工具读写权限表 |

### 4.2 SSE 事件流映射表

适用于 `POST /api/chat/messages`、`POST /api/chat/confirmations/:id`、`POST /api/chat/confirmations/batch`：

| SSE `event` | 载荷关键字段 | 前端 UI 动作 |
| --- | --- | --- |
| `message_start` | `sessionId, messageId, modelKey` | 创建新的 `AssistantTurn` 占位，记录 `messageId`，将状态置为 `streaming` |
| `context_compacted` | `mode, beforeTokens, afterTokens, droppedMessages, strategy` | 在当前回复顶部插入 `ContextCompactedNotice` 轻量提示条 |
| `reasoning_delta` | `delta` | 追加到 `ReasoningCollapse` 缓冲区，状态显示「思考中…」（保持默认折叠） |
| `text_delta` | `delta` | 追加到正文缓冲区，按 rAF 节流增量渲染 Markdown |
| `tool_start` | `callId, toolName, site, summary` | 在回复中插入 `ToolExecutionPill`（`running` 状态） |
| `tool_result` | `callId, ok, durationMs, summary, isError` | 按 `callId` 更新对应胶囊为 `success` 或 `error` 并展示耗时 |
| `confirmation_required` | `confirmation` | 渲染 `confirmation` 卡片（`pending`），加入本地 `pendingConfirmations` 集合 |
| `card` | `card` | 按 `card.type`（`file_list` / `upload_request` / `confirmation` / `quick_links` / `status_summary`）去重（按 `card.id`）追加渲染 |
| `error` | `code, message, details?` | 渲染内联错误卡；若为 `401/403` 类错误同步触发鉴权处理 |
| `done` | `finishReason, usage?, estimatedTokens` | 关闭流式光标；根据 `finishReason`（`stop` / `awaiting_confirmation` / `awaiting_upload` / `error`）更新输入坞状态 |

### 4.3 前后台严格隔离清单

- **前台可见**：模型选择器（仅已启用模型的 `providerLabel` + `label`）、子站链接、快捷指令、对话消息、结构化卡片、清空会话、后台入口齿轮图标。
- **前台严禁出现**：API Key（含掩码）、思考强度开关（`reasoningEffort`）、上下文模式开关（`contextMode`）、上下文阈值选择（`compactionThreshold`）、上游 Base URL、Token 预算条或配额配置。

---

## 5. dkz-auth SSO 鉴权流程与前端呈现

沿用 `dkz12345` 生态统一的 `dkz-auth`（`https://accounts.dkz12345.com`）RS256 SSO 体系，彻底替代旧版 `index.html` 中的历史 `clerk-boot.js`。

### 5.1 启动与令牌管理流程

```mermaid
sequenceDiagram
    participant U as 浏览器 (主站前端)
    participant A as accounts.dkz12345.com
    participant B as dkz12345-home 后端

    U->>A: GET /api/token (credentials: 'include')
    alt 已在 SSO 登录
        A-->>U: 200 { token: "<RS256 JWT>", expiresAt }
        U->>U: 仅驻留内存 (不存 localStorage)
    else 未登录 / Cookie 失效
        A-->>U: 401
    end
    U->>B: GET /api/auth/session (若有 token 则带 Authorization: Bearer)
    B-->>U: { authenticated, isOwner, needsReauth, user, authUrls }
    alt authenticated && isOwner && !needsReauth
        U->>B: 并行拉取 /api/models, /api/chat/session, /api/shortcuts, /api/quick-links
        U->>U: 渲染轻玻璃 AI 工作台
    else 异常态
        U->>U: 渲染对应居中轻玻璃鉴权引导卡
    end
```

### 5.2 Token 安全与自动续期

- **仅驻留内存**：获取到的短生命周期 RS256 JWT 存放在前端 Auth Store 内存中，**不写入 `localStorage` / `sessionStorage`**，降低 XSS 窃取风险。
- **静默续期**：
  - 记录 JWT `exp`（解析 payload），在过期前 **60 秒** 自动后台请求 `https://accounts.dkz12345.com/api/token`（`credentials: 'include'`）刷新令牌。
  - 若任意 API 返回 `401 UNAUTHORIZED`，HTTP 客户端先自动尝试静默刷新 1 次并重放原请求（使用单飞锁避免并发重复刷新）；刷新仍失败再触发未登录引导。
- **CSRF 防护遵循**：所有请求（含 `POST`/`PUT`/`PATCH`/`DELETE` 及后台管理请求）统一附带 `Authorization: Bearer <jwt>`，完全满足后端 `requireBearerOwner` 约束。
- **大文件下载**：`file_list` 卡片内的下载与预览直接使用后端签发的 10 分钟短时 `?ticket=<hmac>` 链接，无需前端手动 fetch Blob，支持浏览器原生断点续传与流式落盘。

### 5.3 五种鉴权状态的居中毛玻璃呈现

在非正常已登录主人态下，主画布保持同样的柔光背景，屏幕中央展示一张 `max-width: 420px` 的悬浮轻玻璃引导卡（视觉与主工作台一脉相承）：

| 状态 / 错误码 | 图标与标题 | 说明文案 | 主操作按钮 |
| --- | --- | --- | --- |
| **未登录** (`!authenticated` / `401 UNAUTHORIZED`) | 锁形图标 ·「登录 dkz12345 工作台」 | 「请使用你的 dkz12345 账号登录，以开启 AI 对话与全站操作。」 | `前往登录` → 跳转 `authUrls.signIn`（自动携带当前 `redirect_url`） |
| **登录态需重新验证** (`needsReauth` / `403 REAUTH_REQUIRED`) | 时钟安全图标 ·「请重新验证身份」 | 「登录已超过安全有效期，重新确认密码后即可继续操作。」 | `重新验证` → 跳转 `authUrls.reauth` |
| **非主人账号** (`authenticated && !isOwner` / `403 NOT_OWNER`) | 盾牌提示图标 ·「仅限站点主人访问」 | 「当前登录账号（`{user.username}`）无权操作私有子站工作台。」 | `切换账号` → 跳转 `authUrls.account` |
| **鉴权服务未配置** (`503 AUTH_NOT_CONFIGURED`) | 扳手图标 ·「服务尚未完成初始化」 | 「后端尚未配置 dkz-auth 公钥或 OWNER_USER_ID，请检查服务端环境变量。」 | `重试连接` |
| **会话中途过期**（发消息或确认时触发 401/403） | 不销毁当前已渲染的对话视图，弹出居中毛玻璃模态框 | 「登录态已过期，重新登录后可继续当前会话。」 | `去登录（新窗口或当前页）` / `重试` |

---

## 6. 技术选型、目录结构与部署衔接

### 6.1 技术栈选型与理由

| 维度 | 选型方案 | 选型理由 |
| --- | --- | --- |
| **核心框架** | **React 19 + TypeScript 5.8** | 5 类结构化卡片、SSE 流式状态机、上传进度与批量确认交互状态复杂，React 声明式组件 + TS 严格类型与后端 `src/types.ts` 契约无缝对齐。 |
| **构建工具** | **Vite 6** | 极速 HMR 与生产静态产物打包（单页纯静态 `dist-web/`），原生支持开发期 `/api` 代理到 `127.0.0.1:4300`，零额外运维成本。 |
| **样式方案** | **原生 CSS Variables + Tailwind CSS v4（或 CSS Modules）** | 推荐使用 **CSS Custom Properties（设计令牌）+ Tailwind CSS v4**（或轻量 CSS Modules）：玻璃拟态、内高光阴影、渐变画布用语义化 CSS 类集中管控，布局与响应式用原子类高效编写；产物 CSS 经 Tree-shake 后 `< 15KB gzip`。 |
| **状态管理** | **Zustand**（轻量 1KB） | 集中管理 `authStore`、`chatStore`（消息流、SSE 流状态、待确认队列、暂存附件）、`uiStore`（模型选择、Toast、移动端抽屉），避免 Context 频繁重渲染导致流式输出卡顿。 |
| **Markdown 渲染** | **marked / markdown-it + DOMPurify**（或 `react-markdown` + `remark-gfm`） | 安全渲染 GFM 表格与代码块，严格防 XSS，配合按帧节流实现丝滑流式排版。 |
| **图标库** | **Lucide React** | 线条纤细克制（`strokeWidth={1.75}`），与 `05-soft-glass-floating.png` 中的顶栏子站线框图标风格高度一致，按需 Tree-shake。 |
| **路由** | **极简 SPA 路由（仅 `/` 与 `/admin`）** | 仅两个顶层视图，可使用 `wouter`（2KB）或原生 History API 轻量封装，无需引入重型路由框架。 |

### 6.2 与现有静态站点的关系及目录规划

当前仓库根目录保留旧版静态主页（`index.html`、`main.js`、`style.css`、`assets/`、`vendor/`）与新后端（`src/`、`dist/`）。
为避免与后端 `package.json` 依赖耦合、同时不破坏现有静态文件，建议采用 **独立 `web/` 子目录** 承载新前端工程：

```text
dkz12345-home/
├── index.html / main.js / style.css   # 现有旧版静态站（开发期保持不动，正式切换时替换或归档）
├── src/                               # 后端 v2.0.0 源码（Express + TypeScript）
├── dist/                              # 后端编译产物
├── docs/
│   ├── API_CONTRACT.md
│   └── FRONTEND_DESIGN.md             # 本文档
└── web/                               # 【新增】新版前端工程（独立 package.json & vite.config.ts）
    ├── index.html
    ├── package.json
    ├── vite.config.ts                 # dev proxy: /api -> http://127.0.0.1:4300; build outDir: dist
    └── src/
        ├── styles/
        │   ├── tokens.css             # 第 1 节全部 CSS Variables（含暗色预留位）
        │   ├── glass.css              # 三档玻璃材质、画布柔光、降级规则
        │   └── animations.css         # 动效与 prefers-reduced-motion
        ├── api/
        │   ├── client.ts              # 统一 fetch 封装、Bearer 注入、401 单飞刷新、错误映射
        │   ├── sse.ts                 # POST + ReadableStream SSE 解析器
        │   ├── auth.ts                # dkz-auth /api/token 静默取票与 /api/auth/session
        │   ├── portal.ts              # models / chat / files / shortcuts / quick-links
        │   └── admin.ts               # /api/admin/* 封装
        ├── types/
        │   └── contract.ts            # 严格对齐 API_CONTRACT.md 的 TS 类型定义
        ├── stores/
        │   ├── authStore.ts
        │   ├── chatStore.ts
        │   └── toastStore.ts
        ├── components/
        │   ├── layout/                # FloatingHeader, AmbientCanvas, SubSiteSheet
        │   ├── chat/                  # MessageStream, UserBubble, AssistantTurn, ReasoningCollapse, ToolPill, ComposerDock, ModelSelector, ShortcutBar, EmptyWelcome
        │   ├── cards/                 # GlassCard, FileListCard, UploadRequestCard, ConfirmationCard, QuickLinksCard, StatusSummaryCard
        │   ├── auth/                  # AuthGateScreen, SessionExpiredModal
        │   └── common/                # MarkdownView, ToastHost, FileTypeBadge
        └── pages/
            ├── WorkspacePage.tsx      # `/` 主工作台
            └── AdminPage.tsx          # `/admin` 独立后台管理页
```

### 6.3 部署方式衔接（`leo-web-01` + Nginx）

1. **静态资源托管**：Nginx 直接托管 `web/dist/` 构建出的纯静态文件（支持 SPA 回退 `try_files $uri $uri/ /index.html;`，确保直接访问 `/admin` 正常加载）。
2. **后端反代与 SSE 关键配置**：`/api/` 与 `/healthz` 反代至 `http://127.0.0.1:4300`（对应 `deploy/dkz12345-home.service`），**必须关闭代理缓冲**以保证 SSE 逐帧实时推送：

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:4300;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Connection "";

    # SSE 实时流式输出必需
    proxy_buffering off;
    proxy_cache off;
    chunked_transfer_encoding on;
    proxy_read_timeout 300s;

    # 允许上传大文件（对齐后端 MAX_UPLOAD_SIZE_MB=100）
    client_max_body_size 105M;
}

location = /healthz {
    proxy_pass http://127.0.0.1:4300/healthz;
}

location / {
    root /home/leo/dkz12345-home/web/dist;
    try_files $uri $uri/ /index.html;
}
```

3. **旧版迁移平滑度**：部署阶段可先在灰度路径或本地验证 `web/dist`，确认无误后切换 Nginx `root` 指向 `web/dist`，回滚只需切回旧根目录即可。

---

## 7. 无障碍（A11y）与性能规范

### 7.1 无障碍（WCAG 2.1 AA）

- **对比度保障**：浅色毛玻璃下禁止使用过浅文字；正文 `#111827`（>13:1）、辅助说明 `#64748B`（>=4.6:1）、主按钮白字配 `#5B70F5`（>=4.5:1）。
- **键盘全可达**：
  - 所有胶囊按钮、模型选择器、确认按钮、文件上传区均可 `Tab` 聚焦，统一使用清晰的 `:focus-visible { outline: 2px solid var(--accent-primary); outline-offset: 2px; }` 焦点环。
  - 浮层菜单（模型选择器、更多快捷指令、子站菜单）支持 `ArrowUp` / `ArrowDown` / `Enter` / `Escape` 键盘操作，关闭后焦点自动归还触发按钮。
  - 快捷聚焦输入坞：全局按 `/`（焦点不在输入框时）自动聚焦底部输入框。
- **语义与屏幕阅读器**：
  - 消息流容器设置 `role="log" aria-live="polite" aria-relevant="additions text"`，流式正文区域节流播报避免读屏刷屏。
  - 工具执行与上传进度使用 `aria-busy` / `role="progressbar"`；Toast 提示使用 `role="status"`（错误用 `role="alert"`）。
  - 图标按钮（`+`、`↑`、`⚙`、`×`）必须显式标注 `aria-label`。

### 7.2 性能要点

- **`backdrop-filter` 合成层克制**：
  - 页面同时处于视口内的毛玻璃卡片通常仅 2~4 张，严格禁止在卡片内部的子行、按钮、图标徽章上再叠加 `backdrop-filter`，避免移动端 GPU 填充率飙升。
  - 背景柔光画布固定在独立 `-1` 层，不随消息列表滚动重绘。
- **流式渲染零卡顿**：
  - `text_delta` 与 `reasoning_delta` 通过 `requestAnimationFrame` 合批更新状态；
  - 历史已完成的消息气泡与结构化卡片使用 `React.memo` 隔离，流式输出仅重渲染当前最后一条 `AssistantTurn`。
- **首屏体量控制**：
  - `/admin` 后台管理页面使用 `React.lazy` 动态拆包加载，前台首屏不下载后台表单代码；
  - 首屏 JS 预算目标 `< 90KB gzip`，CSS `< 18KB gzip`。
- **内存与事件清理**：
  - 组件卸载或点击「清空会话」时，立即 `abort()` 活跃的 SSE `AbortController` 与未完成的上传 `XMLHttpRequest`，清理定时续期器，防止内存泄漏与陈旧响应覆盖新会话。

---

## 8. 分阶段实施计划

### 阶段一：MVP 核心工作台（P0 — 端到端可用）

目标：完成「轻玻璃拟态悬浮卡片」视觉落地与核心 AI 对话/工具/文件/鉴权闭环。

1. **工程脚手架与设计令牌**：初始化 `web/`（Vite + React + TS），落地 `tokens.css`、`glass.css`、`animations.css` 与柔光画布。
2. **dkz-auth SSO 接入**：实现 `accounts.dkz12345.com/api/token` 静默取票、内存态 JWT 管理、401 自动刷新与 5 种鉴权引导页。
3. **主工作台骨架与响应式布局**：悬浮顶栏（含 6 个子站快速链接与清空会话）、单列消息流、悬浮输入坞、模型选择器（仅已启用模型）、空状态欢迎页。
4. **SSE 流式对话引擎**：对接 `POST /api/chat/messages`、`GET /api/chat/session`、`POST /api/chat/reset`，支持 Markdown 增量渲染、思考过程折叠、工具执行胶囊、停止生成与错误重试。
5. **核心 3 类卡片 + 写操作确认闭环**：实现 `file_list`（预览/下载/复制快传）、`upload_request`（拖拽上传+进度条+自动转结果卡）、`confirmation`（单条与批量确认/拒绝，区分常规琥珀与高危玫瑰红）。
6. **快捷指令（免 Key 直出）**：实现底部高频 4 胶囊 +「更多」8 指令菜单，对接 `POST /api/shortcuts/:id/execute`。

**P0 验收标准**：
- 桌面端（1440px / 1024px）与移动端（390px）视觉与 `05-soft-glass-floating.png` 高度一致；
- 未配置 LLM Key 时可正常登录并执行全部 8 个快捷指令与文件上传下载；
- 配置 Key 后完成「自然语言查文件 → 写操作拦截确认 → 执行完成」完整闭环；
- 前台页面与网络请求中不出现任何 API Key、思考强度、上下文模式或阈值。

### 阶段二：后台管理页与全卡片补齐（P1 — 完整交付）

目标：让主人可在浏览器内完成全部模型与系统配置，补齐其余卡片与附件体验。

1. **独立后台管理页（`/admin`）**：对接 `GET/PATCH /api/admin/config`、`PUT/DELETE /api/admin/providers/:id`、`GET /api/admin/mcp/status`，支持 8 供应商配置、思考强度、滚动/压缩模式与 `8k/16k/32k/128k` 阈值管理。
2. **补齐剩余 2 类卡片**：实现 `quick_links` 与 `status_summary` 悬浮卡片。
3. **输入坞暂存附件链路**：实现 `+` 按钮、全屏拖拽暂存（`target="stage"`）、暂存芯片管理与随消息发送 `attachments`。
4. **体验打磨**：智能滚底与「回到底部」悬浮按钮、代码块一键复制、键盘导航与焦点管理、上传/确认过期倒计时提示。

### 阶段三：后续迭代与进阶优化（P2 — 锦上添花）

1. **暗色轻玻璃主题切换**：基于已预留的 `[data-theme="dark"]` CSS 变量表，支持跟随系统或手动切换。
2. **文件内联预览增强**：图片/Markdown/PDF 轻量毛玻璃预览 Modal，减少跳出主工作台。
3. **PWA 与移动端体验增强**：添加 Web App Manifest 与图标，支持移动端主屏打开与更顺滑的软键盘高度适配（`visualViewport` API）。
4. **自动化端到端测试**：引入 Playwright 对鉴权拦截、快捷指令、SSE 流式渲染、写操作确认、文件上传与后台配置建立回归用例。
