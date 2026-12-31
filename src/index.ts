import { createPortalApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const { app } = createPortalApp(config);

const server = app.listen(config.port, config.host, () => {
  console.log(
    `[dkz12345-home] backend listening on http://${config.host}:${config.port} (origin=${config.siteOrigin})`,
  );
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
    server.closeAllConnections?.();
  });
}
