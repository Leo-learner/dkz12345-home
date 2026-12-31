import crypto from 'node:crypto';
import type { DownloadTicketSigner } from '../auth/dkzGate.js';
import type { LlmMessage } from '../llm/types.js';
import type {
  ConfirmationCard,
  PendingConfirmation,
  PendingUploadRequest,
  PortalCard,
  StagedFile,
  StagedFileSummary,
  UploadRequestCard,
} from '../types.js';
import { estimateContextTokens } from './compactor.js';

export interface UiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  attachments?: StagedFileSummary[];
  cards?: PortalCard[];
}

export interface ActiveSession {
  sessionId: string;
  userId: string;
  createdAt: string;
  updatedAt: string;
  compactionCount: number;
  lastReportedPromptTokens: number;
  busy: boolean;
  llmMessages: LlmMessage[];
  uiMessages: UiMessage[];
  pendingConfirmations: Map<string, PendingConfirmation>;
  pendingUploadRequests: Map<string, PendingUploadRequest>;
  stagedFiles: Map<string, StagedFile>;
}

const CONFIRMATION_TTL_MS = 15 * 60_000;
const UPLOAD_REQUEST_TTL_MS = 30 * 60_000;
const MAX_STAGED_FILES = 20;

export function toConfirmationCard(c: PendingConfirmation): ConfirmationCard {
  return {
    type: 'confirmation',
    id: `card_${c.confirmationId}`,
    confirmationId: c.confirmationId,
    toolName: c.toolName,
    site: c.site,
    siteName: c.siteName,
    ...(c.action ? { action: c.action } : {}),
    title: c.title,
    summary: c.summary,
    arguments: c.arguments,
    destructive: c.destructive,
    status: c.status,
    expiresAt: c.expiresAt,
  };
}

export function toUploadRequestCard(req: PendingUploadRequest): UploadRequestCard {
  return {
    type: 'upload_request',
    id: `card_${req.requestId}`,
    requestId: req.requestId,
    target: req.target,
    title: '请提供要上传到 ClawDrop 的文件',
    prompt: req.prompt,
    accept: req.accept,
    maxSizeMb: req.maxSizeMb,
    autoShare: req.autoShare,
    uploadEndpoint: '/api/files/upload',
    expiresAt: req.expiresAt,
  };
}

/**
 * Strictly in-memory single-session manager.
 * - One active session per owner user (no multi-session list).
 * - Never persists chat history to disk or DB.
 */
export class SingleSessionManager {
  private readonly sessions = new Map<string, ActiveSession>();

