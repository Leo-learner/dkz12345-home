import { Router } from 'express';
import { z } from 'zod';
import { PROVIDER_PRESET_MAP, type AdminConfigStore } from '../admin/store.js';
import { AppError, sendOk } from '../errors.js';
import type { McpClient } from '../mcp/client.js';
import type { ProviderId } from '../types.js';

const updateGlobalConfigSchema = z
  .object({
    defaultModelKey: z.string().trim().min(3).max(160).optional(),
    reasoningEffort: z.enum(['off', 'low', 'medium', 'high']).optional(),
    contextMode: z.enum(['rolling', 'compaction']).optional(),
    compactionThreshold: z.enum(['8k', '16k', '32k', '128k']).optional(),
  })
  .strict();

const updateProviderSchema = z
  .object({
    apiKey: z.string().max(4096).nullable().optional(),
    baseUrl: z.string().max(500).optional(),
    models: z
      .array(
        z.object({
          id: z.string().trim().min(1).max(160),
          label: z.string().trim().min(1).max(160),
        }),
      )
      .max(100)
      .optional(),
  })
  .strict();

export function createAdminRouter(opts: {
  adminStore: AdminConfigStore;
  mcpClient: McpClient;
}): Router {
  const router = Router();

  router.get('/config', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    sendOk(res, {
      ...opts.adminStore.getAdminView(),
      mcp: {
        url: opts.mcpClient.getEndpointUrl(),
        configured: opts.mcpClient.isConfigured(),
        cachedToolCount: opts.mcpClient.getCachedToolCount(),
      },
    });
  });

  router.patch('/config', (req, res, next) => {
    try {
      const parsed = updateGlobalConfigSchema.parse(req.body);
      opts.adminStore.updateGlobalConfig(parsed);
      res.set('Cache-Control', 'no-store');
      sendOk(res, {
        ...opts.adminStore.getAdminView(),
        mcp: {
          url: opts.mcpClient.getEndpointUrl(),
          configured: opts.mcpClient.isConfigured(),
          cachedToolCount: opts.mcpClient.getCachedToolCount(),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/providers/:providerId', (req, res, next) => {
    try {
      const providerId = String(req.params.providerId || '').trim() as ProviderId;
      if (!PROVIDER_PRESET_MAP.has(providerId)) {
        throw new AppError(404, 'NOT_FOUND', `未知的供应商 ID: ${providerId}`);
      }
      const parsed = updateProviderSchema.parse(req.body);
      const updated = opts.adminStore.updateProvider(providerId, parsed);
      res.set('Cache-Control', 'no-store');
      sendOk(res, { provider: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/providers/:providerId/key', (req, res, next) => {
    try {
      const providerId = String(req.params.providerId || '').trim() as ProviderId;
      if (!PROVIDER_PRESET_MAP.has(providerId)) {
        throw new AppError(404, 'NOT_FOUND', `未知的供应商 ID: ${providerId}`);
      }
      const updated = opts.adminStore.deleteProviderKey(providerId);
      res.set('Cache-Control', 'no-store');
      sendOk(res, { provider: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get('/mcp/status', async (_req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      if (!opts.mcpClient.isConfigured()) {
        sendOk(res, {
          url: opts.mcpClient.getEndpointUrl(),
          configured: false,
          connected: false,
          toolCount: 0,
          tools: [],
        });
        return;
      }

      const tools = await opts.mcpClient.listTools(true);
      sendOk(res, {
        url: opts.mcpClient.getEndpointUrl(),
        configured: true,
        connected: true,
        toolCount: tools.length,
        tools: tools.map((t) => ({
          name: t.name,
          site: t.site,
          requiresWrite: t.requiresWrite,
          destructive: t.destructive,
          description: t.description.split('\n')[0],
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
