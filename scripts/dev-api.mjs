// Local stand-in for the Apps Script web app: runs apps-script/Code.js against an in-memory sheet.
// Usage: node scripts/dev-api.mjs   (PIN 123456, port 8787)   then: VITE_API_URL=http://localhost:8787 npm run dev
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const module = { exports: {} };
runInNewContext(readFileSync(new URL('../apps-script/Code.js', import.meta.url), 'utf8'), { module, Date, JSON, Math, console });
const B = module.exports;
const seed = B.seedData();
const store = new B.MemoryStore({ Teams: seed.teams, Scoring: seed.scoring, Games: seed.games, Events: [] });
const throttle = new B.MemoryThrottle();
const PIN = process.env.PIN || '123456';
const PORT = Number(process.env.PORT || 8787);

createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', 'application/json');
  const url = new URL(req.url, 'http://x');
  if (req.method === 'GET') {
    res.end(JSON.stringify(B.handleGet(store, Object.fromEntries(url.searchParams))));
    return;
  }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const delay = Number(process.env.DELAY_MS || 300);
    setTimeout(() => res.end(JSON.stringify(B.handlePost(store, JSON.parse(body || '{}'), PIN, throttle))), delay);
  });
}).listen(PORT, () => console.log(`dev api on http://localhost:${PORT} (PIN ${PIN})`));
