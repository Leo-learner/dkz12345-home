# dkz12345 主站后端 API 契约文档

> 版本：`v2.0.0-draft`
> 适用仓库：`dkz12345-home`（后端服务）
> 定位：主站统一操作入口（核心为 AI 对话 + MCP 工具执行 + 文件中转 + 快捷指令 + 后台配置），子站只负责展示。

---

## 1. 架构与核心约束

1. **单会话模式、不持久化对话历史**：
   - 每个主人账号仅维持 **1 个内存态活跃会话**（`Single Session`）。
   - 对话历史、待确认写操作、待上传请求、暂存文件均仅存内存；手动重置或服务重启后清空。
2. **前后端职责隔离**：
   - **前台用户接口**（`/api/models`, `/api/chat/*`, `/api/files/*`, `/api/shortcuts/*`, `/api/quick-links`）：仅可见「已启用模型选择器」，**绝不暴露**任何 API Key、思考强度（`reasoningEffort`）、上下文处理模式（`contextMode`）、上下文阈值（`compactionThreshold`）或上游 Base URL。
   - **后台管理接口**（`/api/admin/*`）：负责供应商 API Key（写入即启用，仅存服务端、接口只返回脱敏状态）、自定义接口地址/模型列表、思考强度、上下文处理模式（`rolling` 滚动窗口默认 / `compaction` 压缩模式可选开关）、上下文阈值档位（`8k` / `16k` / `32k` / `128k`，默认 `8k`）与默认模型设置。
3. **工具读写权限与确认机制**：
   - AI 工具层通过 `dkz-hub` MCP（`https://mcp.dkz12345.com/mcp`，compact 布局 19 个工具）操作 6 个子站（NBD、Game Hub、Unfortunately、ClawDrop、PLOS、AlgoMind）。
   - **读操作**：自动直接执行。
   - **写操作**：服务端强制拦截，向前端推送 `confirmation_required` 事件与 `confirmation` 卡片；必须由用户显式确认（`POST /api/chat/confirmations/:id`）后才真正执行。
4. **文件上传与下载中转**：
   - 支持「AI 发起上传请求 → 用户选文件后自动上传到 ClawDrop → 返回文件清单与下载链接卡片」的闭环，也支持用户在输入框先附带文件再对话。

---

## 2. 鉴权方式（dkz-auth SSO）

沿用现有 `dkz-auth` 自建 SSO（`https://accounts.dkz12345.com`）的本地 RS256 JWT 校验体系（零网络校验，服务端仅持 SPKI 公钥）：

### 2.1 令牌传递方式

| 场景 | 传递方式 | 说明 |
| --- | --- | --- |
| 所有 API 请求（推荐） | `Authorization: Bearer <jwt>` | 前端通过 `accounts.dkz12345.com/api/token`（`credentials: 'include'`）获取短生命周期 RS256 JWT，与 `dkz-mcp` 前端 `dkz-boot.js` 一致 |
| 读接口 / 浏览器直接下载 | `Cookie: __dkz_session=<jwt>` | 允许用于 `GET` 请求及下载链接 |
| 文件下载直链（`<a>` / `window.open`） | Query `?ticket=<hmac-ticket>` | 服务端在卡片里附带短时（默认 10 分钟）HMAC 签名下载票据，免去前端手动带 Header 下载大文件 |

> **CSRF 防护规则**：除 `GET /api/files/*` 下载和 `GET /api/auth/session` 外，所有变更类接口（`POST` / `PUT` / `PATCH` / `DELETE`）要求 `Authorization: Bearer <jwt>`，拒绝仅凭 Cookie 的跨站变更请求。

### 2.2 校验规则与鉴权错误

- 校验 RS256 签名、`iss === https://accounts.dkz12345.com`、`azp === <SITE_ORIGIN>`（如 `https://dkz12345.com`）、`exp`/`nbf`（±10s 时钟容错）。
- 校验 `sub === OWNER_USER_ID`（仅主人可操作私有子站）。
- 校验 `auth_time` 时效（默认 12 小时，可通过 `OWNER_MAX_AUTH_AGE_MINUTES` 配置）。

