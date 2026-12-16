import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';

const admin = { id: 'barber', role: 'admin' };
const alice = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice Silva' };
const now = new Date('2026-12-16T15:00:00Z'); // 12:00 em São Paulo

function stateWithAlice() {
  const s = seed();
  s.customers.push(
    { id: 'alice', name: 'Alice Silva', phone: '+5535999990001', email: 'alice@example.test', blocked: false, price_notices: true },
    { id: 'bob', name: 'Bob Souza', phone: '+5535999990002', email: 'bob@example.test', blocked: false, price_notices: true },
  );
  const appt = (id, customer_id, phone, attendee, start, status, created_by = 'barber') => ({
    id, customer_id, created_by, phone, attendee, service_id: 1, service_name: 'Corte de cabelo',
    start, end: new Date(Date.parse(start) + 3600000).toISOString(), expected_minutes: 60,
    delay_minutes: 0, price_cents: 3000, status, origin: customer_id ? 'online' : 'manual',
    revision: 0, request_key: `key-${id}`, scheduled_at: start,
  });
  s.appointments.push(
    appt('a1', 'alice', '+5535999990001', 'Alice Silva', '2026-12-10T16:00:00Z', 'completed', 'alice'),
    appt('a2', null, '+5535999990001', 'Alice Silva', '2026-12-05T16:00:00Z', 'completed'), // manual órfão, mesmo telefone
    appt('a3', 'alice', '+5535999990001', 'Alice Silva', '2026-12-20T16:00:00Z', 'cancelled', 'alice'),
    appt('b1', 'bob', '+5535999990002', 'Bob Souza', '2026-12-10T17:00:00Z', 'completed', 'bob'),
  );
  s.payments.push(
    { id: 'p1', appointment_id: 'a1', amount: 3000, method: 'pix', reason: 'Alice pagou adiantado', request_key: 'pay-1', received_at: '2026-12-10T17:00:00Z' },
    { id: 'p2', appointment_id: 'b1', amount: 3000, method: 'cash', reason: '', request_key: 'pay-2', received_at: '2026-12-10T18:00:00Z' },
  );
  s.notices.push({ id: 'n1', customer_id: 'alice', message: 'Agendamento registrado.', at: '2026-12-10T16:00:00Z', delivery_status: 'panel_only' });
  s.requests.push({ id: 'r1', appointment_id: 'a1', revision: 0, action: 'cancel', start: null, status: 'pending' });
  s.audit.push({ id: 'e1', actor: 'alice', action: 'profile', entity: 'alice', at: '2026-12-01T15:00:00Z' });
  return s;
}
const del = (s, user, data) => dispatch(s, user, 'customerDelete', data, now);

test('exclusão anonimiza atendimentos, apaga cadastro e preserva o caixa', () => {
  const s = stateWithAlice();
  const { result, write } = del(s, admin, { id: 'alice', confirm_name: 'alice silva' });
  assert.equal(write, true);
  assert.equal(result.anonymized_appointments, 3);
  assert.deepEqual(s.customers.map(c => c.id), ['bob']);
  for (const a of s.appointments.filter(a => ['a1', 'a2', 'a3'].includes(a.id))) {
    assert.equal(a.attendee, 'Cliente removido');
    assert.equal(a.phone, '');
    assert.equal(a.customer_id, null);
    assert.equal(a.price_cents, 3000);
  }
  assert.equal(s.appointments.find(a => a.id === 'a1').created_by, 'removed');
  const bob = s.appointments.find(a => a.id === 'b1');
  assert.equal(bob.attendee, 'Bob Souza');
  assert.equal(bob.phone, '+5535999990002');
  // Pagamento fica com valor e método, sem motivo com nome.
  const p1 = s.payments.find(p => p.id === 'p1');
  assert.equal(p1.amount, 3000);
  assert.equal(p1.reason, '');
  assert.equal(s.notices.length, 0);
  assert.equal(s.requests.length, 0);
  // Nenhum rastro do nome, telefone ou e-mail no estado inteiro.
  const dump = JSON.stringify(s);
  assert.doesNotMatch(dump, /Alice|alice@example|999990001/);
  // Auditoria registra a exclusão sem os dados apagados.
  const event = s.audit.at(-1);
  assert.equal(event.action, 'customerDelete');
  assert.equal(event.entity, 'removed');
  assert.equal(s.audit[0].actor, 'removed');
  // Resumo do mês continua somando os dois pagamentos.
  const month = dispatch(s, admin, 'adminAgenda', { date: '2026-12-16' }, now).result.month;
  assert.equal(month.received_cents, 6000);
});

