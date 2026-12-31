import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../errors.js';
import {
  COMPACTION_THRESHOLDS,
  CONTEXT_MODES,
  REASONING_EFFORTS,
  type AdminProviderView,
  type CompactionThresholdId,
  type ContextMode,
  type ModelDescriptor,
  type ProtocolType,
  type ProviderId,
  type PublicModelOption,
  type ReasoningEffort,
  type RuntimeModelConfig,
} from '../types.js';

export interface ProviderPreset {
  id: ProviderId;
  label: string;
  protocol: ProtocolType;
  defaultBaseUrl: string;
  isCustom: boolean;
  defaultModels: ModelDescriptor[];
}

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek 官方',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    isCustom: false,
    defaultModels: [
      { id: 'deepseek-chat', label: 'DeepSeek Chat' },
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner' },
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI 官方',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    isCustom: false,
    defaultModels: [
      { id: 'gpt-5.4', label: 'GPT-5.4' },
      { id: 'gpt-4.1', label: 'GPT-4.1' },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini' },
      { id: 'o4-mini', label: 'o4-mini' },
    ],
  },
  {
    id: 'anthropic',
    label: 'Anthropic 官方',
    protocol: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com',
    isCustom: false,
    defaultModels: [
      { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
      { id: 'claude-opus-4-6', label: 'Claude Opus 4.6' },
      { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5' },
    ],
  },
  {
    id: 'gemini',
    label: 'Gemini 官方',
    protocol: 'gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    isCustom: false,
    defaultModels: [
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
    ],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    isCustom: false,
    defaultModels: [
      { id: 'deepseek/deepseek-chat-v3-0324', label: 'DeepSeek V3 (OpenRouter)' },
      { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4 (OpenRouter)' },
      { id: 'openai/gpt-4.1', label: 'GPT-4.1 (OpenRouter)' },
      { id: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro (OpenRouter)' },
    ],
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    protocol: 'openai',
    defaultBaseUrl: 'https://opencode.ai/zen/v1',
    isCustom: false,
    defaultModels: [
      { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5 (OpenCode)' },
      { id: 'gpt-5', label: 'GPT-5 (OpenCode)' },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (OpenCode)' },
    ],
  },
  {
    id: 'custom_openai',
    label: '自定义 OpenAI 兼容接口',
    protocol: 'openai',
    defaultBaseUrl: '',
    isCustom: true,
    defaultModels: [],
  },
  {
    id: 'custom_anthropic',
    label: '自定义 Anthropic 兼容接口',
    protocol: 'anthropic',
    defaultBaseUrl: '',
    isCustom: true,
    defaultModels: [],
  },
] as const;

export const PROVIDER_PRESET_MAP: ReadonlyMap<ProviderId, ProviderPreset> = new Map(
  PROVIDER_PRESETS.map((p) => [p.id, p]),
);

interface StoredProviderState {
  apiKey?: string;
  apiKeyEncrypted?: string;
  baseUrl?: string;
  models?: ModelDescriptor[];
}

interface PersistedAdminConfig {
  version: 1;
  defaultModelKey: string;
  reasoningEffort: ReasoningEffort;
  contextMode: ContextMode;
  compactionThreshold: CompactionThresholdId;
  providers: Partial<Record<ProviderId, StoredProviderState>>;
}

export function maskSecret(secret: string | null | undefined): string | null {
  if (!secret) return null;
  const trimmed = secret.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return `${trimmed.slice(0, 2)}••••`;
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function deriveAesKey(rawKey: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(rawKey)) {
    return Buffer.from(rawKey, 'hex');
  }
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest();
}

function encryptSecret(plaintext: string, encryptionKey: string): string {
  const key = deriveAesKey(encryptionKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${ciphertext.toString('base64url')}`;
}

function decryptSecret(encoded: string, encryptionKey: string): string {
  const parts = encoded.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted secret format');
  }
  const key = deriveAesKey(encryptionKey);
  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const ciphertext = Buffer.from(parts[3], 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

function isValidHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export class AdminConfigStore {
  private readonly filePath: string;
  private readonly encryptionKey: string;
  private readonly envProviderKeys: Partial<Record<ProviderId, string>>;
  private readonly envProviderBaseUrls: Partial<Record<ProviderId, string>>;
  private state: PersistedAdminConfig;

  constructor(opts: {
    filePath: string;
    encryptionKey?: string;
    envProviderKeys?: Partial<Record<ProviderId, string>>;
    envProviderBaseUrls?: Partial<Record<ProviderId, string>>;
  }) {
    this.filePath = opts.filePath;
    this.encryptionKey = opts.encryptionKey?.trim() || '';
    this.envProviderKeys = opts.envProviderKeys || {};
    this.envProviderBaseUrls = opts.envProviderBaseUrls || {};
    this.state = this.loadFromDisk();
  }

  private defaultState(): PersistedAdminConfig {
    return {
      version: 1,
      defaultModelKey: 'deepseek:deepseek-chat',
      reasoningEffort: 'medium',
      contextMode: 'rolling',
      compactionThreshold: '8k',
      providers: {},
    };
  }

  private loadFromDisk(): PersistedAdminConfig {
    try {
      if (!fs.existsSync(this.filePath)) return this.defaultState();
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedAdminConfig>;
      const base = this.defaultState();
      return {
        version: 1,
        defaultModelKey: typeof parsed.defaultModelKey === 'string' && parsed.defaultModelKey.includes(':')
          ? parsed.defaultModelKey
          : base.defaultModelKey,
        reasoningEffort: REASONING_EFFORTS.includes(parsed.reasoningEffort as ReasoningEffort)
          ? (parsed.reasoningEffort as ReasoningEffort)
          : base.reasoningEffort,
        contextMode:
          parsed.contextMode && Object.hasOwn(CONTEXT_MODES, parsed.contextMode)
            ? (parsed.contextMode as ContextMode)
            : base.contextMode,
        compactionThreshold:
          parsed.compactionThreshold && Object.hasOwn(COMPACTION_THRESHOLDS, parsed.compactionThreshold)
            ? (parsed.compactionThreshold as CompactionThresholdId)
            : base.compactionThreshold,
        providers: parsed.providers && typeof parsed.providers === 'object' ? parsed.providers : {},
      };
    } catch {
      return this.defaultState();
    }
  }

  private saveToDisk(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o750 });
    const tmpPath = `${this.filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
  }

  private readStoredApiKey(stored?: StoredProviderState): string {
    if (!stored) return '';
    if (stored.apiKeyEncrypted && this.encryptionKey) {
      try {
        return decryptSecret(stored.apiKeyEncrypted, this.encryptionKey).trim();
      } catch {
        return '';
      }
    }
    if (typeof stored.apiKey === 'string') {
      return stored.apiKey.trim();
    }
    return '';
  }

  private resolveProvider(id: ProviderId): {
    preset: ProviderPreset;
    baseUrl: string;
    apiKey: string;
    keySource: 'admin' | 'env' | 'none';
    models: ModelDescriptor[];
    enabled: boolean;
  } {
    const preset = PROVIDER_PRESET_MAP.get(id);
    if (!preset) {
      throw new AppError(404, 'NOT_FOUND', `未知的供应商 ID: ${id}`);
    }
    const stored = this.state.providers[id];
    const adminKey = this.readStoredApiKey(stored);
    const envKey = this.envProviderKeys[id]?.trim() || '';
    const apiKey = adminKey || envKey;
    const keySource: 'admin' | 'env' | 'none' = adminKey ? 'admin' : envKey ? 'env' : 'none';

    const baseUrl = (
      stored?.baseUrl?.trim() ||
      this.envProviderBaseUrls[id]?.trim() ||
      preset.defaultBaseUrl
    ).replace(/\/+$/, '');

    const models =
      Array.isArray(stored?.models) && stored.models.length > 0
        ? stored.models
        : preset.defaultModels;

    const enabled = Boolean(apiKey) && isValidHttpUrl(baseUrl) && models.length > 0;
    return { preset, baseUrl, apiKey, keySource, models, enabled };
  }

  getContextMode(): ContextMode {
    return Object.hasOwn(CONTEXT_MODES, this.state.contextMode) ? this.state.contextMode : 'rolling';
  }

  getCompactionThreshold(): { id: CompactionThresholdId; tokens: number } {
    const entry = COMPACTION_THRESHOLDS[this.state.compactionThreshold] ?? COMPACTION_THRESHOLDS['8k'];
    return { id: entry.id, tokens: entry.tokens };
  }

  getReasoningEffort(): ReasoningEffort {
    return this.state.reasoningEffort;
  }

  getDefaultModelKey(): string {
    return this.state.defaultModelKey;
  }

  /**
   * Public frontend-safe view: ONLY enabled models for the single model selector.
   * NEVER exposes API keys, reasoningEffort, compactionThreshold, or baseUrls.
   */
  getPublicModels(): {
    defaultModelKey: string | null;
    hasEnabledProvider: boolean;
    models: PublicModelOption[];
  } {
    const list: PublicModelOption[] = [];
    for (const preset of PROVIDER_PRESETS) {
      const resolved = this.resolveProvider(preset.id);
      if (!resolved.enabled) continue;
      for (const m of resolved.models) {
        const key = `${preset.id}:${m.id}`;
        list.push({
          key,
          providerId: preset.id,
          providerLabel: preset.label,
          modelId: m.id,
          label: m.label,
          isDefault: false,
        });
      }
    }

    let effectiveDefault: string | null = null;
    if (list.some((m) => m.key === this.state.defaultModelKey)) {
      effectiveDefault = this.state.defaultModelKey;
    } else if (list.length > 0) {
      effectiveDefault = list[0].key;
    }

    for (const item of list) {
      item.isDefault = item.key === effectiveDefault;
    }

    return {
      defaultModelKey: effectiveDefault,
      hasEnabledProvider: list.length > 0,
      models: list,
    };
  }

  /**
   * Admin-only view: masked key status, base URLs, reasoning effort, compaction threshold presets.
   */
  getAdminView(): {
    defaultModelKey: string;
    reasoningEffort: ReasoningEffort;
    contextMode: ContextMode;
    contextModeOptions: Array<{ id: ContextMode; label: string; description: string }>;
    compactionThreshold: CompactionThresholdId;
    compactionThresholdTokens: number;
    compactionThresholdOptions: Array<{ id: CompactionThresholdId; label: string; tokens: number }>;
    reasoningEffortOptions: readonly ReasoningEffort[];
    providers: AdminProviderView[];
  } {
    const threshold = this.getCompactionThreshold();
    const providers: AdminProviderView[] = PROVIDER_PRESETS.map((preset) => {
      const resolved = this.resolveProvider(preset.id);
      return {
        id: preset.id,
        label: preset.label,
        protocol: preset.protocol,
        baseUrl: resolved.baseUrl,
        isCustom: preset.isCustom,
        enabled: resolved.enabled,
        hasApiKey: Boolean(resolved.apiKey),
        apiKeyMasked: maskSecret(resolved.apiKey),
        keySource: resolved.keySource,
        models: resolved.models,
      };
    });

    return {
      defaultModelKey: this.state.defaultModelKey,
      reasoningEffort: this.state.reasoningEffort,
      contextMode: this.getContextMode(),
      contextModeOptions: Object.values(CONTEXT_MODES),
      compactionThreshold: threshold.id,
      compactionThresholdTokens: threshold.tokens,
      compactionThresholdOptions: Object.values(COMPACTION_THRESHOLDS),
      reasoningEffortOptions: REASONING_EFFORTS,
      providers,
    };
  }

  updateGlobalConfig(patch: {
    defaultModelKey?: string;
    reasoningEffort?: ReasoningEffort;
    contextMode?: ContextMode;
    compactionThreshold?: CompactionThresholdId;
  }): void {
    if (patch.defaultModelKey !== undefined) {
      const parts = patch.defaultModelKey.split(':');
      const providerId = parts[0] as ProviderId;
      const modelId = parts.slice(1).join(':');
      if (!PROVIDER_PRESET_MAP.has(providerId) || !modelId.trim()) {
        throw new AppError(400, 'VALIDATION_ERROR', 'defaultModelKey 格式无效，需为 <providerId>:<modelId>');
      }
      this.state.defaultModelKey = `${providerId}:${modelId.trim()}`;
    }
    if (patch.reasoningEffort !== undefined) {
      if (!REASONING_EFFORTS.includes(patch.reasoningEffort)) {
        throw new AppError(400, 'VALIDATION_ERROR', '无效的思考强度档位');
      }
      this.state.reasoningEffort = patch.reasoningEffort;
    }
    if (patch.contextMode !== undefined) {
      if (!Object.hasOwn(CONTEXT_MODES, patch.contextMode)) {
        throw new AppError(400, 'VALIDATION_ERROR', '无效的上下文处理模式（可选：rolling / compaction）');
      }
      this.state.contextMode = patch.contextMode;
    }
    if (patch.compactionThreshold !== undefined) {
      if (!Object.hasOwn(COMPACTION_THRESHOLDS, patch.compactionThreshold)) {
        throw new AppError(400, 'VALIDATION_ERROR', '无效的上下文阈值档位（可选：8k / 16k / 32k / 128k）');
      }
      this.state.compactionThreshold = patch.compactionThreshold;
    }
    this.saveToDisk();
  }

  updateProvider(
    providerId: ProviderId,
    patch: {
      apiKey?: string | null;
      baseUrl?: string;
      models?: ModelDescriptor[];
    },
  ): AdminProviderView {
    const preset = PROVIDER_PRESET_MAP.get(providerId);
    if (!preset) {
      throw new AppError(404, 'NOT_FOUND', `未知的供应商: ${providerId}`);
    }

    const current: StoredProviderState = { ...(this.state.providers[providerId] || {}) };

    if (patch.apiKey !== undefined) {
      if (patch.apiKey === null || patch.apiKey.trim() === '') {
        delete current.apiKey;
        delete current.apiKeyEncrypted;
      } else {
        const trimmed = patch.apiKey.trim();
        if (this.encryptionKey) {
          current.apiKeyEncrypted = encryptSecret(trimmed, this.encryptionKey);
          delete current.apiKey;
        } else {
          current.apiKey = trimmed;
          delete current.apiKeyEncrypted;
        }
      }
    }

    if (patch.baseUrl !== undefined) {
      const cleaned = patch.baseUrl.trim().replace(/\/+$/, '');
      if (cleaned === '') {
        delete current.baseUrl;
      } else if (!isValidHttpUrl(cleaned)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'baseUrl 必须是合法的 http:// 或 https:// 地址');
      } else {
        current.baseUrl = cleaned;
      }
    }

    if (patch.models !== undefined) {
      const sanitized = patch.models
        .map((m) => ({
          id: m.id.trim(),
          label: (m.label || m.id).trim(),
        }))
        .filter((m) => m.id.length > 0);
      current.models = sanitized;
    }

    this.state.providers[providerId] = current;
    this.saveToDisk();

    const resolved = this.resolveProvider(providerId);
    return {
      id: preset.id,
      label: preset.label,
      protocol: preset.protocol,
      baseUrl: resolved.baseUrl,
      isCustom: preset.isCustom,
      enabled: resolved.enabled,
      hasApiKey: Boolean(resolved.apiKey),
      apiKeyMasked: maskSecret(resolved.apiKey),
      keySource: resolved.keySource,
      models: resolved.models,
    };
  }

  deleteProviderKey(providerId: ProviderId): AdminProviderView {
    return this.updateProvider(providerId, { apiKey: null });
  }

  /**
   * Resolves the active provider & model for an LLM turn.
   * Server-side only (contains plaintext apiKey).
   */
  resolveRuntimeModel(requestedModelKey?: string): RuntimeModelConfig {
    const publicModels = this.getPublicModels();
    if (!publicModels.hasEnabledProvider) {
      throw new AppError(
        422,
        'NO_MODEL_AVAILABLE',
        '尚未配置任何模型供应商的 API Key，请先在后台管理中填入至少一个供应商密钥（默认推荐 DeepSeek 官方）。',
      );
    }

    const targetKey = requestedModelKey?.trim() || publicModels.defaultModelKey!;
    const idx = targetKey.indexOf(':');
    if (idx <= 0) {
      throw new AppError(400, 'VALIDATION_ERROR', `模型标识格式无效：${targetKey}`);
    }
    const providerId = targetKey.slice(0, idx) as ProviderId;
    const modelId = targetKey.slice(idx + 1).trim();

    if (!PROVIDER_PRESET_MAP.has(providerId)) {
      throw new AppError(400, 'VALIDATION_ERROR', `未知的供应商：${providerId}`);
    }

    const resolved = this.resolveProvider(providerId);
    if (!resolved.enabled) {
      throw new AppError(422, 'PROVIDER_NOT_ENABLED', `供应商「${resolved.preset.label}」未启用，请先在后台配置密钥与模型。`);
    }

    const modelEntry = resolved.models.find((m) => m.id === modelId);
    if (!modelEntry) {
      throw new AppError(400, 'VALIDATION_ERROR', `供应商「${resolved.preset.label}」未开放模型「${modelId}」。`);
    }

    const threshold = this.getCompactionThreshold();
    return {
      modelKey: `${providerId}:${modelId}`,
      providerId,
      providerLabel: resolved.preset.label,
      protocol: resolved.preset.protocol,
      baseUrl: resolved.baseUrl,
      apiKey: resolved.apiKey,
      modelId,
      modelLabel: modelEntry.label,
      reasoningEffort: this.state.reasoningEffort,
      compactionThreshold: threshold.id,
      compactionThresholdTokens: threshold.tokens,
    };
  }
}
