import test from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../supabase/functions/barber/shared/domain.js';
import {
  decideIdentityRelink,
  reconcileIdentity,
  shouldReconcileIdentity,
  executeWithIdentity,
} from '../supabase/functions/barber/shared/identity.js';

const now = new Date('2026-12-11T12:00:00Z');
const migrated = { id: 'supabase-alice', email: 'alice@example.test', role: 'user', full_name: 'Alice', email_verified: true };

// Estado como viria do backup do Base44: cadastro e referências com o
// ID legado, telefone já cadastrado (a trava S9 bloquearia um cadastro
// novo com o mesmo número se a revinculação não acontecesse).
function legacyState() {
  const s = seed();
  s.customers.push({ id: 'base44-alice', name: 'Alice', phone: '+5511999990000', email: 'alice@example.test', blocked: false, price_notices: true });
  s.appointments.push({
    id: 'appt-1', customer_id: 'base44-alice', created_by: 'base44-alice', phone: '+5511999990000',
    attendee: 'Alice', service_id: 1, service_name: 'Corte de cabelo',
    start: '2026-12-15T12:00:00.000Z', end: '2026-12-15T13:00:00.000Z',
    expected_minutes: 60, delay_minutes: 0, price_cents: 3000, status: 'confirmed',
    origin: 'online', revision: 0, request_key: 'legacy-key-1', scheduled_at: '2026-12-10T12:00:00.000Z',
  });
  s.notices.push({ id: 'notice-1', customer_id: 'base44-alice', message: 'Agendamento registrado.', at: '2026-12-10T12:00:00.000Z', delivery_status: 'panel_only' });
  s.audit.push({ id: 'audit-1', actor: 'base44-alice', action: 'reserve', entity: 'appt-1', at: '2026-12-10T12:00:00.000Z' });
  return s;
}

test('decisão: já vinculado ao novo ID não faz nada', () => {
  const s = legacyState();
  s.customers[0].id = 'supabase-alice';
  assert.equal(decideIdentityRelink(s, migrated).status, 'already-linked');
  assert.equal(reconcileIdentity(s, migrated, now), false);
  assert.equal(s.audit.length, 1, 'sem evento novo');
});

test('decisão: mesmo e-mail verificado com ID legado revincula tudo', () => {
  const s = legacyState();
  const decision = decideIdentityRelink(s, migrated);
  assert.equal(decision.status, 'relink');
  assert.equal(decision.legacyId, 'base44-alice');
  assert.equal(reconcileIdentity(s, migrated, now), true);
  assert.equal(s.customers[0].id, 'supabase-alice');
  assert.equal(s.appointments[0].customer_id, 'supabase-alice');
  assert.equal(s.appointments[0].created_by, 'supabase-alice', 'idempotência acompanha');
  assert.equal(s.notices[0].customer_id, 'supabase-alice');
  assert.equal(s.audit[0].actor, 'base44-alice', 'auditoria antiga não é reescrita');
  const event = s.audit[1];
  assert.equal(event.actor, 'supabase-alice');
  assert.equal(event.action, 'identityRelink');
  assert.equal(event.entity, 'supabase-alice');
  assert.equal(event.at, now.toISOString());
  assert.ok(event.id);
  // Segunda vez: já vinculado, sem duplicar evento.
  assert.equal(reconcileIdentity(s, migrated, now), false);
  assert.equal(s.audit.length, 2);
});

test('decisão: e-mail diferente não vincula, mesmo com o mesmo telefone', () => {
  const s = legacyState();
  const other = { ...migrated, email: 'outra@example.test' };
  assert.equal(decideIdentityRelink(s, other).status, 'no-match');
  assert.equal(reconcileIdentity(s, other, now), false);
  assert.equal(s.customers[0].id, 'base44-alice');
});

test('decisão: sem cadastro correspondente não vincula', () => {
  const s = seed();
  assert.equal(decideIdentityRelink(s, migrated).status, 'no-match');
  assert.equal(reconcileIdentity(s, migrated, now), false);
});

test('decisão: e-mail não verificado nunca vincula', () => {
  const s = legacyState();
  const unverified = { ...migrated, email_verified: false };
  assert.equal(decideIdentityRelink(s, unverified).status, 'unverified-email');
  assert.equal(reconcileIdentity(s, unverified, now), false);
  assert.equal(s.customers[0].id, 'base44-alice');
});

test('decisão: dois cadastros com o mesmo e-mail é ambíguo e não vincula', () => {
  const s = legacyState();
  s.customers.push({ id: 'base44-alice-2', name: 'Alice Dois', phone: '+5511988880000', email: 'ALICE@example.test', blocked: false, price_notices: false });
  assert.equal(decideIdentityRelink(s, migrated).status, 'ambiguous');
  assert.equal(reconcileIdentity(s, migrated, now), false);
});

test('decisão: caixa e espaços do e-mail não atrapalham', () => {
  const s = legacyState();
  s.customers[0].email = ' Alice@Example.Test ';
  assert.equal(decideIdentityRelink(s, migrated).status, 'relink');
});

test('decisão: anônimo não vincula', () => {
  assert.equal(decideIdentityRelink(legacyState(), null).status, 'anonymous');
});

test('quando roda: só nas ações que dependem da identidade', () => {
  for (const action of ['session', 'profile', 'history', 'reserve', 'change']) {
    assert.equal(shouldReconcileIdentity(action, {}), true, action);
  }
  assert.equal(shouldReconcileIdentity('availability', { exclude: 'appt-1' }), true);
  assert.equal(shouldReconcileIdentity('availability', {}), false);
  for (const action of ['services', 'adminAgenda', 'backup', 'restore', 'payment']) {
    assert.equal(shouldReconcileIdentity(action, {}), false, action);
  }
});

test('execute: session (leitura) revincula e persiste na mesma escrita', async () => {
  let state = { revision: 0, payload: legacyState() };
  const store = {
    read: async () => structuredClone(state),
    compare: async (revision, payload) => {
      if (state.revision !== revision) return false;
      state = { revision: revision + 1, payload: structuredClone(payload) };
      return true;
    },
  };
  const result = await executeWithIdentity(store, migrated, 'session', {}, now);
  assert.equal(result.customer.id, 'supabase-alice', 'sessão já enxerga o cadastro');
  assert.equal(state.revision, 1, 'revinculação gravada');
  assert.equal(state.payload.audit.at(-1).action, 'identityRelink');
  const history = await executeWithIdentity(store, migrated, 'history', {}, now);
  assert.equal(history.appointments.length, 1, 'histórico visível após revincular');
  assert.equal(state.revision, 1, 'segunda leitura não escreve de novo');
});

test('execute: profile após revincular não bate na trava de telefone (S9)', async () => {
  let state = { revision: 0, payload: legacyState() };
  const store = {
    read: async () => structuredClone(state),
    compare: async (revision, payload) => {
      if (state.revision !== revision) return false;
      state = { revision: revision + 1, payload: structuredClone(payload) };
      return true;
    },
  };
  const result = await executeWithIdentity(store, migrated, 'profile', { name: 'Alice', phone: '11999990000', price_notices: true }, now);
  assert.equal(result.message, 'Dados salvos.');
  assert.equal(state.payload.customers.length, 1, 'não duplicou cadastro');
});
