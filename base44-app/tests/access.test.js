import test from 'node:test';
import assert from 'node:assert/strict';
import { enforceAccess } from '../supabase/functions/barber/shared/access.js';

test('modo de testes permite somente o ID autenticado do proprietário', () => {
  assert.doesNotThrow(() => enforceAccess({ id: 'owner', role: 'admin' }, 'owner_only', 'owner'));
  assert.throws(() => enforceAccess(null, 'owner_only', 'owner'), e => e.status === 401);
  assert.throws(() => enforceAccess({ id: 'other', role: 'admin' }, 'owner_only', 'owner'), e => e.status === 403);
  assert.throws(() => enforceAccess({ id: 'other', email: 'owner@example.test' }, 'owner_only', 'owner'), e => e.status === 403);
});
test('configuração ausente não libera o aplicativo', () => {
  assert.throws(() => enforceAccess({ id: 'owner' }, undefined, undefined), e => e.status === 503);
  assert.throws(() => enforceAccess(null, undefined, 'owner'), e => e.status === 401);
  assert.throws(() => enforceAccess({ id: 'owner' }, 'invalid-mode', 'owner'), e => e.status === 503);
});
test('abertura futura exige modo public explícito e mantém as regras do domínio', () => {
  assert.doesNotThrow(() => enforceAccess(null, 'public', 'owner'));
  assert.doesNotThrow(() => enforceAccess({ id: 'other' }, 'public', 'owner'));
});
