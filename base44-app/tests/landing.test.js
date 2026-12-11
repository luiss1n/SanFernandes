import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldLandOnPanel } from '../src/landing.js';

test('barbeiro cai no painel ao abrir a raiz ou voltar do login', () => {
  assert.equal(shouldLandOnPanel({ admin: true, hash: '', loginReturn: false }), true);
  assert.equal(shouldLandOnPanel({ admin: true, hash: '', loginReturn: true }), true);
  assert.equal(shouldLandOnPanel({ admin: true, hash: '#agendar', loginReturn: true }), true);
});

test('link direto é intenção explícita e não é desviado', () => {
  for (const hash of ['#agendar', '#horarios', '#conta', '#painel']) {
    assert.equal(shouldLandOnPanel({ admin: true, hash, loginReturn: false }), false, hash);
  }
  // Retorno de login sempre volta na URL limpa; hash de cliente com
  // código não acontece no fluxo real, e mesmo assim não desvia.
  assert.equal(shouldLandOnPanel({ admin: true, hash: '#conta', loginReturn: true }), false);
  assert.equal(shouldLandOnPanel({ admin: true, hash: '#horarios', loginReturn: true }), false);
});

test('cliente e visitante nunca são redirecionados', () => {
  for (const hash of ['', '#agendar', '#horarios', '#conta', '#painel']) {
    assert.equal(shouldLandOnPanel({ admin: false, hash, loginReturn: true }), false, hash);
    assert.equal(shouldLandOnPanel({ admin: undefined, hash, loginReturn: false }), false, hash);
  }
});

test('app.js usa window.history (history local é a lista de horários)', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(source, /window\.history\.replaceState/);
  assert.doesNotMatch(source, /(?<!window\.)\bhistory\.replaceState/);
});
