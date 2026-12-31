import crypto from 'node:crypto';
import { AppError } from '../../errors.js';
import type { ReasoningEffort } from '../../types.js';
import { parseSseStream } from '../sse.js';
import type { LlmMessage, LlmStreamChunk, LlmStreamRequest, LlmToolCall } from '../types.js';

const GEMINI_THINKING_BUDGET: Record<ReasoningEffort, number> = {
  off: 0,
  low: 2048,
  medium: 8192,
  high: 16384,
};

/**
 * Gemini rejects `$schema`, `additionalProperties`, `const`, and union type arrays like `["integer", "null"]`.
 */
export function sanitizeGeminiSchema(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return { type: 'OBJECT', properties: {} };
  }
  const src = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  if (typeof src.description === 'string') {
    out.description = src.description;
  }

  if (Array.isArray(src.type)) {
    const types = src.type.filter((t): t is string => typeof t === 'string');
    const nonNull = types.filter((t) => t !== 'null');
    if (types.includes('null')) out.nullable = true;
    out.type = (nonNull[0] || 'string').toUpperCase();
  } else if (typeof src.type === 'string') {
    out.type = src.type.toUpperCase();
  } else if (src.properties) {
    out.type = 'OBJECT';
  } else {
    out.type = 'STRING';
  }

  if (Array.isArray(src.enum)) {
    out.enum = src.enum.filter((v) => v !== null && v !== undefined).map((v) => String(v));
  } else if (src.const !== undefined && src.const !== null) {
    out.enum = [String(src.const)];
  }

  if (out.type === 'OBJECT') {
    const props: Record<string, unknown> = {};
    if (src.properties && typeof src.properties === 'object' && !Array.isArray(src.properties)) {
      for (const [k, v] of Object.entries(src.properties as Record<string, unknown>)) {
        props[k] = sanitizeGeminiSchema(v);
      }
    }
    out.properties = props;
    if (Array.isArray(src.required) && src.required.length > 0) {
      out.required = src.required.filter((r): r is string => typeof r === 'string');
    }
  } else if (out.type === 'ARRAY') {
    out.items = src.items ? sanitizeGeminiSchema(src.items) : { type: 'STRING' };
  }

  return out;
}

function toGeminiContents(messages: LlmMessage[]): Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> {
  const out: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];

  const pushParts = (role: 'user' | 'model', parts: Array<Record<string, unknown>>) => {
    if (parts.length === 0) return;
    const prev = out[out.length - 1];
    if (prev && prev.role === role) {
      prev.parts.push(...parts);
    } else {
      out.push({ role, parts: [...parts] });
    }
  };

  for (const msg of messages) {
    if (msg.role === 'system') {
      pushParts('user', [{ text: `[System Notice]\n${msg.content}` }]);
    } else if (msg.role === 'user') {
      pushParts('user', [{ text: msg.content }]);
    } else if (msg.role === 'assistant') {
      const parts: Array<Record<string, unknown>> = [];
      if (msg.content) parts.push({ text: msg.content });
      if (msg.toolCalls) {
        for (const tc of msg.toolCalls) {
          parts.push({
            functionCall: {
              name: tc.name,
              args: tc.arguments ?? {},
            },
          });
        }
      }
      pushParts('model', parts);
    } else if (msg.role === 'tool') {
      let responseObj: Record<string, unknown>;
      try {
        const parsed = JSON.parse(msg.content);
        responseObj =
          parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : { result: parsed };
      } catch {
        responseObj = { result: msg.content };
      }
      pushParts('user', [
        {
          functionResponse: {
            name: msg.toolName,
            response: responseObj,
          },
        },
      ]);
    }
  }

  return out;
}

export async function* streamGemini(
  req: LlmStreamRequest,
  fetchImpl: typeof fetch = fetch,
): AsyncGenerator<LlmStreamChunk, void, unknown> {
  const { runtime } = req;
  const base = runtime.baseUrl.replace(/\/+$/, '');
  const modelPath = runtime.modelId.startsWith('models/') ? runtime.modelId : `models/${runtime.modelId}`;
  const endpoint = `${base}/v1beta/${modelPath}:streamGenerateContent?alt=sse`;

  const thinkingBudget = GEMINI_THINKING_BUDGET[runtime.reasoningEffort] ?? 0;
  const generationConfig: Record<string, unknown> = {
    thinkingConfig: {
      thinkingBudget,
      includeThoughts: thinkingBudget > 0,
    },
  };
  if (req.maxTokens) {
    generationConfig.maxOutputTokens = req.maxTokens;
  }

  const body: Record<string, unknown> = {
    contents: toGeminiContents(req.messages),
    generationConfig,
  };
  if (req.systemPrompt.trim()) {
    body.systemInstruction = { parts: [{ text: req.systemPrompt }] };
  }
  if (req.tools.length > 0) {
    body.tools = [
      {
        functionDeclarations: req.tools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: sanitizeGeminiSchema(t.parameters),
        })),
      },
    ];
  }

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': runtime.apiKey,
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
      `Gemini 接口 (${runtime.providerLabel}) 返回 HTTP ${response.status}：${errText.slice(0, 300)}`,
    );
  }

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

    const usageMeta = payload.usageMetadata as Record<string, unknown> | undefined;
    if (usageMeta) {
      const inputTokens = Number(usageMeta.promptTokenCount ?? 0);
      const outputTokens = Number(usageMeta.candidatesTokenCount ?? 0);
      const totalTokens = Number(usageMeta.totalTokenCount ?? inputTokens + outputTokens);
      if (totalTokens > 0 || inputTokens > 0 || outputTokens > 0) {
        yield { type: 'usage', usage: { inputTokens, outputTokens, totalTokens } };
      }
    }

    const candidates = Array.isArray(payload.candidates)
      ? (payload.candidates as Array<Record<string, unknown>>)
      : [];
    const candidate = candidates[0];
    if (!candidate) continue;

    if (typeof candidate.finishReason === 'string' && candidate.finishReason) {
      finishReason = candidate.finishReason;
    }

    const content = candidate.content as Record<string, unknown> | undefined;
    const parts = Array.isArray(content?.parts) ? (content!.parts as Array<Record<string, unknown>>) : [];

    for (const part of parts) {
      if (typeof part.text === 'string' && part.text) {
        if (part.thought === true) {
          yield { type: 'reasoning_delta', delta: part.text };
        } else {
          yield { type: 'text_delta', delta: part.text };
        }
      }
      if (part.functionCall && typeof part.functionCall === 'object') {
        const fc = part.functionCall as Record<string, unknown>;
        const name = String(fc.name || '');
        if (name) {
          const args =
            fc.args && typeof fc.args === 'object' && !Array.isArray(fc.args)
              ? (fc.args as Record<string, unknown>)
              : {};
          const toolCall: LlmToolCall = {
            id: typeof fc.id === 'string' && fc.id ? fc.id : `gemini_call_${crypto.randomUUID().slice(0, 12)}`,
            name,
            arguments: args,
          };
          yield { type: 'tool_call', toolCall };
        }
      }
    }
  }

  yield { type: 'done', finishReason };
}
