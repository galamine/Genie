/** The built portal, the real endpoints and an in-memory Postgres behind one local address. For the smoke tests. */
import { PGlite } from '@electric-sql/pglite';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { drizzle } from 'drizzle-orm/pglite';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setDb } from '../lib/db.js';
import * as schema from '../lib/schema.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export async function startPortal() {
  process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
  const pg = new PGlite();
  const db = drizzle(pg, { schema });
  for (const s of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await pg.exec(s);
  setDb(db);

  const csp = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).headers[0].headers as { key: string; value: string }[];
  const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url!, 'http://x');
    for (const { key, value } of csp) res.setHeader(key, value);
    if (pathname.startsWith('/api/')) {
      const mod = await import(`../${pathname.slice(1)}.ts`);
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const r: Response = await mod[req.method!](new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body: chunks.length ? Buffer.concat(chunks) : undefined }));
      res.writeHead(r.status, { 'content-type': 'application/json' }).end(await r.text());
      return;
    }
    const file = join(root, 'public', pathname === '/' ? 'index.html' : pathname);
    if (!existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { db, url, close: () => server.close() };
}
