import crypto from 'node:crypto';
import type { AdminConfigStore } from '../admin/store.js';
import type { DownloadTicketSigner } from '../auth/dkzGate.js';
import { AppError } from '../errors.js';
import type { ClawdropRelay } from '../files/clawdropRelay.js';
import type { LlmClient, LlmToolCall, LlmToolDefinition, LlmUsage } from '../llm/types.js';
import {
  buildClawdropFileCardItem,
  getSiteDisplayName,
  inferSiteFromToolName,
  synthesizeCardsFromToolResult,
} from '../mcp/catalog.js';
import type { McpClient } from '../mcp/client.js';
import { compactContextIfNeeded, estimateContextTokens } from '../session/compactor.js';
import {
  toConfirmationCard,
  toUploadRequestCard,
  type ActiveSession,
  type SingleSessionManager,
} from '../session/manager.js';
import type { McpCallResult, McpToolDef, PendingConfirmation, PortalCard, RuntimeModelConfig } from '../types.js';
import { buildPortalSystemPrompt } from './systemPrompt.js';

export type ChatEventSink = (event: string, data: Record<string, unknown>) => void;

const PORTAL_TOOL_REQUEST_UPLOAD = 'portal_request_file_upload';
const PORTAL_TOOL_UPLOAD_STAGED = 'portal_upload_staged_file_to_clawdrop';
const MAX_TOOL_LOOPS = 8;

function getPortalToolDefs(maxUploadSizeMb: number): McpToolDef[] {
  return [
    {
      name: PORTAL_TOOL_REQUEST_UPLOAD,
      description:
        '[主站入口] 当用户想要上传本地文件到 ClawDrop 但尚未提供文件时调用。前端会弹出文件上传卡片，用户选择文件后将自动上传到 ClawDrop。',
      inputSchema: {
        type: 'object',
        properties: {
          prompt: {
            type: 'string',
            description: '给用户的简短提示，例如「请选择要上传到 ClawDrop 的文件」',
          },
          accept: {
            type: 'string',
            description: '可选的文件类型过滤，例如 image/*,.pdf，默认 */*',
          },
          autoShare: {
            type: 'boolean',
            description: '上传完成后是否自动生成 24 小时快传分享链接，默认 false',
          },
        },
        required: ['prompt'],
      },
      site: 'portal',
      requiresWrite: false,
      destructive: false,
    },
    {
      name: PORTAL_TOOL_UPLOAD_STAGED,
      description:
        '[主站入口] 将用户本次对话中已暂存上传的文件（通过 fileId 引用）真正上传到 ClawDrop，并可选生成 24 小时快传链接。属于写操作，执行前需要用户确认。',
      inputSchema: {
        type: 'object',
        properties: {
          fileId: {
            type: 'string',
            description: '暂存文件 ID（格式 staged_...）',
          },
          renameTo: {
            type: 'string',
            description: '可选，上传到 ClawDrop 时使用的新文件名',
          },
          autoShare: {
            type: 'boolean',
            description: '上传后是否自动生成 24 小时快传分享链接',
          },
        },
        required: ['fileId'],
      },
      site: 'clawdrop',
      requiresWrite: true,
      destructive: false,
    },
  ];
}

function summarizeToolCall(toolName: string, args: Record<string, unknown>): { action?: string; summary: string } {
  const action = typeof args.action === 'string' && args.action.trim() ? args.action.trim() : undefined;
  const siteName = getSiteDisplayName(inferSiteFromToolName(toolName));
  if (toolName === PORTAL_TOOL_UPLOAD_STAGED) {
    const fileId = String(args.fileId || '');
    const rename = typeof args.renameTo === 'string' && args.renameTo ? `（重命名为 ${args.renameTo}）` : '';
    return {
      action: 'upload_file',
      summary: `将暂存文件 ${fileId}${rename} 上传到 ClawDrop${args.autoShare ? '并生成 24h 快传链接' : ''}`,
    };
  }
  if (action) {
    return { action, summary: `在 ${siteName} 执行 ${toolName}.${action}` };
  }
  return { summary: `在 ${siteName} 执行 ${toolName}` };
}

