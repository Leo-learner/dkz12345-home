import crypto from 'node:crypto';
import { AppError } from '../../errors.js';
import type { ReasoningEffort } from '../../types.js';
import { parseSseStream } from '../sse.js';
import type { LlmMessage, LlmStreamChunk, LlmStreamRequest, LlmToolCall } from '../types.js';

const ANTHROPIC_THINKING_BUDGET: Record<ReasoningEffort, number> = {
  off: 0,
  low: 2048,
  medium: 8192,
  high: 16384,
};

function toAnthropicMessages(messages: LlmMessage[]): Array<{ role: 'user' | 'assistant'; content: unknown }> {
  const out: Array<{ role: 'user' | 'assistant'; content: Array<Record<string, unknown>> }> = [];

  const pushBlocks = (role: 'user' | 'assistant', blocks: Array<Record<string, unknown>>) => {
    if (blocks.length === 0) return;
    const prev = out[out.length - 1];
    if (prev && prev.role === role) {
      prev.content.push(...blocks);
    } else {
      out.push({ role, content: [...blocks] });
    }
  };

  for (const msg of messages) {
    if (msg.role === 'system') {
      pushBlocks('user', [{ type: 'text', text: `[System Notice]\n${msg.content}` }]);
    } else if (msg.role === 'user') {
      pushBlocks('user', [{ type: 'text', text: msg.content }]);
    } else if (msg.role === 'assistant') {
      const blocks: Array<Record<string, unknown>> = [];
      if (msg.content) {
        blocks.push({ type: 'text', text: msg.content });
      }
      if (msg.toolCalls) {
        for (const tc of msg.toolCalls) {
          blocks.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.name,
            input: tc.arguments ?? {},
          });
        }
      }
      if (blocks.length === 0) {
        blocks.push({ type: 'text', text: '' });
      }
      pushBlocks('assistant', blocks);
    } else if (msg.role === 'tool') {
      pushBlocks('user', [
        {
          type: 'tool_result',
          tool_use_id: msg.toolCallId,
          content: msg.content,
          ...(msg.isError ? { is_error: true } : {}),
        },
      ]);
    }
  }

  return out;
}

function safeParseJsonObject(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { value: parsed };
  } catch {
    return { _raw: raw };
  }
}

export async function* streamAnthropic(
  req: LlmStreamRequest,
  fetchImpl: typeof fetch = fetch,
): AsyncGenerator<LlmStreamChunk, void, unknown> {
  const { runtime } = req;
  const base = runtime.baseUrl.replace(/\/+$/, '');
  const endpoint = base.endsWith('/v1') ? `${base}/messages` : `${base}/v1/messages`;

  const thinkingBudget = ANTHROPIC_THINKING_BUDGET[runtime.reasoningEffort] ?? 0;
  const baseMaxTokens = req.maxTokens ?? 4096;
  const maxTokens = thinkingBudget > 0 ? Math.max(baseMaxTokens, thinkingBudget + 4096) : baseMaxTokens;

  const body: Record<string, unknown> = {
    model: runtime.modelId,
    max_tokens: maxTokens,
    stream: true,
    messages: toAnthropicMessages(req.messages),
  };

  if (req.systemPrompt.trim()) {
    body.system = req.systemPrompt;
  }
  if (req.tools.length > 0) {
    body.tools = req.tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.parameters,
    }));
  }
  if (thinkingBudget > 0) {
    body.thinking = {
      type: 'enabled',
      budget_tokens: thinkingBudget,
    };
  }

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': runtime.apiKey,
      'anthropic-version': '2023-06-01',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(body),
    signal: req.signal,
  });

  if (!response.ok || !response.body) {
    const errText = await response.text().catch(() => '');
    throw new AppError(
      502,
      'UPSTREAM_LLM_ERROR',
      `Anthropic 接口 (${runtime.providerLabel}) 返回 HTTP ${response.status}：${errText.slice(0, 300)}`,
    );
  }

  const activeToolBlocks = new Map<number, { id: string; name: string; inputJson: string }>();
  let inputTokens = 0;
  let outputTokens = 0;
  let finishReason: string | undefined;

  for await (const evt of parseSseStream(response.body)) {
    const raw = evt.data.trim();
    if (!raw) continue;
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      continue;
    }

    const type = String(payload.type || evt.event || '');
    if (type === 'message_start') {
      const msg = payload.message as Record<string, unknown> | undefined;
      const usage = msg?.usage as Record<string, unknown> | undefined;
      if (usage) {
        inputTokens = Number(usage.input_tokens ?? 0);
      }
    } else if (type === 'content_block_start') {
      const idx = Number(payload.index ?? 0);
      const block = payload.content_block as Record<string, unknown> | undefined;
      if (block?.type === 'tool_use') {
        activeToolBlocks.set(idx, {
          id: typeof block.id === 'string' && block.id ? block.id : `toolu_${crypto.randomUUID().slice(0, 12)}`,
          name: String(block.name || ''),
          inputJson: '',
        });
      }
    } else if (type === 'content_block_delta') {
      const idx = Number(payload.index ?? 0);
      const delta = payload.delta as Record<string, unknown> | undefined;
      if (!delta) continue;
      if (delta.type === 'text_delta' && typeof delta.text === 'string' && delta.text) {
        yield { type: 'text_delta', delta: delta.text };
      } else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string' && delta.thinking) {
        yield { type: 'reasoning_delta', delta: delta.thinking };
      } else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
        const block = activeToolBlocks.get(idx);
        if (block) block.inputJson += delta.partial_json;
      }
    } else if (type === 'content_block_stop') {
      const idx = Number(payload.index ?? 0);
      const block = activeToolBlocks.get(idx);
      if (block && block.name) {
        const toolCall: LlmToolCall = {
          id: block.id,
          name: block.name,
          arguments: safeParseJsonObject(block.inputJson),
        };
        yield { type: 'tool_call', toolCall };
        activeToolBlocks.delete(idx);
      }
    } else if (type === 'message_delta') {
      const delta = payload.delta as Record<string, unknown> | undefined;
      if (typeof delta?.stop_reason === 'string') {
        finishReason = delta.stop_reason;
      }
      const usage = payload.usage as Record<string, unknown> | undefined;
      if (usage) {
        outputTokens = Number(usage.output_tokens ?? outputTokens);
      }
    } else if (type === 'error') {
      const err = payload.error as Record<string, unknown> | undefined;
      throw new AppError(
        502,
        'UPSTREAM_LLM_ERROR',
        `Anthropic 流式响应错误：${String(err?.message || JSON.stringify(payload)).slice(0, 300)}`,
      );
    }
  }

  if (inputTokens > 0 || outputTokens > 0) {
    yield {
      type: 'usage',
      usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
    };
  }
  yield { type: 'done', finishReason };
}
