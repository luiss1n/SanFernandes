import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';
import { isPastDay, consultationFieldsVisible, manualSubmitLabel, pastDayWarning, gridTimes, groupTimes } from '../src/manual-booking.js';

// Hoje de referência: segunda-feira, 21/12/2026, 14:45 em São Paulo.
const now = '2026-12-21T17:45:00Z';
const admin = { id: 'barber', role: 'admin' };
const alice = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice' };
const call = (s, user, action, data = {}) => dispatch(s, user, action, data, new Date(now));
const manual = (s, data = {}) => call(s, admin, 'adminReserve', {
  service_id: 1, start: '2026-12-21T16:00:00-03:00', request_key: 'manual-simples-1',
  phone: '(35) 99999-9999', attendee: 'João Silva', ...data,
});

test('aviso de dia passado só aparece antes de hoje', () => {
  assert.equal(isPastDay('2026-12-20', '2026-12-21'), true);
  assert.equal(isPastDay('2026-12-21', '2026-12-21'), false);
  assert.equal(isPastDay('2026-12-22', '2026-12-21'), false);
  assert.equal(pastDayWarning('2026-12-21', '2026-12-21'), null);
  const warning = pastDayWarning('2026-12-19', '2026-12-21');
  assert.equal(warning.title, 'Esse dia já passou.');
  assert.match(warning.text, /sábado, 19 de dezembro/);
  assert.match(warning.text, /hoje é segunda-feira, 21 de dezembro/);
  assert.match(warning.text, /pra controle\?/);
  assert.equal(warning.backLabel, 'Voltar e trocar');
  assert.equal(warning.confirmLabel, 'Sim, registrar');
});

test('valor e duração só aparecem para serviço sob consulta', () => {
  const services = seed().services;
  for (const service of services.filter(s => !s.consultation)) {
    assert.equal(consultationFieldsVisible(service), false, service.name);
  }
  for (const service of services.filter(s => s.consultation)) {
    assert.equal(consultationFieldsVisible(service), true, service.name);
  }
  assert.equal(consultationFieldsVisible(null), false);
});

test('botão final mostra o preço da tabela ou o valor combinado', () => {
  const [corte, corteBarba, barba, pezinho, social, luzes] = seed().services;
  assert.equal(manualSubmitLabel(corte), 'Agendar · R$\u00a030,00');
  assert.equal(manualSubmitLabel(corteBarba), 'Agendar · R$\u00a055,00');
  assert.equal(manualSubmitLabel(barba), 'Agendar · R$\u00a025,00');
  assert.equal(manualSubmitLabel(pezinho), 'Agendar · R$\u00a010,00');
  assert.equal(manualSubmitLabel(social), 'Agendar · R$\u00a020,00');
  assert.equal(manualSubmitLabel(luzes), 'Agendar');
  assert.equal(manualSubmitLabel(luzes, 18000), 'Agendar · R$\u00a0180,00');
});

test('grade e agrupamento manhã/tarde dos horários tocáveis', () => {
  const times = gridTimes();
  assert.equal(times.length, 17);
  assert(!times.includes('11:30') && !times.includes('12:30'));
  assert.equal(times[0], '09:00');
  assert.equal(times.at(-1), '18:30');
  const groups = groupTimes(['15:30', '09:00', '11:00', '15:30', '13:00']);
  assert.deepEqual(groups.map(g => [g.label, g.times]), [
    ['Manhã', ['09:00', '11:00']],
    ['Tarde', ['13:00', '15:30']],
  ]);
  assert.deepEqual(groupTimes([]), []);
});

test('barbeiro registra atendimento de dia passado com preço da tabela', () => {
  const s = seed();
  const r = manual(s, { start: '2026-12-19T10:00:00-03:00' }).result.appointment;
  assert.equal(r.status, 'confirmed');
  assert.equal(r.price_cents, 3000);
  assert.equal(r.start, '2026-12-19T13:00:00.000Z');
  assert.equal(r.end, '2026-12-19T14:00:00.000Z');
});

test('cliente continua sem reservar no passado', () => {
  const s = seed();
  call(s, alice, 'profile', { name: 'Alice', phone: '11999990000', price_notices: true });
  assert.throws(
    () => call(s, alice, 'reserve', { service_id: 1, start: '2026-12-19T10:00:00-03:00', request_key: 'cliente-passado-1' }),
    /já passou/,
  );
});

test('anotação passada não duplica horário ocupado nem concluído', () => {
  const s = seed();
  const first = manual(s, { start: '2026-12-19T10:00:00-03:00' }).result.appointment;
  assert.throws(
    () => manual(s, { start: '2026-12-19T10:30:00-03:00', request_key: 'manual-simples-2' }),
    /Já existe um atendimento nesse horário/,
  );
  call(s, admin, 'adminChange', { id: first.id, action: 'complete' });
  assert.throws(
    () => manual(s, { start: '2026-12-19T10:00:00-03:00', request_key: 'manual-simples-3' }),
    /Já existe um atendimento nesse horário/,
  );
  // Cancelado libera o horário para anotar de novo.
  call(s, admin, 'adminChange', { id: first.id, action: 'cancel' });
  assert.equal(manual(s, { start: '2026-12-19T10:00:00-03:00', request_key: 'manual-simples-4' }).result.appointment.status, 'confirmed');
});

test('dia passado mantém grade, domingo e almoço', () => {
  const s = seed();
  assert.throws(() => manual(s, { start: '2026-12-20T10:00:00-03:00' }), /grade/); // domingo
  assert.throws(() => manual(s, { start: '2026-12-19T11:30:00-03:00' }), /almoço/);
  assert.throws(() => manual(s, { start: '2026-12-19T10:15:00-03:00' }), /grade/);
});

test('sob consulta no passado usa valor e duração combinados', () => {
  const s = seed();
  const r = manual(s, { service_id: 6, start: '2026-12-19T14:00:00-03:00', price_cents: 18000, duration: 120 }).result.appointment;
  assert.equal(r.price_cents, 18000);
  assert.equal(r.end, '2026-12-19T19:00:00.000Z');
  assert.throws(
    () => manual(s, { service_id: 7, start: '2026-12-18T14:00:00-03:00', request_key: 'manual-simples-5' }),
    /valor válido/,
  );
});

test('serviço com preço ignora valor enviado e usa a tabela', () => {
  const s = seed();
  const r = manual(s, { price_cents: 1, duration: 15 }).result.appointment;
  assert.equal(r.price_cents, 3000);
  assert.equal(r.end, '2026-12-21T20:00:00.000Z');
});