function serializeToolResultForLlm(result: McpCallResult): string {
  if (result.structuredContent) {
    return JSON.stringify(result.structuredContent);
  }
  const text = result.content
    .filter((c) => typeof c.text === 'string' && c.text.length > 0)
    .map((c) => c.text)
    .join('\n');
  return text || JSON.stringify(result);
}

export class ChatOrchestrator {
  private readonly adminStore: AdminConfigStore;
  private readonly llmClient: LlmClient;
  private readonly mcpClient: McpClient;
  private readonly sessionManager: SingleSessionManager;
  private readonly clawdropRelay: ClawdropRelay;
  private readonly ticketSigner: DownloadTicketSigner;
  private readonly clawdropOrigin: string;
  private readonly maxUploadSizeMb: number;

  constructor(opts: {
    adminStore: AdminConfigStore;
    llmClient: LlmClient;
    mcpClient: McpClient;
    sessionManager: SingleSessionManager;
    clawdropRelay: ClawdropRelay;
    ticketSigner: DownloadTicketSigner;
    clawdropOrigin: string;
    maxUploadSizeMb: number;
  }) {
    this.adminStore = opts.adminStore;
    this.llmClient = opts.llmClient;
    this.mcpClient = opts.mcpClient;
    this.sessionManager = opts.sessionManager;
    this.clawdropRelay = opts.clawdropRelay;
    this.ticketSigner = opts.ticketSigner;
    this.clawdropOrigin = opts.clawdropOrigin;
    this.maxUploadSizeMb = opts.maxUploadSizeMb;
  }

  private async loadAvailableTools(): Promise<{ defs: McpToolDef[]; byName: Map<string, McpToolDef> }> {
    const portalDefs = getPortalToolDefs(this.maxUploadSizeMb);
    let mcpDefs: McpToolDef[] = [];
    if (this.mcpClient.isConfigured()) {
      try {
        mcpDefs = await this.mcpClient.listTools(false);
      } catch (err) {
        console.warn('[chat] failed to list MCP tools, continuing with portal tools only:', err instanceof Error ? err.message : err);
      }
    }
    const defs = [...mcpDefs, ...portalDefs];
    return { defs, byName: new Map(defs.map((d) => [d.name, d])) };
  }

