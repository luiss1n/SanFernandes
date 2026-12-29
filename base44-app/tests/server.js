import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { createServer } from 'vite';
import { seed } from '../supabase/functions/barber/shared/domain.js';
import { executeWithIdentity as execute } from '../supabase/functions/barber/shared/identity.js';
import { SECURITY_HEADERS } from '../src/security-headers.js';

// Servidor exclusivo de testes. Não é importado nem compilado na versão publicada.
const sessions = new Map();
let state = { revision: 0, payload: seed() };
const store = {
  read: async () => structuredClone(state),
  compare: async (revision, payload) => {
    if (state.revision !== revision) return false;
    state = { revision: revision + 1, payload: structuredClone(payload) }; return true;
  },
};
const vite = await createServer({ mode: 'qa', server: { middlewareMode: true, hmr: false }, appType: 'spa' });
const server = http.createServer(async (req, res) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  if (req.url !== '/qa/api') { vite.middlewares(req, res); return; }
  res.setHeader('Content-Type', 'application/json');
  let id = req.headers.cookie?.match(/sf_qa=([^;]+)/)?.[1];
  if (!id || !sessions.has(id)) { id = randomUUID(); sessions.set(id, null); res.setHeader('Set-Cookie', `sf_qa=${id}; HttpOnly; SameSite=Strict; Path=/`); }
  try {
    let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 1048576) throw new Error('Solicitação muito grande.'); }
    const { action, data = {} } = JSON.parse(body);
    if (action === 'qaReset') { state = { revision: 0, payload: seed() }; res.end('{}'); return; }
    if (action === 'qaLogin') {
      sessions.set(id, { id, role: data.admin ? 'admin' : 'user', email: data.email || `${id}@example.test`, email_verified: Boolean(data.email), full_name: data.name || 'Cliente de teste' });
      res.end('{}'); return;
    }
    if (action === 'qaLogout') { sessions.set(id, null); res.end('{}'); return; }
    const result = await execute(store, sessions.get(id), action, data);
    res.end(JSON.stringify(result));
  } catch (e) { res.statusCode = e.status || 400; res.end(JSON.stringify({ error: e.message })); }
});
server.listen(5173, '127.0.0.1', () => console.log('QA: http://127.0.0.1:5173 (somente dados fictícios)'));
process.on('SIGTERM', async () => { server.close(); await vite.close(); });
