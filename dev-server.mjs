// Local dev server: serves the game and runs /api/* the same way Vercel does.
// Usage: npm run dev   (put ANTHROPIC_API_KEY in .env.local to turn on the AI: OpenRouter key -> Gemini, Anthropic key -> Claude)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

try {
  const env = await readFile(path.join(root, '.env.local'), 'utf8');
  for (const line of env.split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
} catch { /* no .env.local: the Hunter runs on its offline brain */ }

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const port = Number(process.env.PORT) || 3000;

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname.startsWith('/api/')) {
    const name = url.pathname.slice(5).replace(/[^a-z0-9-]/gi, '');
    try {
      const mod = await import(pathToFileURL(path.join(root, 'api', `${name}.js`)).href);
      let raw = '';
      for await (const c of req) raw += c;
      try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = raw; }
      res.status = (code) => { res.statusCode = code; return res; };
      res.json = (obj) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)); };
      await mod.default(req, res);
    } catch (err) {
      res.statusCode = 500;
      res.end(String(err?.stack || err));
    }
    return;
  }

  let p = decodeURIComponent(url.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(root, p);
  if (!file.startsWith(root) || p.split('/').some((seg) => seg.startsWith('.'))) { res.statusCode = 404; res.end(); return; }
  try {
    const data = await readFile(file);
    res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream');
    res.setHeader('cache-control', 'no-store');
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.end('not found');
  }
}).listen(port, () => {
  console.log(`Rooftop Getaway running on http://localhost:${port}`);
  console.log(process.env.ANTHROPIC_API_KEY ? `Hunter brain: ${process.env.ANTHROPIC_API_KEY.trim().startsWith('sk-or-') ? 'Gemini via OpenRouter' : 'Claude'}` : 'Hunter brain: offline (set ANTHROPIC_API_KEY in .env.local)');
});
