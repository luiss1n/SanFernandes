import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seed, dispatch } from '../base44/shared/domain.js';

const admin = { id: 'barber', role: 'admin' };
const now = new Date('2026-12-11T10:00:00Z');

// Opção A (11/12/2026): limite geral do entry.ts sobe de 16 KB para 1 MB
// para o restore de backup caber conforme o histórico cresce. Validado
// no staging com backup sintético de ~600 KB (restored/verified) e
// recusa 413 acima de 1 MB.
test('limite: entry.ts corta em 1048576 (1 MB), não mais em 16000', () => {
  const src = readFileSync(new URL('../base44/functions/barber/entry.ts', import.meta.url), 'utf8');
  assert.match(src, /raw\.length > 1048576/);
  assert.doesNotMatch(src, /> 16000/);
});

test('limite: script de restore recusa acima de 1048000, não mais 15500', () => {
  const src = readFileSync(new URL('../scripts/restore-backup.ts', import.meta.url), 'utf8');
  assert.match(src, /body\.length > 1048000/);
  assert.doesNotMatch(src, /15500/);
});

// Backup sintético maior que 256 KB e menor que 1 MB: o caminho de
// restore do domínio aceita e grava tudo.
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
  assert.ok(body.length <= 1048000, `corpo deveria caber no limite novo (tem ${body.length})`);

  const target = seed();
  const r = dispatch(target, admin, 'restore', { backup }, now);
  assert.equal(r.result.message, 'Backup restaurado.');
  assert.equal(target.audit.length, 4000);
});
