import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';

const admin = { id: 'barber', role: 'admin' };
const client = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice' };
const now = new Date('2026-12-11T15:00:00Z');
const agenda = (s, date = '2026-12-11', user = admin) => dispatch(s, user, 'adminAgenda', { date }, now).result;
let seq = 0;
function appointment(s, { start, status = 'completed', price_cents = 3000 }) {
  const a = {
    id: `appt-${++seq}`, customer_id: null, created_by: 'barber', phone: '+5511999990000',
    attendee: 'Cliente', service_id: 1, service_name: 'Corte de cabelo',
    start, end: new Date(Date.parse(start) + 3600000).toISOString(),
    expected_minutes: 60, delay_minutes: 0, price_cents, status,
    origin: 'manual', revision: 0, request_key: `key-${seq}`, scheduled_at: start,
  };
  s.appointments.push(a);
  return a;
}
function payment(s, a, { amount, method = 'pix', received_at }) {
  s.payments.push({ id: `pay-${++seq}`, appointment_id: a.id, amount, method, reason: '', request_key: `pay-key-${seq}`, received_at });
}

test('mês vazio: zeros, ticket null e comparativo zerado', () => {
  const month = agenda(seed()).month;
  assert.deepEqual(month, {
    month: '2026-12', previous_month: '2026-11',
    received_cents: 0, previous_received_cents: 0,
    completed_count: 0, average_ticket_cents: null,
    by_method: { pix: 0, cash: 0, card: 0 },
    top_services: [], peak_hour: null,
  });
});

test('recebido, concluídos, ticket e quebra por método do mês', () => {
  const s = seed();
  const a = appointment(s, { start: '2026-12-05T12:00:00Z' });
  const b = appointment(s, { start: '2026-12-06T12:00:00Z', price_cents: 5500 });
  appointment(s, { start: '2026-12-07T12:00:00Z', status: 'confirmed' }); // não concluído
  appointment(s, { start: '2026-12-08T12:00:00Z', status: 'no_show' }); // falta não conta
  payment(s, a, { amount: 3000, method: 'pix', received_at: '2026-12-05T13:00:00Z' });
  payment(s, b, { amount: 5500, method: 'card', received_at: '2026-12-06T13:00:00Z' });
  payment(s, b, { amount: -500, method: 'card', received_at: '2026-12-06T14:00:00Z' }); // devolução
  const month = agenda(s).month;
  assert.equal(month.received_cents, 8000);
  assert.equal(month.completed_count, 2);
  assert.equal(month.average_ticket_cents, 4000);
  assert.deepEqual(month.by_method, { pix: 3000, cash: 0, card: 5000 });
});

test('pagamento de atendimento de outro mês conta no mês em que entrou', () => {
  const s = seed();
  const november = appointment(s, { start: '2026-11-28T12:00:00Z' });
  payment(s, november, { amount: 3000, received_at: '2026-12-02T13:00:00Z' });
  const month = agenda(s).month;
  assert.equal(month.received_cents, 3000);
  assert.equal(month.completed_count, 0);
  assert.equal(month.average_ticket_cents, null);
  // No mês do atendimento, o dinheiro ainda não tinha entrado.
  const prev = agenda(s, '2026-11-28').month;
  assert.equal(prev.received_cents, 0);
  assert.equal(prev.completed_count, 1);
});

test('virada de mês usa o fuso de São Paulo, não UTC', () => {
  const s = seed();
  const a = appointment(s, { start: '2026-11-30T15:00:00Z' });
  // 01/12 02:30Z ainda é 30/11 23:30 em São Paulo: mês anterior.
  payment(s, a, { amount: 1000, received_at: '2026-12-01T02:30:00Z' });
  // 01/12 03:30Z já é 01/12 00:30 em São Paulo: mês atual.
  payment(s, a, { amount: 2000, received_at: '2026-12-01T03:30:00Z' });
  const month = agenda(s).month;
  assert.equal(month.received_cents, 2000);
  assert.equal(month.previous_received_cents, 1000);
});

test('comparativo com o mês anterior, inclusive virada de ano', () => {
  const s = seed();
  const dec = appointment(s, { start: '2026-12-20T12:00:00Z' });
  const jan = appointment(s, { start: '2027-01-10T12:00:00Z' });
  payment(s, dec, { amount: 4000, received_at: '2026-12-20T13:00:00Z' });
  payment(s, jan, { amount: 6000, method: 'cash', received_at: '2027-01-10T13:00:00Z' });
  const month = agenda(s, '2027-01-15').month;
  assert.equal(month.month, '2027-01');
  assert.equal(month.previous_month, '2026-12');
  assert.equal(month.received_cents, 6000);
  assert.equal(month.previous_received_cents, 4000);
});

test('resumo do mês é só do barbeiro', () => {
  const s = seed();
  assert.throws(() => agenda(s, '2026-12-11', client), /barbeiro/);
  assert.throws(() => agenda(s, '2026-12-11', null), /entrar/);
});

test('resumo do mês e gestão compartilham o botão Exportar PDF', async () => {
  const { readFile } = await import('node:fs/promises');
  const adminJs = await readFile(new URL('../src/admin.js', import.meta.url), 'utf8');
  assert.equal((adminJs.match(/data-finance-pdf>Exportar PDF/g) || []).length, 2);
  assert.match(adminJs, /guarded\('\[data-finance-pdf\]'/);
});