---

## 3. 统一响应与错误格式

### 3.1 普通 JSON 成功响应

```json
{
  "ok": true,
  "data": { ... }
}
```

### 3.2 统一错误响应

所有非 2xx JSON 响应统一采用以下结构：

```json
{
  "ok": false,
  "error": {
    "code": "UNAUTHORIZED",
    "message": "请先登录 dkz12345 账号",
    "details": {
      "signInUrl": "https://accounts.dkz12345.com/login?redirect_url=..."
    }
  }
}
```

### 3.3 标准错误码表

| HTTP | `error.code` | 含义与前端建议动作 |
| --- | --- | --- |
| 400 | `BAD_REQUEST` / `VALIDATION_ERROR` | 请求参数非法，`details.issues` 包含字段明细 |
| 401 | `UNAUTHORIZED` | 未登录或 JWT 过期；引导跳转 `details.signInUrl` 或刷新 token |
| 403 | `NOT_OWNER` | 已登录但非主人账号；提示切换账号 |
| 403 | `REAUTH_REQUIRED` | 登录态超过有效期，需要重新输密码；跳转 `details.reauthUrl` |
| 404 | `NOT_FOUND` | 资源、确认单、上传请求、文件或快捷指令不存在 |
| 409 | `CONFLICT` | 例如会话有未处理的待确认写操作、确认单已被处理、正在流式输出 |
| 413 | `PAYLOAD_TOO_LARGE` | 上传文件超过大小上限 |
| 422 | `NO_MODEL_AVAILABLE` | 尚未配置任何供应商 API Key；引导前往后台管理配置 |
| 422 | `PROVIDER_NOT_ENABLED` | 所选供应商未启用（未填 Key） |
| 502 | `UPSTREAM_LLM_ERROR` | 上游模型 API 返回错误 |
| 502 | `UPSTREAM_MCP_ERROR` | `dkz-hub` MCP 调用失败 |
| 502 | `UPSTREAM_CLAWDROP_ERROR` | ClawDrop 文件中转失败 |
| 503 | `AUTH_NOT_CONFIGURED` | 服务端尚未配置 dkz-auth 公钥或 `OWNER_USER_ID` |
| 503 | `MCP_NOT_CONFIGURED` | 服务端尚未配置 `DKZ_MCP_TOKEN` |
| 500 | `INTERNAL_ERROR` | 服务端未预期异常 |

---

## 4. 端点一览

### 4.1 健康检查与认证状态

#### `GET /healthz`（公开）

检查后端进程存活状态。

```json
{
  "ok": true,
  "data": {
    "service": "dkz12345-home-backend",
    "version": "2.0.0",
    "time": "2026-12-31T14:00:00.000Z"
  }
}
```

#### `GET /api/auth/session`（允许匿名调用）

前端启动时调用，判断登录态、主人身份与认证门户地址。

```json
{
  "ok": true,
  "data": {
    "authenticated": true,
    "isOwner": true,
    "needsReauth": false,
    "user": {
      "id": "usr_xxx",
      "username": "Leo",
      "name": "Leo",
      "email": "leo@dkz12345.com",
      "image": null
    },
    "authUrl": "https://accounts.dkz12345.com",
    "authUrls": {
      "signIn": "https://accounts.dkz12345.com/login?redirect_url=...",
      "reauth": "https://accounts.dkz12345.com/reauth?redirect_url=...",
      "account": "https://accounts.dkz12345.com/account?redirect_url=..."
    }
  }
}
```

---

### 4.2 前台模型选择器（需主人鉴权）

#### `GET /api/models`

仅返回已启用（已配置有效 Key）供应商的可用模型列表，**不含任何密钥、思考强度或压缩阈值**。

