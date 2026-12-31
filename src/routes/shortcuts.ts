import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { DownloadTicketSigner } from '../auth/dkzGate.js';
import { AppError, sendOk } from '../errors.js';
import {
  extractStructuredPayload,
  PORTAL_SHORTCUTS,
  SUB_SITES,
  synthesizeCardsFromToolResult,
} from '../mcp/catalog.js';
import type { McpClient } from '../mcp/client.js';
import { toUploadRequestCard, type SingleSessionManager } from '../session/manager.js';

const executeShortcutSchema = z
  .object({
    params: z.record(z.unknown()).optional(),
    injectIntoSession: z.boolean().optional(),
  })
  .optional();

export function createShortcutsRouter(opts: {
  mcpClient: McpClient;
  sessionManager: SingleSessionManager;
  ticketSigner: DownloadTicketSigner;
  clawdropOrigin: string;
  maxUploadSizeMb: number;
  requireBearerOwner: (req: Request, res: Response, next: (err?: unknown) => void) => void;
}): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    sendOk(res, {
      shortcuts: PORTAL_SHORTCUTS.map((s) => ({
        id: s.id,
        label: s.label,
        description: s.description,
        site: s.site,
        kind: s.kind,
        prompt: s.prompt,
      })),
    });
  });

  router.post('/:id/execute', opts.requireBearerOwner, async (req, res, next) => {
    try {
      const shortcutId = String(req.params.id || '').trim();
      const shortcut = PORTAL_SHORTCUTS.find((s) => s.id === shortcutId);
      if (!shortcut) {
        throw new AppError(404, 'NOT_FOUND', `快捷指令不存在：${shortcutId}`);
      }

      const parsed = executeShortcutSchema.parse(req.body);
      const injectIntoSession = parsed?.injectIntoSession !== false;
      const userId = req.authUser!.id;
      const session = opts.sessionManager.getOrCreate(userId);

      if (shortcut.kind === 'upload_request') {
        const autoShare = parsed?.params?.autoShare === true;
        const accept = typeof parsed?.params?.accept === 'string' ? parsed.params.accept : '*/*';
        const upReq = opts.sessionManager.createUploadRequest(session, {
          prompt: '请选择要上传到 ClawDrop 的文件',
          accept,
          maxSizeMb: opts.maxUploadSizeMb,
          autoShare,
        });
        const card = toUploadRequestCard(upReq);
        if (injectIntoSession) {
          session.uiMessages.push({
            id: `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
            role: 'assistant',
            content: '请通过下方上传卡片选择文件，提交后将自动上传到 ClawDrop。',
            createdAt: new Date().toISOString(),
            cards: [card],
          });
          session.updatedAt = new Date().toISOString();
        }
        sendOk(res, {
          shortcutId: shortcut.id,
          summary: '已创建 ClawDrop 文件上传请求卡片。',
          raw: upReq,
          cards: [card],
        });
        return;
      }

      // Direct read-only MCP shortcut execution (works without any LLM API key!)
      const mergedArgs = {
        ...(shortcut.defaultArgs || {}),
        ...(parsed?.params || {}),
      };
      const result = await opts.mcpClient.callTool(shortcut.mcpTool!, mergedArgs);
      if (result.isError) {
        throw new AppError(
          502,
          'UPSTREAM_MCP_ERROR',
          result.content[0]?.text || `快捷指令 ${shortcut.label} 调用 MCP 失败`,
        );
      }

      const structured = extractStructuredPayload(result);
      const cards = synthesizeCardsFromToolResult({
        toolName: shortcut.mcpTool!,
        args: mergedArgs,
        result,
        userId,
        ticketSigner: opts.ticketSigner,
        clawdropOrigin: opts.clawdropOrigin,
      });

      const summary =
        shortcut.id === 'clawdrop-list-files' && structured && typeof structured.total === 'number'
          ? `共找到 ${structured.total} 个 ClawDrop 文件。`
          : `已执行「${shortcut.label}」。`;

      if (injectIntoSession) {
        const serialized = structured ? JSON.stringify(structured) : result.content[0]?.text || '';
        session.llmMessages.push({
          role: 'system',
          content: `[快捷指令执行结果: ${shortcut.label}]\n${serialized.slice(0, 6000)}`,
        });
        session.uiMessages.push({
          id: `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
          role: 'assistant',
          content: summary,
          createdAt: new Date().toISOString(),
          ...(cards.length > 0 ? { cards } : {}),
        });
        session.updatedAt = new Date().toISOString();
      }

      sendOk(res, {
        shortcutId: shortcut.id,
        summary,
        raw: structured ?? result.content[0]?.text ?? null,
        cards,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export function createQuickLinksRouter(): Router {
  const router = Router();
  router.get('/', (_req, res) => {
    sendOk(res, {
      sites: SUB_SITES,
    });
  });
  return router;
}
