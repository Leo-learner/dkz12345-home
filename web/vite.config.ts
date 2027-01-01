import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiProxyTarget = process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:4300';

const IPAD_UA_RE = /ipad/i;
const MOBILE_UA_RE =
  /(?:android.*mobile|iphone|ipod|blackberry|iemobile|opera\s+mini|windows\s+phone|micromessenger|mqqbrowser|ucbrowser|mobile)/i;

function resolveVariantFromRequest(
  urlStr: string,
  userAgent: string,
  cookieHeader: string,
): 'desktop' | 'mobile' {
  try {
    const parsed = new URL(urlStr, 'http://localhost');
    const viewParam = parsed.searchParams.get('view');
    if (viewParam === 'desktop' || viewParam === 'mobile') {
      return viewParam;
    }
  } catch {
    // Ignore malformed URL
  }

  const cookieMatch = /(?:^|;\s*)dkz_view=(desktop|mobile)(?:;|$)/.exec(cookieHeader);
  if (cookieMatch) {
    return cookieMatch[1] as 'desktop' | 'mobile';
  }

  if (IPAD_UA_RE.test(userAgent)) {
    return 'desktop';
  }
  return MOBILE_UA_RE.test(userAgent) ? 'mobile' : 'desktop';
}

function isSpaDocumentPath(pathname: string): boolean {
  return pathname === '/' || pathname === '/admin' || pathname === '/admin/';
}

function mobileUaDispatchPlugin(): Plugin {
  return {
    name: 'dkz-mobile-ua-dispatch',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || (req.method !== 'GET' && req.method !== 'HEAD')) {
          next();
          return;
        }
        const pathname = req.url.split('?')[0] || '/';
        if (!isSpaDocumentPath(pathname)) {
          next();
          return;
        }
        const variant = resolveVariantFromRequest(
          req.url,
          String(req.headers['user-agent'] || ''),
          String(req.headers.cookie || ''),
        );
        res.setHeader('Vary', 'User-Agent, Cookie');
        res.setHeader('X-DKZ-Variant', variant);
        if (variant === 'mobile') {
          req.url = '/mobile.html';
        } else if (pathname !== '/') {
          req.url = '/index.html';
        }
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || (req.method !== 'GET' && req.method !== 'HEAD')) {
          next();
          return;
        }
        const pathname = req.url.split('?')[0] || '/';
        if (!isSpaDocumentPath(pathname)) {
          next();
          return;
        }
        const variant = resolveVariantFromRequest(
          req.url,
          String(req.headers['user-agent'] || ''),
          String(req.headers.cookie || ''),
        );
        const distDir = path.resolve(__dirname, 'dist');
        const entryFile = path.join(distDir, variant === 'mobile' ? 'mobile.html' : 'index.html');
        if (fs.existsSync(entryFile)) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('Vary', 'User-Agent, Cookie');
          res.setHeader('X-DKZ-Variant', variant);
          if (req.method === 'HEAD') {
            res.end();
          } else {
            res.end(fs.readFileSync(entryFile));
          }
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), mobileUaDispatchPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': {
        target: apiProxyTarget,
        changeOrigin: true,
      },
      '/healthz': {
        target: apiProxyTarget,
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    proxy: {
      '/api': {
        target: apiProxyTarget,
        changeOrigin: true,
      },
      '/healthz': {
        target: apiProxyTarget,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        mobile: path.resolve(__dirname, 'mobile.html'),
      },
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'zustand'],
          markdown: ['marked', 'dompurify'],
          icons: ['lucide-react'],
        },
      },
    },
  },
});
