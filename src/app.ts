import express, { type Express } from 'express';
import { AdminConfigStore } from './admin/store.js';
import { createAuthGate, createOwnerMiddleware, DownloadTicketSigner, type AuthGate } from './auth/dkzGate.js';
import { createOwnerJwtSigner } from './auth/signer.js';
import { ChatOrchestrator } from './chat/orchestrator.js';
import type { AppConfig } from './config.js';
import { errorHandler, sendError, sendOk } from './errors.js';
import { ClawdropRelay } from './files/clawdropRelay.js';
import { ProtocolLlmClient } from './llm/router.js';
import type { LlmClient } from './llm/types.js';
import { HttpMcpClient, type McpClient } from './mcp/client.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatRouter } from './routes/chat.js';
import { createFilesRouter } from './routes/files.js';
import { createModelsRouter } from './routes/models.js';
import { createQuickLinksRouter, createShortcutsRouter } from './routes/shortcuts.js';
import { SingleSessionManager } from './session/manager.js';

export interface PortalAppDeps {
  llmClient?: LlmClient;
  mcpClient?: McpClient;
  clawdropRelay?: ClawdropRelay;
  fetchImpl?: typeof fetch;
}

export interface PortalAppBundle {
  app: Express;
  adminStore: AdminConfigStore;
  sessionManager: SingleSessionManager;
  mcpClient: McpClient;
  ticketSigner: DownloadTicketSigner;
  authGate: AuthGate | null;
}

export function createPortalApp(config: AppConfig, deps: PortalAppDeps = {}): PortalAppBundle {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const authGate =
    config.authPublicKeyPem && config.ownerUserId
      ? createAuthGate({
          jwtKey: config.authPublicKeyPem,
          siteOrigin: config.siteOrigin,
          issuer: config.authIssuer,
          maxAuthAgeMinutes: config.ownerMaxAuthAgeMinutes,
        })
      : null;

  const ticketSigner = new DownloadTicketSigner(config.downloadTicketSecret);

  const adminStore = new AdminConfigStore({
    filePath: config.adminConfigPath,
    encryptionKey: config.configEncryptionKey,
    envProviderKeys: config.envProviderKeys,
    envProviderBaseUrls: config.envProviderBaseUrls,
  });

  const sessionManager = new SingleSessionManager();
  const llmClient = deps.llmClient ?? new ProtocolLlmClient(deps.fetchImpl);
  const mcpClient =
    deps.mcpClient ??
    new HttpMcpClient({
      url: config.mcpUrl,
      token: config.mcpToken,
      fetchImpl: deps.fetchImpl,
    });

  const ownerJwtSigner = createOwnerJwtSigner({
    privateKeyPem: config.authPrivateKeyPem,
    publicKeyPem: config.authPublicKeyPem,
    issuer: config.authIssuer,
    ownerUserId: config.ownerUserId,
    ownerUsername: config.ownerUsername,
  });

  const clawdropRelay =
    deps.clawdropRelay ??
    new ClawdropRelay({
      baseUrl: config.clawdropBaseUrl,
      origin: config.clawdropOrigin,
      signer: ownerJwtSigner,
      mcpClient,
      fetchImpl: deps.fetchImpl,
    });

  const orchestrator = new ChatOrchestrator({
    adminStore,
    llmClient,
    mcpClient,
    sessionManager,
    clawdropRelay,
    ticketSigner,
    clawdropOrigin: config.clawdropOrigin,
    maxUploadSizeMb: config.maxUploadSizeMb,
  });

  // Security headers + optional dev CORS allowlist
  const allowedCors = new Set(config.corsAllowedOrigins);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');

    const origin = req.get('origin');
    if (origin && allowedCors.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  const requireOwner = createOwnerMiddleware({
    authGate,
    ownerUserId: config.ownerUserId,
    publicBaseUrl: config.publicBaseUrl,
    bearerOnly: false,
  });

  const requireBearerOwner = createOwnerMiddleware({
    authGate,
    ownerUserId: config.ownerUserId,
    publicBaseUrl: config.publicBaseUrl,
    bearerOnly: true,
  });

  // Public health endpoint
  app.get('/healthz', (_req, res) => {
    sendOk(res, {
      service: 'dkz12345-home-backend',
      version: '2.0.0',
      time: new Date().toISOString(),
    });
  });

  // Auth status (allows anonymous)
  app.use(
    '/api/auth',
    createAuthRouter({
      authGate,
      authIssuer: config.authIssuer,
      publicBaseUrl: config.publicBaseUrl,
      ownerUserId: config.ownerUserId,
      ownerMaxAuthAgeMinutes: config.ownerMaxAuthAgeMinutes,
    }),
  );

  // Frontend user routes (owner auth)
  app.use('/api/models', requireOwner, createModelsRouter(adminStore));
  app.use(
    '/api/chat',
    requireOwner,
    createChatRouter({
      orchestrator,
      sessionManager,
      ticketSigner,
      requireBearerOwner,
    }),
  );
  app.use(
    '/api/files',
    createFilesRouter({
      authGate,
      ownerUserId: config.ownerUserId,
      publicBaseUrl: config.publicBaseUrl,
      ticketSigner,
      sessionManager,
      clawdropRelay,
      clawdropOrigin: config.clawdropOrigin,
      maxUploadSizeMb: config.maxUploadSizeMb,
      requireBearerOwner,
    }),
  );
  app.use(
    '/api/shortcuts',
    requireOwner,
    createShortcutsRouter({
      mcpClient,
      sessionManager,
      ticketSigner,
      clawdropOrigin: config.clawdropOrigin,
      maxUploadSizeMb: config.maxUploadSizeMb,
      requireBearerOwner,
    }),
  );
  app.use('/api/quick-links', requireOwner, createQuickLinksRouter());

  // Backend admin routes (strict Bearer-only owner auth)
  app.use(
    '/api/admin',
    requireBearerOwner,
    createAdminRouter({
      adminStore,
      mcpClient,
    }),
  );

  // 404 for unknown API paths
  app.use('/api', (_req, res) => {
    sendError(res, 404, 'NOT_FOUND', '接口不存在');
  });

  app.use(errorHandler);

  return {
    app,
    adminStore,
    sessionManager,
    mcpClient,
    ticketSigner,
    authGate,
  };
}
