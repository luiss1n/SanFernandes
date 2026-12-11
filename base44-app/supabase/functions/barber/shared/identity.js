import { dispatch, RuleError } from './domain.js';

// Reconciliação de identidade da migração Base44 -> Supabase Auth.
//
// IDs do Supabase são novos; cadastros importados guardam o ID legado.
// Na primeira ação autenticada que precisa da identidade, se ainda não
// houver cliente com o novo ID, mas existir exatamente um cadastro com o
// mesmo e-mail verificado do Google, o cadastro é revinculado ao novo ID
// dentro da mesma transação CAS da ação (sem escrita extra).
//
// Regras de segurança:
// - só e-mail verificado pelo provedor; nunca telefone declarado;
// - se houver mais de um cadastro com o e-mail, não adivinha: não vincula;
// - referências do cliente (agendamentos e avisos) acompanham o novo ID;
// - created_by dos agendamentos também acompanha, para a idempotência de
//   reserva continuar reconhecendo repetições após a migração;
// - o histórico de auditoria antigo não é reescrito; entra um evento novo
//   no formato do domínio registrando a revinculação.
const normalizeEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';

export function decideIdentityRelink(state, user) {
  if (!user?.id) return { status: 'anonymous' };
  if (state.customers.some(customer => customer.id === user.id)) return { status: 'already-linked' };
  const email = normalizeEmail(user.email);
  if (!email || user.email_verified !== true) return { status: 'unverified-email' };
  const matches = state.customers.filter(customer => normalizeEmail(customer.email) === email);
  if (!matches.length) return { status: 'no-match' };
  if (matches.length > 1) return { status: 'ambiguous', matches: matches.length };
  return { status: 'relink', customer: matches[0], legacyId: matches[0].id };
}

export function reconcileIdentity(state, user, now = new Date()) {
  const decision = decideIdentityRelink(state, user);
  if (decision.status !== 'relink') return false;
  const { customer, legacyId } = decision;
  customer.id = user.id;
  customer.email = user.email;
  for (const appointment of state.appointments) {
    if (appointment.customer_id === legacyId) appointment.customer_id = user.id;
    if (appointment.created_by === legacyId) appointment.created_by = user.id;
  }
  for (const notice of state.notices) {
    if (notice.customer_id === legacyId) notice.customer_id = user.id;
  }
  state.audit.push({
    id: crypto.randomUUID(),
    actor: user.id,
    action: 'identityRelink',
    entity: user.id,
    at: now.toISOString(),
  });
  return true;
}

// Só roda quando a ação depende de quem é o cliente. A primeira chamada
// autenticada do site é `session`, então a revinculação acontece ali e
// persiste mesmo sendo uma leitura. `restore` fica de fora: ele substitui
// o estado inteiro, e a próxima sessão revincula sobre os dados novos.
const IDENTITY_ACTIONS = new Set(['session', 'profile', 'history', 'reserve', 'change']);
export function shouldReconcileIdentity(action, data = {}) {
  return IDENTITY_ACTIONS.has(action) || (action === 'availability' && Boolean(data?.exclude));
}

// Mesmo laço CAS de store.js, com a revinculação antes do dispatch e
// forçando a escrita quando ela acontece. Se o dispatch recusar a ação,
// nada é gravado e a próxima tentativa decide de novo sobre o estado
// relido — inclusive se outra requisição já tiver revinculado.
export async function executeWithIdentity(store, user, action, data, now = new Date()) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const record = await store.read();
    if (!record) throw new RuleError('A agenda ainda está sendo preparada. Tente novamente mais tarde.', 503);
    const state = structuredClone(record.payload);
    const relinked = shouldReconcileIdentity(action, data)
      ? reconcileIdentity(state, user, now)
      : false;
    const { result, write } = dispatch(state, user, action, data, now);
    if (!write && !relinked) return result;
    if (await store.compare(record.revision, state)) return result;
  }
  throw new RuleError('A agenda mudou durante sua solicitação. Tente novamente.', 409);
}