```json
{
  "ok": true,
  "data": {
    "defaultModelKey": "deepseek:deepseek-chat",
    "hasEnabledProvider": true,
    "models": [
      {
        "key": "deepseek:deepseek-chat",
        "providerId": "deepseek",
        "providerLabel": "DeepSeek 官方",
        "modelId": "deepseek-chat",
        "label": "DeepSeek Chat",
        "isDefault": true
      },
      {
        "key": "deepseek:deepseek-reasoner",
        "providerId": "deepseek",
        "providerLabel": "DeepSeek 官方",
        "modelId": "deepseek-reasoner",
        "label": "DeepSeek Reasoner",
        "isDefault": false
      }
    ]
  }
}
```

---

### 4.3 单会话 AI 对话（需主人鉴权）

#### `GET /api/chat/session`

读取当前内存单会话状态（用于页面刷新后恢复当前未断开服务时的上下文视图，服务重启即清空）。

```json
{
  "ok": true,
  "data": {
    "sessionId": "sess_xxx",
    "createdAt": "2026-12-31T14:00:00.000Z",
    "updatedAt": "2026-12-31T14:05:00.000Z",
    "messageCount": 4,
    "estimatedTokens": 3420,
    "compactionCount": 0,
    "messages": [
      {
        "id": "msg_1",
        "role": "user",
        "content": "列出我的 ClawDrop 文件",
        "createdAt": "2026-12-31T14:01:00.000Z",
        "attachments": []
      },
      {
        "id": "msg_2",
        "role": "assistant",
        "content": "已为你列出 ClawDrop 中的文件。",
        "createdAt": "2026-12-31T14:01:02.000Z",
        "cards": [ ... ]
      }
    ],
    "pendingConfirmations": [],
    "pendingUploadRequests": [],
    "stagedFiles": []
  }
}
```

> 注意：前台 `GET /api/chat/session` **不返回** `contextMode` 和 `compactionThresholdTokens`，保持上下文策略与阈值仅后台可见。

#### `POST /api/chat/reset`（别名 `DELETE /api/chat/session`）

清空当前内存会话（消息、待确认写操作、待上传请求、暂存文件全部销毁），返回新 `sessionId`。

```json
{
  "ok": true,
  "data": {
    "sessionId": "sess_new",
    "resetAt": "2026-12-31T14:10:00.000Z"
  }
}
```

#### `POST /api/chat/messages`（SSE 流式输出）

发送一条用户消息并流式返回 AI 回复、工具调用状态、卡片、写操作确认请求或文件上传请求。

**Request Body (`application/json`)**：

```json
{
  "content": "帮我把刚才的周报上传到 ClawDrop 并生成一个 24 小时快传链接",
  "modelKey": "deepseek:deepseek-chat",
  "attachments": ["file_staged_123"]
}
```

- `content` (`string`, 必填，1..32000 字符)：用户输入内容。
- `modelKey` (`string`, 可选)：格式 `<providerId>:<modelId>`，省略时使用后台配置的默认模型。
- `attachments` (`string[]`, 可选)：先通过 `POST /api/files/upload` 暂存的文件 ID 列表。
- **注意**：请求体中**不接受** `reasoningEffort`、`apiKey`、`contextMode`、`compactionThreshold` 等后台参数（即使传入也会被拒绝/忽略）。

**Response**：`Content-Type: text/event-stream; charset=utf-8`（详见第 5 节 SSE 协议）。

#### `POST /api/chat/confirmations/:confirmationId`（SSE 流式输出）

用户对 AI 提出的写操作确认卡片做出批准或拒绝。

**Request Body (`application/json`)**：

```json
{
  "decision": "approve",
  "note": "确认执行"
}
```

- `decision`：`"approve"` | `"reject"`（必填）
- `note` (`string`, 可选)：用户补充说明（拒绝时将作为上下文反馈给 AI）

**Response**：`Content-Type: text/event-stream; charset=utf-8`。
- `approve`：立即通过 MCP 执行对应写操作，推送 `tool_start` → `tool_result` → 可选 `card`（如分享链接卡片 / 子站快速链接卡片），再继续模型推理流式回复。
- `reject`：不执行 MCP 写操作，将拒绝结果回传模型并流式输出 AI 的确认回复。

