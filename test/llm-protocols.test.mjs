import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { ProtocolLlmClient } from '../dist/src/llm/router.js';

function startMockUpstream(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const jsonBody = rawBody ? JSON.parse(rawBody) : null;
      await handler(req, res, jsonBody);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

test('OpenAI-compatible protocol adapter streams reasoning, text, tool calls, and usage (DeepSeek + OpenAI)', async () => {
  const seenRequests = [];
  const upstream = await startMockUpstream((req, res, body) => {
    seenRequests.push({ url: req.url, auth: req.headers.authorization, body });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(
      `data: ${JSON.stringify({
        choices: [{ delta: { reasoning_content: '先想一步' }, finish_reason: null }],
      })}\n\n`,
    );
    res.write(
      `data: ${JSON.stringify({
        choices: [{ delta: { content: '你好，' }, finish_reason: null }],
      })}\n\n`,
    );
    res.write(
      `data: ${JSON.stringify({
        choices: [
          {
            delta: {
              content: '正在查询。',
              tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'clawdrop_query', arguments: '{"action":"list_' } }],
            },
            finish_reason: null,
          },
        ],
      })}\n\n`,
    );
    res.write(
      `data: ${JSON.stringify({
        choices: [
          {
            delta: {
              tool_calls: [{ index: 0, function: { arguments: 'files"}' } }],
            },
            finish_reason: 'tool_calls',
          },
        ],
        usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 },
      })}\n\n`,
    );
    res.write('data: [DONE]\n\n');
    res.end();
  });

  try {
    const client = new ProtocolLlmClient();
    const chunks = [];
    for await (const c of client.stream({
      runtime: {
        modelKey: 'deepseek:deepseek-reasoner',
        providerId: 'deepseek',
        providerLabel: 'DeepSeek 官方',
        protocol: 'openai',
        baseUrl: `${upstream.baseUrl}/v1`,
        apiKey: 'sk-test-ds',
        modelId: 'deepseek-reasoner',
        modelLabel: 'DeepSeek Reasoner',
        reasoningEffort: 'high',
        compactionThreshold: '8k',
        compactionThresholdTokens: 8_000,
      },
      systemPrompt: 'sys',
      messages: [{ role: 'user', content: '列出文件' }],
      tools: [{ name: 'clawdrop_query', description: 'query', parameters: { type: 'object', properties: {} } }],
    })) {
      chunks.push(c);
    }

    assert.equal(seenRequests[0].url, '/v1/chat/completions');
    assert.equal(seenRequests[0].auth, 'Bearer sk-test-ds');
    // DeepSeek should NOT receive unsupported reasoning_effort param
    assert.equal('reasoning_effort' in seenRequests[0].body, false);

    assert.deepEqual(
      chunks.filter((c) => c.type === 'reasoning_delta').map((c) => c.delta),
      ['先想一步'],
    );
    assert.equal(
      chunks
        .filter((c) => c.type === 'text_delta')
        .map((c) => c.delta)
        .join(''),
      '你好，正在查询。',
    );
    const tc = chunks.find((c) => c.type === 'tool_call');
    assert.deepEqual(tc.toolCall, {
      id: 'call_1',
      name: 'clawdrop_query',
      arguments: { action: 'list_files' },
    });
    const usage = chunks.find((c) => c.type === 'usage');
    assert.equal(usage.usage.totalTokens, 150);

    // Also check OpenAI o4-mini DOES pass reasoning_effort
    for await (const _ of client.stream({
      runtime: {
        modelKey: 'openai:o4-mini',
        providerId: 'openai',
        providerLabel: 'OpenAI 官方',
        protocol: 'openai',
        baseUrl: `${upstream.baseUrl}/v1`,
        apiKey: 'sk-test-oai',
        modelId: 'o4-mini',
        modelLabel: 'o4-mini',
        reasoningEffort: 'medium',
        compactionThreshold: '8k',
        compactionThresholdTokens: 8_000,
      },
      systemPrompt: 'sys',
      messages: [{ role: 'user', content: 'hi' }],
      tools: [],
    })) {
      // drain
    }
    assert.equal(seenRequests[1].body.reasoning_effort, 'medium');
  } finally {
    await upstream.close();
  }
});

test('Anthropic protocol adapter maps thinking budget, streams thinking/text/tool_use, and merges tool results', async () => {
  let received = null;
  const upstream = await startMockUpstream((req, res, body) => {
    received = { url: req.url, apiKey: req.headers['x-api-key'], version: req.headers['anthropic-version'], body };
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(
      `event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 90 } } })}\n\n`,
    );
    res.write(
      `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '思考中' } })}\n\n`,
    );
    res.write(
      `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '好的，准备调用工具。' } })}\n\n`,
    );
    res.write(
      `event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_1', name: 'plos_query' } })}\n\n`,
    );
    res.write(
      `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"action":"get_today"}' } })}\n\n`,
    );
    res.write(`event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 2 })}\n\n`);
    res.write(
      `event: message_delta\ndata: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 45 } })}\n\n`,
    );
    res.end();
  });

  try {
    const client = new ProtocolLlmClient();
    const chunks = [];
    for await (const c of client.stream({
      runtime: {
        modelKey: 'anthropic:claude-sonnet-4-6',
        providerId: 'anthropic',
        providerLabel: 'Anthropic 官方',
        protocol: 'anthropic',
        baseUrl: upstream.baseUrl,
        apiKey: 'sk-ant-test',
        modelId: 'claude-sonnet-4-6',
        modelLabel: 'Claude Sonnet 4.6',
        reasoningEffort: 'medium',
        compactionThreshold: '8k',
        compactionThresholdTokens: 8_000,
      },
      systemPrompt: 'portal system',
      messages: [{ role: 'user', content: '看今天学习计划' }],
      tools: [{ name: 'plos_query', description: 'plos', parameters: { type: 'object', properties: {} } }],
    })) {
      chunks.push(c);
    }

    assert.equal(received.url, '/v1/messages');
    assert.equal(received.apiKey, 'sk-ant-test');
    assert.equal(received.version, '2023-06-01');
    assert.deepEqual(received.body.thinking, { type: 'enabled', budget_tokens: 8192 });
    assert.equal(received.body.system, 'portal system');
    assert.equal(chunks.find((c) => c.type === 'reasoning_delta').delta, '思考中');
    assert.equal(chunks.find((c) => c.type === 'text_delta').delta, '好的，准备调用工具。');
    assert.deepEqual(chunks.find((c) => c.type === 'tool_call').toolCall, {
      id: 'toolu_1',
      name: 'plos_query',
      arguments: { action: 'get_today' },
    });
    assert.deepEqual(chunks.find((c) => c.type === 'usage').usage, {
      inputTokens: 90,
      outputTokens: 45,
      totalTokens: 135,
    });
  } finally {
    await upstream.close();
  }
});

test('Gemini protocol adapter sanitizes tool schema, sets thinkingConfig, and parses SSE parts', async () => {
  let received = null;
  const upstream = await startMockUpstream((req, res, body) => {
    received = { url: req.url, apiKey: req.headers['x-goog-api-key'], body };
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(
      `data: ${JSON.stringify({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                { thought: true, text: '先检查状态' },
                { text: '正在检查子站状态。' },
                { functionCall: { name: 'dkz_hub_status', args: {} } },
              ],
            },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 20, totalTokenCount: 100 },
      })}\n\n`,
    );
    res.end();
  });

  try {
    const client = new ProtocolLlmClient();
    const chunks = [];
    for await (const c of client.stream({
      runtime: {
        modelKey: 'gemini:gemini-2.5-pro',
        providerId: 'gemini',
        providerLabel: 'Gemini 官方',
        protocol: 'gemini',
        baseUrl: upstream.baseUrl,
        apiKey: 'AIza-test',
        modelId: 'gemini-2.5-pro',
        modelLabel: 'Gemini 2.5 Pro',
        reasoningEffort: 'low',
        compactionThreshold: '8k',
        compactionThresholdTokens: 8_000,
      },
      systemPrompt: 'portal sys',
      messages: [{ role: 'user', content: '查状态' }],
      tools: [
        {
          name: 'clawdrop_share',
          description: 'share',
          parameters: {
            $schema: 'http://json-schema.org/draft-07/schema#',
            type: 'object',
            additionalProperties: false,
            properties: {
              maxDownloads: { type: ['integer', 'null'], description: 'cap' },
            },
          },
        },
      ],
    })) {
      chunks.push(c);
    }

    assert.equal(received.url, '/v1beta/models/gemini-2.5-pro:streamGenerateContent?alt=sse');
    assert.equal(received.apiKey, 'AIza-test');
    assert.deepEqual(received.body.generationConfig.thinkingConfig, {
      thinkingBudget: 2048,
      includeThoughts: true,
    });
    const declParams = received.body.tools[0].functionDeclarations[0].parameters;
    assert.equal('$schema' in declParams, false);
    assert.equal('additionalProperties' in declParams, false);
    assert.equal(declParams.properties.maxDownloads.type, 'INTEGER');
    assert.equal(declParams.properties.maxDownloads.nullable, true);

    assert.equal(chunks.find((c) => c.type === 'reasoning_delta').delta, '先检查状态');
    assert.equal(chunks.find((c) => c.type === 'text_delta').delta, '正在检查子站状态。');
    assert.equal(chunks.find((c) => c.type === 'tool_call').toolCall.name, 'dkz_hub_status');
    assert.equal(chunks.find((c) => c.type === 'usage').usage.totalTokens, 100);
  } finally {
    await upstream.close();
  }
});
