import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/api.js', import.meta.url), 'utf8');
const stubUrl = new URL('./fixtures/supabase-stub.js', import.meta.url).href;

let sequence = 0;
async function loadApi({ env, stub }) {
  globalThis.__supabaseStub = { created: [], calls: [], ...stub };
  const code = source
    .replace("'@supabase/supabase-js'", JSON.stringify(stubUrl))
    .replaceAll('import.meta.env', JSON.stringify(env));
  // Query única para não reaproveitar o módulo (e o cliente) entre testes.
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}#${++sequence}`);
}

const env = {
  DEV: false,
  MODE: 'production',
  VITE_SUPABASE_URL: 'https://projeto.example.test',
  VITE_SUPABASE_ANON_KEY: 'anon-publica',
};

test('cliente: cria o Supabase com PKCE e detecção da sessão na URL', async () => {
  const { api } = await loadApi({ env, stub: { invokeResult: { data: { ok: true }, error: null } } });
  assert.deepEqual(await api('services'), { ok: true });
  const [created] = globalThis.__supabaseStub.created;
  assert.equal(created.url, 'https://projeto.example.test');
  assert.equal(created.anonKey, 'anon-publica');
  assert.equal(created.options.auth.flowType, 'pkce');
  assert.equal(created.options.auth.detectSessionInUrl, true);
  // getSession antes do invoke: a troca do ?code= termina primeiro.
  assert.deepEqual(globalThis.__supabaseStub.calls[0], ['getSession']);
  assert.deepEqual(globalThis.__supabaseStub.calls[1], ['invoke', 'barber', { body: { action: 'services', data: {} } }]);
});

test('login: Google com retorno para a URL limpa, sem hash', async () => {
  const originalLocation = globalThis.location;
  globalThis.location = { href: 'https://preview.example.test/#conta', origin: 'https://preview.example.test' };
  try {
    const { login, loginRedirectUrl } = await loadApi({ env, stub: {} });
    assert.equal(loginRedirectUrl('https://preview.example.test/#conta?x=1'), 'https://preview.example.test/');
    await login();
    const call = globalThis.__supabaseStub.calls.find(([name]) => name === 'signInWithOAuth');
    assert.deepEqual(call[1], { provider: 'google', options: { redirectTo: 'https://preview.example.test/' } });
  } finally {
    if (originalLocation === undefined) delete globalThis.location; else globalThis.location = originalLocation;
  }
});

test('api: erro do servidor preserva mensagem e status', async () => {
  const context = new Response(JSON.stringify({ error: 'Acesso exclusivo do barbeiro.' }), { status: 403 });
  const { api } = await loadApi({ env, stub: { invokeResult: { data: null, error: { context } } } });
  await assert.rejects(api('adminAgenda', { date: '2026-12-11' }), error => {
    assert.equal(error.message, 'Acesso exclusivo do barbeiro.');
    assert.equal(error.status, 403);
    return true;
  });
});

test('api: falha sem corpo do servidor vira erro genérico em português', async () => {
  const { api } = await loadApi({ env, stub: { invokeResult: { data: null, error: { message: 'Failed to send a request' } } } });
  await assert.rejects(api('services'), error => {
    assert.equal(error.message, 'Não foi possível acessar a agenda. Tente novamente.');
    return true;
  });
});

test('api: sem variáveis do Supabase, agenda em preparação', async () => {
  const { api } = await loadApi({ env: { DEV: false, MODE: 'production' }, stub: {} });
  await assert.rejects(api('services'), /sendo preparada/);
});

test('qa: caminho local continua sem Supabase', async () => {
  const originalFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, options) => {
    seen.push([url, JSON.parse(options.body)]);
    return { ok: true, status: 200, json: async () => ({ services: [] }) };
  };
  try {
    const { api } = await loadApi({ env: { DEV: true, MODE: 'qa' }, stub: {} });
    assert.deepEqual(await api('services'), { services: [] });
    assert.deepEqual(seen, [['/qa/api', { action: 'services', data: {} }]]);
    assert.equal(globalThis.__supabaseStub.created.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fonte: sem Base44 e sem o resgate de token do hash', () => {
  assert.doesNotMatch(source, /@base44|VITE_BASE44|base44_access_token/);
  assert.doesNotMatch(source, /export function tokenFromHash/);
  assert.match(source, /signInWithOAuth/);
  assert.match(source, /functions\.invoke\('barber'/);
});
