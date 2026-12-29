import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch, openingFor } from '../supabase/functions/barber/shared/domain.js';

const now = new Date('2026-12-28T12:00:00.000Z'); // segunda 09:00 SP
const admin = { id: 'owner', email: 'dono@diniz.local', full_name: 'Lucas Diniz', role: 'admin' };
const client = { id: 'cliente-1', email: 'c@x.local', full_name: 'Cliente Um', role: 'user' };
function stateWithCustomer() {
  const s = seed();
  s.customers.push({ id: client.id, name: 'Cliente Um', phone: '+5535999990001', email: client.email, blocked: false, price_notices: true });
  return s;
}

test('catálogo é o da página pública da Diniz', () => {
  assert.deepEqual(seed().services.map(s => [s.name, s.price_cents, s.reserved_minutes]), [
    ['Cabelo', 3500, 40], ['Barba', 3500, 40], ['Corte e Barba', 6000, 80],
    ['Corte infantil', 3500, 40], ['Corte simples (1 pente)', 2500, 40],
    ['Pezinho', 1500, 20], ['Sobrancelha', 1500, 20], ['Selagem', 6000, 120],
    ['Selagem + corte', 8500, 120], ['Selagem + corte + barba', 11000, 120],
  ]);
});

test('horários por dia da semana: seg tarde, ter-sex, sáb manhã, dom fechado', () => {
  assert.deepEqual(openingFor('2026-12-28'), ['13:00', '18:30']); // segunda
  assert.deepEqual(openingFor('2026-12-29'), ['09:00', '18:30']); // terça
  assert.deepEqual(openingFor('2027-01-01'), ['09:00', '18:30']); // sexta
  assert.deepEqual(openingFor('2027-01-02'), ['08:00', '16:30']); // sábado
  assert.equal(openingFor('2027-01-03'), null); // domingo
  const s = stateWithCustomer();
  const monday = dispatch(s, client, 'availability', { date: '2026-12-28', service_id: 1, professional_id: 'diniz' }, now).result.slots;
  assert.equal(monday[0].time, '13:00');
  const sunday = dispatch(s, client, 'availability', { date: '2027-01-03', service_id: 1, professional_id: 'diniz' }, now).result.slots;
  assert.equal(sunday.length, 0);
});

test('comissão incide sobre o recebido, não sobre o preço marcado', () => {
  const s = stateWithCustomer();
  const a = dispatch(s, client, 'reserve', {
    service_id: 3, professional_id: 'alemao', start: '2026-12-29T12:00:00.000Z',
    attendee: 'Cliente Um', request_key: 'chave-parcial',
  }, now).result.appointment;
  dispatch(s, admin, 'adminChange', { id: a.id, action: 'complete' }, now);
  // Pagou só metade dos R$ 60: comissão de 50% sobre R$ 30 recebidos.
  dispatch(s, admin, 'payment', { id: a.id, amount: 3000, method: 'pix', reason: '', request_key: 'pag-parcial' }, now);
  const agenda = dispatch(s, admin, 'adminAgenda', { date: '2026-12-29' }, now).result;
  const alemao = agenda.professionals.find(p => p.id === 'alemao');
  assert.equal(alemao.month_received_cents, 3000);
  assert.equal(alemao.month_commission_cents, 1500);
  const diniz = agenda.professionals.find(p => p.id === 'diniz');
  assert.equal(diniz.month_received_cents, 0);
});
