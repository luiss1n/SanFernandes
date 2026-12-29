import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';

const now = '2026-12-08T10:00:00Z';
const alice = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice' };
const bob = { id: 'bob', email: 'bob@example.test', role: 'user', full_name: 'Bob' };
const admin = { id: 'barber', role: 'admin' };
function call(s, user, action, data = {}, at = now) { return dispatch(s, user, action, data, new Date(at)); }
function profile(s, user = alice, phone = '11999990000') { call(s, user, 'profile', { name: user.full_name, phone, price_notices: true }); }

// A1: selagem 9h-11h (120 min) bloqueia início dentro do bloco
test('A1: atendimento manual longo bloqueia horário dentro do bloco', () => {
  const s = seed(); profile(s);
  const manual = call(s, admin, 'adminReserve', {
    service_id: 8, start: '2026-12-09T09:00:00-03:00',
    phone: '11999990000', attendee: 'Alice', request_key: 'manual-selagem-1',
  });
  assert.equal(manual.result.appointment.end, '2026-12-09T14:00:00.000Z');
  assert.throws(
    () => call(s, alice, 'reserve', { service_id: 1, start: '2026-12-09T10:30:00-03:00', request_key: 'client-1030-1' }),
    /ocupado/
  );
});

// A1 (controle): estimativa maior que a reserva gera aviso no próximo início
test('A1 controle: estimativa maior que a reserva avisa atraso', () => {
  const s = seed(); profile(s);
  Object.assign(s.services[2], { reserved_minutes: 60, expected_minutes: 70 });
  call(s, alice, 'reserve', { service_id: 3, start: '2026-12-09T09:00:00-03:00', request_key: 'cb-9h-key' });
  const slots = call(s, null, 'availability', { date: '2026-12-09', service_id: 1 }).result.slots;
  const ten = slots.find(x => x.time === '10:00');
  assert(ten, 'slot 10:00 deve existir');
  assert.equal(ten.warning, true);
});

// A2: reserva manual vinculada ao cliente pelo telefone
test('A2: reserva manual vinculada ao cliente pelo telefone', () => {
  const s = seed(); profile(s);
  const manual = call(s, admin, 'adminReserve', {
    service_id: 1, start: '2026-12-09T09:00:00-03:00',
    phone: '11999990000', attendee: 'Alice', request_key: 'manual-alice-1',
  });
  assert.equal(manual.result.appointment.customer_id, 'alice');
  const history = call(s, alice, 'history').result.appointments;
  assert.equal(history.length, 1);
  assert.equal(history[0].id, manual.result.appointment.id);
  // Cliente B não vê
  profile(s, bob, '11988880000');
  assert.equal(call(s, bob, 'history').result.appointments.length, 0);
});

// A2 (controle): manual para telefone sem cadastro continua só no painel
test('A2 controle: manual para telefone sem cadastro fica só no painel', () => {
  const s = seed(); profile(s);
  const manual = call(s, admin, 'adminReserve', {
    service_id: 1, start: '2026-12-09T09:00:00-03:00',
    phone: '11977770000', attendee: 'Sem Cadastro', request_key: 'manual-nocad-1',
  });
  assert.equal(manual.result.appointment.customer_id, null);
  assert.equal(call(s, alice, 'history').result.appointments.length, 0);
  const agenda = call(s, admin, 'adminAgenda', { date: '2026-12-09' }).result.appointments;
  assert.equal(agenda.length, 1);
});
