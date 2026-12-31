import crypto from 'node:crypto';
import type { OwnerJwtSigner } from '../auth/signer.js';
import { AppError } from '../errors.js';
import { extractStructuredPayload } from '../mcp/catalog.js';
import type { McpClient } from '../mcp/client.js';

export interface UploadedClawdropFile {
  id: string;
  originalName: string;
  size: number;
  mimeType: string;
  uploadedAt: string;
  shareUrl: string | null;
}

export interface ClawdropRelayStream {
  status: number;
  headers: Record<string, string>;
  body: ReadableStream<Uint8Array>;
}

function sanitizeFilename(name: string): string {
  const cleaned = name.replace(/[\r\n"\\/]/g, '_').trim();
  return cleaned || 'upload.bin';
}

function isTextMime(mimeType: string, fileName: string): boolean {
  if (/^(text\/|application\/(json|xml|javascript|x-yaml|yaml))/i.test(mimeType)) return true;
  return /\.(txt|md|markdown|json|ya?ml|csv|log|ts|tsx|js|jsx|py|sh|html|css|xml|sql)$/i.test(fileName);
}

export class ClawdropRelay {
  private readonly baseUrl: string;
  private readonly origin: string;
  private readonly signer: OwnerJwtSigner | null;
  private readonly mcpClient: McpClient;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: {
    baseUrl: string;
    origin: string;
    signer: OwnerJwtSigner | null;
    mcpClient: McpClient;
    fetchImpl?: typeof fetch;
  }) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.origin = opts.origin.replace(/\/+$/, '');
    this.signer = opts.signer;
    this.mcpClient = opts.mcpClient;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private authHeaders(): Record<string, string> {
    if (!this.signer) {
      throw new AppError(
        503,
        'UPSTREAM_CLAWDROP_ERROR',
        '未配置 ClawDrop 直连签名私钥 (DKZ_AUTH_PRIVATE_KEY)，无法直连上传或下载二进制文件',
      );
    }
    return {
      Authorization: `Bearer ${this.signer.mint(this.origin)}`,
    };
  }

  async uploadFile(opts: {
    buffer: Buffer;
    originalName: string;
    mimeType: string;
    autoShare?: boolean;
  }): Promise<UploadedClawdropFile> {
    const safeName = sanitizeFilename(opts.originalName);
    const mimeType = opts.mimeType || 'application/octet-stream';

    // Primary path: direct binary/text multipart upload to ClawDrop
    if (this.signer) {
      const boundary = `----dkzhome${crypto.randomBytes(12).toString('hex')}`;
      const headerPart = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
        'utf8',
      );
      const tailPart = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
      const body = Buffer.concat([headerPart, opts.buffer, tailPart]);

      const res = await this.fetchImpl(`${this.baseUrl}/api/files`, {
        method: 'POST',
        headers: {
          ...this.authHeaders(),
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
        },
        body,
      });

      const rawText = await res.text().catch(() => '');
      let parsed: Record<string, unknown> = {};
      try {
        parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
      } catch {
        parsed = {};
      }

      if (!res.ok) {
        throw new AppError(
          502,
          'UPSTREAM_CLAWDROP_ERROR',
          `上传到 ClawDrop 失败 (HTTP ${res.status})：${String(parsed.error || rawText).slice(0, 240)}`,
        );
      }

      const fileObj = (parsed.file && typeof parsed.file === 'object' ? parsed.file : parsed) as Record<string, unknown>;
      const id = String(fileObj.id || '').trim();
      if (!id) {
        throw new AppError(502, 'UPSTREAM_CLAWDROP_ERROR', 'ClawDrop 未返回有效的文件 ID');
      }

      let shareUrl: string | null = null;
      if (opts.autoShare) {
        shareUrl = await this.tryCreateQuickShareDirect(id);
      }

      return {
        id,
        originalName: String(fileObj.originalName || safeName),
        size: Number(fileObj.size ?? opts.buffer.length),
        mimeType: String(fileObj.mimeType || mimeType),
        uploadedAt: typeof fileObj.uploadedAt === 'string' ? fileObj.uploadedAt : new Date().toISOString(),
        shareUrl,
      };
    }

    // Fallback path: text-only upload via dkz-hub MCP when direct signing key is not configured
    if (this.mcpClient.isConfigured() && isTextMime(mimeType, safeName) && opts.buffer.length <= 2 * 1024 * 1024) {
      const result = await this.mcpClient.callTool('clawdrop_manage_file', {
        action: 'upload_text_file',
        fileName: safeName,
        content: opts.buffer.toString('utf8'),
        mimeType,
      });
      if (result.isError) {
        throw new AppError(502, 'UPSTREAM_CLAWDROP_ERROR', result.content[0]?.text || '通过 MCP 上传文本文件失败');
      }
      const data = extractStructuredPayload(result) || {};
      const fileObj = (data.file && typeof data.file === 'object' ? data.file : data) as Record<string, unknown>;
      const id = String(fileObj.id || '').trim();
      if (!id) {
        throw new AppError(502, 'UPSTREAM_CLAWDROP_ERROR', 'MCP 上传成功但未返回文件 ID');
      }

      let shareUrl: string | null = null;
      if (opts.autoShare) {
        try {
          const shareRes = await this.mcpClient.callTool('clawdrop_share', {
            action: 'quick_share',
            id,
          });
          const shareData = extractStructuredPayload(shareRes);
          const shareObj = (
            shareData?.share && typeof shareData.share === 'object' ? shareData.share : shareData
          ) as Record<string, unknown> | null;
          if (typeof shareObj?.url === 'string') shareUrl = shareObj.url;
          else if (typeof shareObj?.token === 'string') shareUrl = `${this.origin}/s/${shareObj.token}`;
        } catch {
          // non-fatal
        }
      }

      return {
        id,
        originalName: String(fileObj.originalName || safeName),
        size: Number(fileObj.size ?? opts.buffer.length),
        mimeType: String(fileObj.mimeType || mimeType),
        uploadedAt: typeof fileObj.uploadedAt === 'string' ? fileObj.uploadedAt : new Date().toISOString(),
        shareUrl,
      };
    }

    throw new AppError(
      503,
      'UPSTREAM_CLAWDROP_ERROR',
      '无法上传二进制文件到 ClawDrop：服务端未配置 DKZ_AUTH_PRIVATE_KEY 直连中转（纯文本文件可通过 MCP 兜底）。',
    );
  }

  private async tryCreateQuickShareDirect(fileId: string): Promise<string | null> {
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/files/${encodeURIComponent(fileId)}/quick-share`, {
        method: 'POST',
        headers: this.authHeaders(),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as Record<string, unknown>;
      const share = (data.share && typeof data.share === 'object' ? data.share : data) as Record<string, unknown>;
      if (typeof share.url === 'string') return share.url;
      if (typeof share.shareUrl === 'string') return share.shareUrl;
      if (typeof share.token === 'string') return `${this.origin}/s/${share.token}`;
      return null;
    } catch {
      return null;
    }
  }

  async openFileStream(fileId: string, mode: 'download' | 'preview'): Promise<ClawdropRelayStream> {
    const endpoint = `${this.baseUrl}/api/files/${encodeURIComponent(fileId)}/${mode}`;
    const res = await this.fetchImpl(endpoint, {
      method: 'GET',
      headers: this.authHeaders(),
    });

    if (res.status === 404) {
      throw new AppError(404, 'NOT_FOUND', 'ClawDrop 文件不存在');
    }
    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => '');
      throw new AppError(
        502,
        'UPSTREAM_CLAWDROP_ERROR',
        `从 ClawDrop 读取文件失败 (HTTP ${res.status})：${errText.slice(0, 200)}`,
      );
    }

    const headers: Record<string, string> = {};
    for (const h of ['content-type', 'content-length', 'content-disposition', 'etag', 'last-modified']) {
      const v = res.headers.get(h);
      if (v) headers[h] = v;
    }
    return {
      status: res.status,
      headers,
      body: res.body,
    };
  }
}