#### `POST /api/chat/confirmations/batch`（SSE 流式输出）

当同一轮次 AI 触发了多个写操作时，前端可一次性批量审批：

```json
{
  "decisions": [
    { "confirmationId": "conf_1", "decision": "approve" },
    { "confirmationId": "conf_2", "decision": "reject", "note": "暂不删除" }
  ]
}
```

---

### 4.4 文件上传与下载中转（需主人鉴权）

#### `POST /api/files/upload`（`multipart/form-data`）

支持两种模式：

1. **响应 AI 的上传请求（自动上传到 ClawDrop）**：
   - Form 字段：
     - `file`（必填，二进制或文本文件）
     - `uploadRequestId`（必填，来自 AI 下发的 `upload_request` 卡片 `requestId`）
     - `autoShare`（可选，`"true"` | `"false"`，默认沿用 `upload_request` 中的设定）
   - 行为：服务端将文件直接中转上传至 ClawDrop；若 `autoShare=true` 则自动调用一键快传获取 24h 公开链接；同时将上传结果写入当前内存会话上下文，供用户继续和 AI 对话。
2. **对话前暂存附件（Staged Upload）**：
   - Form 字段：
     - `file`（必填）
     - `target`（可选：`"stage"` 默认 | `"clawdrop"` 显式直传）
     - `autoShare`（可选）
   - 行为：若为 `stage`，文件暂存在当前会话内存中，返回 `stagedFile`，随后在 `POST /api/chat/messages` 的 `attachments` 中引用。

**Response (`201 Created`)**：

```json
{
  "ok": true,
  "data": {
    "mode": "clawdrop",
    "file": {
      "id": "cd_file_abc",
      "originalName": "report.pdf",
      "size": 248120,
      "mimeType": "application/pdf",
      "uploadedAt": "2026-12-31T14:12:00.000Z",
      "downloadUrl": "/api/files/clawdrop/cd_file_abc/download?ticket=...",
      "previewUrl": "/api/files/clawdrop/cd_file_abc/preview?ticket=...",
      "shareUrl": "https://clawdrop.dkz12345.com/s/xyz",
      "siteUrl": "https://clawdrop.dkz12345.com"
    },
    "card": {
      "type": "file_list",
      "title": "已上传到 ClawDrop",
      "site": "clawdrop",
      "items": [ ... ],
      "quickLink": {
        "site": "clawdrop",
        "label": "前往 ClawDrop 查看",
        "url": "https://clawdrop.dkz12345.com"
      }
    }
  }
}
```

#### `GET /api/files/clawdrop/:id/download`

下载 ClawDrop 文件（流式中转，自动透传 `Content-Type`、`Content-Length` 与安全的 `Content-Disposition: attachment`）。
鉴权支持：`Authorization: Bearer <jwt>`、`Cookie: __dkz_session` 或 `?ticket=<hmac-ticket>`。

#### `GET /api/files/clawdrop/:id/preview`

在线预览 ClawDrop 文件（`Content-Disposition: inline`）。鉴权方式同上。

#### `GET /api/files/staged/:fileId/download`

下载当前内存会话中暂存的附件。鉴权方式同上。

---

### 4.5 快捷指令与快速链接（需主人鉴权）

#### `GET /api/shortcuts`

返回前端可展示的快捷指令列表：

```json
{
  "ok": true,
  "data": {
    "shortcuts": [
      {
        "id": "clawdrop-list-files",
        "label": "列出 ClawDrop 文件",
        "description": "查看私有文件空间中的最新文件与下载链接",
        "site": "clawdrop",
        "kind": "read_mcp",
        "prompt": "帮我列出 ClawDrop 里的文件"
      },
      {
        "id": "clawdrop-upload",
        "label": "上传文件到 ClawDrop",
        "description": "打开文件上传卡片并直接传到 ClawDrop",
        "site": "clawdrop",
        "kind": "upload_request",
        "prompt": "我要上传一个文件到 ClawDrop"
      }
    ]
  }
}
```

