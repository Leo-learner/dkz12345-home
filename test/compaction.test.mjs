import assert from 'node:assert/strict';
import test from 'node:test';
import { compactContextIfNeeded, estimateContextTokens, groupAtomicBlocks } from '../dist/src/session/compactor.js';

test('compactor preserves atomic tool_call + tool_result pairs and compacts cleanly when over threshold', async () => {
  const messages = [];
  for (let i = 0; i < 12; i++) {
    messages.push({ role: 'user', content: `第 ${i} 轮用户问题：` + '这是一段较长的中文对话历史用于测试上下文压缩阈值。'.repeat(12) });
    messages.push({
      role: 'assistant',
      content: `准备调用工具 ${i}`,
      toolCalls: [{ id: `call_${i}`, name: 'clawdrop_query', arguments: { action: 'list_files', page: i + 1 } }],
    });
    messages.push({
      role: 'tool',
      toolCallId: `call_${i}`,
      toolName: 'clawdrop_query',
      content: JSON.stringify({ items: [{ id: `f_${i}`, originalName: `report_${i}.pdf` }] }),
    });
    messages.push({ role: 'assistant', content: `第 ${i} 轮总结完成。` });
  }

  const blocks = groupAtomicBlocks(messages);
  assert.equal(blocks.some((b) => b.length === 2 && b[0].role === 'assistant' && b[1].role === 'tool'), true);

  const beforeTokens = estimateContextTokens('system prompt', messages);
  assert.ok(beforeTokens > 3000);

  // Below high threshold -> no compaction
  const noCompact = await compactContextIfNeeded({
    systemPrompt: 'system prompt',
    messages,
    thresholdTokens: 8_000,
  });
  assert.equal(noCompact.compacted, false);
  assert.equal(noCompact.messages.length, messages.length);

  // Default mode is pure rolling window: drops earliest atomic blocks, no summary, no LLM call
  let llmCalledInRolling = false;
  const rollingMockLlm = {
    async *stream() {
      llmCalledInRolling = true;
      yield { type: 'text_delta', delta: 'should not be called' };
      yield { type: 'done', finishReason: 'stop' };
    },
  };
  const rolled = await compactContextIfNeeded({
    systemPrompt: 'system prompt',
    messages,
    thresholdTokens: 1500,
    llmClient: rollingMockLlm,
  });
  assert.equal(rolled.compacted, true);
  assert.equal(rolled.mode, 'rolling');
  assert.equal(rolled.strategy, 'rolling');
  assert.equal(llmCalledInRolling, false, 'rolling mode must not call LLM for summarization');
  assert.ok(rolled.droppedMessages > 0);
  assert.ok(rolled.afterTokens <= 1500, `expected rolling window <= 1500 tokens, got ${rolled.afterTokens}`);
  assert.equal(
    rolled.messages.some((m) => m.role === 'system' && m.content.includes('[上下文自动压缩摘要]')),
    false,
    'rolling mode must not insert a summary system message',
  );
  // Verify no orphaned tool messages and no dangling toolCalls in rolled result
  for (let i = 0; i < rolled.messages.length; i++) {
    const cur = rolled.messages[i];
    if (cur.role === 'tool') {
      const prev = rolled.messages[i - 1];
      assert.ok(prev && (prev.role === 'assistant' || prev.role === 'tool'), 'tool message must follow assistant toolCalls');
    }
    if (cur.role === 'assistant' && cur.toolCalls?.length) {
      const next = rolled.messages[i + 1];
      assert.ok(next && next.role === 'tool', 'assistant toolCalls must keep matching tool result');
    }
  }

  // Compaction mode (opt-in) -> extractive fallback compaction
  const compacted = await compactContextIfNeeded({
    systemPrompt: 'system prompt',
    messages,
    thresholdTokens: 1500,
    mode: 'compaction',
  });
  assert.equal(compacted.compacted, true);
  assert.equal(compacted.mode, 'compaction');
  assert.equal(compacted.strategy, 'extractive');
  assert.ok(compacted.afterTokens < compacted.beforeTokens);
  assert.equal(compacted.messages[0].role, 'system');
  assert.ok(compacted.messages[0].content.includes('[上下文自动压缩摘要]'));

  // Verify no orphaned tool messages exist in compacted result
  for (let i = 0; i < compacted.messages.length; i++) {
    if (compacted.messages[i].role === 'tool') {
      const prev = compacted.messages[i - 1];
      assert.ok(prev && (prev.role === 'assistant' || prev.role === 'tool'), 'tool message must follow assistant toolCalls');
    }
  }

  // LLM-assisted compaction path (opt-in compaction mode)
  const mockLlm = {
    async *stream() {
      yield { type: 'text_delta', delta: '用户多次查询了 ClawDrop 文件列表（report_0.pdf 等），已全部记录。' };
      yield { type: 'done', finishReason: 'stop' };
    },
  };
  const llmCompacted = await compactContextIfNeeded({
    systemPrompt: 'system prompt',
    messages,
    thresholdTokens: 1500,
    mode: 'compaction',
    llmClient: mockLlm,
    runtime: {
      modelKey: 'deepseek:deepseek-chat',
      providerId: 'deepseek',
      providerLabel: 'DeepSeek 官方',
      protocol: 'openai',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-mock',
      modelId: 'deepseek-chat',
      modelLabel: 'DeepSeek Chat',
      reasoningEffort: 'medium',
      compactionThreshold: '8k',
      compactionThresholdTokens: 8_000,
    },
  });
  assert.equal(llmCompacted.compacted, true);
  assert.equal(llmCompacted.mode, 'compaction');
  assert.equal(llmCompacted.strategy, 'llm');
  assert.ok(llmCompacted.messages[0].content.includes('report_0.pdf'));
});
