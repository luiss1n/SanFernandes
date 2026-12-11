import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';
import { checkRateLimit, resetRateLimits } from '../supabase/functions/barber/shared/rate-limit.js';

const now = '2026-12-08T10:00:00Z';
const alice = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice' };
const bob = { id: 'bob', email: 'bob@example.test', role: 'user', full_name: 'Bob' };
const carol = { id: 'carol', email: 'carol@example.test', role: 'user', full_name: 'Carol' };
const admin = { id: 'barber', role: 'admin' };
function call(s, user, action, data = {}, at = now) { return dispatch(s, user, action, data, new Date(at)); }
function profile(s, user, phone) { return call(s, user, 'profile', { name: user.full_name, phone, price_notices: true }); }

// S9: segunda conta não pode reivindicar o telefone de outra
test('S9: cadastrar telefone de outro cliente é recusado com 409 genérico', () => {
  const s = seed();
  profile(s, alice, '11999990000');
  assert.equal(s.customers[0].phone, '+5511999990000');
  assert.throws(
    () => profile(s, bob, '11999990000'),
    e => e.status === 409 && /Não foi possível salvar esses dados/.test(e.message) && !/11999990000/.test(e.message) && !/existe/i.test(e.message)
  );
  assert.equal(s.customers.length, 1);
  assert.equal(s.customers[0].id, 'alice');
});

// S9: órfão com o telefone disputado não é vinculado a quem tentou roubar
test('S9: órfão não é vinculado à conta que tentou cadastrar o telefone alheio', () => {
  const s = seed();
  const manual = call(s, admin, 'adminReserve', {
    service_id: 1, start: '2026-12-09T09:00:00-03:00',
    phone: '11999990000', attendee: 'Alice', request_key: 'manual-orfao-1',
  });
  assert.equal(manual.result.appointment.customer_id, null);
  profile(s, alice, '11999990000');
  assert.equal(s.appointments[0].customer_id, 'alice');
  assert.throws(() => profile(s, bob, '11999990000'), e => e.status === 409);
  assert.equal(s.appointments[0].customer_id, 'alice');
  assert.equal(call(s, bob, 'history').result.appointments.length, 0);
});

// S9 (controle): telefone livre cadastra normal e A2b continua vinculando órfão
test('S9 controle: telefone livre cadastra e órfão é vinculado (A2b preservado)', () => {
  const s = seed();
  call(s, admin, 'adminReserve', {
    service_id: 1, start: '2026-12-09T09:00:00-03:00',
    phone: '11988880000', attendee: 'Carol', request_key: 'manual-orfao-2',
  });
  profile(s, carol, '11988880000');
  assert.equal(s.appointments[0].customer_id, 'carol');
  assert.equal(call(s, carol, 'history').result.appointments.length, 1);
});

// A5: pendente com início passado vira 'confirmed' gravado, não só visual
test('A5: segunda reserva vencida é gravada como confirmed e a leitura persiste a normalização', () => {
  const s = seed();
  profile(s, alice, '11999990000');
  call(s, alice, 'reserve', { service_id: 1, start: '2026-12-09T09:00:00-03:00', request_key: 'a5-primeira-1' });
  call(s, alice, 'reserve', { service_id: 1, start: '2026-12-09T11:00:00-03:00', request_key: 'a5-segunda-1' });
  assert.equal(s.appointments[1].status, 'pending');
  const first = call(s, alice, 'history', {}, '2026-12-09T15:00:00Z');
  assert.equal(first.write, true);
  assert.equal(s.appointments[1].status, 'confirmed');
  assert.equal(s.appointments[1].revision, 1);
  const second = call(s, alice, 'history', {}, '2026-12-09T15:00:00Z');
  assert.equal(second.write, false);
});

// A5 (controle): pendente futuro ainda pode ser aprovado pelo barbeiro
test('A5 controle: pendente futuro é aprovado pelo barbeiro', () => {
  const s = seed();
  profile(s, alice, '11999990000');
  call(s, alice, 'reserve', { service_id: 1, start: '2026-12-09T09:00:00-03:00', request_key: 'a5c-primeira-1' });
  const second = call(s, alice, 'reserve', { service_id: 1, start: '2026-12-09T11:00:00-03:00', request_key: 'a5c-segunda-1' });
  assert.equal(second.result.appointment.status, 'pending');
  const approved = call(s, admin, 'adminChange', { id: second.result.appointment.id, action: 'approve' });
  assert.equal(approved.result.appointment.status, 'confirmed');
});

// A5: depois de normalizada, aprovar a reserva vencida falha (não está mais pendente)
test('A5: aprovar reserva já normalizada falha com aguardando aprovação', () => {
  const s = seed();
  profile(s, alice, '11999990000');
  call(s, alice, 'reserve', { service_id: 1, start: '2026-12-09T09:00:00-03:00', request_key: 'a5n-primeira-1' });
  const second = call(s, alice, 'reserve', { service_id: 1, start: '2026-12-09T11:00:00-03:00', request_key: 'a5n-segunda-1' });
  call(s, alice, 'history', {}, '2026-12-09T15:00:00Z');
  assert.equal(s.appointments[1].status, 'confirmed');
  assert.throws(
    () => call(s, admin, 'adminChange', { id: second.result.appointment.id, action: 'approve' }),
    /não está aguardando aprovação/
  );
});

// S10: limite por chave e janela
test('S10: permite 30 na janela e nega a 31ª', () => {
  resetRateLimits();
  const t0 = 1000000;
  for (let i = 0; i < 30; i++) assert.equal(checkRateLimit('ip:1.2.3.4:w', 30, t0 + i * 100), true);
  assert.equal(checkRateLimit('ip:1.2.3.4:w', 30, t0 + 3000), false);
});

test('S10: após 60 s a janela libera de novo', () => {
  resetRateLimits();
  const t0 = 2000000;
  for (let i = 0; i < 30; i++) checkRateLimit('ip:5.6.7.8:w', 30, t0);
  assert.equal(checkRateLimit('ip:5.6.7.8:w', 30, t0), false);
  assert.equal(checkRateLimit('ip:5.6.7.8:w', 30, t0 + 60001), true);
});

test('S10: chaves diferentes são independentes e reset limpa', () => {
  resetRateLimits();
  const t0 = 3000000;
  for (let i = 0; i < 30; i++) checkRateLimit('ip:9.9.9.9:w', 30, t0);
  assert.equal(checkRateLimit('ip:9.9.9.9:w', 30, t0), false);
  assert.equal(checkRateLimit('ip:8.8.8.8:w', 30, t0), true);
  assert.equal(checkRateLimit('user:alice:w', 30, t0), true);
  resetRateLimits();
  assert.equal(checkRateLimit('ip:9.9.9.9:w', 30, t0), true);
});
