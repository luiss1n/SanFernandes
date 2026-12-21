import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';
import { swipeThreshold, shouldCompleteSwipe, swipeOffset, isHorizontalSwipe, canSwipeComplete, canUndoComplete } from '../src/swipe-complete.js';

const now = '2026-12-21T17:45:00Z'; // segunda, 14:45 em São Paulo
const admin = { id: 'barber', role: 'admin' };
const alice = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice' };
const call = (s, user, action, data = {}) => dispatch(s, user, action, data, new Date(now));
const book = s => call(s, admin, 'adminReserve', {
  service_id: 1, start: '2026-12-21T16:00:00-03:00', request_key: 'swipe-teste-1',
  phone: '(35) 99999-9999', attendee: 'João Silva',
}).result.appointment;

test('limiar: 40% da largura, preso entre 88 e 160px', () => {
  assert.equal(swipeThreshold(350), 140);
  assert.equal(swipeThreshold(180), 88);
  assert.equal(swipeThreshold(900), 160);
  assert.equal(shouldCompleteSwipe(139, 350), false);
  assert.equal(shouldCompleteSwipe(140, 350), true);
  assert.equal(shouldCompleteSwipe(-200, 350), false);
});

test('cartão acompanha só pra direita e para em 65% da largura', () => {
  assert.equal(swipeOffset(-30, 350), 0);
  assert.equal(swipeOffset(100, 350), 100);
  assert.equal(swipeOffset(999, 350), 228);
});

test('rolagem vertical nunca vira gesto de concluir', () => {
  assert.equal(isHorizontalSwipe(80, 10), true);
  assert.equal(isHorizontalSwipe(80, 80), false);
  assert.equal(isHorizontalSwipe(10, 2), false);
  assert.equal(isHorizontalSwipe(-80, 0), false);
});

test('só atendimento ativo arrasta; desfazer só sem pagamento', () => {
  assert.equal(canSwipeComplete('confirmed'), true);
  assert.equal(canSwipeComplete('pending'), true);
  for (const status of ['completed', 'cancelled', 'no_show']) assert.equal(canSwipeComplete(status), false);
  assert.equal(canUndoComplete({ paid_cents: 0 }), true);
  assert.equal(canUndoComplete({ paid_cents: 3000 }), false);
  assert.equal(canUndoComplete(null), true);
});

test('desfazer reabre o concluído de verdade no servidor', () => {
  const s = seed();
  const a = book(s);
  const done = call(s, admin, 'adminChange', { id: a.id, action: 'complete' });
  assert.equal(done.result.appointment.status, 'completed');
  const reopened = call(s, admin, 'adminChange', { id: a.id, action: 'reopen' });
  assert.equal(reopened.result.appointment.status, 'confirmed');
  assert.equal(s.appointments.find(x => x.id === a.id).status, 'confirmed');
});

test('pagamento lançado bloqueia o desfazer e nada muda', () => {
  const s = seed();
  const a = book(s);
  call(s, admin, 'adminChange', { id: a.id, action: 'complete' });
  call(s, admin, 'payment', { id: a.id, amount: 3000, method: 'pix', reason: '', request_key: 'pagamento-swipe-1' });
  assert.throws(
    () => call(s, admin, 'adminChange', { id: a.id, action: 'reopen' }),
    /pagamento lançado/,
  );
  assert.equal(s.appointments.find(x => x.id === a.id).status, 'completed');
  assert.equal(s.payments.length, 1);
});

test('reabrir quem não está concluído é recusado', () => {
  const s = seed();
  const a = book(s);
  assert.throws(() => call(s, admin, 'adminChange', { id: a.id, action: 'reopen' }), /não está concluído/);
});

test('cliente não conclui nem reabre pela ação change', () => {
  const s = seed();
  call(s, alice, 'profile', { name: 'Alice', phone: '(35) 98888-8888', price_notices: true });
  const a = call(s, alice, 'reserve', {
    service_id: 1, start: '2026-12-22T10:00:00-03:00', request_key: 'reserva-alice-1',
  }).result.appointment;
  assert.throws(() => call(s, alice, 'change', { id: a.id, action: 'complete' }), /Ação inválida/);
  call(s, admin, 'adminChange', { id: a.id, action: 'complete' });
  assert.throws(() => call(s, alice, 'change', { id: a.id, action: 'reopen' }), /Ação inválida/);
  assert.throws(() => call(s, alice, 'adminChange', { id: a.id, action: 'reopen' }), /exclusivo do barbeiro/);
  assert.equal(s.appointments.find(x => x.id === a.id).status, 'completed');
});
