import type { RuntimeModelConfig } from '../types.js';

export interface LlmToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export type LlmMessage =
  | {
      role: 'system';
      content: string;
    }
  | {
      role: 'user';
      content: string;
    }
  | {
      role: 'assistant';
      content: string;
      reasoning?: string;
      toolCalls?: LlmToolCall[];
    }
  | {
      role: 'tool';
      toolCallId: string;
      toolName: string;
      content: string;
      isError?: boolean;
    };

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export type LlmStreamChunk =
  | { type: 'text_delta'; delta: string }
  | { type: 'reasoning_delta'; delta: string }
  | { type: 'tool_call'; toolCall: LlmToolCall }
  | { type: 'usage'; usage: LlmUsage }
  | { type: 'done'; finishReason?: string };

export interface LlmStreamRequest {
  runtime: RuntimeModelConfig;
  systemPrompt: string;
  messages: LlmMessage[];
  tools: LlmToolDefinition[];
  maxTokens?: number;
  signal?: AbortSignal;
  sessionId?: string;
}

export interface LlmClient {
  stream(req: LlmStreamRequest): AsyncGenerator<LlmStreamChunk, void, unknown>;
}
