import test from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../supabase/functions/barber/shared/domain.js';
import { executeWithIdentity } from '../supabase/functions/barber/shared/identity.js';
import { createSupabaseStore } from '../supabase/functions/barber/shared/supabase-store.js';

const now = new Date('2026-12-08T10:00:00Z');
const alice = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice', email_verified: true };

// Falso do query builder do Supabase sobre uma linha em memória. O
// update só afeta a linha quando id e revisão batem, como o UPDATE
// condicionado do PostgreSQL.
function fakeClient(initial) {
  const db = { row: initial ? structuredClone(initial) : null, updates: [] };
  const client = {
    from(table) {
      assert.equal(table, 'barber_state');
      const filters = {};
      let update = null;
      const builder = {
        select() { return builder; },
        eq(column, value) { filters[column] = value; return builder; },
        update(values) { update = values; return builder; },
        async maybeSingle() {
          if (!db.row || db.row.id !== filters.id) return { data: null, error: null };
          return { data: structuredClone({ revision: db.row.revision, payload: db.row.payload }), error: null };
        },
        then(resolve) {
          // Await direto no builder do update, como no cliente real.
          let data = [];
          if (update && db.row && db.row.id === filters.id && db.row.revision === filters.revision) {
            db.row = { ...db.row, ...structuredClone(update) };
            db.updates.push(structuredClone(update));
            data = [{ id: db.row.id }];
          }
          resolve({ data, error: null });
        },
      };
      return builder;
    },
  };
  return { client, db };
}

test('adaptador: read devolve revisão e payload; linha ausente devolve null', async () => {
  const { client } = fakeClient({ id: 'main', revision: 7, payload: seed() });
  const store = createSupabaseStore(client, 'main');
  const record = await store.read();
  assert.equal(record.revision, 7);
  assert.equal(record.payload.services.length, 10);
  assert.equal(await createSupabaseStore(client, 'outro').read(), null);
});

test('adaptador: compare só grava com a revisão esperada (CAS)', async () => {
  const { client, db } = fakeClient({ id: 'main', revision: 3, payload: seed() });
  const store = createSupabaseStore(client, 'main');
  const next = seed();
  next.customers.push({ id: 'alice', name: 'Alice', phone: '+5511999990000', email: alice.email, blocked: false, price_notices: true });
  assert.equal(await store.compare(2, next), false, 'revisão velha não grava');
  assert.equal(db.row.revision, 3);
  assert.equal(await store.compare(3, next), true, 'revisão certa grava');
  assert.equal(db.row.revision, 4);
  assert.equal(db.row.payload.customers.length, 1);
  assert.equal(await store.compare(3, seed()), false, 'repetir a mesma revisão não grava de novo');
});

test('execute: conflito de CAS força reler e repetir até gravar', async () => {
  let state = { revision: 0, payload: seed() };
  let reads = 0;
  const store = {
    read: async () => { reads++; return structuredClone(state); },
    compare: async (revision, payload) => {
      // Outra requisição grava entre a leitura e a escrita, uma vez.
      if (reads === 1) {
        state = { revision: 1, payload: seed() };
        return false;
      }
      if (state.revision !== revision) return false;
      state = { revision: revision + 1, payload: structuredClone(payload) };
      return true;
    },
  };
  const result = await executeWithIdentity(store, alice, 'profile', { name: 'Alice', phone: '11999990000', price_notices: true }, now);
  assert.equal(result.message, 'Dados salvos.');
  assert.equal(reads, 2, 'relê depois do conflito');
  assert.equal(state.revision, 2);
  assert.equal(state.payload.customers[0].id, 'alice');
});

test('execute: conflito permanente desiste com 409 depois de 5 tentativas', async () => {
  let reads = 0;
  const store = {
    read: async () => { reads++; return { revision: reads, payload: seed() }; },
    compare: async () => false,
  };
  await assert.rejects(
    executeWithIdentity(store, alice, 'profile', { name: 'Alice', phone: '11999990000', price_notices: true }, now),
    error => error.status === 409,
  );
  assert.equal(reads, 5);
});

test('execute: estado ausente responde 503 de agenda em preparação', async () => {
  const store = { read: async () => null, compare: async () => true };
  await assert.rejects(
    executeWithIdentity(store, alice, 'session', {}, now),
    error => error.status === 503,
  );
});

test('execute: leitura sem escrita não chama compare', async () => {
  let compares = 0;
  const store = {
    read: async () => ({ revision: 0, payload: seed() }),
    compare: async () => { compares++; return true; },
  };
  const result = await executeWithIdentity(store, null, 'services', {}, now);
  assert.equal(result.services.length, 10);
  assert.equal(compares, 0);
});
