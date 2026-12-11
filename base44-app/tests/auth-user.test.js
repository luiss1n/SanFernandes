import test from 'node:test';
import assert from 'node:assert/strict';
import { mapAuthUser } from '../supabase/functions/barber/shared/auth-user.js';

const googleUser = {
  id: 'supabase-user-1',
  email: 'cliente@example.test',
  email_confirmed_at: '2026-12-11T12:00:00Z',
  user_metadata: { full_name: 'Cliente Exemplo', email_verified: true },
  identities: [{ provider: 'google', identity_data: { email: 'cliente@example.test', email_verified: true, full_name: 'Cliente Exemplo' } }],
};

test('mapeamento: usuário comum vira o contrato do domínio', () => {
  assert.deepEqual(mapAuthUser(googleUser, 'owner-id'), {
    id: 'supabase-user-1',
    email: 'cliente@example.test',
    full_name: 'Cliente Exemplo',
    role: 'user',
    email_verified: true,
  });
});

test('mapeamento: admin somente quando o ID é o OWNER_USER_ID do ambiente', () => {
  assert.equal(mapAuthUser(googleUser, 'supabase-user-1').role, 'admin');
  assert.equal(mapAuthUser(googleUser, undefined).role, 'user');
  assert.equal(mapAuthUser(googleUser, '').role, 'user');
  const spoofed = { ...googleUser, user_metadata: { ...googleUser.user_metadata, role: 'admin' }, app_metadata: { role: 'admin' } };
  assert.equal(mapAuthUser(spoofed, 'owner-id').role, 'user', 'metadado não concede admin');
});

test('mapeamento: nome cai para identity_data e depois para vazio', () => {
  const fromIdentity = { ...googleUser, user_metadata: {} };
  assert.equal(mapAuthUser(fromIdentity, 'owner').full_name, 'Cliente Exemplo');
  const bare = { id: 'x', email: 'x@example.test' };
  assert.equal(mapAuthUser(bare, 'owner').full_name, '');
  assert.equal(mapAuthUser(bare, 'owner').email_verified, false);
});

test('mapeamento: e-mail verificado por qualquer sinal do provedor', () => {
  const byMetadata = { id: 'x', email: 'x@example.test', user_metadata: { email_verified: 'true' } };
  assert.equal(mapAuthUser(byMetadata, 'owner').email_verified, true);
  const byIdentity = { id: 'x', email: 'x@example.test', identities: [{ provider: 'google', identity_data: { email_verified: true } }] };
  assert.equal(mapAuthUser(byIdentity, 'owner').email_verified, true);
  const unverified = { id: 'x', email: 'x@example.test', email_confirmed_at: null, user_metadata: { email_verified: false } };
  assert.equal(mapAuthUser(unverified, 'owner').email_verified, false);
});

test('mapeamento: sem usuário autenticado devolve null', () => {
  assert.equal(mapAuthUser(null, 'owner'), null);
  assert.equal(mapAuthUser(undefined, 'owner'), null);
  assert.equal(mapAuthUser({}, 'owner'), null);
});
