#!/usr/bin/env node
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildOverview, resolveVaultRoot } from '../core/src/index.mjs';
import { renderCabinetHtml } from './render.mjs';

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};

/**
 * Create and start a strictly read-only local HTTP server bound to 127.0.0.1.
 * Rejects all non-GET/HEAD requests with 405 and writes zero bytes to the vault.
 */
export async function startUiServer({ root, projectDir, port = 0, host = '127.0.0.1' } = {}) {
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, {
        ...SECURITY_HEADERS,
        Allow: 'GET, HEAD',
        'Content-Type': 'application/json; charset=utf-8',
      });
      res.end(JSON.stringify({ ok: false, error: '只读记忆柜仅允许 GET/HEAD 请求' }));
      return;
    }

    let url;
    try {
      url = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: false, error: 'Bad Request' }));
      return;
    }
    const vaultRoot = resolveVaultRoot({ root, cwd: projectDir || process.cwd() });

    if (url.pathname === '/healthz') {
      res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: true, mode: 'read-only' }));
      return;
    }

    if (url.pathname === '/api/overview') {
      const q = url.searchParams.get('q') || '';
      const overview = buildOverview(vaultRoot, { projectDir, query: q });
      res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(overview));
      return;
    }

    if (url.pathname === '/' || url.pathname === '/index.html') {
      const overview = buildOverview(vaultRoot, { projectDir });
      const html = renderCabinetHtml({ initialOverview: overview, embedded: false });
      res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8' });
      res.end(req.method === 'HEAD' ? undefined : html);
      return;
    }

    res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: false, error: 'Not Found' }));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;

  return {
    server,
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}

export async function startUiCli(argv = process.argv.slice(2)) {
  let root = null;
  let port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || process.env.PORT || 0);
  let projectDir = process.cwd();

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root' && argv[i + 1]) {
      root = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--port' && argv[i + 1]) {
      port = Number.parseInt(argv[i + 1], 10);
      i += 1;
    } else if (argv[i] === '--project' && argv[i + 1]) {
      projectDir = argv[i + 1];
      i += 1;
    }
  }

  const instance = await startUiServer({ root, projectDir, port });
  console.log(`记忆柜只读面板已启动：${instance.url}`);
  const shutdown = async () => {
    await instance.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const entryUrl = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : '';
if (import.meta.url === entryUrl) {
  startUiCli().catch((err) => {
    console.error(err?.message || String(err));
    process.exit(1);
  });
}
