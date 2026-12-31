import type {
  AuthSessionResponse,
  ChatSessionSnapshot,
  ExecuteShortcutResponse,
  ModelsResponse,
  QuickLinksResponse,
  ResetSessionResponse,
  ShortcutsResponse,
  UploadClawdropResponse,
  UploadStageResponse,
} from '../types/contract';
import { apiRequest, uploadMultipartWithProgress } from './client';
import { streamSsePost, type SseEventHandlers } from './sse';

export function getAuthSession(): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/api/auth/session', {
    skipAuthRetry: true,
    suppressAuthEvent: true,
  });
}

export function getModels(): Promise<ModelsResponse> {
  return apiRequest<ModelsResponse>('/api/models');
}

export function getChatSession(): Promise<ChatSessionSnapshot> {
  return apiRequest<ChatSessionSnapshot>('/api/chat/session');
}

export function resetChatSession(): Promise<ResetSessionResponse> {
  return apiRequest<ResetSessionResponse>('/api/chat/reset', {
    method: 'POST',
  });
}

export function getShortcuts(): Promise<ShortcutsResponse> {
  return apiRequest<ShortcutsResponse>('/api/shortcuts');
}

export function executeShortcut(
  shortcutId: string,
  params?: Record<string, unknown>,
  injectIntoSession = true,
): Promise<ExecuteShortcutResponse> {
  return apiRequest<ExecuteShortcutResponse>(`/api/shortcuts/${encodeURIComponent(shortcutId)}/execute`, {
    method: 'POST',
    body: {
      ...(params ? { params } : {}),
      injectIntoSession,
    },
  });
}

export function getQuickLinks(): Promise<QuickLinksResponse> {
  return apiRequest<QuickLinksResponse>('/api/quick-links');
}

export function uploadFileForRequest(opts: {
  file: File;
  uploadRequestId: string;
  autoShare: boolean;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<UploadClawdropResponse> {
  const form = new FormData();
  form.append('file', opts.file);
  form.append('uploadRequestId', opts.uploadRequestId);
  form.append('autoShare', String(opts.autoShare));
  return uploadMultipartWithProgress<UploadClawdropResponse>('/api/files/upload', form, {
    onProgress: opts.onProgress,
    signal: opts.signal,
  });
}

export function uploadStagedAttachment(opts: {
  file: File;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<UploadStageResponse> {
  const form = new FormData();
  form.append('file', opts.file);
  form.append('target', 'stage');
  return uploadMultipartWithProgress<UploadStageResponse>('/api/files/upload', form, {
    onProgress: opts.onProgress,
    signal: opts.signal,
  });
}

/**
 * Strictly foreground chat message request:
 * ONLY transmits content, optional modelKey, and optional staged attachment IDs.
 * Never transmits API keys, reasoning effort, context mode, or compaction threshold.
 */
export function streamChatMessage(
  input: {
    content: string;
    modelKey?: string;
    attachments?: string[];
  },
  handlers: SseEventHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const payload: Record<string, unknown> = {
    content: input.content,
  };
  if (input.modelKey) {
    payload.modelKey = input.modelKey;
  }
  if (input.attachments && input.attachments.length > 0) {
    payload.attachments = input.attachments;
  }
  return streamSsePost('/api/chat/messages', payload, handlers, signal);
}

export function streamConfirmationDecision(
  confirmationId: string,
  decision: 'approve' | 'reject',
  note: string | undefined,
  handlers: SseEventHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const payload: Record<string, unknown> = { decision };
  if (note && note.trim()) {
    payload.note = note.trim();
  }
  return streamSsePost(
    `/api/chat/confirmations/${encodeURIComponent(confirmationId)}`,
    payload,
    handlers,
    signal,
  );
}

export function streamConfirmationBatch(
  decisions: Array<{ confirmationId: string; decision: 'approve' | 'reject'; note?: string }>,
  handlers: SseEventHandlers,
  signal?: AbortSignal,
): Promise<void> {
  return streamSsePost('/api/chat/confirmations/batch', { decisions }, handlers, signal);
}
