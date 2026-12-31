import type { LlmClient, LlmMessage } from '../llm/types.js';
import type { ContextMode, RuntimeModelConfig } from '../types.js';

/**
 * CJK-aware heuristic token estimator (no external tokenizer binary required).
 * - CJK ideographs / full-width punctuation: ~0.7 tokens per char
 * - ASCII / Latin / digits / JSON syntax: ~0.25 tokens per char
 */
export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  let cjkCount = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount++;
    }
  }
  const otherCount = text.length - cjkCount;
  return Math.ceil(cjkCount * 0.72 + otherCount / 3.8);
}

export function estimateMessageTokens(msg: LlmMessage): number {
  let tokens = 6; // role + framing overhead
  if (msg.role === 'system' || msg.role === 'user') {
    tokens += estimateTextTokens(msg.content);
  } else if (msg.role === 'assistant') {
    tokens += estimateTextTokens(msg.content);
    if (msg.toolCalls && msg.toolCalls.length > 0) {
      for (const tc of msg.toolCalls) {
        tokens += 10 + estimateTextTokens(tc.name) + estimateTextTokens(JSON.stringify(tc.arguments ?? {}));
      }
    }
  } else if (msg.role === 'tool') {
    tokens += 8 + estimateTextTokens(msg.toolName) + estimateTextTokens(msg.content);
  }
  return tokens;
}

export function estimateContextTokens(systemPrompt: string, messages: LlmMessage[]): number {
  let total = estimateTextTokens(systemPrompt) + 12;
  for (const m of messages) {
    total += estimateMessageTokens(m);
  }
  return total;
}

/**
 * Groups messages into atomic blocks so assistant toolCalls and their matching
 * tool results are never split across a compaction boundary.
 */
export function groupAtomicBlocks(messages: LlmMessage[]): LlmMessage[][] {
  const blocks: LlmMessage[][] = [];
  let i = 0;
  while (i < messages.length) {
    const msg = messages[i];
    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      const group: LlmMessage[] = [msg];
      i++;
      while (i < messages.length && messages[i].role === 'tool') {
        group.push(messages[i]);
        i++;
      }
      blocks.push(group);
    } else {
      blocks.push([msg]);
      i++;
    }
  }
  return blocks;
}

export function buildExtractiveSummary(messages: LlmMessage[], maxChars = 4000): string {
  const lines: string[] = [];
  let totalChars = 0;

  for (const msg of messages) {
    let line = '';
    if (msg.role === 'user') {
      line = `- 用户: ${msg.content.replace(/\s+/g, ' ').slice(0, 280)}`;
    } else if (msg.role === 'assistant') {
      const tools = msg.toolCalls?.map((t) => t.name).join(', ');
      const text = msg.content.replace(/\s+/g, ' ').slice(0, 240);
      line = tools ? `- 助手(调用 ${tools}): ${text}` : `- 助手: ${text}`;
    } else if (msg.role === 'tool') {
      line = `- 工具(${msg.toolName}): ${msg.content.replace(/\s+/g, ' ').slice(0, 200)}`;
    } else if (msg.role === 'system') {
      line = `- 历史摘要: ${msg.content.replace(/\s+/g, ' ').slice(0, 500)}`;
    }
    if (!line) continue;
    if (totalChars + line.length + 1 > maxChars) {
      lines.push('…（更早的细节已省略）');
      break;
    }
    lines.push(line);
    totalChars += line.length + 1;
  }

  return `[上下文自动压缩摘要]\n以下是较早对话的要点保留：\n${lines.join('\n')}`;
}

export interface CompactionResult {
  compacted: boolean;
  mode: ContextMode;
  messages: LlmMessage[];
  beforeTokens: number;
  afterTokens: number;
  droppedMessages: number;
  strategy?: 'rolling' | 'llm' | 'extractive';
}

