import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createPortalApp } from '../dist/src/app.js';
import { loadConfig } from '../dist/src/config.js';
import { createTempDir, createTestKeyPair, listenServer, signDkzJwt } from './helpers.mjs';

test('dkz-auth SSO verification, CSRF guard, and admin/frontend strict isolation', async () => {
  const keys = createTestKeyPair();
  const tempDir = createTempDir();
  const config = loadConfig({
    PUBLIC_BASE_URL: 'https://dkz12345.com',
    DATA_DIR: tempDir,
    DKZ_AUTH_JWT_KEY: keys.publicKeyPem,
    OWNER_USER_ID: 'usr_owner_1',
    OWNER_MAX_AUTH_AGE_MINUTES: '720',
    CONFIG_ENCRYPTION_KEY: 'test-encryption-passphrase-for-aes-256-gcm',
  });

  const { app } = createPortalApp(config);
  const srv = await listenServer(app);

  try {
    const ownerToken = signDkzJwt(keys.privateKeyPem);
    const nonOwnerToken = signDkzJwt(keys.privateKeyPem, { sub: 'usr_guest_9', username: 'guest' });
    const staleToken = signDkzJwt(keys.privateKeyPem, {
      auth_time: Math.floor(Date.now() / 1000) - 13 * 3600,
    });
    const wrongOriginToken = signDkzJwt(keys.privateKeyPem, { azp: 'https://evil.example.com' });

    // 1. Public healthz
    const healthRes = await fetch(`${srv.baseUrl}/healthz`);
    assert.equal(healthRes.status, 200);
    const healthBody = await healthRes.json();
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.data.service, 'dkz12345-home-backend');

    // 2. Auth session states
    const anonSess = await (await fetch(`${srv.baseUrl}/api/auth/session`)).json();
    assert.equal(anonSess.data.authenticated, false);
    assert.equal(anonSess.data.isOwner, false);

    const ownerSess = await (
      await fetch(`${srv.baseUrl}/api/auth/session`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })
    ).json();
    assert.equal(ownerSess.data.authenticated, true);
    assert.equal(ownerSess.data.isOwner, true);
    assert.equal(ownerSess.data.needsReauth, false);

    const staleSess = await (
      await fetch(`${srv.baseUrl}/api/auth/session`, {
        headers: { Authorization: `Bearer ${staleToken}` },
      })
    ).json();
    assert.equal(staleSess.data.authenticated, true);
    assert.equal(staleSess.data.needsReauth, true);

    // 3. Protected endpoint auth failures
    assert.equal((await fetch(`${srv.baseUrl}/api/models`)).status, 401);
    assert.equal(
      (await fetch(`${srv.baseUrl}/api/models`, { headers: { Authorization: `Bearer ${wrongOriginToken}` } })).status,
      401,
    );
    const nonOwnerRes = await fetch(`${srv.baseUrl}/api/models`, {
      headers: { Authorization: `Bearer ${nonOwnerToken}` },
    });
    assert.equal(nonOwnerRes.status, 403);
    assert.equal((await nonOwnerRes.json()).error.code, 'NOT_OWNER');

    const staleRes = await fetch(`${srv.baseUrl}/api/models`, {
      headers: { Authorization: `Bearer ${staleToken}` },
    });
    assert.equal(staleRes.status, 403);
    assert.equal((await staleRes.json()).error.code, 'REAUTH_REQUIRED');

    // 4. Cookie allowed on GET /api/models, rejected on Bearer-only /api/admin/config & POST /api/chat/reset
    const cookieGet = await fetch(`${srv.baseUrl}/api/models`, {
      headers: { Cookie: `__dkz_session=${ownerToken}` },
    });
    assert.equal(cookieGet.status, 200);

    const cookieAdmin = await fetch(`${srv.baseUrl}/api/admin/config`, {
      headers: { Cookie: `__dkz_session=${ownerToken}` },
    });
    assert.equal(cookieAdmin.status, 401);

    const cookieReset = await fetch(`${srv.baseUrl}/api/chat/reset`, {
      method: 'POST',
      headers: { Cookie: `__dkz_session=${ownerToken}` },
    });
    assert.equal(cookieReset.status, 401);

    // 5. Initial state: no API keys configured -> graceful degradation
    const initialModels = await (
      await fetch(`${srv.baseUrl}/api/models`, { headers: { Authorization: `Bearer ${ownerToken}` } })
    ).json();
    assert.equal(initialModels.data.hasEnabledProvider, false);
    assert.deepEqual(initialModels.data.models, []);

    const noKeyChat = await fetch(`${srv.baseUrl}/api/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '你好' }),
    });
    assert.equal(noKeyChat.status, 422);
    assert.equal((await noKeyChat.json()).error.code, 'NO_MODEL_AVAILABLE');

    // 6. Admin config shows all 8 preset providers, default off reasoningEffort, rolling contextMode and 8k threshold
    const adminRes = await (
      await fetch(`${srv.baseUrl}/api/admin/config`, { headers: { Authorization: `Bearer ${ownerToken}` } })
    ).json();
    assert.equal(adminRes.ok, true);
    assert.equal(adminRes.data.defaultModelKey, 'deepseek:deepseek-chat');
    assert.equal(adminRes.data.reasoningEffort, 'off');
    assert.equal(adminRes.data.contextMode, 'rolling');
    assert.deepEqual(
      adminRes.data.contextModeOptions.map((o) => o.id),
      ['rolling', 'compaction'],
    );
    assert.equal(adminRes.data.compactionThreshold, '8k');
    assert.equal(adminRes.data.compactionThresholdTokens, 8_000);
    assert.deepEqual(
      adminRes.data.compactionThresholdOptions.map((o) => o.id),
      ['8k', '16k', '32k', '128k'],
    );
    assert.deepEqual(
      adminRes.data.providers.map((p) => p.id),
      [
        'deepseek',
        'openai',
        'anthropic',
        'gemini',
        'openrouter',
        'opencode',
        'custom_openai',
        'custom_anthropic',
      ],
    );

    // 7. Enter DeepSeek key -> immediately enabled, encrypted on disk, masked in admin API, hidden in frontend API
    const fakeSecret = 'sk-deepseek-super-secret-value-987654';
    const putDeepseek = await fetch(`${srv.baseUrl}/api/admin/providers/deepseek`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: fakeSecret }),
    });
    assert.equal(putDeepseek.status, 200);
    const dsData = (await putDeepseek.json()).data.provider;
    assert.equal(dsData.enabled, true);
    assert.equal(dsData.hasApiKey, true);
    assert.equal(dsData.keySource, 'admin');
    assert.equal(dsData.apiKeyMasked, 'sk-d••••7654');
    assert.equal(JSON.stringify(dsData).includes(fakeSecret), false);

    // Verify disk file does NOT contain plaintext secret when CONFIG_ENCRYPTION_KEY is set
    const diskRaw = fs.readFileSync(path.join(tempDir, 'admin-config.json'), 'utf8');
    assert.equal(diskRaw.includes(fakeSecret), false);
    assert.equal(diskRaw.includes('apiKeyEncrypted'), true);

    // Configure custom OpenAI provider + switch compaction threshold to 32k + reasoningEffort to high
    const putCustom = await fetch(`${srv.baseUrl}/api/admin/providers/custom_openai`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey: 'sk-custom-key-11112222',
        baseUrl: 'https://my-gateway.example.com/v1',
        models: [{ id: 'my-model-1', label: 'My Custom Model' }],
      }),
    });
    assert.equal(putCustom.status, 200);
    assert.equal((await putCustom.json()).data.provider.enabled, true);

    const patchGlobal = await fetch(`${srv.baseUrl}/api/admin/config`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reasoningEffort: 'high',
        contextMode: 'compaction',
        compactionThreshold: '32k',
      }),
    });
    assert.equal(patchGlobal.status, 200);
    const patchBody = await patchGlobal.json();
    assert.equal(patchBody.data.reasoningEffort, 'high');
    assert.equal(patchBody.data.contextMode, 'compaction');
    assert.equal(patchBody.data.compactionThreshold, '32k');
    assert.equal(patchBody.data.compactionThresholdTokens, 32_000);

    // Reject invalid contextMode
    const invalidMode = await fetch(`${srv.baseUrl}/api/admin/config`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contextMode: 'invalid' }),
    });
    assert.equal(invalidMode.status, 400);
    assert.equal((await invalidMode.json()).error.code, 'VALIDATION_ERROR');

    // Reject removed legacy compaction threshold preset (100k)
    const invalidThreshold = await fetch(`${srv.baseUrl}/api/admin/config`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ compactionThreshold: '100k' }),
    });
    assert.equal(invalidThreshold.status, 400);
    assert.equal((await invalidThreshold.json()).error.code, 'VALIDATION_ERROR');

    // 8. Frontend /api/models returns ONLY enabled models and NEVER leaks admin-only fields
    const frontendModels = await (
      await fetch(`${srv.baseUrl}/api/models`, { headers: { Authorization: `Bearer ${ownerToken}` } })
    ).json();
    const rawFrontend = JSON.stringify(frontendModels);
    assert.equal(frontendModels.data.hasEnabledProvider, true);
    assert.equal(frontendModels.data.defaultModelKey, 'deepseek:deepseek-chat');
    assert.equal(frontendModels.data.models.length, 3);
    assert.equal(rawFrontend.includes('reasoningEffort'), false);
    assert.equal(rawFrontend.includes('contextMode'), false);
    assert.equal(rawFrontend.includes('compactionThreshold'), false);
    assert.equal(rawFrontend.includes('apiKey'), false);
    assert.equal(rawFrontend.includes('baseUrl'), false);

    // 9. Frontend cannot pass reasoningEffort or contextMode in chat request (strict schema rejection)
    const sneakyChat = await fetch(`${srv.baseUrl}/api/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'hello', reasoningEffort: 'high' }),
    });
    assert.equal(sneakyChat.status, 400);
    assert.equal((await sneakyChat.json()).error.code, 'VALIDATION_ERROR');

    const sneakyModeChat = await fetch(`${srv.baseUrl}/api/chat/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'hello', contextMode: 'compaction' }),
    });
    assert.equal(sneakyModeChat.status, 400);
    assert.equal((await sneakyModeChat.json()).error.code, 'VALIDATION_ERROR');

    // 10. Deleting key disables provider
    const delKey = await fetch(`${srv.baseUrl}/api/admin/providers/deepseek/key`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(delKey.status, 200);
    assert.equal((await delKey.json()).data.provider.enabled, false);
  } finally {
    await srv.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
