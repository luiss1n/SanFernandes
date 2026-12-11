import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';

const now = '2026-12-08T10:00:00Z';
const admin = { id: 'barber', role: 'admin' };
const alice = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice' };
const carlos = { id: 'carlos', email: 'carlos@example.test', role: 'user', full_name: 'Carlos' };
function call(s, user, action, data = {}, at = now) { return dispatch(s, user, action, data, new Date(at)); }
function profile(s, user = alice, phone = '11999990000') { call(s, user, 'profile', { name: user.full_name, phone, price_notices: true }); }

// Estado-fonte com cliente, agendamento, pagamento, pedido pendente e bloqueio.
function sourceState() {
  const s = seed(); profile(s);
  const a = call(s, alice, 'reserve', { service_id: 1, start: '2026-12-09T09:00:00-03:00', request_key: 'src-res-1' }).result.appointment;
  call(s, admin, 'payment', { id: a.id, amount: 3000, method: 'pix', reason: '', request_key: 'src-pay-1' });
  // Com pagamento registrado, o cancelamento do cliente vira pedido pendente.
  call(s, alice, 'change', { id: a.id, action: 'cancel' });
  call(s, admin, 'block', { start: '2026-12-10T09:00:00-03:00', end: '2026-12-10T10:00:00-03:00', reason: 'Manutenção' });
  return { state: s, appointment: a };
}
function makeBackup(s) { return call(s, admin, 'backup').result; }
function brokenBackup(mutator) {
  const { state } = sourceState();
  const backup = structuredClone(makeBackup(state));
  mutator(backup.payload);
  return backup;
}
function restoreIntoEmpty(backup) {
  const target = seed();
  const before = structuredClone(target);
  assert.throws(() => call(target, admin, 'restore', { backup, confirm: true }), /Backup inválido/);
  assert.deepEqual(target, before, 'backup inválido não pode alterar nada');
}

// P1: requests:[null] é recusado e nada muda (antes do patch, restaurava e adminAgenda quebrava com TypeError em r.status)
test('P1: backup com requests:[null] é recusado e nada muda', () => {
  restoreIntoEmpty(brokenBackup(p => { p.requests = [null]; }));
});

// P1: request com appointment_id inexistente é recusado
test('P1: request com appointment_id inexistente é recusado', () => {
  restoreIntoEmpty(brokenBackup(p => { p.requests[0].appointment_id = 'inexistente'; }));
});

// P1: blocks:[null] é recusado e nada muda
test('P1: backup com blocks:[null] é recusado e nada muda', () => {
  restoreIntoEmpty(brokenBackup(p => { p.blocks = [null]; }));
});

// P1: notices:[null] é recusado e nada muda
test('P1: backup com notices:[null] é recusado e nada muda', () => {
  restoreIntoEmpty(brokenBackup(p => { p.notices = [null]; }));
});

// P1: audit:[null] é recusado e nada muda
test('P1: backup com audit:[null] é recusado e nada muda', () => {
  restoreIntoEmpty(brokenBackup(p => { p.audit = [null]; }));
});

// P1: backup válido com todas as listas continua restaurando (inclui um request pendente válido)
test('P1: backup válido com todas as listas restaura e a agenda abre sem erro', () => {
  const { state, appointment } = sourceState();
  const backup = makeBackup(state);
  const target = seed();
  const r = call(target, admin, 'restore', { backup });
  assert.equal(r.result.message, 'Backup restaurado.');
  assert.equal(target.requests.length, 1);
  assert.equal(target.requests[0].status, 'pending');
  assert.equal(target.requests[0].appointment_id, appointment.id);
  assert.equal(target.blocks.length, 1);
  assert.ok(target.audit.length > 0);
  assert.ok(target.notices.length > 0);
  const agenda = call(target, admin, 'adminAgenda', { date: '2026-12-09' }).result;
  assert.equal(agenda.requests.length, 1);
  assert.equal(agenda.requests[0].appointment.id, appointment.id);
});

// P1: appointment com service_id inexistente é recusado
test('P1: appointment com service_id inexistente é recusado', () => {
  restoreIntoEmpty(brokenBackup(p => { p.appointments[0].service_id = 999; }));
});

// P1: service com estimativa menor que a reserva é recusado
test('P1: service com estimativa menor que a reserva é recusado', () => {
  restoreIntoEmpty(brokenBackup(p => { p.services[1].expected_minutes = 30; }));
});

// P1: payment com appointment_id inexistente é recusado
test('P1: payment com appointment_id inexistente é recusado', () => {
  restoreIntoEmpty(brokenBackup(p => { p.payments[0].appointment_id = 'inexistente'; }));
});

// A2b: reserva manual para telefone não cadastrado fica órfã; depois do profile com o mesmo telefone, aparece em Meus horários
test('A2b: reserva manual órfã passa a aparecer no histórico depois do profile com o mesmo telefone', () => {
  const s = seed();
  const r = call(s, admin, 'adminReserve', { service_id: 1, start: '2026-12-09T09:00:00-03:00', request_key: 'manual-a2b-1', phone: '11988887777', attendee: 'Carlos' });
  assert.equal(r.result.appointment.customer_id, null);
  assert.equal(call(s, carlos, 'history').result.appointments.length, 0);
  profile(s, carlos, '11988887777');
  assert.equal(s.appointments[0].customer_id, 'carlos');
  const history = call(s, carlos, 'history').result;
  assert.equal(history.appointments.length, 1);
  assert.equal(history.appointments[0].id, r.result.appointment.id);
});

// A2b controle: profile com outro telefone não vincula a reserva manual
test('A2b controle: profile com outro telefone não vincula a reserva manual', () => {
  const s = seed();
  call(s, admin, 'adminReserve', { service_id: 1, start: '2026-12-09T09:00:00-03:00', request_key: 'manual-a2b-2', phone: '11988887777', attendee: 'Carlos' });
  profile(s, carlos, '11977776666');
  assert.equal(s.appointments[0].customer_id, null);
  assert.equal(call(s, carlos, 'history').result.appointments.length, 0);
});

// A2b: atualizar o perfil de um cliente existente também vincula um agendamento órfão do mesmo telefone
test('A2b: atualizar perfil existente vincula agendamento órfão do mesmo telefone', () => {
  const s = seed(); profile(s, carlos, '11988887777');
  s.appointments.push({ id: 'orfao-1', customer_id: null, created_by: 'barber', phone: '+5511988887777', attendee: 'Carlos', service_id: 1, service_name: 'Corte de cabelo', start: '2026-12-09T09:00:00.000Z', end: '2026-12-09T10:00:00.000Z', expected_minutes: 60, delay_minutes: 0, price_cents: 3000, status: 'confirmed', origin: 'manual', revision: 0, request_key: 'manual-a2b-3', scheduled_at: '2026-12-08T10:00:00.000Z' });
  assert.equal(call(s, carlos, 'history').result.appointments.length, 0);
  profile(s, carlos, '11988887777');
  assert.equal(s.appointments[0].customer_id, 'carlos');
  assert.equal(call(s, carlos, 'history').result.appointments.length, 1);
});
