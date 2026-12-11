import { createClientFromRequest } from 'npm:@base44/sdk@0.8.64';
import { secrets } from 'base44:runtime';
import { execute } from '../../shared/store.js';
import { checkRateLimit } from '../../shared/rate-limit.js';
import { RuleError, seed } from '../../shared/domain.js';
import { enforceAccess } from '../../shared/access.js';

// Redeploy forçado em 10/12/2026 para reverter o ACCESS_MODE=owner_only.

export default async function (req: Request): Promise<Response> {
  try {
    if (req.method !== 'POST') return Response.json({ error: 'Use POST.' }, { status: 405 });
    const raw = await req.text();
    // Limite geral de 1 MB (decisão de 11/12/2026, opção A, validado no
    // staging com backup sintético de ~600 KB): o restore de backup
    // precisa caber conforme o histórico cresce. O rate limit do S10
    // continua valendo logo abaixo, inclusive para anônimo.
    if (raw.length > 1048576) return Response.json({ error: 'Solicitação muito grande.' }, { status: 413 });
    const { action, data = {} } = JSON.parse(raw);
    // S10: limite por IP antes da autenticação (vale também para anônimo).
    const WRITE_ACTIONS = new Set(['reserve', 'adminReserve', 'change', 'adminChange', 'payment', 'profile', 'service', 'block', 'unblock', 'lunch', 'decide', 'customerBlock', 'backup', 'restore', 'setup']);
    const ip = (req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || '').split(',')[0].trim() || 'unknown';
    const isWrite = WRITE_ACTIONS.has(action);
    if (!checkRateLimit(`ip:${ip}:${isWrite ? 'w' : 'r'}`, isWrite ? 30 : 180)) {
      return Response.json({ error: 'Muitas tentativas. Aguarde um pouco e tente novamente.' }, { status: 429 });
    }
    const client = createClientFromRequest(req);
    const accessMode = secrets.get('ACCESS_MODE');
    let user = null;
    // Apenas consultas públicas dispensam autenticação. Falha de auth não autoriza mutações.
    if (accessMode !== 'public' || !['services', 'availability'].includes(action) || data.exclude) {
      try { user = await client.auth.me(); }
      catch (error) {
        if (![401, 403].includes(error?.status || error?.response?.status)) throw error;
      }
    }
    enforceAccess(user, accessMode, secrets.get('OWNER_USER_ID'));
    // S10: limite por usuário autenticado nas escritas.
    if (user?.id && isWrite && !checkRateLimit(`user:${user.id}:w`, 30)) {
      return Response.json({ error: 'Muitas tentativas. Aguarde um pouco e tente novamente.' }, { status: 429 });
    }
    const entities = client.asServiceRole.entities.BarberState;
    const stateId = secrets.get('BARBER_STATE_ID');
    if (action === 'setup') {
      if (user?.role !== 'admin') throw new RuleError('Acesso exclusivo do barbeiro.', 403);
      if (stateId) return Response.json({ id: stateId, message: 'Banco já configurado.' });
      // Inicialização explícita do administrador; nunca é chamada pelo fluxo público.
      // M5: sem restrição de unicidade no backend, a corrida entre dois setup
      // simultâneos não pode ser eliminada aqui — só detectada e reaproveitada:
      // se o create falhar, relê e retorna o estado existente; se após criar
      // houver mais de um estado, devolve 409 em vez de retornar silenciosamente.
      const rows = await entities.list('created_date', 2);
      if (rows.length > 1) throw new RuleError('Existem vários estados. Revise o banco antes de selecionar o ID canônico.');
      if (rows.length === 1) return Response.json({ id: rows[0].id, message: 'Configure BARBER_STATE_ID com este ID antes de liberar reservas.' });
      let row;
      try {
        row = await entities.create({ revision: 0, payload: seed() });
      } catch (error) {
        const again = await entities.list('created_date', 2);
        if (again.length === 1) return Response.json({ id: again[0].id, message: 'Configure BARBER_STATE_ID com este ID antes de liberar reservas.' });
        throw error;
      }
      const check = await entities.list('created_date', 2);
      if (check.length > 1) throw new RuleError('Existem vários estados. Revise o banco antes de selecionar o ID canônico.', 409);
      return Response.json({ id: row.id, message: 'Configure BARBER_STATE_ID com este ID antes de liberar reservas.' });
    }
    if (!stateId) throw new RuleError('A agenda ainda está sendo preparada. Tente novamente mais tarde.', 503);
    const store = {
      read: () => entities.get(stateId),
      compare: async (revision, payload) => {
        const result = await entities.updateMany({ id: stateId, revision }, { $set: { revision: revision + 1, payload } });
        return result.updated === 1;
      },
    };
    return Response.json(await execute(store, user, action, data));
  } catch (error) {
    if (error instanceof RuleError) return Response.json({ error: error.message }, { status: error.status });
    if (error instanceof SyntaxError) return Response.json({ error: 'Solicitação inválida.' }, { status: 400 });
    console.error('barber request failed', error?.name, error?.status || error?.response?.status || 500);
    return Response.json({ error: 'Não foi possível acessar a agenda. Tente novamente.' }, { status: 503 });
  }
}