#### `POST /api/shortcuts/:id/execute`

直接执行只读快捷指令或触发上传卡片（**不消耗模型 Token，无需配置 LLM Key 也可直接工作**），可选将结果注入当前会话上下文：

**Request Body（可选）**：

```json
{
  "params": { "query": "", "page": 1, "pageSize": 20 },
  "injectIntoSession": true
}
```

**Response**：

```json
{
  "ok": true,
  "data": {
    "shortcutId": "clawdrop-list-files",
    "summary": "共找到 3 个 ClawDrop 文件。",
    "raw": { ... },
    "cards": [
      { "type": "file_list", ... }
    ]
  }
}
```

#### `GET /api/quick-links`

返回 6 个展示型子站及常用页面的快速跳转清单：

```json
{
  "ok": true,
  "data": {
    "sites": [
      {
        "site": "clawdrop",
        "name": "ClawDrop",
        "label": "ClawDrop 空间快传",
        "url": "https://clawdrop.dkz12345.com",
        "description": "查看私有文件空间、分享链接与空间配额",
        "pages": [
          { "label": "文件列表", "url": "https://clawdrop.dkz12345.com/" }
        ]
      }
    ]
  }
}
```

---

### 4.6 后台管理配置（需主人鉴权，Bearer Only）

> 以下端点仅供后台管理页面使用；所有写入接口强制 `Authorization: Bearer <jwt>`。

#### `GET /api/admin/config`

获取后台完整配置（所有 API Key 仅返回脱敏掩码与来源，**永不返回明文**）：

```json
{
  "ok": true,
  "data": {
    "defaultModelKey": "deepseek:deepseek-chat",
    "reasoningEffort": "medium",
    "contextMode": "rolling",
    "contextModeOptions": [
      {
        "id": "rolling",
        "label": "滚动窗口（默认）",
        "description": "达到阈值后直接丢弃最早上下文，不做摘要压缩（保持 tool_call/tool_result 配对完整）"
      },
      {
        "id": "compaction",
        "label": "压缩模式",
        "description": "达到阈值后对最早上下文进行摘要压缩（优先 LLM 摘要，失败时抽取式兜底）"
      }
    ],
    "compactionThreshold": "8k",
    "compactionThresholdTokens": 8000,
    "compactionThresholdOptions": [
      { "id": "8k", "label": "8K tokens（默认）", "tokens": 8000 },
      { "id": "16k", "label": "16K tokens", "tokens": 16000 },
      { "id": "32k", "label": "32K tokens", "tokens": 32000 },
      { "id": "128k", "label": "128K tokens", "tokens": 128000 }
    ],
    "reasoningEffortOptions": ["off", "low", "medium", "high"],
    "providers": [
      {
        "id": "deepseek",
        "label": "DeepSeek 官方",
        "protocol": "openai",
        "baseUrl": "https://api.deepseek.com/v1",
        "isCustom": false,
        "enabled": false,
        "hasApiKey": false,
        "apiKeyMasked": null,
        "keySource": "none",
        "models": [
          { "id": "deepseek-chat", "label": "DeepSeek Chat" },
          { "id": "deepseek-reasoner", "label": "DeepSeek Reasoner" }
        ]
      }
    ],
    "mcp": {
      "url": "https://mcp.dkz12345.com/mcp",
      "configured": true,
      "cachedToolCount": 19
    }
  }
}
```

#### `PATCH /api/admin/config`

更新全局模型设置（默认模型、思考强度、上下文处理模式、上下文阈值档位）：

```json
{
  "defaultModelKey": "deepseek:deepseek-chat",
  "reasoningEffort": "medium",
  "contextMode": "compaction",
  "compactionThreshold": "16k"
}
```

