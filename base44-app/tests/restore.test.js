import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';

const now = '2026-12-08T10:00:00Z';
const alice = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice' };
const admin = { id: 'barber', role: 'admin' };
function call(s, user, action, data = {}, at = now) { return dispatch(s, user, action, data, new Date(at)); }
function profile(s, user = alice, phone = '11999990000') { call(s, user, 'profile', { name: user.full_name, phone, price_notices: true }); }
function sourceState() {
  const s = seed(); profile(s);
  const a = call(s, alice, 'reserve', { service_id: 1, start: '2026-12-09T09:00:00-03:00', request_key: 'src-res-1' }).result.appointment;
  call(s, admin, 'payment', { id: a.id, amount: 3000, method: 'pix', reason: '', request_key: 'src-pay-1' });
  return { state: s, appointment: a };
}
function makeBackup(s) { return call(s, admin, 'backup').result; }

// S6: backup válido restaura tudo num estado vazio, com os mesmos IDs
test('S6: backup válido restaura agenda, pagamento e cliente num estado vazio', () => {
  const { state, appointment } = sourceState();
  const backup = makeBackup(state);
  const target = seed();
  const r = call(target, admin, 'restore', { backup });
  assert.equal(r.result.message, 'Backup restaurado.');
  assert.deepEqual(r.result.counts, { customers: 1, appointments: 1, payments: 1, expenses: 0, incomes: 0 });
  assert.equal(target.appointments.length, 1);
  assert.equal(target.appointments[0].id, appointment.id);
  assert.equal(target.appointments[0].service_name, 'Corte de cabelo');
  assert.equal(target.payments.length, 1);
  assert.equal(target.payments[0].amount, 3000);
  assert.equal(target.customers.length, 1);
  assert.equal(target.customers[0].name, 'Alice');
  assert.equal(JSON.stringify(target), JSON.stringify(state));
});

// S6: versão diferente é recusada e nada muda
test('S6: backup com versão diferente é recusado', () => {
  const { state } = sourceState();
  const backup = { ...makeBackup(state), version: 2 };
  const target = seed();
  assert.throws(() => call(target, admin, 'restore', { backup }), /incompatível/);
  assert.equal(target.appointments.length, 0);
});

// S6: payload incompleto é recusado
test('S6: backup com payload incompleto é recusado', () => {
  const { state } = sourceState();
  const backup = makeBackup(state);
  const broken = { version: 1, exported_at: backup.exported_at, payload: { ...backup.payload } };
  delete broken.payload.payments;
  const target = seed();
  assert.throws(() => call(target, admin, 'restore', { backup: broken }), /Backup inválido/);
  assert.equal(target.appointments.length, 0);
  const badStatus = { version: 1, exported_at: backup.exported_at, payload: structuredClone(backup.payload) };
  badStatus.payload.appointments[0].status = 'desconhecido';
  assert.throws(() => call(target, admin, 'restore', { backup: badStatus }), /Backup inválido/);
  assert.equal(target.appointments.length, 0);
});

// S6: restaurar por cima de dados sem confirmação é recusado e mantém o original
test('S6: restaurar por cima de dados sem confirmação é recusado', () => {
  const { state } = sourceState();
  const backup = makeBackup(state);
  const target = seed(); profile(target);
  const original = call(target, alice, 'reserve', { service_id: 3, start: '2026-12-09T10:00:00-03:00', request_key: 'tgt-res-1' }).result.appointment;
  assert.throws(() => call(target, admin, 'restore', { backup }), /não está vazia/);
  assert.equal(target.appointments.length, 1);
  assert.equal(target.appointments[0].id, original.id);
});

// S6: restaurar por cima de dados com confirm funciona e deixa o estado igual ao backup
test('S6: restaurar por cima de dados com confirm funciona', () => {
  const { state } = sourceState();
  const backup = makeBackup(state);
  const target = seed(); profile(target);
  call(target, alice, 'reserve', { service_id: 3, start: '2026-12-09T10:00:00-03:00', request_key: 'tgt-res-2' });
  const r = call(target, admin, 'restore', { backup, confirm: true });
  assert.equal(r.result.message, 'Backup restaurado.');
  assert.equal(JSON.stringify(target), JSON.stringify(state));
});

// S6: cliente comum não restaura; sem login também não
test('S6: cliente comum e visitante não restauram', () => {
  const { state } = sourceState();
  const backup = makeBackup(state);
  assert.throws(() => call(seed(), alice, 'restore', { backup }), /Acesso exclusivo do barbeiro/);
  assert.throws(() => call(seed(), null, 'restore', { backup }), /precisa entrar/);
});

// S6: restaurar o mesmo backup duas vezes não duplica nada
test('S6: restaurar o mesmo backup duas vezes não duplica', () => {
  const { state } = sourceState();
  const backup = makeBackup(state);
  const target = seed();
  call(target, admin, 'restore', { backup });
  call(target, admin, 'restore', { backup, confirm: true });
  assert.equal(target.appointments.length, 1);
  assert.equal(target.payments.length, 1);
  assert.equal(target.customers.length, 1);
  assert.equal(JSON.stringify(target), JSON.stringify(state));
});
