import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';

const admin = { id: 'barber', role: 'admin' };
const client = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice' };
// 11/12/2026 12:00 em São Paulo.
const now = new Date('2026-12-11T15:00:00Z');
const agenda = (s, date = '2026-12-11', user = admin, at = now) => dispatch(s, user, 'adminAgenda', { date }, at).result;
let seq = 0;
function appointment(s, { start, status = 'completed', price_cents = 3000, service_name = 'Corte de cabelo', customer_id = null, phone = '+5511999990000' }) {
  const a = {
    id: `appt-${++seq}`, customer_id, created_by: 'barber', phone,
    attendee: 'Cliente', service_id: 1, service_name,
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
function customer(s, name, phone) {
  const c = { id: `cust-${++seq}`, name, phone, email: '', blocked: false, price_notices: true };
  s.customers.push(c);
  return c;
}
// Data (meio-dia em São Paulo) a N dias de 11/12/2026, para os sumidos.
const daysAgo = n => new Date(Date.parse('2026-12-11T15:00:00Z') - n * 86400000).toISOString();

test('top_services e peak_hour: ranking com empate, limite de 3 e hora mais cedo no empate', () => {
  const s = seed();
  // Horários em UTC; São Paulo é UTC-3 (20:00Z = 17:00, 13:00Z = 10:00).
  appointment(s, { start: '2026-12-02T20:00:00Z' }); // Corte 17h
  appointment(s, { start: '2026-12-03T20:30:00Z' }); // Corte 17h30 -> faixa 17:00
  appointment(s, { start: '2026-12-04T13:00:00Z' }); // Corte 10h
  appointment(s, { start: '2026-12-05T20:00:00Z', service_name: 'Somente barba' }); // 17h
  appointment(s, { start: '2026-12-06T13:00:00Z', service_name: 'Somente barba' }); // 10h
  appointment(s, { start: '2026-12-07T13:30:00Z', service_name: 'Somente barba' }); // faixa 10:00
  appointment(s, { start: '2026-12-08T16:00:00Z', service_name: 'Somente pezinho' }); // 13h
  appointment(s, { start: '2026-12-09T16:30:00Z', service_name: 'Somente pezinho' }); // faixa 13:00
  appointment(s, { start: '2026-12-10T19:00:00Z', service_name: 'Corte social' }); // 16h, 4º lugar
  appointment(s, { start: '2026-12-10T20:00:00Z', status: 'confirmed' }); // não concluído não conta
  appointment(s, { start: '2026-11-20T20:00:00Z' }); // outro mês não conta
  const month = agenda(s).month;
  // Empate 3x3 resolvido por nome; Corte social (1) fica fora do top 3.
  assert.deepEqual(month.top_services, [
    { name: 'Corte de cabelo', count: 3 },
    { name: 'Somente barba', count: 3 },
    { name: 'Somente pezinho', count: 2 },
  ]);
  // Faixas 10:00 e 17:00 empatam com 3; vence a mais cedo.
  assert.deepEqual(month.peak_hour, { hour: '10:00', count: 3 });
});

test('mês sem concluídos: top_services vazio e peak_hour null', () => {
  const s = seed();
  assert.deepEqual(agenda(s).month.top_services, []);
  assert.equal(agenda(s).month.peak_hour, null);
  appointment(s, { start: '2026-12-10T20:00:00Z', status: 'confirmed' });
  appointment(s, { start: '2026-12-10T21:00:00Z', status: 'no_show' });
  assert.deepEqual(agenda(s).month.top_services, []);
  assert.equal(agenda(s).month.peak_hour, null);
});

test('day_by_method: soma do dia com devolução negativa e pagamento de outro dia fora', () => {
  const s = seed();
  const a = appointment(s, { start: '2026-12-11T13:00:00Z' });
  payment(s, a, { amount: 3000, method: 'pix', received_at: '2026-12-11T13:00:00Z' });
  payment(s, a, { amount: 2000, method: 'cash', received_at: '2026-12-11T14:00:00Z' });
  payment(s, a, { amount: 5500, method: 'card', received_at: '2026-12-11T15:00:00Z' });
  payment(s, a, { amount: -500, method: 'card', received_at: '2026-12-11T16:00:00Z' }); // devolução
  payment(s, a, { amount: 9999, method: 'pix', received_at: '2026-12-10T13:00:00Z' }); // outro dia
  // 12/12 02:30Z ainda é 11/12 23:30 em São Paulo: entra no dia.
  payment(s, a, { amount: 700, method: 'cash', received_at: '2026-12-12T02:30:00Z' });
  // 11/12 02:30Z ainda é 10/12 23:30 em São Paulo: fica fora.
  payment(s, a, { amount: 111, method: 'pix', received_at: '2026-12-11T02:30:00Z' });
  const result = agenda(s);
  assert.deepEqual(result.day_by_method, { pix: 3000, cash: 2700, card: 5000 });
  assert.equal(result.received_cents, 10700);
});

test('week: 7 dias a partir de hoje, ignorando cancelado e falta, independente do dia selecionado', () => {
  const s = seed();
  appointment(s, { start: '2026-12-11T13:00:00Z', status: 'completed', price_cents: 1000 });
  appointment(s, { start: '2026-12-11T18:00:00Z', status: 'confirmed', price_cents: 3000 });
  appointment(s, { start: '2026-12-11T20:00:00Z', status: 'pending', price_cents: 2500 });
  appointment(s, { start: '2026-12-11T19:00:00Z', status: 'cancelled', price_cents: 5000 });
  appointment(s, { start: '2026-12-11T21:00:00Z', status: 'no_show', price_cents: 4000 });
  appointment(s, { start: '2026-12-12T13:00:00Z', status: 'confirmed', price_cents: 3000 });
  appointment(s, { start: '2026-12-17T13:00:00Z', status: 'confirmed', price_cents: 2000 }); // último dia da janela
  appointment(s, { start: '2026-12-18T13:00:00Z', status: 'confirmed', price_cents: 9999 }); // fora da janela
  appointment(s, { start: '2026-12-10T13:00:00Z', status: 'completed', price_cents: 8888 }); // ontem, fora
  // Dia selecionado é 01/12, mas a semana parte de hoje (11/12).
  const week = agenda(s, '2026-12-01').week;
  assert.equal(week.length, 7);
  assert.deepEqual(week.map(d => d.date), ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']);
  assert.deepEqual(week[0], { date: '2026-12-11', appointments_count: 3, expected_cents: 6500 });
  assert.deepEqual(week[1], { date: '2026-12-12', appointments_count: 1, expected_cents: 3000 });
  assert.deepEqual(week[2], { date: '2026-12-13', appointments_count: 0, expected_cents: 0 });
  assert.deepEqual(week[6], { date: '2026-12-17', appointments_count: 1, expected_cents: 2000 });
});

test('week atravessa a virada de mês e de ano', () => {
  const s = seed();
  appointment(s, { start: '2027-01-01T15:00:00Z', status: 'confirmed', price_cents: 3000 });
  appointment(s, { start: '2027-01-05T15:00:00Z', status: 'confirmed', price_cents: 2500 });
  appointment(s, { start: '2027-01-06T15:00:00Z', status: 'confirmed', price_cents: 9999 }); // 8º dia, fora
  const week = agenda(s, '2026-12-30', admin, new Date('2026-12-30T15:00:00Z')).week;
  assert.deepEqual(week.map(d => d.date), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05']);
  assert.deepEqual(week[2], { date: '2027-01-01', appointments_count: 1, expected_cents: 3000 });
  assert.deepEqual(week[6], { date: '2027-01-05', appointments_count: 1, expected_cents: 2500 });
});

test('away_customers: recente fica fora, exatamente 30 dias já entra (grill 2)', () => {
  const s = seed();
  const recente = customer(s, 'Recente', '+5511999990001');
  appointment(s, { start: daysAgo(10), customer_id: recente.id, phone: recente.phone });
  const limite = customer(s, 'Limite', '+5511999990002');
  appointment(s, { start: daysAgo(30), customer_id: limite.id, phone: limite.phone });
  const sumido = customer(s, 'Sumido', '+5511999990003');
  appointment(s, { start: daysAgo(90), customer_id: sumido.id, phone: sumido.phone });
  const last = appointment(s, { start: daysAgo(31), customer_id: sumido.id, phone: sumido.phone });
  const away = agenda(s).away_customers;
  assert.equal(away.total, 2);
  assert.deepEqual(away.customers.map(c => [c.name, c.days_since]), [['Sumido', 31], ['Limite', 30]]);
  assert.equal(away.customers[0].last_completed_at, last.start);
});

test('away_customers: nunca concluiu entra sem atendimento ou com atendimento antigo; recente/futuro segura fora', () => {
  const s = seed();
  const semNada = customer(s, 'Bruno Sem Nada', '+5511999990011');
  const antigo = customer(s, 'Ana Antiga', '+5511999990012');
  appointment(s, { start: daysAgo(45), status: 'no_show', customer_id: antigo.id, phone: antigo.phone });
  const soCancelado = customer(s, 'Caio Cancelado', '+5511999990013');
  appointment(s, { start: daysAgo(2), status: 'cancelled', customer_id: soCancelado.id, phone: soCancelado.phone });
  const recente = customer(s, 'Duda Recente', '+5511999990014');
  appointment(s, { start: daysAgo(5), status: 'confirmed', customer_id: recente.id, phone: recente.phone });
  const futuro = customer(s, 'Enzo Futuro', '+5511999990015');
  appointment(s, { start: '2026-12-20T15:00:00Z', status: 'confirmed', customer_id: futuro.id, phone: futuro.phone });
  const away = agenda(s).away_customers;
  assert.equal(away.total, 3);
  // Todos nunca concluíram: ordena por nome, sem data inventada.
  assert.deepEqual(away.customers.map(c => c.name), ['Ana Antiga', 'Bruno Sem Nada', 'Caio Cancelado']);
  for (const c of away.customers) {
    assert.equal(c.last_completed_at, null);
    assert.equal(c.days_since, null);
  }
  assert.equal(away.customers[1].id, semNada.id);
});

test('away_customers: vínculo por telefone em atendimento órfão, sem vazar atendimento de outro cliente', () => {
  const s = seed();
  // Manual órfão (customer_id null) com o telefone do cadastro: conta como dele.
  const orfao = customer(s, 'Orfão Antigo', '+5511999990021');
  const last = appointment(s, { start: daysAgo(52), customer_id: null, phone: orfao.phone });
  const orfaoRecente = customer(s, 'Orfão Recente', '+5511999990022');
  appointment(s, { start: daysAgo(3), customer_id: null, phone: orfaoRecente.phone }); // recente: fora
  // Atendimento com customer_id de outro, mesmo com telefone igual, não vincula.
  const outro = customer(s, 'Outro Cliente', '+5511999990023');
  const semVinculo = customer(s, 'Sem Vínculo', '+5511999990024');
  appointment(s, { start: daysAgo(1), customer_id: outro.id, phone: semVinculo.phone });
  const away = agenda(s).away_customers;
  // Outro Cliente concluiu ontem (fora); Orfão Recente idem.
  assert.equal(away.total, 2);
  // Quem nunca concluiu vem primeiro.
  assert.deepEqual(away.customers.map(c => c.name), ['Sem Vínculo', 'Orfão Antigo']);
  assert.equal(away.customers[0].last_completed_at, null);
  assert.deepEqual(away.customers[1], {
    id: orfao.id, name: 'Orfão Antigo', phone: '+5511999990021', last_completed_at: last.start, days_since: 52,
  });
});

test('away_customers: ordenação nunca-concluiu, days_since desc e nome no empate', () => {
  const s = seed();
  const zeca = customer(s, 'Zeca Nunca', '+5511999990031');
  const bruno = customer(s, 'Bruno', '+5511999990032');
  appointment(s, { start: daysAgo(40), customer_id: bruno.id, phone: bruno.phone });
  const aline = customer(s, 'Aline', '+5511999990033');
  appointment(s, { start: daysAgo(40), customer_id: aline.id, phone: aline.phone });
  const carlos = customer(s, 'Carlos', '+5511999990034');
  appointment(s, { start: daysAgo(80), customer_id: carlos.id, phone: carlos.phone });
  const away = agenda(s).away_customers;
  assert.equal(away.total, 4);
  assert.deepEqual(away.customers.map(c => c.name), ['Zeca Nunca', 'Carlos', 'Aline', 'Bruno']);
  assert.equal(away.customers[0].id, zeca.id);
});

test('away_customers: limite de 10 na lista com total de elegíveis', () => {
  const s = seed();
  customer(s, 'Zeca Nunca', '+5511999990041');
  customer(s, 'Ana Nunca', '+5511999990042');
  for (const days of [100, 95, 90, 85, 80, 75, 70, 65, 60, 55]) {
    const c = customer(s, `Cliente ${days}`, `+55119999901${days}`);
    appointment(s, { start: daysAgo(days), customer_id: c.id, phone: c.phone });
  }
  const away = agenda(s).away_customers;
  assert.equal(away.total, 12);
  assert.equal(away.customers.length, 10);
  assert.deepEqual(away.customers.map(c => c.name), [
    'Ana Nunca', 'Zeca Nunca',
    'Cliente 100', 'Cliente 95', 'Cliente 90', 'Cliente 85',
    'Cliente 80', 'Cliente 75', 'Cliente 70', 'Cliente 65',
  ]);
  assert.equal(away.customers.at(-1).days_since, 65);
});

test('agregados do painel são só do barbeiro: cliente recebe 403', () => {
  const s = seed();
  assert.throws(() => agenda(s, '2026-12-11', client), e => e.status === 403 && /barbeiro/.test(e.message));
  assert.throws(() => agenda(s, '2026-12-11', null), e => e.status === 401);
});
