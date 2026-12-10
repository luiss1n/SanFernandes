import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// M5: o entry.ts real depende do SDK do Base44 e não roda em Node isolado.
// O que é testado aqui é o algoritmo do setup, transcrito linha a linha do
// entry.ts corrigido (mesma ordem: list -> create com try/catch -> relist),
// contra um mock de entities — mais uma checagem textual de que o arquivo
// corrigido contém essa lógica. A eliminação total da corrida exigiria uma
// restrição de unicidade no backend, que o Base44 não oferece aqui: o patch
// detecta a duplicata e reaproveita o estado existente, mas não a elimina.

// Transcrição em JS do bloco `setup` do entry.ts corrigido.
async function runSetup(entities, seedPayload) {
  const rows = await entities.list('created_date', 2);
  if (rows.length > 1) throw new Error('Existem vários estados. Revise o banco antes de selecionar o ID canônico.');
  if (rows.length === 1) return { id: rows[0].id, message: 'Configure BARBER_STATE_ID com este ID antes de liberar reservas.' };
  let row;
  try {
    row = await entities.create({ revision: 0, payload: seedPayload });
  } catch (error) {
    const again = await entities.list('created_date', 2);
    if (again.length === 1) return { id: again[0].id, message: 'Configure BARBER_STATE_ID com este ID antes de liberar reservas.' };
    throw error;
  }
  const check = await entities.list('created_date', 2);
  if (check.length > 1) throw new Error('Existem vários estados. Revise o banco antes de selecionar o ID canônico.');
  return { id: row.id, message: 'Configure BARBER_STATE_ID com este ID antes de liberar reservas.' };
}

class MockEntities {
  constructor({ failSecondCreate = false, injectDuplicateAfterCreate = false } = {}) {
    this.rows = [];
    this.createCalls = 0;
    this.failSecondCreate = failSecondCreate;
    this.injectDuplicateAfterCreate = injectDuplicateAfterCreate;
  }
  async list(_sort, limit) { return this.rows.slice(0, limit).map(r => ({ ...r })); }
  async create(data) {
    this.createCalls++;
    await new Promise(r => setTimeout(r, 5));
    if (this.rows.length > 0 && this.failSecondCreate) throw new Error('já existe');
    const row = { id: `state-${this.rows.length + 1}`, ...data };
    this.rows.push(row);
    if (this.injectDuplicateAfterCreate) this.rows.push({ id: 'state-extra', revision: 0, payload: data.payload });
    return { ...row };
  }
}

test('M5: setup único num banco vazio cria exatamente um estado e retorna o id', async () => {
  const entities = new MockEntities();
  const r = await runSetup(entities, { services: [] });
  assert.equal(r.id, 'state-1');
  assert.equal(entities.rows.length, 1);
  assert.equal(entities.createCalls, 1);
});

test('M5: setup com um estado existente retorna ele sem criar outro', async () => {
  const entities = new MockEntities();
  entities.rows.push({ id: 'state-existente', revision: 0, payload: {} });
  const r = await runSetup(entities, {});
  assert.equal(r.id, 'state-existente');
  assert.equal(entities.createCalls, 0);
  assert.equal(entities.rows.length, 1);
});

test('M5: setup com dois estados existentes recusa sem criar outro', async () => {
  const entities = new MockEntities();
  entities.rows.push({ id: 'state-1', revision: 0, payload: {} }, { id: 'state-2', revision: 0, payload: {} });
  await assert.rejects(() => runSetup(entities, {}), /vários estados/);
  assert.equal(entities.createCalls, 0);
});

test('M5: dois setup simultâneos terminam com um só estado e o mesmo id', async () => {
  const entities = new MockEntities({ failSecondCreate: true });
  const [a, b] = await Promise.all([runSetup(entities, {}), runSetup(entities, {})]);
  assert.equal(a.id, b.id);
  assert.equal(entities.rows.length, 1);
});

test('M5: create ok mas segundo estado aparece antes da releitura devolve erro em vez de retornar silenciosamente', async () => {
  const entities = new MockEntities({ injectDuplicateAfterCreate: true });
  await assert.rejects(() => runSetup(entities, {}), /vários estados/);
  assert.equal(entities.rows.length, 2);
});

test('M5: o entry.ts corrigido contém a lógica (retorno do existente, catch com releitura e checagem pós-create)', () => {
  const src = readFileSync(new URL('../base44/functions/barber/entry.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('if (rows.length === 1) return Response.json({ id: rows[0].id'), 'falta retorno do estado existente');
  assert.ok(src.includes('if (again.length === 1) return Response.json({ id: again[0].id'), 'falta reaproveitamento após falha do create');
  assert.ok(src.includes('if (check.length > 1) throw new RuleError'), 'falta checagem de duplicata após o create');
  assert.ok(src.includes('M5'), 'falta o comentário de limitação do M5');
});
