import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pickHighlightService, highlightDays, highlightDateLabel, pickHighlight } from '../src/today-highlight.js';
import { transitionDirection } from '../src/page-transition.js';
import { appointmentShareLink } from '../src/whatsapp.js';

const services = [
  { id: 1, name: 'Corte de cabelo', price_cents: 3000, reserved_minutes: 60, expected_minutes: 60, consultation: false },
  { id: 2, name: 'Corte de cabelo + barba', price_cents: 5500, reserved_minutes: 60, expected_minutes: 70, consultation: false },
  { id: 3, name: 'Somente barba', price_cents: 2500, reserved_minutes: 30, expected_minutes: 30, consultation: false },
  { id: 5, name: 'Corte social', price_cents: 2000, reserved_minutes: 30, expected_minutes: 30, consultation: false },
  { id: 6, name: 'Luzes', price_cents: null, reserved_minutes: null, expected_minutes: null, consultation: true },
];
const slot = (day, time) => ({ start: `${day}T${time}:00-03:00`, time, warning: false });
// Quinta-feira, 17/12/2026, 13:00 em São Paulo.
const now = new Date('2026-12-17T16:00:00Z');

test('cartão hoje: serviço assumido é o corte simples, não social nem combo', () => {
  assert.equal(pickHighlightService(services).id, 1);
  assert.equal(pickHighlightService(services.filter(s => s.id !== 1)).id, 2, 'sem corte simples, primeiro serviço com preço da lista');
  assert.equal(pickHighlightService([{ id: 6, name: 'Luzes', price_cents: null, consultation: true }]), null);
  assert.equal(pickHighlightService([]), null);
});

test('cartão hoje: dias consultados pulam domingo e respeitam o horizonte', () => {
  // Sábado 19/12: consulta sáb, pula dom 20, segue seg 21 em diante.
  assert.deepEqual(highlightDays('2026-12-19', '2027-02-17', 3), ['2026-12-19', '2026-12-21', '2026-12-22']);
  assert.deepEqual(highlightDays('2026-12-17', '2026-12-18', 7), ['2026-12-17', '2026-12-18']);
  assert.deepEqual(highlightDays('', '2027-02-17'), []);
});

test('cartão hoje: até 3 próximos horários livres de hoje, sem horário passado', () => {
  const found = pickHighlight({
    today: '2026-12-17', now,
    days: [{ date: '2026-12-17', slots: [slot('2026-12-17', '12:30'), slot('2026-12-17', '14:30'), slot('2026-12-17', '16:00'), slot('2026-12-17', '17:30'), slot('2026-12-17', '18:30')] }],
  });
  assert.equal(found.title, 'Ainda hoje');
  assert.equal(found.offset, 0);
  assert.deepEqual(found.slots.map(s => s.time), ['14:30', '16:00', '17:30']);
});

test('cartão hoje: hoje lotado cai para amanhã, depois para o dia da semana', () => {
  const tomorrow = pickHighlight({
    today: '2026-12-17', now,
    days: [
      { date: '2026-12-17', slots: [slot('2026-12-17', '09:00')] },
      { date: '2026-12-18', slots: [slot('2026-12-18', '09:00'), slot('2026-12-18', '09:30')] },
    ],
  });
  assert.equal(tomorrow.title, 'Amanhã');
  assert.equal(tomorrow.date, '2026-12-18');

  const saturday = pickHighlight({
    today: '2026-12-17', now,
    days: [
      { date: '2026-12-17', slots: [] },
      { date: '2026-12-18', slots: [] },
      { date: '2026-12-19', slots: [slot('2026-12-19', '10:00')] },
    ],
  });
  assert.equal(saturday.title, 'Sábado');
  assert.equal(highlightDateLabel('2026-12-19'), 'Sábado, 19 de dezembro');
});

test('cartão hoje: sem vaga nos dias consultados, cartão não aparece', () => {
  assert.equal(pickHighlight({ today: '2026-12-17', now, days: [{ date: '2026-12-17', slots: [] }, { date: '2026-12-18', slots: [] }] }), null);
  assert.equal(pickHighlight({ today: '2026-12-17', now, days: [] }), null);
  assert.equal(pickHighlight(), null);
});

test('transição: direção segue a ordem das abas, privacidade no fim', () => {
  assert.equal(transitionDirection('agendar', 'horarios'), 'forward');
  assert.equal(transitionDirection('agendar', 'conta'), 'forward');
  assert.equal(transitionDirection('conta', 'agendar'), 'back');
  assert.equal(transitionDirection('horarios', 'agendar'), 'back');
  assert.equal(transitionDirection('conta', 'privacidade'), 'forward');
  assert.equal(transitionDirection('privacidade', 'conta'), 'back');
});

test('transição: mesma página, primeira abertura e painel não animam', () => {
  assert.equal(transitionDirection('agendar', 'agendar'), null);
  assert.equal(transitionDirection(null, 'agendar'), null);
  assert.equal(transitionDirection('painel', 'agendar'), null);
  assert.equal(transitionDirection('agendar', 'painel'), null);
});

test('compartilhar: wa.me sem número, serviço, dia por extenso e hora', () => {
  const url = appointmentShareLink({ service_name: 'Corte de cabelo', status: 'confirmed', start: '2026-12-19T13:00:00Z', attendee: 'João Silva', phone: '+5511987654321' });
  assert.ok(url.startsWith('https://wa.me/?text='));
  const text = decodeURIComponent(url.split('?text=')[1]);
  assert.match(text, /Reservei meu horário na Barbearia San Fernandes: Corte de cabelo, sábado, 19 de dezembro, às 10:00/);
  assert.doesNotMatch(text, /João|Silva|98765/);
});

test('compartilhar: pendente não promete horário garantido', () => {
  const text = decodeURIComponent(appointmentShareLink({ service_name: 'Corte de cabelo', status: 'pending', start: '2026-12-19T13:00:00Z' }).split('?text=')[1]);
  assert.match(text, /Pedi um horário/);
  assert.match(text, /aguardar a confirmação/);
  assert.equal(appointmentShareLink(null), null);
});

const css = await readFile(new URL('../src/style.css', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');

test('esqueleto e cartão: pulso respeita reduced-motion e deslize não usa transform', () => {
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{\s*\.skl\{animation:none\}/);
  assert.match(css, /@keyframes page-slide-forward\{from\{opacity:0;left:30px\}/);
  assert.doesNotMatch(css, /@keyframes page-slide-(forward|back)\{[^}]*transform/);
  assert.match(css, /\.whatsapp-share\{background:#1faa55/);
});

test('app: esqueleto substitui o texto de espera com status acessível', () => {
  assert.match(app, /function slotsSkeleton\(\)/);
  assert.match(app, /class="sr-only" role="status">Buscando horários disponíveis/);
  assert.doesNotMatch(app, /<p class="loading" role="status">Buscando horários/);
  assert.match(app, /data-highlight-slot/);
  assert.match(app, /Compartilhar no WhatsApp/);
});
