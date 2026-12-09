import { createClientFromRequest } from 'npm:@base44/sdk@0.8.64';
import { secrets } from 'base44:runtime';
import { execute } from '../../shared/store.js';
import { RuleError, seed } from '../../shared/domain.js';
import { enforceAccess } from '../../shared/access.js';

export default async function (req: Request): Promise<Response> {
  try {
    if (req.method !== 'POST') return Response.json({ error: 'Use POST.' }, { status: 405 });
    const raw = await req.text();
    if (raw.length > 16000) return Response.json({ error: 'Solicitação muito grande.' }, { status: 413 });
    const { action, data = {} } = JSON.parse(raw);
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
    const entities = client.asServiceRole.entities.BarberState;
    const stateId = secrets.get('BARBER_STATE_ID');
    if (action === 'setup') {
      if (user?.role !== 'admin') throw new RuleError('Acesso exclusivo do barbeiro.', 403);
      if (stateId) return Response.json({ id: stateId, message: 'Banco já configurado.' });
      // Inicialização explícita do administrador; nunca é chamada pelo fluxo público.
      const rows = await entities.list('created_date', 2);
      if (rows.length > 1) throw new RuleError('Existem vários estados. Revise o banco antes de selecionar o ID canônico.');
      const row = rows[0] || await entities.create({ revision: 0, payload: seed() });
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
