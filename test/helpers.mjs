import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function createTestKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { publicKeyPem: publicKey, privateKeyPem: privateKey };
}

const b64url = (input) => Buffer.from(input).toString('base64url');

export function signDkzJwt(privateKeyPem, overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid: 'test_kid' };
  const payload = {
    iss: 'https://accounts.dkz12345.com',
    sub: 'usr_owner_1',
    sid: 'sid_test_1',
    azp: 'https://dkz12345.com',
    iat: now,
    nbf: now - 5,
    exp: now + 300,
    auth_time: now,
    username: 'Leo',
    name: 'Leo',
    email: 'leo@dkz12345.com',
    ...overrides,
  };
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), privateKeyPem);
  return `${signingInput}.${b64url(sig)}`;
}

export function createTempDir(prefix = 'dkz-home-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export async function listenServer(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

export function parseSseText(raw) {
  const events = [];
  const blocks = raw.replace(/\r\n/g, '\n').split('\n\n');
  for (const block of blocks) {
    if (!block.trim()) continue;
    let event = 'message';
    const dataLines = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length > 0) {
      const joined = dataLines.join('\n');
      let parsed = joined;
      try {
        parsed = JSON.parse(joined);
      } catch {
        // leave raw
      }
      events.push({ event, data: parsed });
    }
  }
  return events;
}
