import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { DownloadTicketSigner } from '../auth/dkzGate.js';
import type { ChatOrchestrator } from '../chat/orchestrator.js';
import { buildPortalSystemPrompt } from '../chat/systemPrompt.js';
import { AppError, sendOk } from '../errors.js';
import type { SingleSessionManager } from '../session/manager.js';

const sendMessageSchema = z
  .object({
    content: z.string().trim().min(1, '消息内容不能为空').max(32_000, '消息内容过长'),
    modelKey: z.string().trim().min(1).max(160).optional(),
    attachments: z.array(z.string().trim().min(1).max(64)).max(10).optional(),
  })
  .strict();

const singleConfirmationSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

const batchConfirmationSchema = z
  .object({
    decisions: z
      .array(
        z.object({
          confirmationId: z.string().trim().min(1).max(64),
          decision: z.enum(['approve', 'reject']),
          note: z.string().trim().max(500).optional(),
        }),
      )
      .min(1)
      .max(20),
  })
  .strict();

function createLazySseWriter(_req: Request, res: Response) {
  let started = false;
  const controller = new AbortController();

  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  const emit = (event: string, data: Record<string, unknown>) => {
    if (res.writableEnded) return;
    if (!started) {
      started = true;
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
    }
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  return {
    emit,
    signal: controller.signal,
    hasStarted: () => started,
    end: () => {
      if (started && !res.writableEnded) {
        res.end();
      }
    },
  };
}

export function createChatRouter(opts: {
  orchestrator: ChatOrchestrator;
  sessionManager: SingleSessionManager;
  ticketSigner: DownloadTicketSigner;
  requireBearerOwner: (req: Request, res: Response, next: (err?: unknown) => void) => void;
}): Router {
  const router = Router();

  router.get('/session', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const snapshot = opts.sessionManager.getPublicSnapshot(
      req.authUser!.id,
      opts.ticketSigner,
      buildPortalSystemPrompt(),
    );
    sendOk(res, snapshot);
  });

  const handleReset = (req: Request, res: Response) => {
    const nextSession = opts.sessionManager.reset(req.authUser!.id);
    sendOk(res, {
      sessionId: nextSession.sessionId,
      resetAt: nextSession.createdAt,
    });
  };

  router.post('/reset', opts.requireBearerOwner, handleReset);
  router.delete('/session', opts.requireBearerOwner, handleReset);

  router.post('/messages', opts.requireBearerOwner, async (req, res, next) => {
    const sse = createLazySseWriter(req, res);
    try {
      const parsed = sendMessageSchema.parse(req.body);
      await opts.orchestrator.handleUserMessage({
        userId: req.authUser!.id,
        content: parsed.content,
        modelKey: parsed.modelKey,
        attachmentIds: parsed.attachments,
        emit: sse.emit,
        signal: sse.signal,
      });
      sse.end();
    } catch (err) {
      if (!sse.hasStarted()) {
        next(err);
        return;
      }
      const code = err instanceof AppError ? err.code : 'INTERNAL_ERROR';
      const message = err instanceof Error ? err.message : '流式生成失败';
      sse.emit('error', { code, message });
      sse.emit('done', {
        sessionId: opts.sessionManager.getOrCreate(req.authUser!.id).sessionId,
        finishReason: 'error',
      });
      sse.end();
    }
  });

  router.post('/confirmations/batch', opts.requireBearerOwner, async (req, res, next) => {
    const sse = createLazySseWriter(req, res);
    try {
      const parsed = batchConfirmationSchema.parse(req.body);
      await opts.orchestrator.handleConfirmationDecisions({
        userId: req.authUser!.id,
        decisions: parsed.decisions,
        emit: sse.emit,
        signal: sse.signal,
      });
      sse.end();
    } catch (err) {
      if (!sse.hasStarted()) {
        next(err);
        return;
      }
      const code = err instanceof AppError ? err.code : 'INTERNAL_ERROR';
      const message = err instanceof Error ? err.message : '确认操作执行失败';
      sse.emit('error', { code, message });
      sse.emit('done', {
        sessionId: opts.sessionManager.getOrCreate(req.authUser!.id).sessionId,
        finishReason: 'error',
      });
      sse.end();
    }
  });

  router.post('/confirmations/:confirmationId', opts.requireBearerOwner, async (req, res, next) => {
    const sse = createLazySseWriter(req, res);
    try {
      const confirmationId = String(req.params.confirmationId || '').trim();
      const parsed = singleConfirmationSchema.parse(req.body);
      await opts.orchestrator.handleConfirmationDecisions({
        userId: req.authUser!.id,
        decisions: [{ confirmationId, decision: parsed.decision, note: parsed.note }],
        emit: sse.emit,
        signal: sse.signal,
      });
      sse.end();
    } catch (err) {
      if (!sse.hasStarted()) {
        next(err);
        return;
      }
      const code = err instanceof AppError ? err.code : 'INTERNAL_ERROR';
      const message = err instanceof Error ? err.message : '确认操作执行失败';
      sse.emit('error', { code, message });
      sse.emit('done', {
        sessionId: opts.sessionManager.getOrCreate(req.authUser!.id).sessionId,
        finishReason: 'error',
      });
      sse.end();
    }
  });

  return router;
}
