export type SiteId = 'nbd' | 'games' | 'uf' | 'clawdrop' | 'plos' | 'algomind';

export type ProviderId =
  | 'deepseek'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'openrouter'
  | 'opencode'
  | 'custom_openai'
  | 'custom_anthropic';

export type ProtocolType = 'openai' | 'anthropic' | 'gemini';

export type ReasoningEffort = 'off' | 'low' | 'medium' | 'high';

export type CompactionThresholdId = '8k' | '16k' | '32k' | '128k';

export type ContextMode = 'rolling' | 'compaction';

export const CONTEXT_MODES: Record<ContextMode, { id: ContextMode; label: string; description: string }> = {
  rolling: {
    id: 'rolling',
    label: '滚动窗口（默认）',
    description: '达到阈值后直接丢弃最早上下文，不做摘要压缩（保持 tool_call/tool_result 配对完整）',
  },
  compaction: {
    id: 'compaction',
    label: '压缩模式',
    description: '达到阈值后对最早上下文进行摘要压缩（优先 LLM 摘要，失败时抽取式兜底）',
  },
};

export const COMPACTION_THRESHOLDS: Record<CompactionThresholdId, { id: CompactionThresholdId; label: string; tokens: number }> = {
  '8k': { id: '8k', label: '8K tokens（默认）', tokens: 8_000 },
  '16k': { id: '16k', label: '16K tokens', tokens: 16_000 },
  '32k': { id: '32k', label: '32K tokens', tokens: 32_000 },
  '128k': { id: '128k', label: '128K tokens', tokens: 128_000 },
};

export const REASONING_EFFORTS: readonly ReasoningEffort[] = ['off', 'low', 'medium', 'high'] as const;

export interface AuthSessionClaims {
  iss: string;
  sub: string;
  sid: string;
  azp: string;
  iat: number;
  nbf: number;
  exp: number;
  auth_time: number;
  username: string;
  name?: string | null;
  email?: string | null;
  image?: string | null;
  [key: string]: unknown;
}

export interface AuthUser {
  id: string;
  sessionId: string;
  username: string;
  name: string | null;
  email: string | null;
  image: string | null;
  authTime: number;
}

export interface ModelDescriptor {
  id: string;
  label: string;
}

export interface PublicModelOption {
  key: string;
  providerId: ProviderId;
  providerLabel: string;
  modelId: string;
  label: string;
  isDefault: boolean;
}

export interface AdminProviderView {
  id: ProviderId;
  label: string;
  protocol: ProtocolType;
  baseUrl: string;
  isCustom: boolean;
  enabled: boolean;
  hasApiKey: boolean;
  apiKeyMasked: string | null;
  keySource: 'admin' | 'env' | 'none';
  models: ModelDescriptor[];
}

export interface RuntimeModelConfig {
  modelKey: string;
  providerId: ProviderId;
  providerLabel: string;
  protocol: ProtocolType;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  modelLabel: string;
  reasoningEffort: ReasoningEffort;
  compactionThreshold: CompactionThresholdId;
  compactionThresholdTokens: number;
}

// ---- Structured Cards ----

export interface FileCardItem {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  uploadedAt?: string;
  downloadUrl: string;
  previewUrl?: string;
  shareUrl?: string | null;
  siteUrl: string;
}

export interface FileListCard {
  type: 'file_list';
  id: string;
  title: string;
  site: 'clawdrop';
  total: number;
  storage?: Record<string, unknown>;
  items: FileCardItem[];
  quickLink: {
    site: 'clawdrop';
    label: string;
    url: string;
  };
}

export interface UploadRequestCard {
  type: 'upload_request';
  id: string;
  requestId: string;
  target: 'clawdrop';
  title: string;
  prompt: string;
  accept: string;
  maxSizeMb: number;
  autoShare: boolean;
  uploadEndpoint: string;
  expiresAt: string;
}

export interface ConfirmationCard {
  type: 'confirmation';
  id: string;
  confirmationId: string;
  toolName: string;
  site: SiteId | 'hub' | 'portal';
  siteName: string;
  action?: string;
  title: string;
  summary: string;
  arguments: Record<string, unknown>;
  destructive: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  expiresAt: string;
}

export interface QuickLinkItem {
  site: SiteId;
  name: string;
  label: string;
  url: string;
  description: string;
}

export interface QuickLinksCard {
  type: 'quick_links';
  id: string;
  title: string;
  links: QuickLinkItem[];
}

export interface StatusSummaryCard {
  type: 'status_summary';
  id: string;
  title: string;
  sites: Array<{
    site: SiteId;
    name: string;
    ok: boolean;
    toolCount?: number;
    operationCount?: number;
    url: string;
    error?: string;
  }>;
}

export type PortalCard =
  | FileListCard
  | UploadRequestCard
  | ConfirmationCard
  | QuickLinksCard
  | StatusSummaryCard;

// ---- MCP Types ----

export interface McpToolAnnotation {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: McpToolAnnotation;
  site: SiteId | 'hub' | 'portal';
  requiresWrite: boolean;
  destructive: boolean;
}

export interface McpCallResult {
  content: Array<{ type: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

// ---- Session & Attachments ----

export interface StagedFile {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  buffer: Buffer;
  uploadedAt: string;
}

export interface StagedFileSummary {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  downloadUrl: string;
}

export interface PendingConfirmation {
  confirmationId: string;
  callId: string;
  toolName: string;
  site: SiteId | 'hub' | 'portal';
  siteName: string;
  action?: string;
  title: string;
  summary: string;
  arguments: Record<string, unknown>;
  destructive: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  createdAt: string;
  expiresAt: string;
  modelKey: string;
}

export interface PendingUploadRequest {
  requestId: string;
  target: 'clawdrop';
  prompt: string;
  accept: string;
  maxSizeMb: number;
  autoShare: boolean;
  status: 'pending' | 'fulfilled' | 'expired';
  createdAt: string;
  expiresAt: string;
}

export interface ShortcutDefinition {
  id: string;
  label: string;
  description: string;
  site: SiteId | 'hub';
  kind: 'read_mcp' | 'upload_request';
  prompt: string;
  mcpTool?: string;
  defaultArgs?: Record<string, unknown>;
}
