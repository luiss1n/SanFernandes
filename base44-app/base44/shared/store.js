import { dispatch, RuleError } from './domain.js';

export async function execute(store, user, action, data, now = new Date()) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const record = await store.read();
    const state = structuredClone(record.payload);
    const { result, write } = dispatch(state, user, action, data, now);
    if (!write) return result;
    // shortcut: snapshot único para um profissional; particionar ao ampliar o histórico ou as unidades.
    if (await store.compare(record.revision, state)) return result;
  }
  throw new RuleError('A agenda mudou durante sua solicitação. Tente novamente.', 409);
}
