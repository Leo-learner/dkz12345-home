import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import test from 'node:test';
import { createPortalApp } from '../dist/src/app.js';
import { loadConfig } from '../dist/src/config.js';
import { createTempDir, createTestKeyPair, listenServer, parseSseText, signDkzJwt } from './helpers.mjs';

function startMockMcpServer() {
  const toolCalls = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body.method === 'tools/list') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            tools: [
              {
                name: 'clawdrop_query',
                description: '[ClawDrop] 只读查询',
                inputSchema: { type: 'object', properties: { action: { type: 'string' } }, required: ['action'] },
                annotations: { readOnlyHint: true },
              },
              {
                name: 'nbd_record_moment',
                description: '[NBD] 记下一件事',
                inputSchema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] },
                annotations: { readOnlyHint: false },
              },
              {
                name: 'dkz_hub_status',
                description: '全部子站状态',
                inputSchema: { type: 'object', properties: {} },
                annotations: { readOnlyHint: true },
              },
            ],
          },
        }),
      );
      return;
    }
    if (body.method === 'tools/call') {
      const { name, arguments: args } = body.params;
      toolCalls.push({ name, args });
      if (name === 'clawdrop_query' && args.action === 'list_files') {
        const payload = {
          items: [
            {
              id: 'cd_file_1',
              originalName: 'demo.txt',
              size: 12,
              mimeType: 'text/plain',
              uploadedAt: '2026-12-31T10:00:00.000Z',
            },
          ],
          total: 1,
          storage: { usedBytes: 12, fileCount: 1 },
        };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(payload) }],
              structuredContent: payload,
            },
          }),
        );
        return;
      }
      if (name === 'nbd_record_moment') {
        const payload = { id: 'mom_123', title: args.title, saved: true };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(payload) }],
              structuredContent: payload,
            },
          }),
        );
        return;
      }
    }
    res.writeHead(404).end();
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        url: `http://127.0.0.1:${addr.port}/mcp`,
        toolCalls,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

function startMockClawdropServer() {
  const uploadedFiles = new Map([
    ['cd_file_1', { name: 'demo.txt', mimeType: 'text/plain', body: Buffer.from('hello world!') }],
  ]);

  const server = http.createServer(async (req, res) => {
    if (req.method === 'POST' && req.url === '/api/files') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks);
      const id = `cd_up_${uploadedFiles.size + 1}`;
      uploadedFiles.set(id, { name: 'uploaded.bin', mimeType: 'application/octet-stream', body: raw });
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          file: {
            id,
            originalName: 'uploaded.bin',
            size: raw.length,
            mimeType: 'application/octet-stream',
            uploadedAt: '2026-12-31T12:00:00.000Z',
          },
        }),
      );
      return;
    }

    const shareMatch = req.method === 'POST' && /^\/api\/files\/([^/]+)\/quick-share$/.exec(req.url || '');
    if (shareMatch) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          share: {
            id: 'sh_1',
            token: 'abc123',
            url: 'https://clawdrop.dkz12345.com/s/abc123',
          },
        }),
      );
      return;
    }

    const dlMatch = req.method === 'GET' && /^\/api\/files\/([^/]+)\/(download|preview)$/.exec(req.url || '');
    if (dlMatch) {
      const file = uploadedFiles.get(decodeURIComponent(dlMatch[1]));
      if (!file) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': file.mimeType,
        'Content-Disposition': `${dlMatch[2] === 'preview' ? 'inline' : 'attachment'}; filename="${file.name}"`,
      });
      res.end(file.body);
      return;
    }

    res.writeHead(404).end();
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        uploadedFiles,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

