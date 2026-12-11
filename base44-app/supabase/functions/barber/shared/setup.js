import { RuleError, seed } from './domain.js';

// Inicialização explícita do administrador; nunca é chamada pelo fluxo
// público. Equivale ao setup do entry.ts, com uma diferença a favor: a
// chave primária da tabela impede dois estados com o mesmo ID, então a
// corrida entre dois setup simultâneos termina em conflito de inserção
// reaproveitado, nunca em duplicata silenciosa.
//
// `db.list(limit)` devolve [{id}], `db.insert(row)` insere e devolve a
// linha criada (ou lança em conflito de chave).
export async function setupState(db, stateId) {
  const rows = await db.list(2);
  if (rows.length > 1) {
    throw new RuleError('Existem vários estados. Revise o banco antes de selecionar o ID canônico.', 409);
  }
  if (rows.length === 1) {
    if (rows[0].id === stateId) return { id: stateId, message: 'Banco já configurado.' };
    return { id: rows[0].id, message: 'Configure BARBER_STATE_ID com este ID antes de liberar reservas.' };
  }
  try {
    const row = await db.insert({ id: stateId, revision: 0, payload: seed() });
    return { id: row.id, message: 'Banco já configurado.' };
  } catch (error) {
    const again = await db.list(2);
    if (again.length === 1 && again[0].id === stateId) {
      return { id: stateId, message: 'Banco já configurado.' };
    }
    if (again.length > 1) {
      throw new RuleError('Existem vários estados. Revise o banco antes de selecionar o ID canônico.', 409);
    }
    throw error;
  }
}
