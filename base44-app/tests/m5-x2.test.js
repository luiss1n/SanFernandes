import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';
import { executeWithIdentity as execute } from '../supabase/functions/barber/shared/identity.js';

const now = '2026-12-08T10:00:00Z';
const admin = { id: 'barber', role: 'admin' };
const alice = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice' };
function call(s, user, action, data = {}, at = now) { return dispatch(s, user, action, data, new Date(at)); }
function editService(s, id, price_cents, reserved_minutes, expected_minutes) {
  return call(s, admin, 'service', { id, price_cents, reserved_minutes, expected_minutes });
}

test('X2: estimativa menor que a reserva é recusada e o serviço não muda', () => {
  const s = seed();
  assert.throws(() => editService(s, 2, 5500, 60, 30), /menor que o tempo reservado/);
  const service = s.services.find(x => x.id === 2);
  assert.equal(service.reserved_minutes, 60);
  assert.equal(service.expected_minutes, 70);
  assert.equal(service.price_cents, 5500);
});

test('X2: estimativa igual à reserva é aceita', () => {
  const s = seed();
  editService(s, 2, 5500, 60, 60);
  const service = s.services.find(x => x.id === 2);
  assert.equal(service.reserved_minutes, 60);
  assert.equal(service.expected_minutes, 60);
});

test('X2: corte+barba original (60 reservado / 70 estimado) continua aceito', () => {
  const s = seed();
  editService(s, 2, 5500, 60, 70);
  const service = s.services.find(x => x.id === 2);
  assert.equal(service.reserved_minutes, 60);
  assert.equal(service.expected_minutes, 70);
});

test('X2: serviço de consulta continua fora desta ação (404)', () => {
  const s = seed();
  assert.throws(() => editService(s, 6, 0, 60, 60), /Serviço não encontrado/);
});