  getOrCreate(userId: string): ActiveSession {
    const existing = this.sessions.get(userId);
    if (existing) {
      this.pruneExpired(existing);
      return existing;
    }
    const now = new Date().toISOString();
    const created: ActiveSession = {
      sessionId: `sess_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      userId,
      createdAt: now,
      updatedAt: now,
      compactionCount: 0,
      lastReportedPromptTokens: 0,
      busy: false,
      llmMessages: [],
      uiMessages: [],
      pendingConfirmations: new Map(),
      pendingUploadRequests: new Map(),
      stagedFiles: new Map(),
    };
    this.sessions.set(userId, created);
    return created;
  }

  reset(userId: string): ActiveSession {
    this.sessions.delete(userId);
    return this.getOrCreate(userId);
  }

  private pruneExpired(session: ActiveSession): void {
    const nowIso = new Date().toISOString();
    for (const conf of session.pendingConfirmations.values()) {
      if (conf.status === 'pending' && conf.expiresAt <= nowIso) {
        conf.status = 'expired';
      }
    }
    for (const req of session.pendingUploadRequests.values()) {
      if (req.status === 'pending' && req.expiresAt <= nowIso) {
        req.status = 'expired';
      }
    }
  }

  getActivePendingConfirmations(session: ActiveSession): PendingConfirmation[] {
    this.pruneExpired(session);
    return [...session.pendingConfirmations.values()].filter((c) => c.status === 'pending');
  }

  addPendingConfirmation(
    session: ActiveSession,
    input: Omit<PendingConfirmation, 'confirmationId' | 'status' | 'createdAt' | 'expiresAt'>,
  ): PendingConfirmation {
    const now = Date.now();
    const record: PendingConfirmation = {
      ...input,
      confirmationId: `conf_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      status: 'pending',
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + CONFIRMATION_TTL_MS).toISOString(),
    };
    session.pendingConfirmations.set(record.confirmationId, record);
    session.updatedAt = record.createdAt;
    return record;
  }

  createUploadRequest(
    session: ActiveSession,
    input: {
      prompt: string;
      accept?: string;
      maxSizeMb: number;
      autoShare: boolean;
    },
  ): PendingUploadRequest {
    const now = Date.now();
    const req: PendingUploadRequest = {
      requestId: `upreq_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      target: 'clawdrop',
      prompt: input.prompt,
      accept: input.accept?.trim() || '*/*',
      maxSizeMb: input.maxSizeMb,
      autoShare: input.autoShare,
      status: 'pending',
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + UPLOAD_REQUEST_TTL_MS).toISOString(),
    };
    session.pendingUploadRequests.set(req.requestId, req);
    session.updatedAt = req.createdAt;
    return req;
  }

  getUploadRequest(session: ActiveSession, requestId: string): PendingUploadRequest | null {
    this.pruneExpired(session);
    return session.pendingUploadRequests.get(requestId) ?? null;
  }

  addStagedFile(
    session: ActiveSession,
    input: { originalName: string; mimeType: string; buffer: Buffer },
  ): StagedFile {
    // Evict oldest staged file if over cap
    while (session.stagedFiles.size >= MAX_STAGED_FILES) {
      const oldestKey = session.stagedFiles.keys().next().value;
      if (!oldestKey) break;
      session.stagedFiles.delete(oldestKey);
    }
    const now = new Date().toISOString();
    const file: StagedFile = {
      id: `staged_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      originalName: input.originalName,
      mimeType: input.mimeType || 'application/octet-stream',
      size: input.buffer.length,
      buffer: input.buffer,
      uploadedAt: now,
    };
    session.stagedFiles.set(file.id, file);
    session.updatedAt = now;
    return file;
  }

  getStagedFile(userId: string, fileId: string): StagedFile | null {
    const session = this.sessions.get(userId);
    if (!session) return null;
    return session.stagedFiles.get(fileId) ?? null;
  }

  summarizeStagedFile(file: StagedFile, userId: string, ticketSigner: DownloadTicketSigner): StagedFileSummary {
    const ticket = ticketSigner.mint('staged', file.id, userId);
    return {
      id: file.id,
      originalName: file.originalName,
      mimeType: file.mimeType,
      size: file.size,
      uploadedAt: file.uploadedAt,
      downloadUrl: `/api/files/staged/${encodeURIComponent(file.id)}/download?ticket=${encodeURIComponent(ticket)}`,
    };
  }

  getPublicSnapshot(userId: string, ticketSigner: DownloadTicketSigner, systemPromptSample = '') {
    const session = this.getOrCreate(userId);
    const pendingConfirmations = this.getActivePendingConfirmations(session).map(toConfirmationCard);
    const pendingUploadRequests = [...session.pendingUploadRequests.values()]
      .filter((r) => r.status === 'pending')
      .map(toUploadRequestCard);
    const stagedFiles = [...session.stagedFiles.values()].map((f) =>
      this.summarizeStagedFile(f, userId, ticketSigner),
    );
    const estimatedTokens = Math.max(
      estimateContextTokens(systemPromptSample, session.llmMessages),
      session.lastReportedPromptTokens,
    );

    return {
      sessionId: session.sessionId,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      messageCount: session.uiMessages.length,
      estimatedTokens,
      compactionCount: session.compactionCount,
      messages: session.uiMessages,
      pendingConfirmations,
      pendingUploadRequests,
      stagedFiles,
    };
  }
}
