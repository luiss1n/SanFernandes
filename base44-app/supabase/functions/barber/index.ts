// Edge Function `barber` — porta fiel de base44/functions/barber/entry.ts.
//
// Mesmo contrato: POST {action, data}, erros {error} + status, limite de
// corpo de 1 MB com 413, rate limit do S10 (IP antes da autenticação e
// usuário nas escritas) e enforceAccess com ACCESS_MODE/OWNER_USER_ID.
//
// Diferenças inevitáveis da plataforma:
// - autenticação pelo JWT do Supabase Auth (getUser), não pelo SDK Base44;
// - snapshot na tabela barber_state via cliente service role, com CAS
//   num único UPDATE condicionado à revisão (ver shared/supabase-store.js);
// - CORS: o frontend mora no Render, outra origem. SITE_ORIGIN deve ser
//   o endereço publicado (prévia e, depois, o domínio próprio);
// - reconciliação de identidade na primeira ação autenticada que precisa
//   dela (ver shared/identity.js).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { checkRateLimit, isWriteAction } from './shared/rate-limit.js';
import { RuleError, professionalForUser } from './shared/domain.js';
import { enforceAccess } from './shared/access.js';
import { mapAuthUser } from './shared/auth-user.js';
import { executeWithIdentity } from './shared/identity.js';
import { createSupabaseStore } from './shared/supabase-store.js';
import { setupState } from './shared/setup.js';


function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': Deno.env.get('SITE_ORIGIN') || '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: corsHeaders() });
}

function serviceClient() {
  return createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

// Valida o JWT no Supabase Auth. Token ausente/inválido vira usuário
// nulo (como o 401/403 do entry.ts); falha do serviço de auth sobe e
// vira 503 genérico, sem autorizar mutação nenhuma.
async function authenticate(req: Request, ownerId: string | undefined) {
  const authorization = req.headers.get('authorization') || '';
  const token = authorization.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const client = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data, error } = await client.auth.getUser(token);
  if (error) {
    if ([401, 403].includes(error.status || 0)) return null;
    throw error;
  }
  return mapAuthUser(data.user, ownerId);
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders() });
  try {
    if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
    const raw = await req.text();
    // Limite geral de 1 MB (decisão de 11/12/2026, opção A): o restore
    // de backup precisa caber conforme o histórico cresce. O rate limit
    // do S10 continua valendo logo abaixo, inclusive para anônimo.
    if (raw.length > 1048576) return json({ error: 'Solicitação muito grande.' }, 413);
    const { action, data = {} } = JSON.parse(raw);
    // S10: limite por IP antes da autenticação (vale também para anônimo).
    const ip = (req.headers.get('x-forwarded-for') || req.headers.get('cf-connecting-ip') || '').split(',')[0].trim() || 'unknown';
    const isWrite = isWriteAction(action);
    if (!checkRateLimit(`ip:${ip}:${isWrite ? 'w' : 'r'}`, isWrite ? 30 : 180)) {
      return json({ error: 'Muitas tentativas. Aguarde um pouco e tente novamente.' }, 429);
    }
    const accessMode = Deno.env.get('ACCESS_MODE');
    const ownerId = Deno.env.get('OWNER_USER_ID');
    let user = null;
    // Apenas consultas públicas dispensam autenticação. Falha de auth não autoriza mutações.
    if (accessMode !== 'public' || !['services', 'availability'].includes(action) || data.exclude) {
      user = await authenticate(req, ownerId);
    }
    try {
      enforceAccess(user, accessMode, ownerId);
    } catch (error) {
      // Login individual do barbeiro: no modo restrito, quem tem e-mail
      // verificado cadastrado pelo dono entra só na própria agenda
      // (o domínio limita as ações). Sem cadastro, continua barrado.
      const restricted = error instanceof RuleError && error.status === 403 && user?.email_verified;
      if (!restricted) throw error;
      const peek = createSupabaseStore(serviceClient(), Deno.env.get('BARBER_STATE_ID') || 'main');
      const record = await peek.read();
      if (!record || !professionalForUser(record.payload, user)) throw error;
    }
    // S10: limite por usuário autenticado nas escritas.
    if (user?.id && isWrite && !checkRateLimit(`user:${user.id}:w`, 30)) {
      return json({ error: 'Muitas tentativas. Aguarde um pouco e tente novamente.' }, 429);
    }
    const stateId = Deno.env.get('BARBER_STATE_ID') || 'main';
    const client = serviceClient();
    if (action === 'setup') {
      if (user?.role !== 'admin') throw new RuleError('Acesso exclusivo do barbeiro.', 403);
      const db = {
        list: async (limit: number) => {
          const { data: rows, error } = await client
            .from('barber_state')
            .select('id')
            .order('id')
            .limit(limit);
          if (error) throw error;
          return rows || [];
        },
        insert: async (row: { id: string; revision: number; payload: unknown }) => {
          const { data: created, error } = await client
            .from('barber_state')
            .insert(row)
            .select('id')
            .single();
          if (error) throw error;
          return created;
        },
      };
      return json(await setupState(db, stateId));
    }
    const store = createSupabaseStore(client, stateId);
    return json(await executeWithIdentity(store, user, action, data));
  } catch (error) {
    if (error instanceof RuleError) return json({ error: error.message }, error.status);
    if (error instanceof SyntaxError) return json({ error: 'Solicitação inválida.' }, 400);
    const e = error as { name?: string; status?: number };
    console.error('barber request failed', e?.name, e?.status || 500);
    return json({ error: 'Não foi possível acessar a agenda. Tente novamente.' }, 503);
  }
});
