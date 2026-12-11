import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';

const admin = { id: 'barber', role: 'admin' };
const now = new Date('2026-12-11T10:00:00Z');

// Mesmo limite geral de 1 MB do entry.ts (opção A, 11/12/2026), agora
// na Edge Function. O script de restore da Fase 4 deve manter a trava
// de 1048000 que já existe hoje.
test('limite: Edge Function corta em 1048576 (1 MB), não mais em 16000', () => {
  const src = readFileSync(new URL('../supabase/functions/barber/index.ts', import.meta.url), 'utf8');
  assert.match(src, /raw\.length > 1048576/);
  assert.doesNotMatch(src, /> 16000/);
  assert.match(src, /413/);
});

test('contrato: Edge Function não conhece Base44 e valida JWT + acesso', () => {
  const src = readFileSync(new URL('../supabase/functions/barber/index.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /@base44|base44:runtime|VITE_BASE44/);
  assert.match(src, /auth\.getUser\(token\)/);
  assert.match(src, /enforceAccess\(user, accessMode, ownerId\)/);
  assert.match(src, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(src, /executeWithIdentity/);
});

// Backup sintético maior que 256 KB e menor que 1 MB: o caminho de
// restore do domínio aceita e grava tudo, igual ao teste atual.
test('limite: restore de backup sintético >256 KB funciona', () => {
  const source = seed();
  for (let i = 0; i < 4000; i++) {
    source.audit.push({
      id: `audit-${i}`,
      actor: 'barber',
      action: 'payment',
      entity: `appointment-${i}`,
      at: '2026-12-10T12:00:00.000Z',
    });
  }
  const backup = dispatch(source, admin, 'backup', {}, now).result;
  const body = JSON.stringify({ action: 'restore', data: { backup, confirm: true } });
  assert.ok(body.length > 262144, `corpo deveria passar de 256 KB (tem ${body.length})`);
  assert.ok(body.length <= 1048000, `corpo deveria caber no limite (tem ${body.length})`);

  const target = seed();
  const r = dispatch(target, admin, 'restore', { backup }, now);
  assert.equal(r.result.message, 'Backup restaurado.');
  assert.equal(target.audit.length, 4000);
});