- `reasoningEffort`: `"off"` | `"low"` | `"medium"` | `"high"`
- `contextMode`: `"rolling"`（默认，超限直接丢弃最早上下文，保护 tool_call/tool_result 配对） | `"compaction"`（可选开关，超限时摘要压缩）
- `compactionThreshold`: `"8k"` | `"16k"` | `"32k"` | `"128k"`

#### `PUT /api/admin/providers/:providerId`

配置指定预设供应商（8 个合法 ID：`deepseek`, `openai`, `anthropic`, `gemini`, `openrouter`, `opencode`, `custom_openai`, `custom_anthropic`）：

```json
{
  "apiKey": "sk-...",
  "baseUrl": "https://api.deepseek.com/v1",
  "models": [
    { "id": "deepseek-chat", "label": "DeepSeek Chat" },
    { "id": "deepseek-reasoner", "label": "DeepSeek Reasoner" }
  ]
}
```

- `apiKey`：传入非空字符串即写入服务端并启用该供应商；省略则保留现有 Key 不变；传入 `""` 或 `null` 则清空 Key 并停用（若存在环境变量 Key 则回退或按 `clearKey` 处理）。
- `baseUrl`：可选覆盖（自定义供应商启用前必须提供合法 HTTP(S) `baseUrl`）。
- `models`：可选覆盖该供应商开放给前台选择器的模型清单。

#### `DELETE /api/admin/providers/:providerId/key`

删除后台保存的供应商 API Key（停用该供应商；若同时设置了环境变量则仅清除后台持久化 Key，并在响应中说明当前 `keySource`）。

#### `GET /api/admin/mcp/status`

测试并刷新与 `dkz-hub` MCP 的连通性，返回当前已发现的 19 个工具摘要（含只读/写操作标记）。

---

## 5. SSE 流式输出格式

`POST /api/chat/messages`、`POST /api/chat/confirmations/:id`、`POST /api/chat/confirmations/batch` 均返回标准 Server-Sent Events：

```text
event: <event_name>
data: <json_payload>

```

### 5.1 事件类型全集

| `event` | 说明 | `data` 结构 |
| --- | --- | --- |
| `message_start` | 本轮响应开始 | `{ sessionId, messageId, modelKey, providerId, modelId }` |
| `context_compacted` | 上下文超限处理完成（滚动丢弃或摘要压缩） | `{ mode: "rolling" \| "compaction", beforeTokens, afterTokens, droppedMessages, strategy: "rolling" \| "llm" \| "extractive" }` |
| `reasoning_delta` | 思考过程增量（仅用于折叠展示，不可调节） | `{ delta: string }` |
| `text_delta` | 回复正文 Markdown 增量 | `{ delta: string }` |
| `tool_start` | 开始执行工具（仅读工具或已确认的写工具） | `{ callId, toolName, site, action?, summary, requiresWrite }` |
| `tool_result` | 工具执行结束 | `{ callId, toolName, site, action?, ok, durationMs, summary, isError }` |
| `confirmation_required` | 写操作被拦截，等待用户确认 | `{ confirmation: ConfirmationCard }` |
| `card` | 结构化卡片下发 | `{ card: PortalCard }` |
| `error` | 流式过程中发生错误 | `{ code, message, details? }` |
| `done` | 本轮流结束 | `{ sessionId, messageId, finishReason: "stop" \| "awaiting_confirmation" \| "awaiting_upload" \| "error", usage?: { inputTokens, outputTokens, totalTokens }, estimatedTokens }` |

---

## 6. 结构化卡片类型（`PortalCard`）

所有 `card` 事件与 `POST /api/shortcuts/:id/execute` / `POST /api/files/upload` 返回的卡片均遵守 `type` 判别联合：

### 6.1 `file_list`（文件清单与下载链接卡片）

