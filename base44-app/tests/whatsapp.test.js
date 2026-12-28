import test from 'node:test';
import assert from 'node:assert/strict';
import { reminderLink, comebackLink, monthShareLink } from '../src/whatsapp.js';

// Intl separa "R$" do valor com espaço não-quebrável; normaliza para comparar.
const textOf = url => decodeURIComponent(url.split('?text=')[1]).replace(/\u00a0/g, ' ');

const appointment = {
  attendee: 'João Silva', service_name: 'Corte de cabelo', status: 'confirmed',
  phone: '+5511987654321', start: '2026-12-15T18:30:00Z', // 15:30 em São Paulo
};

test('lembrete: wa.me só com dígitos, primeiro nome, serviço, dia e hora', () => {
  const url = reminderLink(appointment);
  assert.ok(url.startsWith('https://wa.me/5511987654321?text='));
  const text = textOf(url);
  assert.match(text, /Olá, João!/);
  assert.doesNotMatch(text, /Silva/);
  assert.match(text, /Corte de cabelo/);
  assert.match(text, /terça-feira, 15 de dezembro, às 15:30/);
  assert.match(text, /Barbearia San Fernandes/);
});

test('lembrete: acentos e espaços vão codificados na URL', () => {
  const url = reminderLink(appointment);
  assert.doesNotMatch(url, /[\sçãá]/);
  assert.ok(url.includes(encodeURIComponent('terça-feira')));
  assert.ok(url.includes('%20'));
});

test('telefone formatado ou com +55 vira o mesmo número de dígitos', () => {
  for (const phone of ['(11) 98765-4321', '+55 (11) 98765-4321', '5511987654321', '11987654321']) {
    assert.ok(reminderLink({ ...appointment, phone }).startsWith('https://wa.me/5511987654321?text='), phone);
  }
});

test('reserva pendente avisa que aguarda confirmação, não lembra como certo', () => {
  const text = textOf(reminderLink({ ...appointment, status: 'pending' }));
  assert.match(text, /aguardando confirmação/);
  assert.doesNotMatch(text, /lembrar do seu horário/);
});

test('sem telefone aproveitável não gera link', () => {
  assert.equal(reminderLink({ ...appointment, phone: '' }), null);
  assert.equal(reminderLink({ ...appointment, phone: '123' }), null);
  assert.equal(reminderLink(null), null);
  assert.equal(comebackLink({ name: 'Maria', phone: null, days_since: 40 }), null);
});

test('retorno de sumido: mensagem refinada com nome (grill 2)', () => {
  const url = comebackLink({ name: 'Maria Souza', phone: '+5535999990000', days_since: 45 });
  assert.ok(url.startsWith('https://wa.me/5535999990000?text='));
  const text = textOf(url);
  assert.match(text, /Fala, Maria!/);
  assert.match(text, /Faz tempo que você não corta com a gente/);
  assert.match(text, /bora agendar pra essa semana/);
  assert.doesNotMatch(text, /45/); // sem expor a contagem de dias
});

test('quem nunca concluiu recebe convite de primeira visita', () => {
  const text = textOf(comebackLink({ name: 'Pedro', phone: '+5535999990000', days_since: null }));
  assert.match(text, /primeiro horário/);
  assert.doesNotMatch(text, /Faz tempo que você não corta/);
});

const month = {
  month: '2026-12', received_cents: 123456, previous_received_cents: 100000,
  completed_count: 40, average_ticket_cents: 3086,
  by_method: { pix: 80000, cash: 30000, card: 13456 },
  top_services: [{ name: 'Corte', count: 25 }, { name: 'Barba', count: 10 }],
  peak_hour: { hour: '17:00', count: 8 },
};

test('fechamento do mês: share sem número, com valores formatados', () => {
  const url = monthShareLink(month, 'dezembro de 2026');
  assert.ok(url.startsWith('https://wa.me/?text='));
  assert.ok(url.includes('%0A')); // quebras de linha codificadas
  const text = textOf(url);
  assert.match(text, /Fechamento do mês — Barbearia San Fernandes/);
  assert.match(text, /Dezembro de 2026/);
  assert.match(text, /Recebido: R\$ 1\.234,56 \(\+R\$ 234,56, \+23% vs\. mês anterior\)/);
  assert.match(text, /Atendimentos concluídos: 40/);
  assert.match(text, /Ticket médio: R\$ 30,86/);
  assert.match(text, /Pix: R\$ 800,00 · Dinheiro: R\$ 300,00 · Cartão: R\$ 134,56/);
  assert.match(text, /Mais procurados: 1\. Corte \(25\) · 2\. Barba \(10\)/);
  assert.match(text, /Horário de pico: 17h · 8 atendimentos/);
});

test('fechamento sem comparativo, ticket nulo e campos novos ausentes', () => {
  const text = textOf(monthShareLink({
    month: '2026-12', received_cents: 0, previous_received_cents: 0,
    completed_count: 0, average_ticket_cents: null,
  }, 'dezembro de 2026'));
  assert.match(text, /Recebido: R\$ 0,00/);
  assert.doesNotMatch(text, /vs\. mês anterior/);
  assert.match(text, /Ticket médio: —/);
  assert.doesNotMatch(text, /Pix:/);
  assert.doesNotMatch(text, /Horário de pico/);
  assert.equal(monthShareLink(null, 'dezembro de 2026'), null);
});
