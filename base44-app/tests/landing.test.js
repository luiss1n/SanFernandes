import test from 'node:test';
import assert from 'node:assert/strict';
import { CLIENT_ROUTES, shouldRedirectToPanel, showClientNav, clientWriteBlocked } from '../src/landing.js';

test('admin fora da prévia só tem o painel, em qualquer hash', () => {
  for (const hash of ['', '#agendar', '#horarios', '#conta', '#desconhecido']) {
    assert.equal(shouldRedirectToPanel({ admin: true, hash }), true, hash || '(raiz)');
    assert.equal(shouldRedirectToPanel({ admin: true, hash, loginReturn: true }), true, hash || '(raiz)');
  }
  assert.equal(shouldRedirectToPanel({ admin: true, hash: '#painel' }), false);
  assert.equal(shouldRedirectToPanel({ admin: true, hash: '#painel', loginReturn: true }), false);
});

test('retorno de login do admin cai no painel', () => {
  assert.equal(shouldRedirectToPanel({ admin: true, hash: '', loginReturn: true }), true);
  assert.equal(shouldRedirectToPanel({ admin: true, hash: '#agendar', loginReturn: true }), true);
});

test('admin na prévia navega como cliente sem redirecionar', () => {
  for (const hash of ['', '#agendar', '#horarios', '#conta', '#painel']) {
    assert.equal(shouldRedirectToPanel({ admin: true, hash, preview: true }), false, hash || '(raiz)');
  }
});

test('cliente e visitante nunca são redirecionados', () => {
  for (const admin of [false, undefined]) {
    for (const hash of ['', '#agendar', '#horarios', '#conta', '#painel']) {
      assert.equal(shouldRedirectToPanel({ admin, hash, loginReturn: true }), false, hash || '(raiz)');
      assert.equal(shouldRedirectToPanel({ admin, hash, preview: true }), false, hash || '(raiz)');
    }
  }
});

test('navegação de cliente some para admin fora da prévia', () => {
  assert.equal(showClientNav({ admin: true }), false);
  assert.equal(showClientNav({ admin: true, preview: true }), true);
  assert.equal(showClientNav({ admin: false }), true);
  assert.equal(showClientNav({ admin: undefined }), true);
  assert.deepEqual(CLIENT_ROUTES, ['agendar', 'horarios', 'conta']);
});

test('escritas de cliente bloqueadas só para admin na prévia', () => {
  assert.equal(clientWriteBlocked({ admin: true, preview: true }), true);
  assert.equal(clientWriteBlocked({ admin: true }), false);
  assert.equal(clientWriteBlocked({ admin: false, preview: true }), false);
  assert.equal(clientWriteBlocked({ admin: undefined }), false);
});

test('app.js usa window.history (history local é a lista de horários)', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(source, /window\.history\.replaceState/);
  assert.doesNotMatch(source, /(?<!window\.)\bhistory\.replaceState/);
});