test('estado anonimizado passa na validação de backup e restaura íntegro', () => {
  const s = stateWithAlice();
  del(s, admin, { id: 'alice', confirm_name: 'Alice Silva' });
  const backup = dispatch(s, admin, 'backup', {}, now).result;
  const fresh = seed();
  const restored = dispatch(fresh, admin, 'restore', { backup: structuredClone(backup) }, now);
  assert.equal(restored.result.counts.customers, 1);
  assert.equal(fresh.appointments.find(a => a.id === 'a1').attendee, 'Cliente removido');
});

test('cliente comum e visitante não excluem: 403 e 401', () => {
  const s = stateWithAlice();
  assert.throws(() => del(s, alice, { id: 'alice', confirm_name: 'Alice Silva' }), e => e.status === 403);
  assert.throws(() => del(s, null, { id: 'alice', confirm_name: 'Alice Silva' }), e => e.status === 401);
  assert.equal(s.customers.length, 2);
});

test('atendimento futuro ativo bloqueia a exclusão', () => {
  const s = stateWithAlice();
  s.appointments.push({
    id: 'a4', customer_id: 'alice', created_by: 'alice', phone: '+5535999990001', attendee: 'Alice Silva',
    service_id: 1, service_name: 'Corte de cabelo', start: '2026-12-19T16:00:00Z', end: '2026-12-19T17:00:00Z',
    expected_minutes: 60, delay_minutes: 0, price_cents: 3000, status: 'confirmed', origin: 'online',
    revision: 0, request_key: 'key-a4', scheduled_at: '2026-12-16T15:00:00Z',
  });
  assert.throws(() => del(s, admin, { id: 'alice', confirm_name: 'Alice Silva' }),
    e => e.status === 409 && /atendimento futuro ativo/.test(e.message));
  assert.equal(s.customers.length, 2);
  // Cancelando antes, a exclusão passa.
  s.appointments.find(a => a.id === 'a4').status = 'cancelled';
  assert.equal(del(s, admin, { id: 'alice', confirm_name: 'Alice Silva' }).result.anonymized_appointments, 4);
});

test('confirmação forte: nome errado ou ausente não exclui', () => {
  const s = stateWithAlice();
  assert.throws(() => del(s, admin, { id: 'alice', confirm_name: 'Alice' }), e => e.status === 400);
  assert.throws(() => del(s, admin, { id: 'alice' }), e => e.status === 400);
  assert.equal(s.customers.length, 2);
});

test('cliente inexistente é 404 e a conta do barbeiro não se exclui', () => {
  const s = stateWithAlice();
  assert.throws(() => del(s, admin, { id: 'ninguem', confirm_name: 'Ninguém' }), e => e.status === 404);
  s.customers.push({ id: 'barber', name: 'Barbeiro', phone: '+5535999990009', email: '', blocked: false, price_notices: false });
  assert.throws(() => del(s, admin, { id: 'barber', confirm_name: 'Barbeiro' }), e => e.status === 409);
});

test('página de privacidade é pública: nem o barbeiro é desviado dela', async () => {
  const { shouldRedirectToPanel } = await import('../src/landing.js');
  assert.equal(shouldRedirectToPanel({ admin: true, hash: '#privacidade' }), false);
  assert.equal(shouldRedirectToPanel({ admin: false, hash: '#privacidade' }), false);
});
