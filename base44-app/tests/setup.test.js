import test from 'node:test';
import assert from 'node:assert/strict';
import { setupState } from '../supabase/functions/barber/shared/setup.js';

function fakeDb(rows = []) {
  const db = {
    rows: structuredClone(rows),
    async list(limit) { return structuredClone(db.rows.slice(0, limit)); },
    async insert(row) {
      if (db.rows.some(existing => existing.id === row.id)) {
        throw Object.assign(new Error('duplicate key'), { code: '23505' });
      }
      db.rows.push(structuredClone(row));
      return { id: row.id };
    },
  };
  return db;
}

test('setup: banco vazio cria o estado canônico com seed', async () => {
  const db = fakeDb();
  const result = await setupState(db, 'main');
  assert.deepEqual(result, { id: 'main', message: 'Banco já configurado.' });
  assert.equal(db.rows.length, 1);
  assert.equal(db.rows[0].revision, 0);
  assert.equal(db.rows[0].payload.services.length, 10);
});

test('setup: estado canônico existente não duplica', async () => {
  const db = fakeDb([{ id: 'main', revision: 9, payload: {} }]);
  assert.deepEqual(await setupState(db, 'main'), { id: 'main', message: 'Banco já configurado.' });
  assert.equal(db.rows.length, 1);
  assert.equal(db.rows[0].revision, 9, 'não sobrescreve');
});

test('setup: estado com outro ID pede configurar BARBER_STATE_ID', async () => {
  const db = fakeDb([{ id: 'legado', revision: 0, payload: {} }]);
  const result = await setupState(db, 'main');
  assert.equal(result.id, 'legado');
  assert.match(result.message, /BARBER_STATE_ID/);
});

test('setup: vários estados é erro 409, sem escolher sozinho', async () => {
  const db = fakeDb([{ id: 'a' }, { id: 'b' }]);
  await assert.rejects(setupState(db, 'main'), error => error.status === 409);
});

test('setup: corrida de inserção reaproveita o estado criado', async () => {
  const db = fakeDb();
  const insert = db.insert.bind(db);
  db.insert = async row => {
    await insert(row); // o outro setup gravou primeiro
    throw Object.assign(new Error('duplicate key'), { code: '23505' });
  };
  assert.deepEqual(await setupState(db, 'main'), { id: 'main', message: 'Banco já configurado.' });
  assert.equal(db.rows.length, 1);
});
