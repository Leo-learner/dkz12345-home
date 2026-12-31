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
export type ContextMode = 'rolling' | 'compaction';
export type CompactionThresholdId = '8k' | '16k' | '32k' | '128k';

export interface ApiSuccessEnvelope<T> {
  ok: true;
  data: T;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiErrorEnvelope {
  ok: false;
  error: ApiErrorDetail;
}

export interface AuthUserView {
  id: string;
  username: string;
  name: string | null;
  email: string | null;
  image: string | null;
}

export interface AuthUrls {
  signIn: string;
  reauth: string;
  account: string;
}

export interface AuthSessionResponse {
  authenticated: boolean;
  isOwner: boolean;
  needsReauth: boolean;
  authConfigured?: boolean;
  user: AuthUserView | null;
  authUrl: string;
  authUrls: AuthUrls;
}

export interface PublicModelOption {
  key: string;
  providerId: ProviderId;
  providerLabel: string;
  modelId: string;
  label: string;
  isDefault: boolean;
}

export interface ModelsResponse {
  defaultModelKey: string;
  hasEnabledProvider: boolean;
  models: PublicModelOption[];
}

export interface SubSiteInfo {
  site: SiteId;
  name: string;
  label: string;
  url: string;
  description: string;
  pages: Array<{ label: string; url: string }>;
}

export interface QuickLinksResponse {
  sites: SubSiteInfo[];
}

export interface ShortcutItem {
  id: string;
  label: string;
  description: string;
  site: SiteId | 'hub';
  kind: 'read_mcp' | 'upload_request';
  prompt: string;
}

export interface ShortcutsResponse {
  shortcuts: ShortcutItem[];
}

export interface ExecuteShortcutResponse {
  shortcutId: string;
  summary: string;
  raw: unknown;
  cards: PortalCard[];
}

export interface StagedFileSummary {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  downloadUrl: string;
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
  storage?: {
    usedBytes?: number;
    quotaBytes?: number;
    fileCount?: number;
    [key: string]: unknown;
  };
  items: FileCardItem[];
  quickLink?: {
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

// ---- Chat & Session ----

export interface SessionUiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  attachments?: StagedFileSummary[];
  cards?: PortalCard[];
}

export interface ChatSessionSnapshot {
  sessionId: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  estimatedTokens: number;
  compactionCount: number;
  messages: SessionUiMessage[];
  pendingConfirmations: ConfirmationCard[];
  pendingUploadRequests: UploadRequestCard[];
  stagedFiles: StagedFileSummary[];
}

export interface ResetSessionResponse {
  sessionId: string;
  resetAt: string;
}

// ---- Upload Responses ----

export interface UploadClawdropResponse {
  mode: 'clawdrop';
  uploadRequestId?: string;
  file: {
    id: string;
    originalName: string;
    size: number;
    mimeType: string;
    uploadedAt?: string;
    downloadUrl: string;
    previewUrl?: string;
    shareUrl?: string | null;
    siteUrl: string;
  };
  card: FileListCard;
}

export interface UploadStageResponse {
  mode: 'stage';
  stagedFile: StagedFileSummary;
}

export type UploadFileResponse = UploadClawdropResponse | UploadStageResponse;

// ---- SSE Events ----

export interface SseMessageStartData {
  sessionId: string;
  messageId: string;
  modelKey: string;
  providerId: string;
  modelId: string;
}

export interface SseContextCompactedData {
  mode: ContextMode;
  beforeTokens: number;
  afterTokens: number;
  droppedMessages: number;
  strategy: 'rolling' | 'llm' | 'extractive';
}

export interface SseDeltaData {
  delta: string;
}

export interface SseToolStartData {
  callId: string;
  toolName: string;
  site: SiteId | 'hub' | 'portal';
  action?: string;
  summary: string;
  requiresWrite: boolean;
}

export interface SseToolResultData {
  callId: string;
  toolName: string;
  site: SiteId | 'hub' | 'portal';
  action?: string;
  ok: boolean;
  durationMs: number;
  summary: string;
  isError: boolean;
}

export interface SseConfirmationRequiredData {
  confirmation: ConfirmationCard;
}

export interface SseCardData {
  card: PortalCard;
}

export interface SseErrorData {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface SseDoneData {
  sessionId: string;
  messageId?: string;
  finishReason: 'stop' | 'awaiting_confirmation' | 'awaiting_upload' | 'error';
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  estimatedTokens?: number;
}

// ---- Admin Config (ONLY used inside /admin route) ----

export interface ModelDescriptor {
  id: string;
  label: string;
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

export interface AdminConfigView {
  defaultModelKey: string;
  reasoningEffort: ReasoningEffort;
  contextMode: ContextMode;
  contextModeOptions: Array<{ id: ContextMode; label: string; description: string }>;
  compactionThreshold: CompactionThresholdId;
  compactionThresholdTokens: number;
  compactionThresholdOptions: Array<{ id: CompactionThresholdId; label: string; tokens: number }>;
  reasoningEffortOptions: ReasoningEffort[];
  providers: AdminProviderView[];
  mcp: {
    url: string;
    configured: boolean;
    cachedToolCount: number;
  };
}

export interface AdminMcpStatusResponse {
  url: string;
  configured: boolean;
  connected: boolean;
  toolCount: number;
  tools: Array<{
    name: string;
    site: SiteId | 'hub' | 'portal';
    requiresWrite: boolean;
    destructive: boolean;
    description: string;
  }>;
}
