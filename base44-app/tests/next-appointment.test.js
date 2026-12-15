import test from 'node:test';
import assert from 'node:assert/strict';
import { nextAppointment, greeting, countdownLabel } from '../src/next-appointment.js';

const now = new Date('2026-12-15T19:21:00Z'); // 16:21 em São Paulo
const appt = (id, start, end, status = 'confirmed') => ({ id, start, end, status });

test('próximo é o primeiro confirmado que ainda não terminou', () => {
  const list = [
    appt('tarde', '2026-12-15T20:45:00Z', '2026-12-15T21:15:00Z'),
    appt('proximo', '2026-12-15T20:00:00Z', '2026-12-15T20:45:00Z'),
    appt('passado', '2026-12-15T18:00:00Z', '2026-12-15T18:45:00Z'),
    appt('cancelado', '2026-12-15T19:30:00Z', '2026-12-15T20:00:00Z', 'cancelled'),
    appt('concluido', '2026-12-15T19:30:00Z', '2026-12-15T20:00:00Z', 'completed')
  ];
  assert.equal(nextAppointment(list, now).id, 'proximo');
});

test('atendimento em andamento continua sendo o próximo', () => {
  const list = [appt('agora', '2026-12-15T19:00:00Z', '2026-12-15T19:45:00Z', 'pending')];
  assert.equal(nextAppointment(list, now).id, 'agora');
  assert.equal(countdownLabel(list[0], now), 'em andamento há 21 min');
});

test('sem atendimento restante, não há destaque', () => {
  assert.equal(nextAppointment([], now), null);
  assert.equal(nextAppointment([appt('x', '2026-12-15T18:00:00Z', '2026-12-15T18:30:00Z')], now), null);
});

test('contagem e saudação pelo horário de São Paulo', () => {
  assert.equal(countdownLabel(appt('y', '2026-12-15T20:00:00Z', '2026-12-15T20:45:00Z'), now), 'em 39 min');
  assert.equal(greeting(now), 'Boa tarde');
  assert.equal(greeting(new Date('2026-12-15T12:00:00Z')), 'Bom dia');
  assert.equal(greeting(new Date('2026-12-15T23:00:00Z')), 'Boa noite');
});
