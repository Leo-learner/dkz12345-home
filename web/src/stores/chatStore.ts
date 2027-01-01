import { create } from 'zustand';
import { ApiError } from '../api/client';
import {
  executeShortcut,
  getChatSession,
  getModels,
  getQuickLinks,
  getShortcuts,
  resetChatSession,
  streamChatMessage,
  streamConfirmationBatch,
  streamConfirmationDecision,
  uploadFileForRequest,
  uploadStagedAttachment,
} from '../api/portal';
import type { SseEventHandlers } from '../api/sse';
import type {
  ConfirmationCard,
  PortalCard,
  PublicModelOption,
  ShortcutItem,
  SiteId,
  SseContextCompactedData,
  StagedFileSummary,
  SubSiteInfo,
} from '../types/contract';
import { FALLBACK_SUB_SITES, sortHeaderSites } from '../utils/format';
import { useToastStore } from './toastStore';

const MODEL_STORAGE_KEY = 'dkz_selected_model_key';

function isMobileVariant(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.variant === 'mobile';
}

export interface ToolExecutionEntry {
  callId: string;
  toolName: string;
  site: SiteId | 'hub' | 'portal';
  action?: string;
  summary: string;
  status: 'running' | 'success' | 'error';
  durationMs?: number;
}

export interface InlineTurnError {
  code: string;
  message: string;
  isModelConfigError?: boolean;
  retryPrompt?: string;
  retryAttachments?: string[];
}

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  attachments?: StagedFileSummary[];
  cards: PortalCard[];
  reasoning?: string;
  reasoningStreaming?: boolean;
  tools?: ToolExecutionEntry[];
  contextCompacted?: SseContextCompactedData;
  isStreaming?: boolean;
  isShortcutLoading?: boolean;
  sendStatus?: 'sending' | 'sent' | 'failed';
  error?: InlineTurnError;
}

export interface PendingStageUpload {
  localId: string;
  name: string;
  size: number;
  progress: number;
  status: 'uploading' | 'done' | 'error';
  stagedFile?: StagedFileSummary;
  error?: string;
}

interface ChatState {
  bootstrapped: boolean;
  bootstrapping: boolean;
  sessionId: string | null;
  messages: ChatMessageItem[];
  pendingConfirmations: ConfirmationCard[];
  fulfilledUploadRequestIds: Record<string, boolean>;
  models: PublicModelOption[];
  defaultModelKey: string;
  hasEnabledProvider: boolean;
  selectedModelKey: string;
  shortcuts: ShortcutItem[];
  quickLinks: SubSiteInfo[];
  composerAttachments: PendingStageUpload[];
  isStreaming: boolean;
  runningShortcutId: string | null;
  submittingConfirmationIds: Record<string, boolean>;

  bootstrapWorkspace: () => Promise<void>;
  refreshModels: () => Promise<void>;
  setSelectedModelKey: (key: string) => void;
  sendMessage: (content: string) => Promise<void>;
  retryMessage: (content: string, attachmentIds?: string[]) => Promise<void>;
  stopStreaming: () => void;
  resetSession: () => Promise<void>;
  runShortcut: (shortcut: ShortcutItem) => Promise<void>;
  resolveConfirmation: (
    confirmationId: string,
    decision: 'approve' | 'reject',
    note?: string,
  ) => Promise<void>;
  resolveConfirmationBatch: (
    decisions: Array<{ confirmationId: string; decision: 'approve' | 'reject'; note?: string }>,
  ) => Promise<void>;
  stageFile: (file: File) => Promise<void>;
  removeStagedAttachment: (localId: string) => void;
  fulfillUploadRequest: (opts: {
    uploadRequestId: string;
    file: File;
    autoShare: boolean;
    onProgress?: (percent: number) => void;
  }) => Promise<void>;
}

let activeStreamController: AbortController | null = null;
const activeUploadControllers = new Set<AbortController>();
let localSeq = 0;