export async function compactContextIfNeeded(opts: {
  systemPrompt: string;
  messages: LlmMessage[];
  thresholdTokens: number;
  mode?: ContextMode;
  llmClient?: LlmClient;
  runtime?: RuntimeModelConfig;
  lastReportedPromptTokens?: number;
}): Promise<CompactionResult> {
  const mode: ContextMode = opts.mode ?? 'rolling';
  const heuristicBefore = estimateContextTokens(opts.systemPrompt, opts.messages);
  const beforeTokens = Math.max(heuristicBefore, opts.lastReportedPromptTokens ?? 0);

  if (beforeTokens < opts.thresholdTokens || opts.messages.length <= 2) {
    return {
      compacted: false,
      mode,
      messages: opts.messages,
      beforeTokens,
      afterTokens: beforeTokens,
      droppedMessages: 0,
    };
  }

  const blocks = groupAtomicBlocks(opts.messages);
  if (blocks.length <= 1) {
    return {
      compacted: false,
      mode,
      messages: opts.messages,
      beforeTokens,
      afterTokens: beforeTokens,
      droppedMessages: 0,
    };
  }

  if (mode === 'rolling') {
    const keptBlocks = [...blocks];
    let droppedMessages = 0;

    // Pure rolling window: drop earliest atomic blocks until heuristic size fits within
    // thresholdTokens (always dropping at least one block when triggered, and keeping the last block).
    while (keptBlocks.length > 1) {
      const currentTokens = estimateContextTokens(opts.systemPrompt, keptBlocks.flat());
      if (droppedMessages > 0 && currentTokens <= opts.thresholdTokens) {
        break;
      }
      const removed = keptBlocks.shift()!;
      droppedMessages += removed.length;
    }

    const nextMessages = keptBlocks.flat();
    const afterTokens = estimateContextTokens(opts.systemPrompt, nextMessages);
    return {
      compacted: droppedMessages > 0,
      mode: 'rolling',
      messages: nextMessages,
      beforeTokens,
      afterTokens,
      droppedMessages,
      strategy: 'rolling',
    };
  }

  // Compaction mode: keep the most recent atomic blocks up to ~35% of threshold (always keeping at least the last block)
  const keepBudget = Math.max(512, Math.floor(opts.thresholdTokens * 0.35));
  const keptBlocks: LlmMessage[][] = [];
  let keptTokens = 0;

  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i];
    const blockTokens = block.reduce((sum, m) => sum + estimateMessageTokens(m), 0);
    if (keptBlocks.length > 0 && keptTokens + blockTokens > keepBudget) {
      break;
    }
    keptBlocks.unshift(block);
    keptTokens += blockTokens;
  }

  // Ensure we actually compact at least one block
  if (keptBlocks.length === blocks.length && blocks.length > 1) {
    keptBlocks.shift();
  }

  const splitIndex = blocks.length - keptBlocks.length;
  const oldMessages = blocks.slice(0, splitIndex).flat();
  const recentMessages = keptBlocks.flat();

  if (oldMessages.length === 0) {
    return {
      compacted: false,
      mode,
      messages: opts.messages,
      beforeTokens,
      afterTokens: beforeTokens,
      droppedMessages: 0,
    };
  }

  let summaryText = '';
  let strategy: 'llm' | 'extractive' = 'extractive';

  if (opts.llmClient && opts.runtime) {
    try {
      const transcript = buildExtractiveSummary(oldMessages, 12000);
      let generated = '';
      for await (const chunk of opts.llmClient.stream({
        runtime: { ...opts.runtime, reasoningEffort: 'off' },
        systemPrompt:
          '你是一个上下文压缩助手。请将下面的对话历史提炼为简洁、结构化的中文摘要，保留关键事实、已操作的子站与记录 ID、文件名/链接、用户偏好和未完成事项。不要编造信息，控制在 600 字以内。',
        messages: [{ role: 'user', content: transcript }],
        tools: [],
        maxTokens: 1024,
      })) {
        if (chunk.type === 'text_delta') generated += chunk.delta;
      }
      if (generated.trim().length > 20) {
        summaryText = `[上下文自动压缩摘要]\n${generated.trim()}`;
        strategy = 'llm';
      }
    } catch {
      // Fallback to extractive summary if LLM compaction fails
    }
  }

  if (!summaryText) {
    summaryText = buildExtractiveSummary(oldMessages, Math.min(4000, Math.max(800, opts.thresholdTokens)));
    strategy = 'extractive';
  }

  const nextMessages: LlmMessage[] = [{ role: 'system', content: summaryText }, ...recentMessages];
  const afterTokens = estimateContextTokens(opts.systemPrompt, nextMessages);

  return {
    compacted: true,
    mode: 'compaction',
    messages: nextMessages,
    beforeTokens,
    afterTokens,
    droppedMessages: oldMessages.length,
    strategy,
  };
}