```json
{
  "type": "file_list",
  "id": "card_xxx",
  "title": "ClawDrop 文件清单",
  "site": "clawdrop",
  "total": 2,
  "storage": { "usedBytes": 102400, "fileCount": 2 },
  "items": [
    {
      "id": "cd_123",
      "name": "notes.md",
      "size": 4096,
      "mimeType": "text/markdown",
      "uploadedAt": "2026-12-31T10:00:00.000Z",
      "downloadUrl": "/api/files/clawdrop/cd_123/download?ticket=...",
      "previewUrl": "/api/files/clawdrop/cd_123/preview?ticket=...",
      "shareUrl": "https://clawdrop.dkz12345.com/s/abc",
      "siteUrl": "https://clawdrop.dkz12345.com"
    }
  ],
  "quickLink": {
    "site": "clawdrop",
    "label": "打开 ClawDrop",
    "url": "https://clawdrop.dkz12345.com"
  }
}
```

### 6.2 `upload_request`（文件上传请求卡片）

```json
{
  "type": "upload_request",
  "id": "card_xxx",
  "requestId": "upreq_xxx",
  "target": "clawdrop",
  "title": "请提供要上传到 ClawDrop 的文件",
  "prompt": "选择文件后将自动上传到 ClawDrop，并生成 24 小时快传链接。",
  "accept": "*/*",
  "maxSizeMb": 100,
  "autoShare": true,
  "uploadEndpoint": "/api/files/upload",
  "expiresAt": "2026-12-31T14:30:00.000Z"
}
```

### 6.3 `confirmation`（写操作确认卡片）

```json
{
  "type": "confirmation",
  "id": "card_xxx",
  "confirmationId": "conf_xxx",
  "toolName": "nbd_record_moment",
  "site": "nbd",
  "siteName": "NBD 没什么大不了",
  "action": "record_moment",
  "title": "确认写入 NBD 没什么大不了",
  "summary": "记录一条新的 NBD 时刻",
  "arguments": { "title": "...", "intensity": 7 },
  "destructive": false,
  "status": "pending",
  "expiresAt": "2026-12-31T14:25:00.000Z"
}
```

### 6.4 `quick_links`（子站快速跳转卡片）

```json
{
  "type": "quick_links",
  "id": "card_xxx",
  "title": "前往子站查看",
  "links": [
    {
      "site": "plos",
      "name": "PLOS",
      "label": "前往 PLOS 查看学习计划",
      "url": "https://plos.dkz12345.com",
      "description": "个人学习系统展示页"
    }
  ]
}
```

### 6.5 `status_summary`（全站状态卡片）

```json
{
  "type": "status_summary",
  "id": "card_xxx",
  "title": "dkz12345 子站连通状态",
  "sites": [
    { "site": "nbd", "name": "NBD", "ok": true, "toolCount": 4, "url": "https://nbd.dkz12345.com" }
  ]
}
```

---

## 7. 预设供应商清单

| `providerId` | 显示名 | 协议 | 默认 `baseUrl` | 环境变量 Key 位 |
| --- | --- | --- | --- | --- |
| `deepseek`（默认） | DeepSeek 官方 | `openai` | `https://api.deepseek.com/v1` | `DEEPSEEK_API_KEY` |
| `openai` | OpenAI 官方 | `openai` | `https://api.openai.com/v1` | `OPENAI_API_KEY` |
| `anthropic` | Anthropic 官方 | `anthropic` | `https://api.anthropic.com` | `ANTHROPIC_API_KEY` |
| `gemini` | Gemini 官方 | `gemini` | `https://generativelanguage.googleapis.com` | `GEMINI_API_KEY` |
| `openrouter` | OpenRouter | `openai` | `https://openrouter.ai/api/v1` | `OPENROUTER_API_KEY` |
| `opencode` | OpenCode | `openai` | `https://opencode.ai/zen/v1` | `OPENCODE_API_KEY` |
| `custom_openai` | 自定义 OpenAI 兼容接口 | `openai` | （后台填写） | `CUSTOM_OPENAI_API_KEY` + `CUSTOM_OPENAI_BASE_URL` |
| `custom_anthropic` | 自定义 Anthropic 兼容接口 | `anthropic` | （后台填写） | `CUSTOM_ANTHROPIC_API_KEY` + `CUSTOM_ANTHROPIC_BASE_URL` |
