import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';

const now = new Date('2026-12-28T12:00:00.000Z'); // segunda 09:00 SP
const admin = { id: 'owner', email: 'dono@diniz.local', full_name: 'Lucas Diniz', role: 'admin' };
const client = { id: 'cliente-1', email: 'c@x.local', full_name: 'Cliente Um', role: 'user' };
function stateWithCustomer() {
  const s = seed();
  s.customers.push({ id: client.id, name: 'Cliente Um', phone: '+5535999990001', email: client.email, blocked: false, price_notices: true });
  return s;
}
const reserve = (s, pro, key, start = '2026-12-29T12:00:00.000Z') => dispatch(s, client, 'reserve', {
  service_id: 1, professional_id: pro, start, attendee: 'Cliente Um', request_key: key,
}, now).result.appointment;

test('seed tem Diniz e Alemão com comissão padrão declarada', () => {
  assert.deepEqual(seed().professionals, [
    { id: 'diniz', name: 'Diniz', commission_percent: 100, active: true, login_email: '' },
    { id: 'alemao', name: 'Alemão', commission_percent: 50, active: true, login_email: '' },
  ]);
});

test('mesmo horário com barbeiros diferentes não conflita; mesmo barbeiro conflita', () => {
  const s = stateWithCustomer();
  const a = reserve(s, 'diniz', 'chave-lucas-1');
  const b = reserve(s, 'alemao', 'chave-greibe-1');
  assert.equal(a.professional_name, 'Diniz');
  assert.equal(b.professional_name, 'Alemão');
  assert.throws(() => dispatch(s, admin, 'adminReserve', { service_id: 1, professional_id: 'diniz', start: '2026-12-29T12:00:00.000Z', attendee: 'Outro', phone: '(35) 99999-0002', request_key: 'chave-lucas-2' }, now), /ocupado/);
  const slotsLucas = dispatch(s, client, 'availability', { date: '2026-12-29', service_id: 1, professional_id: 'diniz' }, now).result.slots;
  const slotsGreibe = dispatch(s, client, 'availability', { date: '2026-12-29', service_id: 1, professional_id: 'alemao' }, now).result.slots;
  assert.ok(!slotsLucas.some(x => x.time === '09:00'));
  assert.ok(!slotsGreibe.some(x => x.time === '09:00'));
  assert.ok(slotsLucas.some(x => x.time === '10:00'));
});

test('comissão do mês sai do recebido de cada profissional e percentual é configurável', () => {
  const s = stateWithCustomer();
  const a = reserve(s, 'alemao', 'chave-comissao');
  dispatch(s, admin, 'adminChange', { id: a.id, action: 'complete' }, now);
  dispatch(s, admin, 'payment', { id: a.id, amount: 3000, method: 'pix', reason: '', request_key: 'pag-comissao' }, now);
  let agenda = dispatch(s, admin, 'adminAgenda', { date: '2026-12-29' }, now).result;
  let greibe = agenda.professionals.find(p => p.id === 'alemao');
  assert.equal(greibe.month_received_cents, 3000);
  assert.equal(greibe.month_commission_cents, 1500);
  dispatch(s, admin, 'adminProfessionalSave', { id: 'alemao', name: 'Alemão', commission_percent: 60 }, now);
  agenda = dispatch(s, admin, 'adminAgenda', { date: '2026-12-29' }, now).result;
  greibe = agenda.professionals.find(p => p.id === 'alemao');
  assert.equal(greibe.month_commission_cents, 1800);
  assert.throws(() => dispatch(s, client, 'adminProfessionalSave', { id: 'alemao', name: 'Alemão', commission_percent: 10 }, now), /exclusivo/);
});

test('backup antigo sem profissionais restaura e agenda antiga cai no Diniz', () => {
  const old = seed();
  delete old.professionals;
  const s = seed();
  const out = dispatch(s, admin, 'restore', { backup: { version: 1, payload: old }, confirm: true }, now).result;
  assert.ok(out.message);
  assert.equal(s.professionals.length, 2);
  const services = dispatch(s, client, 'services', {}, now).result;
  assert.deepEqual(services.professionals.map(p => p.name), ['Diniz', 'Alemão']);
});
