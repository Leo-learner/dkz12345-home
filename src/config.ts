import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ProviderId } from './types.js';

export interface AppConfig {
  host: string;
  port: number;
  publicBaseUrl: string;
  siteOrigin: string;
  dataDir: string;
  adminConfigPath: string;
  corsAllowedOrigins: string[];
  authIssuer: string;
  authPublicKeyPem: string;
  authPrivateKeyPem: string;
  ownerUserId: string;
  ownerUsername: string;
  ownerMaxAuthAgeMinutes: number;
  configEncryptionKey: string;
  downloadTicketSecret: string;
  mcpUrl: string;
  mcpToken: string;
  clawdropBaseUrl: string;
  clawdropOrigin: string;
  maxUploadSizeMb: number;
  envProviderKeys: Partial<Record<ProviderId, string>>;
  envProviderBaseUrls: Partial<Record<ProviderId, string>>;
}

function readOptionalFile(filePath: string | undefined): string {
  if (!filePath?.trim()) return '';
  try {
    return fs.readFileSync(filePath.trim(), 'utf8').trim();
  } catch {
    return '';
  }
}

function splitCsv(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value || '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const publicBaseUrl = (env.PUBLIC_BASE_URL?.trim() || 'https://dkz12345.com').replace(/\/+$/, '');
  const siteOrigin = new URL(publicBaseUrl).origin;
  const dataDir = path.resolve(env.DATA_DIR?.trim() || path.join(process.cwd(), 'data'));

  const authPublicKeyPem =
    readOptionalFile(env.DKZ_AUTH_JWT_KEY_FILE) ||
    (env.DKZ_AUTH_JWT_KEY || '').replace(/\\n/g, '\n').trim();
  const authPrivateKeyPem =
    readOptionalFile(env.DKZ_AUTH_PRIVATE_KEY_FILE) ||
    (env.DKZ_AUTH_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();

  const mcpToken = env.DKZ_MCP_TOKEN?.trim() || readOptionalFile(env.DKZ_MCP_TOKEN_FILE);

  const envProviderKeys: Partial<Record<ProviderId, string>> = {};
  const keyMap: Array<[ProviderId, string | undefined]> = [
    ['deepseek', env.DEEPSEEK_API_KEY],
    ['openai', env.OPENAI_API_KEY],
    ['anthropic', env.ANTHROPIC_API_KEY],
    ['gemini', env.GEMINI_API_KEY],
    ['openrouter', env.OPENROUTER_API_KEY],
    ['opencode', env.OPENCODE_API_KEY],
    ['custom_openai', env.CUSTOM_OPENAI_API_KEY],
    ['custom_anthropic', env.CUSTOM_ANTHROPIC_API_KEY],
  ];
  for (const [id, raw] of keyMap) {
    if (raw?.trim()) envProviderKeys[id] = raw.trim();
  }

  const envProviderBaseUrls: Partial<Record<ProviderId, string>> = {};
  if (env.CUSTOM_OPENAI_BASE_URL?.trim()) {
    envProviderBaseUrls.custom_openai = env.CUSTOM_OPENAI_BASE_URL.trim().replace(/\/+$/, '');
  }
  if (env.CUSTOM_ANTHROPIC_BASE_URL?.trim()) {
    envProviderBaseUrls.custom_anthropic = env.CUSTOM_ANTHROPIC_BASE_URL.trim().replace(/\/+$/, '');
  }

  return {
    host: env.HOST?.trim() || '127.0.0.1',
    port: parsePositiveInt(env.PORT, 4300),
    publicBaseUrl,
    siteOrigin,
    dataDir,
    adminConfigPath: path.join(dataDir, 'admin-config.json'),
    corsAllowedOrigins: splitCsv(env.CORS_ALLOWED_ORIGINS),
    authIssuer: (env.DKZ_AUTH_ISSUER?.trim() || 'https://accounts.dkz12345.com').replace(/\/+$/, ''),
    authPublicKeyPem,
    authPrivateKeyPem,
    ownerUserId: env.OWNER_USER_ID?.trim() || '',
    ownerUsername: env.OWNER_USERNAME?.trim() || 'Leo',
    ownerMaxAuthAgeMinutes: parsePositiveInt(env.OWNER_MAX_AUTH_AGE_MINUTES, 12 * 60),
    configEncryptionKey: env.CONFIG_ENCRYPTION_KEY?.trim() || '',
    downloadTicketSecret: env.DOWNLOAD_TICKET_SECRET?.trim() || crypto.randomBytes(32).toString('hex'),
    mcpUrl: (env.DKZ_MCP_URL?.trim() || 'https://mcp.dkz12345.com/mcp').replace(/\/+$/, ''),
    mcpToken,
    clawdropBaseUrl: (env.CLAWDROP_BASE_URL?.trim() || 'http://127.0.0.1:3010').replace(/\/+$/, ''),
    clawdropOrigin: (env.CLAWDROP_ORIGIN?.trim() || 'https://clawdrop.dkz12345.com').replace(/\/+$/, ''),
    maxUploadSizeMb: parsePositiveInt(env.MAX_UPLOAD_SIZE_MB, 100),
    envProviderKeys,
    envProviderBaseUrls,
  };
}
