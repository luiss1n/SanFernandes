import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openStatus, mergeSlots, serviceDetail, parseLastBooking, countdownLabel } from '../src/youth-booking.js';
import { pickHighlightService } from '../src/today-highlight.js';
import { shouldShowBetaPopup } from '../src/beta-popup.js';
import { HOUSE } from '../supabase/functions/barber/shared/house-config.js';

const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const index = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const ui = fs.readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');

test('status da casa: aberto, abre hoje e abre amanhã no fuso de São Paulo', () => {
  // 30/12/2026 é quarta; 13:00Z = 10:00 em Lambari.
  assert.deepEqual(openStatus(new Date('2026-12-30T13:00:00Z')), { open: true, label: 'Aberto agora · fecha 19h' });
  assert.deepEqual(openStatus(new Date('2026-12-30T11:00:00Z')), { open: false, label: 'Abre hoje às 9h' });
  // Sábado 17:30 local: próximo é segunda 13h.
  assert.deepEqual(openStatus(new Date('2027-01-02T20:30:00Z')), { open: false, label: 'Abre segunda às 13h' });
});

test('primeiro horário junta os barbeiros sem duplicar e guarda quem atende', () => {
  const merged = mergeSlots([
    { professional_id: 'diniz', professional_name: 'Diniz', slots: [
      { start: '2026-12-30T10:00:00-03:00', time: '10:00', warning: true },
      { start: '2026-12-30T11:00:00-03:00', time: '11:00' },
    ] },
    { professional_id: 'alemao', professional_name: 'Alemão', slots: [
      { start: '2026-12-30T10:00:00-03:00', time: '10:00' },
      { start: '2026-12-30T10:30:00-03:00', time: '10:30' },
    ] },
  ]);
  assert.deepEqual(merged.map(s => [s.time, s.professional_id]), [
    ['10:00', 'alemao'], // sem aviso de atraso ganha o empate
    ['10:30', 'alemao'],
    ['11:00', 'diniz'],
  ]);
});

test('destaque de hoje é o Cabelo, não a variante mais barata', () => {
  assert.equal(pickHighlightService(HOUSE.services).name, 'Cabelo');
});

test('detalhe do serviço é curto e factual', () => {
  assert.equal(serviceDetail({ name: 'Cabelo', expected_minutes: 40 }), '40 min');
  assert.equal(serviceDetail({ name: 'Pezinho', expected_minutes: 20 }), '20 min');
  assert.equal(serviceDetail({ name: 'Corte e Barba', expected_minutes: 80 }), '80 min');
});

test('último corte guardado só aceita ids válidos', () => {
  assert.deepEqual(parseLastBooking('{"service_id":1,"professional_id":"alemao"}'), { service_id: 1, professional_id: 'alemao' });
  assert.equal(parseLastBooking('{"service_id":"1"}'), null);
  assert.equal(parseLastBooking('lixo'), null);
  assert.deepEqual(parseLastBooking({ service_id: 3 }), { service_id: 3, professional_id: 'any' });
});

test('contagem regressiva curta para meus horários', () => {
  const now = new Date('2026-12-30T13:00:00Z');
  assert.equal(countdownLabel('2026-12-30T13:45:00Z', now), 'Faltam 45 min');
  assert.equal(countdownLabel('2026-12-31T13:00:00Z', now), 'É amanhã');
  assert.equal(countdownLabel('2026-12-30T12:00:00Z', now), 'É agora');
});

test('popup de instalar não bloqueia a primeira visita', () => {
  assert.equal(shouldShowBetaPopup({ visits: 1 }), false);
  assert.equal(shouldShowBetaPopup({ visits: 2 }), true);
});

test('fluxo jovem: um toque avança, contato à mão e saída do dia lotado', () => {
  assert.match(app, /professional: 'any'/);
  assert.match(app, /Primeiro horário/);
  assert.match(app, /step = 2; render\(true\); loadSlots\(\);/);
  assert.match(app, /booking\.professional_id = slot\.professional_id/);
  assert.match(app, /findNextAvailable/);
  assert.match(app, /Pedir encaixe/);
  assert.match(app, /De novo o de sempre/);
  assert.match(app, /data-footer-action="install"/);
  assert.match(index, /BarberShop/);
  assert.match(index, /og:title/);
  assert.match(index, /header-action whatsapp/);
});

test('primeira tela limpa: um WhatsApp no topo, sem chips nem hero', () => {
  assert.equal((index.match(/wa\.me/g) || []).length, 1);
  assert.doesNotMatch(app, /paga lá|trust-chip|quick-contact|youth-hero|preço na tela/);
  assert.doesNotMatch(app, /Dúvida no visual/);
  assert.match(app, /sr-only">Agende seu horário/);
});

test('tela inicial só com o necessário e WhatsApp original', () => {
  assert.doesNotMatch(app, /today-note|01 \/ 03|Quem estiver livre primeiro|<small>Barbeiro<\/small>/);
  assert.match(ui, /viewBox="0 0 448 512"/);
  assert.match(index, /viewBox="0 0 448 512"/);
  assert.doesNotMatch(ui + index, /M12 3a9 9 0 0 0-7\.8/);
});