  async handleUserMessage(opts: {
    userId: string;
    content: string;
    modelKey?: string;
    attachmentIds?: string[];
    emit: ChatEventSink;
    signal?: AbortSignal;
  }): Promise<void> {
    const session = this.sessionManager.getOrCreate(opts.userId);
    if (session.busy) {
      throw new AppError(409, 'CONFLICT', '当前会话正在生成回复，请稍后再试');
    }
    const activeConfirmations = this.sessionManager.getActivePendingConfirmations(session);
    if (activeConfirmations.length > 0) {
      throw new AppError(409, 'CONFLICT', '当前存在待确认的写操作，请先批准或拒绝后再发送新消息', {
        pendingConfirmationIds: activeConfirmations.map((c) => c.confirmationId),
      });
    }

    const runtime = this.adminStore.resolveRuntimeModel(opts.modelKey);

    // Resolve any attached staged files
    const attachedSummaries = [];
    const attachmentPromptLines: string[] = [];
    for (const fileId of opts.attachmentIds || []) {
      const staged = session.stagedFiles.get(fileId);
      if (!staged) {
        throw new AppError(404, 'NOT_FOUND', `附件 ${fileId} 不存在或已过期，请重新上传`);
      }
      const summary = this.sessionManager.summarizeStagedFile(staged, opts.userId, this.ticketSigner);
      attachedSummaries.push(summary);
      attachmentPromptLines.push(
        `- fileId="${staged.id}", fileName="${staged.originalName}", mimeType="${staged.mimeType}", size=${staged.size} bytes`,
      );
    }

    const llmUserText =
      attachmentPromptLines.length > 0
        ? `${opts.content}\n\n[已附带暂存文件]\n${attachmentPromptLines.join('\n')}`
        : opts.content;

    const now = new Date().toISOString();
    session.uiMessages.push({
      id: `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
      role: 'user',
      content: opts.content,
      createdAt: now,
      attachments: attachedSummaries,
    });
    session.llmMessages.push({ role: 'user', content: llmUserText });
    session.updatedAt = now;

    await this.runAgentLoop({
      session,
      runtime,
      emit: opts.emit,
      signal: opts.signal,
    });
  }

  async handleConfirmationDecisions(opts: {
    userId: string;
    decisions: Array<{ confirmationId: string; decision: 'approve' | 'reject'; note?: string }>;
    emit: ChatEventSink;
    signal?: AbortSignal;
  }): Promise<void> {
    const session = this.sessionManager.getOrCreate(opts.userId);
    if (session.busy) {
      throw new AppError(409, 'CONFLICT', '当前会话正在处理中，请稍后再试');
    }

    const validated: Array<{ conf: PendingConfirmation; decision: 'approve' | 'reject'; note?: string }> = [];
    for (const item of opts.decisions) {
      const conf = session.pendingConfirmations.get(item.confirmationId);
      if (!conf) {
        throw new AppError(404, 'NOT_FOUND', `确认单 ${item.confirmationId} 不存在`);
      }
      if (conf.status !== 'pending') {
        throw new AppError(409, 'CONFLICT', `确认单 ${item.confirmationId} 状态为 ${conf.status}，无法重复处理`);
      }
      validated.push({ conf, decision: item.decision, note: item.note });
    }

    const primaryModelKey = validated[0]?.conf.modelKey;
    const runtime = this.adminStore.resolveRuntimeModel(primaryModelKey);

    session.busy = true;
    const messageId = `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const emittedCards: PortalCard[] = [];

    try {
      opts.emit('message_start', {
        sessionId: session.sessionId,
        messageId,
        modelKey: runtime.modelKey,
        providerId: runtime.providerId,
        modelId: runtime.modelId,
      });

      for (const { conf, decision, note } of validated) {
        if (decision === 'reject') {
          conf.status = 'rejected';
          const reason = note?.trim() || '用户取消了该写操作';
          opts.emit('tool_result', {
            callId: conf.callId,
            toolName: conf.toolName,
            site: conf.site,
            ...(conf.action ? { action: conf.action } : {}),
            ok: false,
            durationMs: 0,
            summary: `已取消：${reason}`,
            isError: false,
          });
          session.llmMessages.push({
            role: 'tool',
            toolCallId: conf.callId,
            toolName: conf.toolName,
            content: JSON.stringify({ cancelled: true, reason }),
          });
          continue;
        }

        // Approved -> execute write tool!
        conf.status = 'approved';
        const execOutcome = await this.executeSingleTool({
          session,
          callId: conf.callId,
          toolName: conf.toolName,
          args: conf.arguments,
          requiresWrite: true,
          emit: opts.emit,
        });
        emittedCards.push(...execOutcome.cards);
        session.llmMessages.push({
          role: 'tool',
          toolCallId: conf.callId,
          toolName: conf.toolName,
          content: serializeToolResultForLlm(execOutcome.result),
          isError: execOutcome.result.isError,
        });
      }

      session.updatedAt = new Date().toISOString();

      // If more pending confirmations remain from the same turn, wait for them before calling LLM again
      const remaining = this.sessionManager.getActivePendingConfirmations(session);
      if (remaining.length > 0) {
        const estimatedTokens = estimateContextTokens(buildPortalSystemPrompt(), session.llmMessages);
        opts.emit('done', {
          sessionId: session.sessionId,
          messageId,
          finishReason: 'awaiting_confirmation',
          estimatedTokens,
        });
        return;
      }

      // Resume LLM turn to narrate results (release busy inside finally of continueAgentLoop)
      await this.continueAgentLoopLocked({
        session,
        runtime,
        messageId,
        preEmittedCards: emittedCards,
        emit: opts.emit,
        signal: opts.signal,
      });
    } finally {
      session.busy = false;
    }
  }

  private async runAgentLoop(opts: {
    session: ActiveSession;
    runtime: RuntimeModelConfig;
    emit: ChatEventSink;
    signal?: AbortSignal;
  }): Promise<void> {
    const { session, runtime, emit, signal } = opts;
    session.busy = true;
    const messageId = `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

    try {
      emit('message_start', {
        sessionId: session.sessionId,
        messageId,
        modelKey: runtime.modelKey,
        providerId: runtime.providerId,
        modelId: runtime.modelId,
      });

      await this.continueAgentLoopLocked({
        session,
        runtime,
        messageId,
        preEmittedCards: [],
        emit,
        signal,
      });
    } finally {
      session.busy = false;
    }
  }

  private async continueAgentLoopLocked(opts: {
    session: ActiveSession;
    runtime: RuntimeModelConfig;
    messageId: string;
    preEmittedCards: PortalCard[];
    emit: ChatEventSink;
    signal?: AbortSignal;
  }): Promise<void> {
    const { session, runtime, messageId, emit, signal } = opts;
    const systemPrompt = buildPortalSystemPrompt();
    const { defs, byName } = await this.loadAvailableTools();
    const llmTools: LlmToolDefinition[] = defs.map((d) => ({
      name: d.name,
      description: d.description,
      parameters: d.inputSchema,
    }));

    const accumulatedCards: PortalCard[] = [...opts.preEmittedCards];
    let totalAssistantText = '';
    let latestUsage: LlmUsage | undefined;
    let finishReason: 'stop' | 'awaiting_confirmation' | 'awaiting_upload' | 'error' = 'stop';

    for (let step = 0; step < MAX_TOOL_LOOPS; step++) {
      // Context window check before each model call (rolling window by default, optional compaction)
      const thresholdTokens = this.adminStore.getCompactionThreshold().tokens;
      const contextMode = this.adminStore.getContextMode();
      const compaction = await compactContextIfNeeded({
        systemPrompt,
        messages: session.llmMessages,
        thresholdTokens,
        mode: contextMode,
        llmClient: this.llmClient,
        runtime,
        lastReportedPromptTokens: session.lastReportedPromptTokens,
      });
      if (compaction.compacted) {
        session.llmMessages = compaction.messages;
        if (compaction.mode === 'compaction') {
          session.compactionCount += 1;
        }
        session.lastReportedPromptTokens = compaction.afterTokens;
        emit('context_compacted', {
          mode: compaction.mode,
          beforeTokens: compaction.beforeTokens,
          afterTokens: compaction.afterTokens,
          droppedMessages: compaction.droppedMessages,
          strategy: compaction.strategy,
        });
      }

      let stepText = '';
      let stepReasoning = '';
      const stepToolCalls: LlmToolCall[] = [];

      for await (const chunk of this.llmClient.stream({
        runtime,
        systemPrompt,
        messages: session.llmMessages,
        tools: llmTools,
        signal,
        sessionId: session.sessionId,
      })) {
        if (chunk.type === 'reasoning_delta') {
          stepReasoning += chunk.delta;
          emit('reasoning_delta', { delta: chunk.delta });
        } else if (chunk.type === 'text_delta') {
          stepText += chunk.delta;
          totalAssistantText += chunk.delta;
          emit('text_delta', { delta: chunk.delta });
        } else if (chunk.type === 'tool_call') {
          stepToolCalls.push(chunk.toolCall);
        } else if (chunk.type === 'usage') {
          latestUsage = chunk.usage;
          if (chunk.usage.inputTokens > 0) {
            session.lastReportedPromptTokens = chunk.usage.inputTokens;
          }
        }
      }

      // Append assistant turn to LLM history
      session.llmMessages.push({
        role: 'assistant',
        content: stepText,
        ...(stepReasoning ? { reasoning: stepReasoning } : {}),
        ...(stepToolCalls.length > 0 ? { toolCalls: stepToolCalls } : {}),
      });

      if (stepToolCalls.length === 0) {
        finishReason = 'stop';
        break;
      }

      // Separate tool calls into upload-prompt, read-only, and write-gated
      const uploadCalls: LlmToolCall[] = [];
      const readCalls: LlmToolCall[] = [];
      const writeCalls: Array<{ tc: LlmToolCall; def?: McpToolDef }> = [];

      for (const tc of stepToolCalls) {
        if (tc.name === PORTAL_TOOL_REQUEST_UPLOAD) {
          uploadCalls.push(tc);
          continue;
        }
        const def = byName.get(tc.name);
        // Fail-closed: unknown tool defaults to write/confirmation required
        const requiresWrite = def ? def.requiresWrite : true;
        if (requiresWrite) {
          writeCalls.push({ tc, def });
        } else {
          readCalls.push(tc);
        }
      }

      // 1. Execute read-only tools immediately
      for (const tc of readCalls) {
        const execOutcome = await this.executeSingleTool({
          session,
          callId: tc.id,
          toolName: tc.name,
          args: tc.arguments,
          requiresWrite: false,
          emit,
        });
        accumulatedCards.push(...execOutcome.cards);
        session.llmMessages.push({
          role: 'tool',
          toolCallId: tc.id,
          toolName: tc.name,
          content: serializeToolResultForLlm(execOutcome.result),
          isError: execOutcome.result.isError,
        });
      }

      // 2. Handle AI-initiated upload requests (emits upload_request card and pauses for user upload)
      if (uploadCalls.length > 0) {
        for (const tc of uploadCalls) {
          const prompt =
            typeof tc.arguments.prompt === 'string' && tc.arguments.prompt.trim()
              ? tc.arguments.prompt.trim()
              : '请选择要上传到 ClawDrop 的文件';
          const accept = typeof tc.arguments.accept === 'string' ? tc.arguments.accept : '*/*';
          const autoShare = tc.arguments.autoShare === true;
          const upReq = this.sessionManager.createUploadRequest(session, {
            prompt,
            accept,
            maxSizeMb: this.maxUploadSizeMb,
            autoShare,
          });
          const card = toUploadRequestCard(upReq);
          accumulatedCards.push(card);
          emit('card', { card });
          session.llmMessages.push({
            role: 'tool',
            toolCallId: tc.id,
            toolName: tc.name,
            content: JSON.stringify({
              status: 'awaiting_user_upload',
              requestId: upReq.requestId,
              target: 'clawdrop',
              autoShare,
            }),
          });
        }
        if (!totalAssistantText.trim()) {
          const hint = '请通过下方上传卡片选择文件，提交后将自动上传到 ClawDrop。';
          totalAssistantText = hint;
          emit('text_delta', { delta: hint });
        }
        finishReason = 'awaiting_upload';
        break;
      }

      // 3. Gate write tools: NEVER execute without explicit user confirmation!
      if (writeCalls.length > 0) {
        for (const { tc, def } of writeCalls) {
          const site = def?.site ?? inferSiteFromToolName(tc.name);
          const siteName = getSiteDisplayName(site);
          const { action, summary } = summarizeToolCall(tc.name, tc.arguments);
          const conf = this.sessionManager.addPendingConfirmation(session, {
            callId: tc.id,
            toolName: tc.name,
            site,
            siteName,
            action,
            title: `确认写入 ${siteName}`,
            summary,
            arguments: tc.arguments,
            destructive: def?.destructive ?? false,
            modelKey: runtime.modelKey,
          });
          const card = toConfirmationCard(conf);
          accumulatedCards.push(card);
          emit('confirmation_required', { confirmation: card });
          emit('card', { card });
        }
        finishReason = 'awaiting_confirmation';
        break;
      }
    }

    const now = new Date().toISOString();
    session.uiMessages.push({
      id: messageId,
      role: 'assistant',
      content: totalAssistantText,
      createdAt: now,
      ...(accumulatedCards.length > 0 ? { cards: accumulatedCards } : {}),
    });
    session.updatedAt = now;

    const estimatedTokens = Math.max(
      estimateContextTokens(systemPrompt, session.llmMessages),
      session.lastReportedPromptTokens,
    );

    emit('done', {
      sessionId: session.sessionId,
      messageId,
      finishReason,
      ...(latestUsage ? { usage: latestUsage } : {}),
      estimatedTokens,
    });
  }

  private async executeSingleTool(opts: {
    session: ActiveSession;
    callId: string;
    toolName: string;
    args: Record<string, unknown>;
    requiresWrite: boolean;
    emit: ChatEventSink;
  }): Promise<{ result: McpCallResult; cards: PortalCard[] }> {
    const { session, callId, toolName, args, requiresWrite, emit } = opts;
    const site = inferSiteFromToolName(toolName);
    const { action, summary } = summarizeToolCall(toolName, args);

    emit('tool_start', {
      callId,
      toolName,
      site,
      ...(action ? { action } : {}),
      summary,
      requiresWrite,
    });

    const startedAt = Date.now();

    try {
      if (toolName === PORTAL_TOOL_UPLOAD_STAGED) {
        const fileId = String(args.fileId || '').trim();
        const staged = session.stagedFiles.get(fileId);
        if (!staged) {
          const result: McpCallResult = {
            content: [{ type: 'text', text: `找不到暂存文件 ${fileId}` }],
            isError: true,
          };
          emit('tool_result', {
            callId,
            toolName,
            site,
            ...(action ? { action } : {}),
            ok: false,
            durationMs: Date.now() - startedAt,
            summary: `暂存文件 ${fileId} 不存在`,
            isError: true,
          });
          return { result, cards: [] };
        }

        const targetName =
          typeof args.renameTo === 'string' && args.renameTo.trim() ? args.renameTo.trim() : staged.originalName;
        const uploaded = await this.clawdropRelay.uploadFile({
          buffer: staged.buffer,
          originalName: targetName,
          mimeType: staged.mimeType,
          autoShare: args.autoShare === true,
        });

        const item = buildClawdropFileCardItem(uploaded as unknown as Record<string, unknown>, {
          userId: session.userId,
          ticketSigner: this.ticketSigner,
          clawdropOrigin: this.clawdropOrigin,
          shareUrlOverride: uploaded.shareUrl,
        });

        const cards: PortalCard[] = item
          ? [
              {
                type: 'file_list',
                id: `card_${crypto.randomUUID().slice(0, 12)}`,
                title: '已上传到 ClawDrop',
                site: 'clawdrop',
                total: 1,
                items: [item],
                quickLink: {
                  site: 'clawdrop',
                  label: '前往 ClawDrop 查看',
                  url: this.clawdropOrigin,
                },
              },
            ]
          : [];

        const result: McpCallResult = {
          content: [{ type: 'text', text: JSON.stringify(uploaded) }],
          structuredContent: uploaded as unknown as Record<string, unknown>,
          isError: false,
        };

        emit('tool_result', {
          callId,
          toolName,
          site,
          ...(action ? { action } : {}),
          ok: true,
          durationMs: Date.now() - startedAt,
          summary: `已上传 ${uploaded.originalName} 到 ClawDrop`,
          isError: false,
        });
        for (const card of cards) emit('card', { card });

        return { result, cards };
      }

      // Standard dkz-hub MCP tool call
      const result = await this.mcpClient.callTool(toolName, args);
      const durationMs = Date.now() - startedAt;
      const cards = synthesizeCardsFromToolResult({
        toolName,
        args,
        result,
        userId: session.userId,
        ticketSigner: this.ticketSigner,
        clawdropOrigin: this.clawdropOrigin,
      });

      emit('tool_result', {
        callId,
        toolName,
        site,
        ...(action ? { action } : {}),
        ok: !result.isError,
        durationMs,
        summary: result.isError ? result.content[0]?.text?.slice(0, 160) || '工具调用返回错误' : `${summary} 完成`,
        isError: result.isError === true,
      });

      for (const card of cards) {
        emit('card', { card });
      }

      return { result, cards };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const result: McpCallResult = {
        content: [{ type: 'text', text: `工具执行失败：${msg}` }],
        isError: true,
      };
      emit('tool_result', {
        callId,
        toolName,
        site,
        ...(action ? { action } : {}),
        ok: false,
        durationMs: Date.now() - startedAt,
        summary: msg.slice(0, 200),
        isError: true,
      });
      return { result, cards: [] };
    }
  }
}
