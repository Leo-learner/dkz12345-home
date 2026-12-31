import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import type { AuthGate, DownloadTicketSigner } from '../auth/dkzGate.js';
import { AppError, sendOk } from '../errors.js';
import type { ClawdropRelay } from '../files/clawdropRelay.js';
import { buildClawdropFileCardItem } from '../mcp/catalog.js';
import type { SingleSessionManager } from '../session/manager.js';
import type { FileListCard } from '../types.js';

function encodeContentDisposition(disposition: 'attachment' | 'inline', fileName: string): string {
  const safeAscii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encodedUtf8 = encodeURIComponent(fileName);
  return `${disposition}; filename="${safeAscii}"; filename*=UTF-8''${encodedUtf8}`;
}

export function createFilesRouter(opts: {
  authGate: AuthGate | null;
  ownerUserId: string;
  publicBaseUrl: string;
  ticketSigner: DownloadTicketSigner;
  sessionManager: SingleSessionManager;
  clawdropRelay: ClawdropRelay;
  clawdropOrigin: string;
  maxUploadSizeMb: number;
  requireBearerOwner: (req: Request, res: Response, next: (err?: unknown) => void) => void;
}): Router {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: opts.maxUploadSizeMb * 1024 * 1024,
      files: 1,
    },
  });

  function authorizeFileDownload(req: Request, kind: 'clawdrop' | 'staged', fileId: string): string {
    const ticket = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : '';
    if (ticket) {
      const payload = opts.ticketSigner.verify(ticket, kind, fileId);
      if (payload && (!opts.ownerUserId || payload.userId === opts.ownerUserId)) {
        return payload.userId;
      }
      throw new AppError(401, 'UNAUTHORIZED', '下载票据无效或已过期');
    }

    if (!opts.authGate || !opts.ownerUserId) {
      throw new AppError(503, 'AUTH_NOT_CONFIGURED', '服务端尚未配置 dkz-auth SSO');
    }

    const result = opts.authGate.requireOwner(
      { authorization: req.get('authorization'), cookie: req.get('cookie') },
      { ownerUserId: opts.ownerUserId, bearerOnly: false },
    );
    if (!result.ok) {
      if (result.status === 401) {
        throw new AppError(401, 'UNAUTHORIZED', '请先登录 dkz12345 账号', {
          signInUrl: opts.authGate.accountUrls.signIn(`${opts.publicBaseUrl}/`),
        });
      }
      if (result.reason === 'not-owner') {
        throw new AppError(403, 'NOT_OWNER', '仅限主人账号访问');
      }
      throw new AppError(403, 'REAUTH_REQUIRED', '登录态已超过验证时效，请重新验证密码', {
        reauthUrl: opts.authGate.accountUrls.reauth(`${opts.publicBaseUrl}/`),
      });
    }
    return result.user.id;
  }

  router.post('/upload', opts.requireBearerOwner, upload.single('file'), async (req, res, next) => {
    try {
      const file = req.file;
      if (!file) {
        throw new AppError(400, 'BAD_REQUEST', '请使用 multipart/form-data 表单字段 "file" 上传文件');
      }

      const userId = req.authUser!.id;
      const session = opts.sessionManager.getOrCreate(userId);
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const uploadRequestId = typeof body.uploadRequestId === 'string' ? body.uploadRequestId.trim() : '';
      const explicitTarget = typeof body.target === 'string' ? body.target.trim().toLowerCase() : '';
      const explicitAutoShare =
        typeof body.autoShare === 'string'
          ? body.autoShare.toLowerCase() === 'true'
          : body.autoShare === true
            ? true
            : undefined;

      // Normalize UTF-8 originalname from multer latin1 decoding if needed
      let originalName = file.originalname || 'upload.bin';
      if (/[^\x00-\x7f]/.test(originalName) === false && originalName.includes('%')) {
        try {
          originalName = decodeURIComponent(originalName);
        } catch {
          // keep as is
        }
      }

      if (uploadRequestId) {
        const pendingReq = opts.sessionManager.getUploadRequest(session, uploadRequestId);
        if (!pendingReq) {
          throw new AppError(404, 'NOT_FOUND', `上传请求 ${uploadRequestId} 不存在`);
        }
        if (pendingReq.status !== 'pending') {
          throw new AppError(409, 'CONFLICT', `上传请求 ${uploadRequestId} 状态为 ${pendingReq.status}，无法重复提交`);
        }

        const autoShare = explicitAutoShare ?? pendingReq.autoShare;
        const uploaded = await opts.clawdropRelay.uploadFile({
          buffer: file.buffer,
          originalName,
          mimeType: file.mimetype || 'application/octet-stream',
          autoShare,
        });

        pendingReq.status = 'fulfilled';
        const cardItem = buildClawdropFileCardItem(uploaded as unknown as Record<string, unknown>, {
          userId,
          ticketSigner: opts.ticketSigner,
          clawdropOrigin: opts.clawdropOrigin,
          shareUrlOverride: uploaded.shareUrl,
        })!;

        const card: FileListCard = {
          type: 'file_list',
          id: `card_${crypto.randomUUID().slice(0, 12)}`,
          title: '已上传到 ClawDrop',
          site: 'clawdrop',
          total: 1,
          items: [cardItem],
          quickLink: {
            site: 'clawdrop',
            label: '前往 ClawDrop 查看',
            url: opts.clawdropOrigin,
          },
        };

        // Record uploaded file context into the active single session so follow-up AI turns know about it
        session.llmMessages.push({
          role: 'system',
          content: `[文件上传完成] 用户响应上传请求 ${uploadRequestId}，已将文件「${uploaded.originalName}」(id=${uploaded.id}, size=${uploaded.size} bytes) 上传至 ClawDrop${uploaded.shareUrl ? `，公开快传链接：${uploaded.shareUrl}` : ''}。`,
        });
        session.uiMessages.push({
          id: `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
          role: 'assistant',
          content: `已将 **${uploaded.originalName}** 自动上传到 ClawDrop。`,
          createdAt: new Date().toISOString(),
          cards: [card],
        });
        session.updatedAt = new Date().toISOString();

        sendOk(
          res,
          {
            mode: 'clawdrop',
            uploadRequestId,
            file: {
              id: uploaded.id,
              originalName: uploaded.originalName,
              size: uploaded.size,
              mimeType: uploaded.mimeType,
              uploadedAt: uploaded.uploadedAt,
              downloadUrl: cardItem.downloadUrl,
              previewUrl: cardItem.previewUrl,
              shareUrl: uploaded.shareUrl,
              siteUrl: opts.clawdropOrigin,
            },
            card,
          },
          201,
        );
        return;
      }

      if (explicitTarget === 'clawdrop') {
        const uploaded = await opts.clawdropRelay.uploadFile({
          buffer: file.buffer,
          originalName,
          mimeType: file.mimetype || 'application/octet-stream',
          autoShare: explicitAutoShare === true,
        });
        const cardItem = buildClawdropFileCardItem(uploaded as unknown as Record<string, unknown>, {
          userId,
          ticketSigner: opts.ticketSigner,
          clawdropOrigin: opts.clawdropOrigin,
          shareUrlOverride: uploaded.shareUrl,
        })!;
        const card: FileListCard = {
          type: 'file_list',
          id: `card_${crypto.randomUUID().slice(0, 12)}`,
          title: '已上传到 ClawDrop',
          site: 'clawdrop',
          total: 1,
          items: [cardItem],
          quickLink: {
            site: 'clawdrop',
            label: '前往 ClawDrop 查看',
            url: opts.clawdropOrigin,
          },
        };
        sendOk(
          res,
          {
            mode: 'clawdrop',
            file: {
              id: uploaded.id,
              originalName: uploaded.originalName,
              size: uploaded.size,
              mimeType: uploaded.mimeType,
              uploadedAt: uploaded.uploadedAt,
              downloadUrl: cardItem.downloadUrl,
              previewUrl: cardItem.previewUrl,
              shareUrl: uploaded.shareUrl,
              siteUrl: opts.clawdropOrigin,
            },
            card,
          },
          201,
        );
        return;
      }

      // Default: stage in current ephemeral single session for chat attachment
      const staged = opts.sessionManager.addStagedFile(session, {
        originalName,
        mimeType: file.mimetype || 'application/octet-stream',
        buffer: file.buffer,
      });
      const summary = opts.sessionManager.summarizeStagedFile(staged, userId, opts.ticketSigner);

      sendOk(
        res,
        {
          mode: 'stage',
          stagedFile: summary,
        },
        201,
      );
    } catch (err) {
      next(err);
    }
  });

  const handleClawdropProxy = (mode: 'download' | 'preview') => async (req: Request, res: Response, next: (e?: unknown) => void) => {
    try {
      const fileId = String(req.params.id || '').trim();
      if (!fileId) throw new AppError(400, 'BAD_REQUEST', '缺少文件 ID');
      authorizeFileDownload(req, 'clawdrop', fileId);

      const upstream = await opts.clawdropRelay.openFileStream(fileId, mode);
      res.status(upstream.status);
      for (const [k, v] of Object.entries(upstream.headers)) {
        res.setHeader(k, v);
      }
      res.setHeader('Cache-Control', 'private, no-store');

      const nodeStream = Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]);
      nodeStream.on('error', () => {
        if (!res.writableEnded) res.end();
      });
      nodeStream.pipe(res);
    } catch (err) {
      next(err);
    }
  };

  router.get('/clawdrop/:id/download', handleClawdropProxy('download'));
  router.get('/clawdrop/:id/preview', handleClawdropProxy('preview'));

  router.get('/staged/:fileId/download', (req, res, next) => {
    try {
      const fileId = String(req.params.fileId || '').trim();
      const userId = authorizeFileDownload(req, 'staged', fileId);
      const staged = opts.sessionManager.getStagedFile(userId, fileId);
      if (!staged) {
        throw new AppError(404, 'NOT_FOUND', '暂存文件不存在或会话已重置');
      }
      res.setHeader('Content-Type', staged.mimeType);
      res.setHeader('Content-Length', String(staged.size));
      res.setHeader('Content-Disposition', encodeContentDisposition('attachment', staged.originalName));
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(staged.buffer);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
