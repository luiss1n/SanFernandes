import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';

const now = '2026-12-08T10:00:00Z';
const alice = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice' };
const admin = { id: 'barber', role: 'admin' };
function call(s, user, action, data = {}, at = now) { return dispatch(s, user, action, data, new Date(at)); }
function profile(s, user = alice, phone = '11999990000') { call(s, user, 'profile', { name: user.full_name, phone, price_notices: true }); }
function reserve(s, start = '2026-12-09T09:00:00-03:00', key = 'res-1-key') {
  return call(s, alice, 'reserve', { service_id: 1, start, request_key: key }).result.appointment;
}

// M1: delay em atendimento concluído deve ser recusado
test('M1: delay em atendimento concluído é recusado', () => {
  const s = seed(); profile(s);
  const a = reserve(s);
  call(s, admin, 'adminChange', { id: a.id, action: 'complete' });
  assert.throws(
    () => call(s, admin, 'adminChange', { id: a.id, action: 'delay', minutes: 15 }),
    /não está ativo/
  );
});

// M1: price em atendimento cancelado deve ser recusado
test('M1: price em atendimento cancelado é recusado', () => {
  const s = seed(); profile(s);
  const a = reserve(s);
  call(s, admin, 'adminChange', { id: a.id, action: 'cancel' });
  assert.throws(
    () => call(s, admin, 'adminChange', { id: a.id, action: 'price', price_cents: 4000 }),
    /não está ativo/
  );
});

// M1: price em atendimento com falta deve ser recusado
test('M1: price em atendimento com falta é recusado', () => {
  const s = seed(); profile(s);
  const a = reserve(s);
  call(s, admin, 'adminChange', { id: a.id, action: 'no_show' });
  assert.throws(
    () => call(s, admin, 'adminChange', { id: a.id, action: 'price', price_cents: 4000 }),
    /não está ativo/
  );
});

// M1 (controle): delay e price em atendimento confirmado continuam funcionando
test('M1 controle: delay e price em atendimento confirmado funcionam', () => {
  const s = seed(); profile(s);
  const a = reserve(s);
  const d = call(s, admin, 'adminChange', { id: a.id, action: 'delay', minutes: 15 });
  assert.equal(d.result.appointment.delay_minutes, 15);
  const p = call(s, admin, 'adminChange', { id: a.id, action: 'price', price_cents: 4000 });
  assert.equal(p.result.appointment.price_cents, 4000);
});

// M2 (servidor): pagamento com a mesma request_key duas vezes cria só 1 movimento
test('M2: pagamento repetido com a mesma chave não duplica', () => {
  const s = seed(); profile(s);
  const a = reserve(s);
  const pay = { id: a.id, amount: 3000, method: 'pix', reason: '', request_key: 'pay-1-key' };
  assert.equal(call(s, admin, 'payment', pay).result.message, 'Movimento registrado.');
  assert.equal(call(s, admin, 'payment', pay).result.message, 'Movimento já registrado.');
  assert.equal(s.payments.length, 1);
  assert.equal(s.payments[0].amount, 3000);
});

// M2 (servidor): mesma chave com valor diferente é recusada
test('M2: mesma chave de pagamento com valor diferente é recusada', () => {
  const s = seed(); profile(s);
  const a = reserve(s);
  call(s, admin, 'payment', { id: a.id, amount: 3000, method: 'pix', reason: '', request_key: 'pay-2-key' });
  assert.throws(
    () => call(s, admin, 'payment', { id: a.id, amount: 5000, method: 'pix', reason: '', request_key: 'pay-2-key' }),
    /já usada/
  );
  assert.equal(s.payments.length, 1);
});

// M2 (servidor): reserva repetida com a mesma request_key não duplica
test('M2: reserva repetida com a mesma chave não duplica', () => {
  const s = seed(); profile(s);
  const first = reserve(s, '2026-12-09T09:00:00-03:00', 'res-dup-key');
  const second = call(s, alice, 'reserve', { service_id: 1, start: '2026-12-09T09:00:00-03:00', request_key: 'res-dup-key' }).result.appointment;
  assert.equal(second.id, first.id);
  assert.equal(s.appointments.length, 1);
});
