import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';

const now = '2026-12-08T10:00:00Z';
const alice = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice' };
const admin = { id: 'barber', role: 'admin' };
function call(s, user, action, data = {}, at = now) { return dispatch(s, user, action, data, new Date(at)); }
function profile(s, phone, name = 'Alice') {
  return call(s, alice, 'profile', { name, phone, price_notices: true });
}

test('celular formatado (35) 99879-6701 é aceito e gravado como +5535998796701', () => {
  const s = seed();
  profile(s, '(35) 99879-6701');
  assert.equal(s.customers[0].phone, '+5535998796701');
});

test('celular só com dígitos 35998796701 é aceito', () => {
  const s = seed();
  profile(s, '35998796701');
  assert.equal(s.customers[0].phone, '+5535998796701');
});

test('celular com +55 e formato +55 (35) 99879-6701 é aceito', () => {
  const s = seed();
  profile(s, '+55 (35) 99879-6701');
  assert.equal(s.customers[0].phone, '+5535998796701');
});

test('fixo com 10 dígitos (35) 9879-6701 é recusado com 400', () => {
  const s = seed();
  assert.throws(() => profile(s, '(35) 9879-6701'), e => e.status === 400 && /\(XX\) XXXXX-XXXX/.test(e.message));
  assert.equal(s.customers.length, 0);
});

test('celular com 10 dígitos (35) 99879-670 é recusado com 400', () => {
  const s = seed();
  assert.throws(() => profile(s, '(35) 99879-670'), e => e.status === 400);
});

test('celular com 12 dígitos (35) 99879-67012 é recusado com 400', () => {
  const s = seed();
  assert.throws(() => profile(s, '(35) 99879-67012'), e => e.status === 400);
});

test('DDD 00 é recusado com 400', () => {
  const s = seed();
  assert.throws(() => profile(s, '(00) 99879-6701'), e => e.status === 400);
});

test('terceiro dígito diferente de 9, (35) 89879-6701, é recusado com 400', () => {
  const s = seed();
  assert.throws(() => profile(s, '(35) 89879-6701'), e => e.status === 400);
});

test('telefone vazio é recusado com 400', () => {
  const s = seed();
  assert.throws(() => profile(s, ''), e => e.status === 400);
});

test('reserva manual do barbeiro com fixo é recusada; com celular é aceita', () => {
  const s = seed();
  assert.throws(() => call(s, admin, 'adminReserve', { service_id: 1, start: '2026-12-09T09:00:00-03:00', request_key: 'manual-fixo-1', phone: '(35) 9879-6701', attendee: 'Carlos' }), e => e.status === 400);
  const r = call(s, admin, 'adminReserve', { service_id: 1, start: '2026-12-09T09:00:00-03:00', request_key: 'manual-cel-1', phone: '(35) 99879-6701', attendee: 'Carlos' });
  assert.equal(r.result.appointment.phone, '+5535998796701');
});

test('nome com 120 caracteres é aceito; com 121 é recusado com 400', () => {
  const s = seed();
  profile(s, '(35) 99879-6701', 'A'.repeat(120));
  assert.equal(s.customers[0].name.length, 120);
  const s2 = seed();
  assert.throws(() => profile(s2, '(35) 99879-6701', 'A'.repeat(121)), e => e.status === 400);
});
