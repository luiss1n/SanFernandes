import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';
import { executeWithIdentity as execute } from '../supabase/functions/barber/shared/identity.js';

const now = '2026-12-08T10:00:00Z';
const alice = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice' };
const bob = { id: 'bob', email: 'bob@example.test', role: 'user', full_name: 'Bob' };
const admin = { id: 'barber', role: 'admin' };
function call(s, user, action, data = {}, at = now) { return dispatch(s, user, action, data, new Date(at)); }
function profile(s, user = alice, phone = '11999990000') { call(s, user, 'profile', { name: user.full_name, phone, price_notices: true }); }
function reserve(s, user = alice, start = '2026-12-09T09:00:00-03:00', key = 'reservation-key-1') {
  return call(s, user, 'reserve', { service_id: 1, start, request_key: key });
}

test('catálogo preserva preços e duração reais do projeto', () => {
  const s = seed();
  assert.deepEqual(s.services.map(x => x.price_cents), [3500, 3500, 6000, 3500, 2500, 1500, 1500, 6000, 8500, 11000]);
  assert.equal(s.services[2].reserved_minutes, 80);
  assert.equal(s.services[2].expected_minutes, 80);
  assert.equal(s.services[1].price_from, true); // Barba a partir de R$ 35
});
test('grade por dia da semana, domingo e horizonte são validados no servidor', () => {
  const s = seed(); profile(s);
  // segunda 14/12 só abre 13h; domingo 13/12 fechado; fora da grade; horizonte
  for (const start of ['2026-12-14T09:00:00-03:00', '2026-12-13T09:00:00-03:00', '2026-12-09T09:15:00-03:00', '2027-02-09T09:00:00-03:00']) {
    assert.throws(() => reserve(s, alice, start), /funcionamento|meses/);
  }
  const slots = call(s, null, 'availability', { date: '2026-12-09', service_id: 1 }).result.slots;
  assert(slots.some(x => x.time === '09:00'));
  assert(slots.some(x => x.time === '11:30')); // sem bloqueio de almoço confirmado
  const monday = call(s, null, 'availability', { date: '2026-12-14', service_id: 1 }).result.slots;
  assert.equal(monday[0].time, '13:00');
  const saturday = call(s, null, 'availability', { date: '2026-12-12', service_id: 1 }).result.slots;
  assert.equal(saturday[0].time, '08:00');
  assert.equal(saturday.at(-1).time, '16:00'); // Cabelo 40min termina até fechar (17h)
  assert.throws(() => call(s, null, 'availability', { date: '2026-02-31', service_id: 1 }), /data/);
});
test('horizonte usa meses de calendário e o fuso de São Paulo', () => {
  const s = seed(); profile(s);
  assert.equal(call(s, alice, 'session', {}, '2026-12-09T01:00:00Z').result.today, '2026-12-08');
  call(s, alice, 'reserve', { service_id: 1, start: '2027-02-27T09:00:00-03:00', request_key: 'month-end-key' }, '2026-12-31T10:00:00Z');
});
test('sobreposição, idempotência e limite por telefone', () => {
  // S9: cada conta tem seu próprio telefone; o limite de 2 futuros é por
  // telefone da própria conta (antes o teste compartilhava um telefone).
  const s = seed(); profile(s); profile(s, bob, '11988880000');
  const first = reserve(s).result.appointment;
  assert.equal(reserve(s).result.appointment.id, first.id);
  assert.equal(s.appointments.length, 1);
  assert.throws(() => reserve(s, bob), /ocupado/);
  const second = reserve(s, alice, '2026-12-10T09:00:00-03:00', 'reservation-key-2').result.appointment;
  assert.equal(second.status, 'pending');
  assert.throws(() => reserve(s, alice, '2026-12-11T09:00:00-03:00', 'reservation-key-3'), /dois agendamentos/);
  assert.throws(() => reserve(s, alice, '2026-12-12T09:00:00-03:00'), /identificação/);
});
test('cliente não acessa reserva alheia nem altera telefone para contornar limite', () => {
  const s = seed(); profile(s); profile(s, bob, '11988880000');
  const item = reserve(s).result.appointment;
  assert.throws(() => call(s, bob, 'change', { id: item.id, action: 'cancel' }), /encontrado/);
  assert.equal(call(s, bob, 'history').result.appointments.length, 0);
  assert.throws(() => call(s, alice, 'profile', { name: 'Alice', phone: '11911112222', price_notices: true }), /barbeiro/);
  assert.throws(() => call(s, alice, 'adminAgenda', { date: '2026-12-09' }), /barbeiro/);
  assert.throws(() => reserve(s, null), /entrar/);
});
test('preço preservado, pagamentos divididos, devolução e histórico protegido', () => {
  const s = seed(); profile(s);
  const item = reserve(s).result.appointment;
  call(s, admin, 'service', { id: 1, price_cents: 4000, reserved_minutes: 30, expected_minutes: 30 });
  assert.equal(item.price_cents, 3500);
  call(s, admin, 'adminChange', { id: item.id, action: 'complete' });
  assert.equal(call(s, alice, 'history').result.appointments[0].paid_cents, 0);
  const p = { id: item.id, amount: 1500, method: 'pix', request_key: 'payment-key-1' };
  call(s, admin, 'payment', p); call(s, admin, 'payment', p);
  assert.equal(s.payments.length, 1);
  call(s, admin, 'payment', { ...p, method: 'cash', request_key: 'payment-key-2' });
  assert.throws(() => call(s, admin, 'payment', { ...p, amount: -3600, reason: 'Devolução', request_key: 'refund-key-1' }), /devolução/);
  const result = call(s, alice, 'change', { id: item.id, action: 'cancel' }).result;
  assert(result.requested);
  assert.equal(s.appointments[0].status, 'completed');
  call(s, admin, 'decide', { id: s.requests[0].id, approve: true });
  assert.equal(s.appointments[0].status, 'cancelled');
});
test('bloqueio não pode invalidar reserva existente', () => {
  const s = seed(); profile(s); reserve(s);
  assert.throws(() => call(s, admin, 'block', { start: '2026-12-09T09:00:00-03:00', end: '2026-12-09T10:00:00-03:00', reason: 'Pausa' }), /agendamentos/);
});
test('mudança de preço gera avisos somente para clientes que escolheram receber', () => {
  const s = seed(); profile(s); profile(s, bob, '11988880000');
  s.customers.find(c => c.id === bob.id).price_notices = false;
  call(s, admin, 'service', { id: 1, price_cents: 4000, reserved_minutes: 60, expected_minutes: 60 });
  assert.equal(s.notices.filter(n => n.customer_id === alice.id).length, 1);
  assert.equal(s.notices.filter(n => n.customer_id === bob.id).length, 0);
  call(s, admin, 'service', { id: 1, price_cents: 4000, reserved_minutes: 30, expected_minutes: 30 });
  assert.equal(s.notices.length, 1);
});
test('remarcação usa duração original e conflito preserva o horário existente', () => {
  const s = seed(); profile(s); profile(s, bob, '11988880000');
  const a = reserve(s).result.appointment;
  reserve(s, bob, '2026-12-09T10:00:00-03:00', 'reservation-bob-1');
  assert.throws(() => call(s, alice, 'change', { id: a.id, action: 'reschedule', start: '2026-12-09T10:00:00-03:00' }), /ocupado/);
  assert.equal(a.start, '2026-12-09T12:00:00.000Z');
  call(s, alice, 'change', { id: a.id, action: 'reschedule', start: '2026-12-10T10:00:00-03:00' });
  assert.equal(new Date(a.end) - new Date(a.start), 2400000);
});
test('compare-and-swap impede reserva dupla e repete sem duplicar após resposta perdida', async () => {
  const initial = seed(); profile(initial); profile(initial, bob, '11988880000');
  let record = { revision: 0, payload: initial };
  const store = {
    read: async () => structuredClone(record),
    compare: async (revision, payload) => {
      await new Promise(resolve => setTimeout(resolve, 1));
      if (record.revision !== revision) return false;
      record = { revision: revision + 1, payload: structuredClone(payload) }; return true;
    },
  };
  const data = { service_id: 1, start: '2026-12-09T09:00:00-03:00', request_key: 'concurrent-key' };
  const result = await Promise.allSettled([execute(store, alice, 'reserve', data, new Date(now)), execute(store, bob, 'reserve', data, new Date(now))]);
  assert.equal(result.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(record.payload.appointments.length, 1);
  const owner = record.payload.appointments[0].customer_id === alice.id ? alice : bob;
  const retry = await execute(store, owner, 'reserve', data, new Date(now));
  assert.equal(retry.appointment.id, record.payload.appointments[0].id);
});