function nextLocalId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${++localSeq}`;
}

function readStoredModelKey(): string {
  try {
    return window.localStorage.getItem(MODEL_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function writeStoredModelKey(key: string): void {
  try {
    if (key) {
      window.localStorage.setItem(MODEL_STORAGE_KEY, key);
    } else {
      window.localStorage.removeItem(MODEL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function mergeCardList(existing: PortalCard[], incoming: PortalCard): PortalCard[] {
  const idx = existing.findIndex((c) => c.id === incoming.id);
  if (idx >= 0) {
    const next = [...existing];
    next[idx] = incoming;
    return next;
  }
  return [...existing, incoming];
}

function updateConfirmationStatusInMessages(
  messages: ChatMessageItem[],
  updates: Map<string, 'approved' | 'rejected' | 'expired'>,
): ChatMessageItem[] {
  if (updates.size === 0) return messages;
  return messages.map((msg) => {
    if (!msg.cards.some((c) => c.type === 'confirmation' && updates.has(c.confirmationId))) {
      return msg;
    }
    return {
      ...msg,
      cards: msg.cards.map((card) => {
        if (card.type === 'confirmation') {
          const nextStatus = updates.get(card.confirmationId);
          if (nextStatus) {
            return { ...card, status: nextStatus };
          }
        }
        return card;
      }),
    };
  });
}

function createRafDeltaBatcher(onFlush: (textChunk: string, reasoningChunk: string) => void) {
  let pendingText = '';
  let pendingReasoning = '';
  let rafId: number | null = null;

  const flush = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (!pendingText && !pendingReasoning) return;
    const t = pendingText;
    const r = pendingReasoning;
    pendingText = '';
    pendingReasoning = '';
    onFlush(t, r);
  };

  const schedule = () => {
    if (rafId !== null) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      flush();
    });
  };

  return {
    pushText(delta: string) {
      pendingText += delta;
      schedule();
    },
    pushReasoning(delta: string) {
      pendingReasoning += delta;
      schedule();
    },
    flush,
  };
}

export const useChatStore = create<ChatState>((set, get) => {
  const buildStreamHandlers = (
    assistantLocalId: string,
    opts?: { retryPrompt?: string; retryAttachments?: string[] },
  ): { handlers: SseEventHandlers; flushPending: () => void } => {
    const batcher = createRafDeltaBatcher((textChunk, reasoningChunk) => {
      set((state) => ({
        messages: state.messages.map((m) =>
          m.id === assistantLocalId
            ? {
                ...m,
                content: textChunk ? m.content + textChunk : m.content,
                reasoning: reasoningChunk ? (m.reasoning || '') + reasoningChunk : m.reasoning,
                reasoningStreaming: reasoningChunk
                  ? true
                  : textChunk
                    ? false
                    : m.reasoningStreaming,
              }
            : m,
        ),
      }));
    });

    const handlers: SseEventHandlers = {
      onMessageStart: (data) => {
        set((state) => ({
          sessionId: data.sessionId || state.sessionId,
        }));
      },
      onContextCompacted: (data) => {
        batcher.flush();
        set((state) => ({
          messages: state.messages.map((m) =>
            m.id === assistantLocalId ? { ...m, contextCompacted: data } : m,
          ),
        }));
      },
      onReasoningDelta: (data) => {
        if (data.delta) batcher.pushReasoning(data.delta);
      },
      onTextDelta: (data) => {
        if (data.delta) batcher.pushText(data.delta);
      },
      onToolStart: (data) => {
        batcher.flush();
        set((state) => ({
          messages: state.messages.map((m) => {
            if (m.id !== assistantLocalId) return m;
            const tools = m.tools || [];
            const exists = tools.some((t) => t.callId === data.callId);
            const entry: ToolExecutionEntry = {
              callId: data.callId,
              toolName: data.toolName,
              site: data.site,
              action: data.action,
              summary: data.summary,
              status: 'running',
            };
            return {
              ...m,
              reasoningStreaming: false,
              tools: exists
                ? tools.map((t) => (t.callId === data.callId ? entry : t))
                : [...tools, entry],
            };
          }),
        }));
      },
      onToolResult: (data) => {
        batcher.flush();
        set((state) => ({
          messages: state.messages.map((m) => {
            if (m.id !== assistantLocalId) return m;
            const tools = m.tools || [];
            const exists = tools.some((t) => t.callId === data.callId);
            const updated: ToolExecutionEntry = {
              callId: data.callId,
              toolName: data.toolName,
              site: data.site,
              action: data.action,
              summary: data.summary,
              status: data.ok && !data.isError ? 'success' : 'error',
              durationMs: data.durationMs,
            };
            return {
              ...m,
              tools: exists
                ? tools.map((t) => (t.callId === data.callId ? updated : t))
                : [...tools, updated],
            };
          }),
        }));
      },
      onConfirmationRequired: (data) => {
        batcher.flush();
        const card = data.confirmation;
        set((state) => {
          const existsInPending = state.pendingConfirmations.some(
            (c) => c.confirmationId === card.confirmationId,
          );
          return {
            pendingConfirmations: existsInPending
              ? state.pendingConfirmations.map((c) =>
                  c.confirmationId === card.confirmationId ? card : c,
                )
              : [...state.pendingConfirmations, card],
            messages: state.messages.map((m) =>
              m.id === assistantLocalId ? { ...m, cards: mergeCardList(m.cards, card) } : m,
            ),
          };
        });
      },
      onCard: (data) => {
        batcher.flush();
        const card = data.card;
        set((state) => {
          const nextPending =
            card.type === 'confirmation' && card.status === 'pending'
              ? state.pendingConfirmations.some((c) => c.confirmationId === card.confirmationId)
                ? state.pendingConfirmations
                : [...state.pendingConfirmations, card]
              : state.pendingConfirmations;
          return {
            pendingConfirmations: nextPending,
            messages: state.messages.map((m) =>
              m.id === assistantLocalId ? { ...m, cards: mergeCardList(m.cards, card) } : m,
            ),
          };
        });
      },
      onError: (data) => {
        batcher.flush();
        const isModelConfigError =
          data.code === 'NO_MODEL_AVAILABLE' || data.code === 'PROVIDER_NOT_ENABLED';
        set((state) => ({
          messages: state.messages.map((m) =>
            m.id === assistantLocalId
              ? {
                  ...m,
                  isStreaming: false,
                  reasoningStreaming: false,
                  error: {
                    code: data.code,
                    message: data.message,
                    isModelConfigError,
                    retryPrompt: opts?.retryPrompt,
                    retryAttachments: opts?.retryAttachments,
                  },
                }
              : m,
          ),
        }));
      },
      onDone: () => {
        batcher.flush();
        set((state) => ({
          isStreaming: false,
          messages: state.messages.map((m) =>
            m.id === assistantLocalId
              ? { ...m, isStreaming: false, reasoningStreaming: false }
              : m,
          ),
        }));
      },
    };

    return { handlers, flushPending: batcher.flush };
  };

  return {
    bootstrapped: false,
    bootstrapping: false,
    sessionId: null,
    messages: [],
    pendingConfirmations: [],
    fulfilledUploadRequestIds: {},
    models: [],
    defaultModelKey: '',
    hasEnabledProvider: false,
    selectedModelKey: readStoredModelKey(),
    shortcuts: [],
    quickLinks: sortHeaderSites(FALLBACK_SUB_SITES),
    composerAttachments: [],
    isStreaming: false,
    runningShortcutId: null,
    submittingConfirmationIds: {},

    bootstrapWorkspace: async () => {
      if (get().bootstrapping) return;
      set({ bootstrapping: true });

      const [modelsRes, sessionRes, shortcutsRes, linksRes] = await Promise.allSettled([
        getModels(),
        getChatSession(),
        getShortcuts(),
        getQuickLinks(),
      ]);

      const storedKey = readStoredModelKey();
      let models = get().models;
      let defaultModelKey = get().defaultModelKey;
      let hasEnabledProvider = get().hasEnabledProvider;
      let selectedModelKey = get().selectedModelKey;

      if (modelsRes.status === 'fulfilled') {
        models = modelsRes.value.models;
        defaultModelKey = modelsRes.value.defaultModelKey;
        hasEnabledProvider = modelsRes.value.hasEnabledProvider;
        if (storedKey && models.some((m) => m.key === storedKey)) {
          selectedModelKey = storedKey;
        } else if (defaultModelKey && models.some((m) => m.key === defaultModelKey)) {
          selectedModelKey = defaultModelKey;
        } else {
          selectedModelKey = models[0]?.key || '';
        }
      }

      let sessionId = get().sessionId;
      let messages = get().messages;
      let pendingConfirmations = get().pendingConfirmations;
      let composerAttachments = get().composerAttachments;
      const fulfilledUploadRequestIds: Record<string, boolean> = {};

      if (sessionRes.status === 'fulfilled') {
        const snap = sessionRes.value;
        sessionId = snap.sessionId;
        pendingConfirmations = snap.pendingConfirmations || [];
        const activeUploadIds = new Set((snap.pendingUploadRequests || []).map((r) => r.requestId));

        messages = (snap.messages || []).map((m) => {
          const cards = (m.cards || []).map((card) => {
            if (card.type === 'upload_request' && !activeUploadIds.has(card.requestId)) {
              fulfilledUploadRequestIds[card.requestId] = true;
            }
            return card;
          });
          return {
            id: m.id,
            role: m.role,
            content: m.content,
            createdAt: m.createdAt,
            attachments: m.attachments,
            cards,
            sendStatus: 'sent' as const,
          };
        });

        // Restore staged files that haven't been attached to messages yet only if composer is empty
        if (composerAttachments.length === 0 && snap.stagedFiles.length > 0) {
          const usedIds = new Set(
            messages.flatMap((m) => (m.attachments || []).map((a) => a.id)),
          );
          const unusedStaged = snap.stagedFiles.filter((f) => !usedIds.has(f.id));
          composerAttachments = unusedStaged.map((sf) => ({
            localId: nextLocalId('stage'),
            name: sf.originalName,
            size: sf.size,
            progress: 100,
            status: 'done',
            stagedFile: sf,
          }));
        }
      }

      const shortcuts = shortcutsRes.status === 'fulfilled' ? shortcutsRes.value.shortcuts : get().shortcuts;
      const quickLinks =
        linksRes.status === 'fulfilled' && linksRes.value.sites.length > 0
          ? sortHeaderSites(linksRes.value.sites)
          : sortHeaderSites(FALLBACK_SUB_SITES);

      set({
        bootstrapped: true,
        bootstrapping: false,
        sessionId,
        messages,
        pendingConfirmations,
        fulfilledUploadRequestIds,
        models,
        defaultModelKey,
        hasEnabledProvider,
        selectedModelKey,
        shortcuts,
        quickLinks,
        composerAttachments,
      });
    },

    refreshModels: async () => {
      try {
        const res = await getModels();
        const current = get().selectedModelKey;
        let nextSelected = current;
        if (!res.models.some((m) => m.key === current)) {
          nextSelected =
            (res.defaultModelKey && res.models.some((m) => m.key === res.defaultModelKey)
              ? res.defaultModelKey
              : res.models[0]?.key) || '';
        }
        set({
          models: res.models,
          defaultModelKey: res.defaultModelKey,
          hasEnabledProvider: res.hasEnabledProvider,
          selectedModelKey: nextSelected,
        });
      } catch {
        // Ignore silent refresh error
      }
    },

    setSelectedModelKey: (key: string) => {
      writeStoredModelKey(key);
      set({ selectedModelKey: key });
    },

    sendMessage: async (rawContent: string) => {
      const content = rawContent.trim();
      if (!content) return;
      const state = get();
      if (state.isStreaming) return;

      if (state.composerAttachments.some((a) => a.status === 'uploading')) {
        useToastStore.getState().push('附件仍在上传中，请稍候', 'warning');
        return;
      }

      const readyAttachments = state.composerAttachments
        .filter((a) => a.status === 'done' && a.stagedFile)
        .map((a) => a.stagedFile!);
      const attachmentIds = readyAttachments.map((a) => a.id);

      const userLocalId = nextLocalId('user');
      const assistantLocalId = nextLocalId('asst');
      const now = new Date().toISOString();

      const controller = new AbortController();
      activeStreamController = controller;

      set((prev) => ({
        isStreaming: true,
        composerAttachments: [],
        messages: [
          ...prev.messages,
          {
            id: userLocalId,
            role: 'user',
            content,
            createdAt: now,
            attachments: readyAttachments,
            cards: [],
            sendStatus: 'sending',
          },
          {
            id: assistantLocalId,
            role: 'assistant',
            content: '',
            createdAt: now,
            cards: [],
            isStreaming: true,
          },
        ],
      }));

      const { handlers, flushPending } = buildStreamHandlers(assistantLocalId, {
        retryPrompt: content,
        retryAttachments: attachmentIds,
      });

      try {
        await streamChatMessage(
          {
            content,
            modelKey: isMobileVariant() ? undefined : state.selectedModelKey || undefined,
            attachments: attachmentIds.length > 0 ? attachmentIds : undefined,
          },
          handlers,
          controller.signal,
        );
        flushPending();
        set((prev) => ({
          isStreaming: false,
          messages: prev.messages.map((m) => {
            if (m.id === userLocalId) return { ...m, sendStatus: 'sent' };
            if (m.id === assistantLocalId)
              return { ...m, isStreaming: false, reasoningStreaming: false };
            return m;
          }),
        }));
      } catch (err) {
        flushPending();
        if (err instanceof DOMException && err.name === 'AbortError') {
          set((prev) => ({
            isStreaming: false,
            messages: prev.messages.map((m) => {
              if (m.id === userLocalId) return { ...m, sendStatus: 'sent' };
              if (m.id === assistantLocalId) {
                const suffix = m.content.trim() ? '\n\n（已停止生成）' : '（已停止生成）';
                return {
                  ...m,
                  content: m.content + suffix,
                  isStreaming: false,
                  reasoningStreaming: false,
                };
              }
              return m;
            }),
          }));
          return;
        }

        const code = err instanceof ApiError ? err.code : 'NETWORK_ERROR';
        const message = err instanceof Error ? err.message : '发送消息失败';
        const isModelConfigError =
          code === 'NO_MODEL_AVAILABLE' || code === 'PROVIDER_NOT_ENABLED';

        set((prev) => ({
          isStreaming: false,
          messages: prev.messages.map((m) => {
            if (m.id === userLocalId) {
              return { ...m, sendStatus: isModelConfigError ? 'sent' : 'failed' };
            }
            if (m.id === assistantLocalId) {
              return {
                ...m,
                isStreaming: false,
                reasoningStreaming: false,
                error: {
                  code,
                  message,
                  isModelConfigError,
                  retryPrompt: content,
                  retryAttachments: attachmentIds,
                },
              };
            }
            return m;
          }),
        }));
      } finally {
        if (activeStreamController === controller) {
          activeStreamController = null;
        }
      }
    },

    retryMessage: async (content: string, attachmentIds?: string[]) => {
      if (get().isStreaming) return;
      const assistantLocalId = nextLocalId('asst');
      const now = new Date().toISOString();
      const controller = new AbortController();
      activeStreamController = controller;

      set((prev) => ({
        isStreaming: true,
        messages: [
          ...prev.messages,
          {
            id: assistantLocalId,
            role: 'assistant',
            content: '',
            createdAt: now,
            cards: [],
            isStreaming: true,
          },
        ],
      }));

      const { handlers, flushPending } = buildStreamHandlers(assistantLocalId, {
        retryPrompt: content,
        retryAttachments: attachmentIds,
      });

      try {
        await streamChatMessage(
          {
            content,
            modelKey: isMobileVariant() ? undefined : get().selectedModelKey || undefined,
            attachments: attachmentIds && attachmentIds.length > 0 ? attachmentIds : undefined,
          },
          handlers,
          controller.signal,
        );
        flushPending();
        set((prev) => ({
          isStreaming: false,
          messages: prev.messages.map((m) =>
            m.id === assistantLocalId
              ? { ...m, isStreaming: false, reasoningStreaming: false }
              : m,
          ),
        }));
      } catch (err) {
        flushPending();
        if (err instanceof DOMException && err.name === 'AbortError') {
          set((prev) => ({
            isStreaming: false,
            messages: prev.messages.map((m) =>
              m.id === assistantLocalId
                ? {
                    ...m,
                    content: m.content + (m.content.trim() ? '\n\n（已停止生成）' : '（已停止生成）'),
                    isStreaming: false,
                    reasoningStreaming: false,
                  }
                : m,
            ),
          }));
          return;
        }
        const code = err instanceof ApiError ? err.code : 'NETWORK_ERROR';
        const message = err instanceof Error ? err.message : '重试失败';
        set((prev) => ({
          isStreaming: false,
          messages: prev.messages.map((m) =>
            m.id === assistantLocalId
              ? {
                  ...m,
                  isStreaming: false,
                  reasoningStreaming: false,
                  error: {
                    code,
                    message,
                    isModelConfigError:
                      code === 'NO_MODEL_AVAILABLE' || code === 'PROVIDER_NOT_ENABLED',
                    retryPrompt: content,
                    retryAttachments: attachmentIds,
                  },
                }
              : m,
          ),
        }));
      } finally {
        if (activeStreamController === controller) {
          activeStreamController = null;
        }
      }
    },

    stopStreaming: () => {
      if (activeStreamController) {
        activeStreamController.abort();
        activeStreamController = null;
      }
    },

    resetSession: async () => {
      if (activeStreamController) {
        activeStreamController.abort();
        activeStreamController = null;
      }
      for (const ctrl of activeUploadControllers) {
        ctrl.abort();
      }
      activeUploadControllers.clear();

      try {
        const res = await resetChatSession();
        set({
          sessionId: res.sessionId,
          messages: [],
          pendingConfirmations: [],
          fulfilledUploadRequestIds: {},
          composerAttachments: [],
          isStreaming: false,
          runningShortcutId: null,
          submittingConfirmationIds: {},
        });
        useToastStore.getState().push('会话已清空', 'success');
      } catch (err) {
        useToastStore
          .getState()
          .push(err instanceof Error ? err.message : '清空会话失败', 'error');
      }
    },

    runShortcut: async (shortcut: ShortcutItem) => {
      if (get().runningShortcutId || get().isStreaming) return;
      const userLocalId = nextLocalId('user_sc');
      const assistantLocalId = nextLocalId('asst_sc');
      const now = new Date().toISOString();

      set((prev) => ({
        runningShortcutId: shortcut.id,
        messages: [
          ...prev.messages,
          {
            id: userLocalId,
            role: 'user',
            content: shortcut.label,
            createdAt: now,
            cards: [],
            sendStatus: 'sent',
          },
          {
            id: assistantLocalId,
            role: 'assistant',
            content: '',
            createdAt: now,
            cards: [],
            isShortcutLoading: true,
          },
        ],
      }));

      try {
        const res = await executeShortcut(shortcut.id, undefined, true);
        set((prev) => ({
          runningShortcutId: null,
          messages: prev.messages.map((m) =>
            m.id === assistantLocalId
              ? {
                  ...m,
                  content: res.summary || `已执行「${shortcut.label}」。`,
                  cards: res.cards || [],
                  isShortcutLoading: false,
                }
              : m,
          ),
        }));
      } catch (err) {
        const code = err instanceof ApiError ? err.code : 'UPSTREAM_MCP_ERROR';
        const message = err instanceof Error ? err.message : `快捷指令「${shortcut.label}」执行失败`;
        set((prev) => ({
          runningShortcutId: null,
          messages: prev.messages.map((m) =>
            m.id === assistantLocalId
              ? {
                  ...m,
                  isShortcutLoading: false,
                  error: {
                    code,
                    message,
                  },
                }
              : m,
          ),
        }));
      }
    },

    resolveConfirmation: async (confirmationId, decision, note) => {
      if (get().isStreaming) return;
      const assistantLocalId = nextLocalId('asst_conf');
      const now = new Date().toISOString();
      const controller = new AbortController();
      activeStreamController = controller;

      set((prev) => ({
        isStreaming: true,
        submittingConfirmationIds: {
          ...prev.submittingConfirmationIds,
          [confirmationId]: true,
        },
        messages: [
          ...prev.messages,
          {
            id: assistantLocalId,
            role: 'assistant',
            content: '',
            createdAt: now,
            cards: [],
            isStreaming: true,
          },
        ],
      }));

      const { handlers, flushPending } = buildStreamHandlers(assistantLocalId);
      const statusMap = new Map<string, 'approved' | 'rejected' | 'expired'>([
        [confirmationId, decision === 'approve' ? 'approved' : 'rejected'],
      ]);

      try {
        await streamConfirmationDecision(
          confirmationId,
          decision,
          note,
          handlers,
          controller.signal,
        );
        flushPending();
        set((prev) => {
          const nextSubmitting = { ...prev.submittingConfirmationIds };
          delete nextSubmitting[confirmationId];
          return {
            isStreaming: false,
            submittingConfirmationIds: nextSubmitting,
            pendingConfirmations: prev.pendingConfirmations.filter(
              (c) => c.confirmationId !== confirmationId,
            ),
            messages: updateConfirmationStatusInMessages(prev.messages, statusMap).map((m) =>
              m.id === assistantLocalId
                ? { ...m, isStreaming: false, reasoningStreaming: false }
                : m,
            ),
          };
        });
      } catch (err) {
        flushPending();
        const code = err instanceof ApiError ? err.code : 'INTERNAL_ERROR';
        const message = err instanceof Error ? err.message : '提交确认结果失败';
        set((prev) => {
          const nextSubmitting = { ...prev.submittingConfirmationIds };
          delete nextSubmitting[confirmationId];
          return {
            isStreaming: false,
            submittingConfirmationIds: nextSubmitting,
            messages: prev.messages.map((m) =>
              m.id === assistantLocalId
                ? {
                    ...m,
                    isStreaming: false,
                    reasoningStreaming: false,
                    error: { code, message },
                  }
                : m,
            ),
          };
        });
      } finally {
        if (activeStreamController === controller) {
          activeStreamController = null;
        }
      }
    },

    resolveConfirmationBatch: async (decisions) => {
      if (get().isStreaming || decisions.length === 0) return;
      const assistantLocalId = nextLocalId('asst_batch');
      const now = new Date().toISOString();
      const controller = new AbortController();
      activeStreamController = controller;

      const submittingPatch: Record<string, boolean> = {};
      const statusMap = new Map<string, 'approved' | 'rejected' | 'expired'>();
      for (const d of decisions) {
        submittingPatch[d.confirmationId] = true;
        statusMap.set(d.confirmationId, d.decision === 'approve' ? 'approved' : 'rejected');
      }

      set((prev) => ({
        isStreaming: true,
        submittingConfirmationIds: { ...prev.submittingConfirmationIds, ...submittingPatch },
        messages: [
          ...prev.messages,
          {
            id: assistantLocalId,
            role: 'assistant',
            content: '',
            createdAt: now,
            cards: [],
            isStreaming: true,
          },
        ],
      }));

      const { handlers, flushPending } = buildStreamHandlers(assistantLocalId);

      try {
        await streamConfirmationBatch(decisions, handlers, controller.signal);
        flushPending();
        const decidedSet = new Set(decisions.map((d) => d.confirmationId));
        set((prev) => {
          const nextSubmitting = { ...prev.submittingConfirmationIds };
          for (const id of decidedSet) delete nextSubmitting[id];
          return {
            isStreaming: false,
            submittingConfirmationIds: nextSubmitting,
            pendingConfirmations: prev.pendingConfirmations.filter(
              (c) => !decidedSet.has(c.confirmationId),
            ),
            messages: updateConfirmationStatusInMessages(prev.messages, statusMap).map((m) =>
              m.id === assistantLocalId
                ? { ...m, isStreaming: false, reasoningStreaming: false }
                : m,
            ),
          };
        });
      } catch (err) {
        flushPending();
        const code = err instanceof ApiError ? err.code : 'INTERNAL_ERROR';
        const message = err instanceof Error ? err.message : '批量确认执行失败';
        const decidedSet = new Set(decisions.map((d) => d.confirmationId));
        set((prev) => {
          const nextSubmitting = { ...prev.submittingConfirmationIds };
          for (const id of decidedSet) delete nextSubmitting[id];
          return {
            isStreaming: false,
            submittingConfirmationIds: nextSubmitting,
            messages: prev.messages.map((m) =>
              m.id === assistantLocalId
                ? {
                    ...m,
                    isStreaming: false,
                    reasoningStreaming: false,
                    error: { code, message },
                  }
                : m,
            ),
          };
        });
      } finally {
        if (activeStreamController === controller) {
          activeStreamController = null;
        }
      }
    },

    stageFile: async (file: File) => {
      const MAX_BYTES = 100 * 1024 * 1024;
      if (file.size > MAX_BYTES) {
        useToastStore.getState().push(`文件「${file.name}」超过 100 MB 上限`, 'error');
        return;
      }

      const localId = nextLocalId('stage');
      const ctrl = new AbortController();
      activeUploadControllers.add(ctrl);

      set((prev) => ({
        composerAttachments: [
          ...prev.composerAttachments,
          {
            localId,
            name: file.name,
            size: file.size,
            progress: 0,
            status: 'uploading',
          },
        ],
      }));

      try {
        const res = await uploadStagedAttachment({
          file,
          signal: ctrl.signal,
          onProgress: (percent) => {
            set((prev) => ({
              composerAttachments: prev.composerAttachments.map((item) =>
                item.localId === localId ? { ...item, progress: percent } : item,
              ),
            }));
          },
        });

        set((prev) => ({
          composerAttachments: prev.composerAttachments.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  progress: 100,
                  status: 'done',
                  stagedFile: res.stagedFile,
                }
              : item,
          ),
        }));
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : '附件暂存失败';
        useToastStore.getState().push(msg, 'error');
        set((prev) => ({
          composerAttachments: prev.composerAttachments.filter((item) => item.localId !== localId),
        }));
      } finally {
        activeUploadControllers.delete(ctrl);
      }
    },

    removeStagedAttachment: (localId: string) => {
      set((prev) => ({
        composerAttachments: prev.composerAttachments.filter((item) => item.localId !== localId),
      }));
    },

    fulfillUploadRequest: async ({ uploadRequestId, file, autoShare, onProgress }) => {
      const ctrl = new AbortController();
      activeUploadControllers.add(ctrl);
      try {
        const res = await uploadFileForRequest({
          file,
          uploadRequestId,
          autoShare,
          onProgress,
          signal: ctrl.signal,
        });

        const now = new Date().toISOString();
        set((prev) => ({
          fulfilledUploadRequestIds: {
            ...prev.fulfilledUploadRequestIds,
            [uploadRequestId]: true,
          },
          messages: [
            ...prev.messages,
            {
              id: nextLocalId('asst_up'),
              role: 'assistant',
              content: `已将 **${res.file.originalName}** 自动上传到 ClawDrop。`,
              createdAt: now,
              cards: [res.card],
            },
          ],
        }));
        useToastStore.getState().push(`已上传 ${res.file.originalName} 到 ClawDrop`, 'success');
      } finally {
        activeUploadControllers.delete(ctrl);
      }
    },
  };
});