test('End-to-end: read MCP auto-exec + cards, write confirmation gate, AI file upload relay, shortcuts & session reset', async () => {
  const keys = createTestKeyPair();
  const tempDir = createTempDir();
  const mockMcp = await startMockMcpServer();
  const mockClawdrop = await startMockClawdropServer();

  // Scripted LLM client that drives all 4 scenarios cleanly
  let llmScriptQueue = [];
  const scriptedLlm = {
    async *stream(req) {
      const nextFn = llmScriptQueue.shift();
      assert.ok(nextFn, 'Unexpected LLM call');
      for (const chunk of nextFn(req)) {
        yield chunk;
      }
    },
  };

  const config = loadConfig({
    PUBLIC_BASE_URL: 'https://dkz12345.com',
    DATA_DIR: tempDir,
    DKZ_AUTH_JWT_KEY: keys.publicKeyPem,
    DKZ_AUTH_PRIVATE_KEY: keys.privateKeyPem,
    OWNER_USER_ID: 'usr_owner_1',
    DKZ_MCP_URL: mockMcp.url,
    DKZ_MCP_TOKEN: 'dkzmcp_test_token',
    CLAWDROP_BASE_URL: mockClawdrop.baseUrl,
    CLAWDROP_ORIGIN: 'https://clawdrop.dkz12345.com',
  });

  const { app, adminStore } = createPortalApp(config, { llmClient: scriptedLlm });
  const srv = await listenServer(app);
  const ownerToken = signDkzJwt(keys.privateKeyPem);
  const authHeaders = { Authorization: `Bearer ${ownerToken}` };

  try {
    // ---- Scenario 0: Shortcuts & Quick Links work BEFORE any LLM key is configured! ----
    const quickLinks = await (await fetch(`${srv.baseUrl}/api/quick-links`, { headers: authHeaders })).json();
    assert.equal(quickLinks.ok, true);
    assert.equal(quickLinks.data.sites.length, 6);

    const shortcutRes = await (
      await fetch(`${srv.baseUrl}/api/shortcuts/clawdrop-list-files/execute`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
    ).json();
    assert.equal(shortcutRes.ok, true);
    assert.equal(shortcutRes.data.cards[0].type, 'file_list');
    assert.equal(shortcutRes.data.cards[0].items[0].name, 'demo.txt');

    // Download link from card works with signed ticket (no Bearer needed!)
    const downloadUrl = shortcutRes.data.cards[0].items[0].downloadUrl;
    const dlRes = await fetch(`${srv.baseUrl}${downloadUrl}`);
    assert.equal(dlRes.status, 200);
    assert.equal(await dlRes.text(), 'hello world!');

    // Tampered ticket rejected
    const badDl = await fetch(`${srv.baseUrl}${downloadUrl}tampered`);
    assert.equal(badDl.status, 401);

    // Enable DeepSeek provider in Admin store
    adminStore.updateProvider('deepseek', { apiKey: 'sk-mock-deepseek-key' });

    // ---- Scenario 1: Read MCP tool executes automatically + emits file_list card ----
    llmScriptQueue = [
      () => [
        { type: 'tool_call', toolCall: { id: 'c_read_1', name: 'clawdrop_query', arguments: { action: 'list_files' } } },
        { type: 'done', finishReason: 'tool_calls' },
      ],
      () => [
        { type: 'text_delta', delta: '已为你列出 ClawDrop 中的 1 个文件。' },
        { type: 'usage', usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 } },
        { type: 'done', finishReason: 'stop' },
      ],
    ];

    const readChatRes = await fetch(`${srv.baseUrl}/api/chat/messages`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '帮我列出 ClawDrop 文件' }),
    });
    assert.equal(readChatRes.status, 200);
    const readEvents = parseSseText(await readChatRes.text());
    assert.ok(readEvents.some((e) => e.event === 'tool_start' && e.data.toolName === 'clawdrop_query'));
    assert.ok(readEvents.some((e) => e.event === 'card' && e.data.card.type === 'file_list'));
    assert.equal(readEvents.find((e) => e.event === 'done').data.finishReason, 'stop');

    // ---- Scenario 2: Write MCP tool is BLOCKED until user approves ----
    const callsBeforeWrite = mockMcp.toolCalls.length;
    llmScriptQueue = [
      () => [
        {
          type: 'tool_call',
          toolCall: { id: 'c_write_1', name: 'nbd_record_moment', arguments: { title: '部署失败惊魂' } },
        },
        { type: 'done', finishReason: 'tool_calls' },
      ],
    ];

    const writeChatRes = await fetch(`${srv.baseUrl}/api/chat/messages`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '帮我记一笔 NBD：部署失败惊魂' }),
    });
    assert.equal(writeChatRes.status, 200);
    const writeEvents = parseSseText(await writeChatRes.text());
    const confEvent = writeEvents.find((e) => e.event === 'confirmation_required');
    assert.ok(confEvent, 'Must emit confirmation_required');
    assert.equal(writeEvents.find((e) => e.event === 'done').data.finishReason, 'awaiting_confirmation');
    // MCP MUST NOT have executed yet!
    assert.equal(mockMcp.toolCalls.length, callsBeforeWrite);

    // Sending another chat message while confirmation pending returns 409 CONFLICT
    const blockedMsg = await fetch(`${srv.baseUrl}/api/chat/messages`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '再聊别的' }),
    });
    assert.equal(blockedMsg.status, 409);

    // Approve the confirmation -> executes MCP write tool + emits NBD quick link card + resumes LLM
    const confirmationId = confEvent.data.confirmation.confirmationId;
    llmScriptQueue = [
      () => [
        { type: 'text_delta', delta: '已帮你记录到 NBD，可以点击下方链接查看。' },
        { type: 'done', finishReason: 'stop' },
      ],
    ];
    const approveRes = await fetch(`${srv.baseUrl}/api/chat/confirmations/${confirmationId}`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert.equal(approveRes.status, 200);
    const approveEvents = parseSseText(await approveRes.text());
    assert.equal(mockMcp.toolCalls.length, callsBeforeWrite + 1);
    assert.equal(mockMcp.toolCalls.at(-1).name, 'nbd_record_moment');
    assert.ok(approveEvents.some((e) => e.event === 'card' && e.data.card.type === 'quick_links'));
    assert.equal(approveEvents.find((e) => e.event === 'done').data.finishReason, 'stop');

    // ---- Scenario 3: Write tool REJECT does NOT call MCP ----
    const callsBeforeReject = mockMcp.toolCalls.length;
    llmScriptQueue = [
      () => [
        {
          type: 'tool_call',
          toolCall: { id: 'c_write_2', name: 'nbd_record_moment', arguments: { title: '误操作' } },
        },
        { type: 'done', finishReason: 'tool_calls' },
      ],
    ];
    const write2Events = parseSseText(
      await (
        await fetch(`${srv.baseUrl}/api/chat/messages`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: '记一条误操作' }),
        })
      ).text(),
    );
    const confId2 = write2Events.find((e) => e.event === 'confirmation_required').data.confirmation.confirmationId;

    llmScriptQueue = [
      () => [
        { type: 'text_delta', delta: '好的，已取消写入。' },
        { type: 'done', finishReason: 'stop' },
      ],
    ];
    const rejectRes = await fetch(`${srv.baseUrl}/api/chat/confirmations/${confId2}`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'reject', note: '不用记了' }),
    });
    assert.equal(rejectRes.status, 200);
    assert.equal(mockMcp.toolCalls.length, callsBeforeReject);

    // ---- Scenario 4: AI requests file upload -> user uploads file -> auto-relays to ClawDrop + quick share ----
    llmScriptQueue = [
      () => [
        {
          type: 'tool_call',
          toolCall: {
            id: 'c_up_1',
            name: 'portal_request_file_upload',
            arguments: { prompt: '请选择要传到 ClawDrop 的文件', autoShare: true },
          },
        },
        { type: 'done', finishReason: 'tool_calls' },
      ],
    ];

    const upAskEvents = parseSseText(
      await (
        await fetch(`${srv.baseUrl}/api/chat/messages`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: '我要传个文件到 ClawDrop 并分享' }),
        })
      ).text(),
    );
    const upCard = upAskEvents.find((e) => e.event === 'card' && e.data.card.type === 'upload_request').data.card;
    assert.equal(upAskEvents.find((e) => e.event === 'done').data.finishReason, 'awaiting_upload');

    const form = new FormData();
    form.append('uploadRequestId', upCard.requestId);
    form.append('file', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], { type: 'image/png' }), 'shot.png');

    const uploadRes = await fetch(`${srv.baseUrl}/api/files/upload`, {
      method: 'POST',
      headers: authHeaders,
      body: form,
    });
    assert.equal(uploadRes.status, 201);
    const uploadBody = await uploadRes.json();
    assert.equal(uploadBody.data.mode, 'clawdrop');
    assert.equal(uploadBody.data.file.shareUrl, 'https://clawdrop.dkz12345.com/s/abc123');
    assert.equal(uploadBody.data.card.type, 'file_list');

    // ---- Scenario 5: Staged file upload -> chat attachment -> confirmation-gated ClawDrop upload + batch confirm + admin MCP status ----
    const stageForm = new FormData();
    stageForm.append('file', new Blob(['staged binary hello'], { type: 'text/plain' }), 'notes.txt');
    const stageRes = await fetch(`${srv.baseUrl}/api/files/upload`, {
      method: 'POST',
      headers: authHeaders,
      body: stageForm,
    });
    assert.equal(stageRes.status, 201);
    const stageBody = await stageRes.json();
    assert.equal(stageBody.data.mode, 'stage');
    const stagedId = stageBody.data.stagedFile.id;

    // Staged file download via signed ticket works
    const stagedDl = await fetch(`${srv.baseUrl}${stageBody.data.stagedFile.downloadUrl}`);
    assert.equal(stagedDl.status, 200);
    assert.equal(await stagedDl.text(), 'staged binary hello');

    // Attach staged file to chat -> AI calls portal_upload_staged_file_to_clawdrop -> gated by confirmation
    llmScriptQueue = [
      (req) => {
        const lastUser = req.messages.filter((m) => m.role === 'user').at(-1);
        assert.ok(lastUser.content.includes(stagedId));
        return [
          {
            type: 'tool_call',
            toolCall: {
              id: 'c_staged_up_1',
              name: 'portal_upload_staged_file_to_clawdrop',
              arguments: { fileId: stagedId, renameTo: 'final-notes.txt', autoShare: true },
            },
          },
          { type: 'done', finishReason: 'tool_calls' },
        ];
      },
    ];
    const stagedAskEvents = parseSseText(
      await (
        await fetch(`${srv.baseUrl}/api/chat/messages`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: '把这个附件传到 ClawDrop', attachments: [stagedId] }),
        })
      ).text(),
    );
    const stagedConfId = stagedAskEvents.find((e) => e.event === 'confirmation_required').data.confirmation
      .confirmationId;

    // Approve via batch confirmation endpoint
    llmScriptQueue = [
      () => [
        { type: 'text_delta', delta: '附件已成功上传到 ClawDrop 并生成快传链接。' },
        { type: 'done', finishReason: 'stop' },
      ],
    ];
    const batchRes = await fetch(`${srv.baseUrl}/api/chat/confirmations/batch`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decisions: [{ confirmationId: stagedConfId, decision: 'approve' }],
      }),
    });
    assert.equal(batchRes.status, 200);
    const batchEvents = parseSseText(await batchRes.text());
    assert.ok(batchEvents.some((e) => e.event === 'card' && e.data.card.type === 'file_list'));
    assert.equal(batchEvents.find((e) => e.event === 'done').data.finishReason, 'stop');

    // Admin MCP status reflects discovered tools & read/write flags
    const mcpStatus = await (
      await fetch(`${srv.baseUrl}/api/admin/mcp/status`, { headers: authHeaders })
    ).json();
    assert.equal(mcpStatus.ok, true);
    assert.equal(mcpStatus.data.connected, true);
    assert.equal(mcpStatus.data.toolCount, 3);
    assert.equal(mcpStatus.data.tools.find((t) => t.name === 'clawdrop_query').requiresWrite, false);
    assert.equal(mcpStatus.data.tools.find((t) => t.name === 'nbd_record_moment').requiresWrite, true);

    // ---- Scenario 6: Single session reset wipes history ----
    const beforeReset = await (await fetch(`${srv.baseUrl}/api/chat/session`, { headers: authHeaders })).json();
    assert.ok(beforeReset.data.messageCount > 0);
    // Session endpoint must NOT expose contextMode or compactionThreshold
    assert.equal('contextMode' in beforeReset.data, false);
    assert.equal('compactionThreshold' in beforeReset.data, false);
    assert.equal('compactionThresholdTokens' in beforeReset.data, false);

    const resetRes = await (
      await fetch(`${srv.baseUrl}/api/chat/reset`, { method: 'POST', headers: authHeaders })
    ).json();
    assert.equal(resetRes.ok, true);
    assert.notEqual(resetRes.data.sessionId, beforeReset.data.sessionId);

    const afterReset = await (await fetch(`${srv.baseUrl}/api/chat/session`, { headers: authHeaders })).json();
    assert.equal(afterReset.data.messageCount, 0);
  } finally {
    await srv.close();
    await mockMcp.close();
    await mockClawdrop.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
