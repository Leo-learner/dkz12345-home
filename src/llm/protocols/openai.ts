import crypto from 'node:crypto';
import { AppError } from '../../errors.js';
import { parseSseStream } from '../sse.js';
import type { LlmMessage, LlmStreamChunk, LlmStreamRequest, LlmToolCall } from '../types.js';

function shouldIncludeReasoningEffort(providerId: string, modelId: string, effort: string): boolean {
  if (effort === 'off') return false;
  if (providerId === 'deepseek') {
    // DeepSeek official API does not accept `reasoning_effort` (deepseek-reasoner enables thinking automatically).
    return false;
  }
  if (providerId === 'openai') {
    return /^(o1|o3|o4|gpt-5)/i.test(modelId);
  }
  // OpenRouter / OpenCode / custom OpenAI-compatible gateways
  return true;
}

function toOpenAiMessages(systemPrompt: string, messages: LlmMessage[]): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  if (systemPrompt.trim()) {
    out.push({ role: 'system', content: systemPrompt });
  }
  for (const msg of messages) {
    if (msg.role === 'system') {
      out.push({ role: 'system', content: msg.content });
    } else if (msg.role === 'user') {
      out.push({ role: 'user', content: msg.content });
    } else if (msg.role === 'assistant') {
      const entry: Record<string, unknown> = {
        role: 'assistant',
        content: msg.content || null,
      };
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        entry.tool_calls = msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.arguments ?? {}),
          },
        }));
      }
      out.push(entry);
    } else if (msg.role === 'tool') {
      out.push({
        role: 'tool',
        tool_call_id: msg.toolCallId,
        content: msg.content,
      });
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

export async function* streamOpenAiCompatible(
  req: LlmStreamRequest,
  fetchImpl: typeof fetch = fetch,
): AsyncGenerator<LlmStreamChunk, void, unknown> {
  const { runtime } = req;
  const endpoint = `${runtime.baseUrl.replace(/\/+$/, '')}/chat/completions`;

  const buildPayload = (includeReasoningEffort: boolean, includeStreamOptions: boolean): Record<string, unknown> => {
    const body: Record<string, unknown> = {
      model: runtime.modelId,
      messages: toOpenAiMessages(req.systemPrompt, req.messages),
      stream: true,
    };
    if (includeStreamOptions) {
      body.stream_options = { include_usage: true };
    }
    if (req.maxTokens) {
      body.max_tokens = req.maxTokens;
    }
    if (req.tools.length > 0) {
      body.tools = req.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
      body.tool_choice = 'auto';
    }
    if (includeReasoningEffort) {
      body.reasoning_effort = runtime.reasoningEffort;
    }
    return body;
  };

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${runtime.apiKey}`,
    Accept: 'text/event-stream',
  };
  if (runtime.providerId === 'openrouter') {
    headers['HTTP-Referer'] = 'https://dkz12345.com';
    headers['X-Title'] = 'dkz12345 Portal';
  }
  if (runtime.providerId === 'opencode') {
    headers['User-Agent'] = 'dkz12345-home/2.0.0';
    headers['x-opencode-session'] = req.sessionId || 'dkz12345-home-default';
  }

  let useReasoning = shouldIncludeReasoningEffort(runtime.providerId, runtime.modelId, runtime.reasoningEffort);
  let useStreamOpts = true;

  let response = await fetchImpl(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(buildPayload(useReasoning, useStreamOpts)),
    signal: req.signal,
  });

  // Graceful fallback if an OpenAI-compatible proxy rejects reasoning_effort or stream_options
  if (response.status === 400 && (useReasoning || useStreamOpts)) {
    const errText = await response.text().catch(() => '');
    const lower = errText.toLowerCase();
    const retryNoReasoning = useReasoning && lower.includes('reasoning_effort');
    const retryNoStreamOpts = useStreamOpts && lower.includes('stream_options');
    if (retryNoReasoning || retryNoStreamOpts) {
      if (retryNoReasoning) useReasoning = false;
      if (retryNoStreamOpts) useStreamOpts = false;
      response = await fetchImpl(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(buildPayload(useReasoning, useStreamOpts)),
        signal: req.signal,
      });
    } else {
      throw new AppError(502, 'UPSTREAM_LLM_ERROR', `上游模型接口返回 400：${errText.slice(0, 300)}`);
    }
  }

  if (!response.ok || !response.body) {
    const errText = await response.text().catch(() => '');
    throw new AppError(
      502,
      'UPSTREAM_LLM_ERROR',
      `上游模型接口 (${runtime.providerLabel}) 返回 HTTP ${response.status}：${errText.slice(0, 300)}`,
    );
  }

  const toolCallsByIndex = new Map<number, { id: string; name: string; argsRaw: string }>();
  let finishReason: string | undefined;

  for await (const evt of parseSseStream(response.body)) {
    const data = evt.data.trim();
    if (!data || data === '[DONE]') continue;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(data) as Record<string, unknown>;
    } catch {
      continue;
    }

    const usage = parsed.usage as Record<string, unknown> | undefined;
    if (usage && typeof usage === 'object') {
      const inputTokens = Number(usage.prompt_tokens ?? usage.input_tokens ?? 0);
      const outputTokens = Number(usage.completion_tokens ?? usage.output_tokens ?? 0);
      const totalTokens = Number(usage.total_tokens ?? inputTokens + outputTokens);
      if (totalTokens > 0 || inputTokens > 0 || outputTokens > 0) {
        yield {
          type: 'usage',
          usage: { inputTokens, outputTokens, totalTokens },
        };
      }
    }

    const choices = Array.isArray(parsed.choices) ? (parsed.choices as Array<Record<string, unknown>>) : [];
    const choice = choices[0];
    if (!choice) continue;

    if (typeof choice.finish_reason === 'string' && choice.finish_reason) {
      finishReason = choice.finish_reason;
    }

    const delta = (choice.delta && typeof choice.delta === 'object' ? choice.delta : {}) as Record<string, unknown>;

    const reasoningDelta =
      typeof delta.reasoning_content === 'string'
        ? delta.reasoning_content
        : typeof delta.reasoning === 'string'
          ? delta.reasoning
          : '';
    if (reasoningDelta) {
      yield { type: 'reasoning_delta', delta: reasoningDelta };
    }

    if (typeof delta.content === 'string' && delta.content) {
      yield { type: 'text_delta', delta: delta.content };
    }

    if (Array.isArray(delta.tool_calls)) {
      for (const rawTc of delta.tool_calls as Array<Record<string, unknown>>) {
        const idx = typeof rawTc.index === 'number' ? rawTc.index : 0;
        const acc = toolCallsByIndex.get(idx) ?? {
          id: typeof rawTc.id === 'string' && rawTc.id ? rawTc.id : `call_${crypto.randomUUID().slice(0, 12)}`,
          name: '',
          argsRaw: '',
        };
        if (typeof rawTc.id === 'string' && rawTc.id) acc.id = rawTc.id;
        const fn = rawTc.function as Record<string, unknown> | undefined;
        if (fn && typeof fn === 'object') {
          if (typeof fn.name === 'string' && fn.name) acc.name += fn.name;
          if (typeof fn.arguments === 'string' && fn.arguments) acc.argsRaw += fn.arguments;
        }
        toolCallsByIndex.set(idx, acc);
      }
    }
  }

  for (const idx of [...toolCallsByIndex.keys()].sort((a, b) => a - b)) {
    const tc = toolCallsByIndex.get(idx)!;
    if (!tc.name) continue;
    const toolCall: LlmToolCall = {
      id: tc.id,
      name: tc.name,
      arguments: safeParseJsonObject(tc.argsRaw),
    };
    yield { type: 'tool_call', toolCall };
  }

  yield { type: 'done', finishReason };
}
