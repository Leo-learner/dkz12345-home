import { AppError } from '../errors.js';
import { streamAnthropic } from './protocols/anthropic.js';
import { streamGemini } from './protocols/gemini.js';
import { streamOpenAiCompatible } from './protocols/openai.js';
import type { LlmClient, LlmStreamChunk, LlmStreamRequest } from './types.js';

export class ProtocolLlmClient implements LlmClient {
  private readonly fetchImpl: typeof fetch;

  constructor(fetchImpl: typeof fetch = fetch) {
    this.fetchImpl = fetchImpl;
  }

  async *stream(req: LlmStreamRequest): AsyncGenerator<LlmStreamChunk, void, unknown> {
    switch (req.runtime.protocol) {
      case 'openai':
        yield* streamOpenAiCompatible(req, this.fetchImpl);
        return;
      case 'anthropic':
        yield* streamAnthropic(req, this.fetchImpl);
        return;
      case 'gemini':
        yield* streamGemini(req, this.fetchImpl);
        return;
      default:
        throw new AppError(500, 'INTERNAL_ERROR', `不支持的模型协议：${String(req.runtime.protocol)}`);
    }
  }
}
