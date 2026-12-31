import { Router } from 'express';
import type { AdminConfigStore } from '../admin/store.js';
import { sendOk } from '../errors.js';

export function createModelsRouter(adminStore: AdminConfigStore): Router {
  const router = Router();

  // Frontend-only model selector: NEVER exposes API keys, reasoningEffort, compactionThreshold, or baseUrls.
  router.get('/', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    sendOk(res, adminStore.getPublicModels());
  });

  return router;
}
