import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/api.js', import.meta.url), 'utf8');
const sdk = import.meta.resolve('@base44/sdk');

test('login abre o provedor Google no backend sem depender de uma página /login e preserva o retorno', async () => {
  const originalWindow = globalThis.window, originalLocation = globalThis.location;
  const preview = 'https://preview.example.test/#agendar';
  const location = { href: preview, origin: 'https://preview.example.test', search: '' };
  const browserWindow = { location };
  browserWindow.parent = browserWindow;
  globalThis.window = browserWindow;
  globalThis.location = location;
  try {
    const env = { DEV: true, MODE: 'development', VITE_BASE44_APP_ID: 'backend-test', VITE_BASE44_APP_BASE_URL: 'https://backend.example.test' };
    const code = source.replace("'@base44/sdk'", JSON.stringify(sdk)).replaceAll('import.meta.env', JSON.stringify(env));
    const { login } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
    await login();
    const url = new URL(location.href, preview);
    assert.equal(url.origin, 'https://backend.example.test');
    assert.equal(url.pathname, '/api/apps/auth/login');
    assert.equal(url.searchParams.get('app_id'), 'backend-test');
    assert.equal(url.searchParams.get('from_url'), preview);
  } finally {
    if (originalWindow === undefined) delete globalThis.window; else globalThis.window = originalWindow;
    if (originalLocation === undefined) delete globalThis.location; else globalThis.location = originalLocation;
  }
});
