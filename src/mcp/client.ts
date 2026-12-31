import { AppError } from '../errors.js';
import { parseSseStream } from '../llm/sse.js';
import type { McpCallResult, McpToolAnnotation, McpToolDef } from '../types.js';
import { COMPACT_TOOL_META, inferSiteFromToolName } from './catalog.js';

export interface McpClient {
  isConfigured(): boolean;
  getEndpointUrl(): string;
  getCachedToolCount(): number;
  listTools(forceRefresh?: boolean): Promise<McpToolDef[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult>;
}

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number | string;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string; data?: unknown };
}

export class HttpMcpClient implements McpClient {
  private readonly url: string;
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;
  private readonly cacheTtlMs: number;
  private reqCounter = 1;
  private cachedTools: McpToolDef[] | null = null;
  private cachedAt = 0;

  constructor(opts: {
    url: string;
    token: string;
    fetchImpl?: typeof fetch;
    cacheTtlMs?: number;
  }) {
    this.url = opts.url.replace(/\/+$/, '');
    this.token = opts.token.trim();
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.cacheTtlMs = opts.cacheTtlMs ?? 5 * 60_000;
  }

  isConfigured(): boolean {
    return Boolean(this.url && this.token);
  }

  getEndpointUrl(): string {
    return this.url;
  }

  getCachedToolCount(): number {
    return this.cachedTools?.length ?? 0;
  }

  private async rpc(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!this.isConfigured()) {
      throw new AppError(503, 'MCP_NOT_CONFIGURED', '服务端尚未配置 DKZ_MCP_TOKEN，无法连接 dkz-hub MCP 网关');
    }

    const id = this.reqCounter++;
    const response = await this.fetchImpl(this.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id,
        method,
        params,
      }),
    });

    if (response.status === 401 || response.status === 403) {
      throw new AppError(502, 'UPSTREAM_MCP_ERROR', `dkz-hub MCP 鉴权失败 (HTTP ${response.status})`);
    }
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new AppError(502, 'UPSTREAM_MCP_ERROR', `dkz-hub MCP 返回 HTTP ${response.status}：${errText.slice(0, 300)}`);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    let rpcPayload: JsonRpcResponse | null = null;

    if (contentType.includes('text/event-stream') && response.body) {
      for await (const evt of parseSseStream(response.body)) {
        const raw = evt.data.trim();
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as JsonRpcResponse;
          if (parsed.id === id || parsed.result || parsed.error) {
            rpcPayload = parsed;
          }
        } catch {
          // ignore non-JSON SSE comments
        }
      }
    } else {
      rpcPayload = (await response.json()) as JsonRpcResponse;
    }

    if (!rpcPayload) {
      throw new AppError(502, 'UPSTREAM_MCP_ERROR', `dkz-hub MCP 未返回有效的 JSON-RPC 响应 (${method})`);
    }
    if (rpcPayload.error) {
      throw new AppError(
        502,
        'UPSTREAM_MCP_ERROR',
        `MCP ${method} 失败：${rpcPayload.error.message || 'Unknown error'}`,
        { rpcCode: rpcPayload.error.code },
      );
    }
    return rpcPayload.result ?? {};
  }

  async listTools(forceRefresh = false): Promise<McpToolDef[]> {
    if (!forceRefresh && this.cachedTools && Date.now() - this.cachedAt < this.cacheTtlMs) {
      return this.cachedTools;
    }

    const result = await this.rpc('tools/list', {});
    const rawTools = Array.isArray(result.tools) ? (result.tools as Array<Record<string, unknown>>) : [];

    const tools: McpToolDef[] = rawTools
      .filter((t) => typeof t.name === 'string' && t.name.length > 0)
      .map((t) => {
        const name = String(t.name);
        const annotations =
          t.annotations && typeof t.annotations === 'object' ? (t.annotations as McpToolAnnotation) : undefined;
        const fallback = COMPACT_TOOL_META[name];

        // Fail closed: if neither annotation nor fallback says read-only, require user confirmation!
        let requiresWrite: boolean;
        if (typeof annotations?.readOnlyHint === 'boolean') {
          requiresWrite = !annotations.readOnlyHint;
        } else if (fallback) {
          requiresWrite = fallback.requiresWrite;
        } else {
          requiresWrite = true;
        }

        const destructive =
          annotations?.destructiveHint === true || fallback?.destructive === true;

        const inputSchema =
          t.inputSchema && typeof t.inputSchema === 'object'
            ? (t.inputSchema as Record<string, unknown>)
            : { type: 'object', properties: {} };

        return {
          name,
          description: String(t.description || ''),
          inputSchema,
          ...(annotations ? { annotations } : {}),
          site: inferSiteFromToolName(name),
          requiresWrite,
          destructive,
        };
      });

    this.cachedTools = tools;
    this.cachedAt = Date.now();
    return tools;
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    const result = await this.rpc('tools/call', {
      name,
      arguments: args,
    });

    const content = Array.isArray(result.content)
      ? (result.content as Array<{ type: string; text?: string }>)
      : [];
    const structuredContent =
      result.structuredContent && typeof result.structuredContent === 'object'
        ? (result.structuredContent as Record<string, unknown>)
        : undefined;

    return {
      content,
      ...(structuredContent ? { structuredContent } : {}),
      isError: result.isError === true,
    };
  }
}
