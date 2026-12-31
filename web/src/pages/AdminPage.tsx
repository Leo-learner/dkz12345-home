import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  deleteAdminProviderKey,
  getAdminConfig,
  getAdminMcpStatus,
  patchAdminConfig,
  putAdminProvider,
} from '../api/admin';
import { useToastStore } from '../stores/toastStore';
import type {
  AdminConfigView,
  AdminMcpStatusResponse,
  AdminProviderView,
  CompactionThresholdId,
  ContextMode,
  ModelDescriptor,
  ReasoningEffort,
} from '../types/contract';

const REASONING_LABELS: Record<ReasoningEffort, string> = {
  off: '关闭 (Off)',
  low: '低 (Low)',
  medium: '中 (Medium)',
  high: '高 (High)',
};

const KEY_SOURCE_LABELS: Record<AdminProviderView['keySource'], string> = {
  admin: '后台加密保存',
  env: '环境变量预置',
  none: '未配置',
};

function ProviderEditorCard({
  provider,
  onUpdated,
}: {
  provider: AdminProviderView;
  onUpdated: () => Promise<void>;
}) {
  const [expanded, setExpanded] = useState(provider.id === 'deepseek');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [baseUrl, setBaseUrl] = useState(provider.baseUrl);
  const [models, setModels] = useState<ModelDescriptor[]>(provider.models);
  const [saving, setSaving] = useState(false);
  const [deletingKey, setDeletingKey] = useState(false);

  useEffect(() => {
    setBaseUrl(provider.baseUrl);
    setModels(provider.models);
  }, [provider.baseUrl, provider.models]);

  const handleSave = async () => {
    const cleanedModels = models
      .map((m) => ({ id: m.id.trim(), label: m.label.trim() || m.id.trim() }))
      .filter((m) => m.id.length > 0);

    if (provider.isCustom && (apiKeyInput.trim() || provider.hasApiKey) && !baseUrl.trim()) {
      useToastStore.getState().push('自定义供应商必须填写合法的 Base URL', 'warning');
      return;
    }

    setSaving(true);
    try {
      const payload: {
        apiKey?: string;
        baseUrl?: string;
        models?: ModelDescriptor[];
      } = {
        baseUrl: baseUrl.trim(),
        models: cleanedModels,
      };
      if (apiKeyInput.trim()) {
        payload.apiKey = apiKeyInput.trim();
      }
      await putAdminProvider(provider.id, payload);
      setApiKeyInput('');
      await onUpdated();
      useToastStore.getState().push(`已保存「${provider.label}」配置`, 'success');
    } catch (err) {
      useToastStore
        .getState()
        .push(err instanceof Error ? err.message : '保存供应商失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteKey = async () => {
    setDeletingKey(true);
    try {
      await deleteAdminProviderKey(provider.id);
      setApiKeyInput('');
      await onUpdated();
      useToastStore.getState().push(`已清除「${provider.label}」的后台 API Key`, 'success');
    } catch (err) {
      useToastStore
        .getState()
        .push(err instanceof Error ? err.message : '清除 Key 失败', 'error');
    } finally {
      setDeletingKey(false);
    }
  };

  return (
    <div className="provider-item">
      <button
        type="button"
        className="provider-header-btn"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
          <span style={{ fontSize: 14.5, fontWeight: 600, color: 'var(--text-primary)' }}>
            {provider.label}
          </span>
          <span className="status-badge status-badge-neutral">{provider.protocol}</span>
          <span className={`status-badge ${provider.enabled ? 'status-badge-success' : 'status-badge-neutral'}`}>
            {provider.enabled ? '已启用' : '未启用'}
          </span>
          <span className="status-badge status-badge-info">{KEY_SOURCE_LABELS[provider.keySource]}</span>
          {provider.apiKeyMasked && (
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: 12,
                color: 'var(--text-muted)',
              }}
            >
              {provider.apiKeyMasked}
            </span>
          )}
        </div>
        {expanded ? <ChevronUp size={16} color="var(--text-muted)" /> : <ChevronDown size={16} color="var(--text-muted)" />}
      </button>

      {expanded && (
        <div className="provider-editor">
          <div className="admin-field-grid">
            <div className="admin-field">
              <label className="admin-label" htmlFor={`key-${provider.id}`}>
                API Key（仅写入服务端，永不回显明文）
              </label>
              <input
                id={`key-${provider.id}`}
                type="password"
                autoComplete="new-password"
                className="admin-input"
                placeholder={
                  provider.hasApiKey
                    ? '留空保持现有 Key 不变；填入新 Key 可覆盖'
                    : '填入有效 API Key 保存后自动启用'
                }
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
              />
            </div>

            <div className="admin-field">
              <label className="admin-label" htmlFor={`url-${provider.id}`}>
                Base URL {provider.isCustom ? '（自定义必填）' : '（可选覆盖）'}
              </label>
              <input
                id={`url-${provider.id}`}
                type="url"
                className="admin-input"
                placeholder="https://api.example.com/v1"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
              />
            </div>
          </div>

          <div className="admin-field">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="admin-label">开放给前台选择器的模型清单</span>
              <button
                type="button"
                className="card-action-pill"
                onClick={() => setModels((prev) => [...prev, { id: '', label: '' }])}
              >
                <Plus size={12.5} />
                添加模型
              </button>
            </div>

            <div className="models-editor-list">
              {models.map((m, idx) => (
                <div key={`${provider.id}_m_${idx}`} className="model-editor-row">
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="模型 ID（如 deepseek-chat）"
                    value={m.id}
                    onChange={(e) =>
                      setModels((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, id: e.target.value } : row)),
                      )
                    }
                  />
                  <input
                    type="text"
                    className="admin-input"
                    placeholder="显示名称（如 DeepSeek Chat）"
                    value={m.label}
                    onChange={(e) =>
                      setModels((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row)),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="icon-circle-btn"
                    aria-label="移除该模型"
                    onClick={() => setModels((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              {models.length === 0 && (
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  当前无模型条目，请点击右上角「添加模型」。
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            {provider.keySource === 'admin' && (
              <button
                type="button"
                className="pill-btn"
                style={{ color: 'var(--status-danger-text)' }}
                disabled={deletingKey || saving}
                onClick={() => void handleDeleteKey()}
              >
                {deletingKey ? <Loader2 size={13} className="anim-spin" /> : <Trash2 size={13} />}
                删除后台 Key
              </button>
            )}
            <button
              type="button"
              className="pill-btn pill-btn-primary"
              disabled={saving || deletingKey}
              onClick={() => void handleSave()}
            >
              {saving ? <Loader2 size={13} className="anim-spin" /> : <Save size={13} />}
              保存配置
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminPage({ onBackToWorkspace }: { onBackToWorkspace: () => void }) {
  const [config, setConfig] = useState<AdminConfigView | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [defaultModelKey, setDefaultModelKey] = useState('');
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>('medium');
  const [contextMode, setContextMode] = useState<ContextMode>('rolling');
  const [compactionThreshold, setCompactionThreshold] = useState<CompactionThresholdId>('8k');
  const [savingGlobal, setSavingGlobal] = useState(false);

  const [mcpStatus, setMcpStatus] = useState<AdminMcpStatusResponse | null>(null);
  const [testingMcp, setTestingMcp] = useState(false);
  const [mcpError, setMcpError] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    setLoadError(null);
    try {
      const data = await getAdminConfig();
      setConfig(data);
      setDefaultModelKey(data.defaultModelKey);
      setReasoningEffort(data.reasoningEffort);
      setContextMode(data.contextMode);
      setCompactionThreshold(data.compactionThreshold);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : '读取后台配置失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const enabledModelOptions = useMemo(() => {
    if (!config) return [];
    const list: Array<{ key: string; label: string }> = [];
    for (const p of config.providers) {
      if (!p.enabled) continue;
      for (const m of p.models) {
        list.push({ key: `${p.id}:${m.id}`, label: `${p.label} · ${m.label}` });
      }
    }
    return list;
  }, [config]);

  const handleSaveGlobal = async () => {
    setSavingGlobal(true);
    try {
      const updated = await patchAdminConfig({
        ...(defaultModelKey ? { defaultModelKey } : {}),
        reasoningEffort,
        contextMode,
        compactionThreshold,
      });
      setConfig(updated);
      setDefaultModelKey(updated.defaultModelKey);
      setReasoningEffort(updated.reasoningEffort);
      setContextMode(updated.contextMode);
      setCompactionThreshold(updated.compactionThreshold);
      useToastStore.getState().push('全局模型与上下文策略已保存', 'success');
    } catch (err) {
      useToastStore
        .getState()
        .push(err instanceof Error ? err.message : '保存全局配置失败', 'error');
    } finally {
      setSavingGlobal(false);
    }
  };

  const handleTestMcp = async () => {
    setTestingMcp(true);
    setMcpError(null);
    try {
      const res = await getAdminMcpStatus();
      setMcpStatus(res);
      useToastStore
        .getState()
        .push(
          res.connected
            ? `MCP 连通正常，发现 ${res.toolCount} 个工具`
            : 'MCP 尚未配置 Token',
          res.connected ? 'success' : 'warning',
        );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '测试 MCP 连通性失败';
      setMcpError(msg);
      useToastStore.getState().push(msg, 'error');
    } finally {
      setTestingMcp(false);
    }
  };

  return (
    <div className="admin-shell">
      <div className="admin-container">
        <header className="admin-topbar glass-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button type="button" className="pill-btn" onClick={onBackToWorkspace}>
              <ArrowLeft size={14} strokeWidth={2} />
              返回工作台
            </button>
            <h1 style={{ margin: 0, fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>
              后台管理
            </h1>
          </div>

          <span className="status-badge status-badge-info">
            <ShieldCheck size={13} strokeWidth={2} />
            仅主人可见 · 前后台严格隔离
          </span>
        </header>

        {loading ? (
          <div className="admin-section-card glass-l2" aria-busy="true">
            <div className="skeleton-shimmer" style={{ width: '36%', height: 22, borderRadius: 999 }} />
            <div className="skeleton-shimmer" style={{ width: '100%', height: 80, borderRadius: 14 }} />
          </div>
        ) : loadError || !config ? (
          <div className="admin-section-card glass-card-danger" role="alert">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--status-danger-text)', fontWeight: 600 }}>
              <AlertCircle size={18} />
              <span>{loadError || '无法加载后台配置'}</span>
            </div>
            <div>
              <button type="button" className="pill-btn" onClick={() => void loadConfig()}>
                重试加载
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* 1. 全局模型与上下文策略 */}
            <section className="admin-section-card glass-l2">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <h2 className="admin-section-title">全局模型与上下文策略</h2>
                  <p className="admin-section-sub">
                    以下参数仅后台可见与生效，前台对话界面严禁暴露思考强度、上下文模式或阈值设置。
                  </p>
                </div>
                <button
                  type="button"
                  className="pill-btn pill-btn-primary"
                  disabled={savingGlobal}
                  onClick={() => void handleSaveGlobal()}
                >
                  {savingGlobal ? <Loader2 size={14} className="anim-spin" /> : <Save size={14} />}
                  保存全局设置
                </button>
              </div>

              <div className="admin-field-grid">
                <div className="admin-field">
                  <label className="admin-label" htmlFor="admin-default-model">
                    默认对话模型
                  </label>
                  <select
                    id="admin-default-model"
                    className="admin-select"
                    value={defaultModelKey}
                    onChange={(e) => setDefaultModelKey(e.target.value)}
                  >
                    {enabledModelOptions.length === 0 ? (
                      <option value={defaultModelKey}>
                        {defaultModelKey}（尚未启用对应供应商 Key）
                      </option>
                    ) : (
                      <>
                        {!enabledModelOptions.some((o) => o.key === defaultModelKey) && (
                          <option value={defaultModelKey}>{defaultModelKey}（当前未启用）</option>
                        )}
                        {enabledModelOptions.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label}
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>

                <div className="admin-field">
                  <span className="admin-label">思考强度（Reasoning Effort）</span>
                  <div className="segmented-control" role="radiogroup" aria-label="思考强度">
                    {config.reasoningEffortOptions.map((effort) => (
                      <button
                        key={effort}
                        type="button"
                        role="radio"
                        aria-checked={reasoningEffort === effort}
                        className={`segmented-btn${reasoningEffort === effort ? ' is-active' : ''}`}
                        onClick={() => setReasoningEffort(effort)}
                      >
                        {REASONING_LABELS[effort]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="admin-field">
                <span className="admin-label">上下文处理模式</span>
                <div className="radio-card-grid" role="radiogroup" aria-label="上下文处理模式">
                  {config.contextModeOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={contextMode === opt.id}
                      className={`radio-card${contextMode === opt.id ? ' is-active' : ''}`}
                      onClick={() => setContextMode(opt.id)}
                    >
                      <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                        {opt.label}
                      </span>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                        {opt.description}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="admin-field">
                <span className="admin-label">上下文阈值档位</span>
                <div className="segmented-control" role="radiogroup" aria-label="上下文阈值档位">
                  {config.compactionThresholdOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={compactionThreshold === opt.id}
                      className={`segmented-btn${compactionThreshold === opt.id ? ' is-active' : ''}`}
                      onClick={() => setCompactionThreshold(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* 2. 8 个预设模型供应商 */}
            <section className="admin-section-card glass-l2">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <KeyRound size={18} strokeWidth={1.9} color="var(--accent-primary)" />
                <div>
                  <h2 className="admin-section-title">模型供应商配置（{config.providers.length} 个预设）</h2>
                  <p className="admin-section-sub">
                    填入有效 API Key 保存即启用，密钥仅存服务端（支持 AES-256-GCM 加密落盘），接口永不返回明文。
                  </p>
                </div>
              </div>

              <div className="provider-list">
                {config.providers.map((provider) => (
                  <ProviderEditorCard
                    key={provider.id}
                    provider={provider}
                    onUpdated={loadConfig}
                  />
                ))}
              </div>
            </section>

            {/* 3. dkz-hub MCP 连通性 */}
            <section className="admin-section-card glass-l2">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Server size={18} strokeWidth={1.9} color="var(--accent-primary)" />
                  <div>
                    <h2 className="admin-section-title">dkz-hub MCP 连通性</h2>
                    <p className="admin-section-sub" style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>
                      {config.mcp.url}
                    </p>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className={`status-badge ${config.mcp.configured ? 'status-badge-success' : 'status-badge-warning'}`}>
                    {config.mcp.configured ? '已配置 Token' : '未配置 DKZ_MCP_TOKEN'}
                  </span>
                  <button
                    type="button"
                    className="pill-btn"
                    disabled={testingMcp}
                    onClick={() => void handleTestMcp()}
                  >
                    <RefreshCw size={13.5} className={testingMcp ? 'anim-spin' : undefined} />
                    {testingMcp ? '测试中…' : '测试连通性并刷新工具'}
                  </button>
                </div>
              </div>

              {mcpError && (
                <div style={{ fontSize: 13, color: 'var(--status-danger-text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <AlertCircle size={15} />
                  <span>{mcpError}</span>
                </div>
              )}

              {mcpStatus && (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
                    {mcpStatus.connected ? (
                      <CheckCircle2 size={16} color="var(--status-success)" />
                    ) : (
                      <AlertCircle size={16} color="var(--status-warning)" />
                    )}
                    <span>
                      {mcpStatus.connected
                        ? `已连通，当前发现 ${mcpStatus.toolCount} 个 MCP 工具`
                        : '未连接（请检查服务端 DKZ_MCP_TOKEN 环境变量）'}
                    </span>
                  </div>

                  {mcpStatus.tools.length > 0 && (
                    <div className="mcp-tools-table-wrap">
                      <table className="mcp-tools-table">
                        <thead>
                          <tr>
                            <th>工具名</th>
                            <th>子站</th>
                            <th>权限分类</th>
                            <th>说明</th>
                          </tr>
                        </thead>
                        <tbody>
                          {mcpStatus.tools.map((tool) => (
                            <tr key={tool.name}>
                              <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>{tool.name}</td>
                              <td>{tool.site}</td>
                              <td>
                                {tool.requiresWrite ? (
                                  <span
                                    className={`status-badge ${
                                      tool.destructive ? 'status-badge-danger' : 'status-badge-warning'
                                    }`}
                                  >
                                    {tool.destructive ? '高危写入（需确认）' : '写入（需确认）'}
                                  </span>
                                ) : (
                                  <span className="status-badge status-badge-info">只读（自动执行）</span>
                                )}
                              </td>
                              <td style={{ color: 'var(--text-secondary)' }}>{tool.description}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
