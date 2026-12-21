import { createClient } from '@supabase/supabase-js';

let client;
const qa = import.meta.env.DEV && import.meta.env.MODE === 'qa';
function getClient() {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error('A agenda ainda está sendo preparada. Tente novamente mais tarde.');
  return client ||= createClient(url, anonKey, {
    auth: {
      // PKCE: o retorno do Google traz ?code= na query e o SDK troca
      // pela sessão. detectSessionInUrl faz essa troca na criação do
      // cliente; api() aguarda getSession() antes de invocar a função.
      flowType: 'pkce',
      detectSessionInUrl: true,
      persistSession: true,
      autoRefreshToken: true,
    },
  });
}
// O retorno do login é sempre a URL limpa, sem hash e sem query: as
// rotas do site vivem no `#` (#conta, #agendar) e o código de retorno
// precisa cair na query para o SDK encontrar. Mesma lição do loop de
// login do Base44, agora com o Supabase.
export function loginRedirectUrl(href) {
  const url = new URL(href);
  url.hash = '';
  url.search = '';
  return url.toString();
}
// Não há mais tokenFromHash/recoverTokenFromHash: eram defesa para o
// token que o Base44 devolvia depois do `#`. No Supabase o retorno é
// ?code= (PKCE) e quem consome é o próprio SDK. Aba antiga com token do
// Base44 no hash simplesmente não tem sessão e pede login de novo.
async function serverError(error) {
  // functions.invoke devolve FunctionsHttpError com a Response em
  // error.context; o corpo é o {error} da Edge Function e o status é o
  // dela. Preserva mensagem e status, como o cliente atual faz.
  try {
    const response = error?.context;
    const body = response ? await response.clone().json() : null;
    if (body?.error) return Object.assign(new Error(body.error), { status: response.status });
  } catch { /* corpo ilegível cai no erro genérico abaixo */ }
  return Object.assign(
    new Error('Não foi possível acessar a agenda. Tente novamente.'),
    { status: error?.context?.status },
  );
}
export async function api(action, data = {}, { timeoutMs = 0 } = {}) {
  // Timeout opcional (usado pela atualização silenciosa do painel):
  // requisição pendurada em troca de rede/função fria não pode travar
  // o ciclo de aviso para sempre, em nenhum navegador.
  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    if (qa) {
      // Caminho de QA local mantido: tests/server.js continua servindo o
      // mesmo contrato {action, data} com sessões fictícias, sem Supabase.
      const response = await fetch('/qa/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, data }), ...(controller ? { signal: controller.signal } : {}) });
      const result = await response.json();
      if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
      return result;
    }
    const supabase = getClient();
    // Garante que a troca do ?code= do retorno do Google terminou antes
    // de invocar a função, para a primeira chamada já ir autenticada.
    await supabase.auth.getSession();
    const { data: result, error } = await supabase.functions.invoke('barber', { body: { action, data }, ...(controller ? { signal: controller.signal } : {}) });
    if (error) throw await serverError(error);
    if (result?.error) throw Object.assign(new Error(result.error), { status: result.status });
    return result;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
export async function login() {
  if (qa) { await api('qaLogin'); location.reload(); return; }
  const { error } = await getClient().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: loginRedirectUrl(location.href) },
  });
  if (error) throw Object.assign(new Error('Não foi possível iniciar o login. Tente novamente.'), { status: error.status });
}
export async function logout() {
  if (qa) { await api('qaLogout'); location.href = '/#agendar'; location.reload(); return; }
  await getClient().auth.signOut();
  location.href = `${location.origin}/#agendar`;
  location.reload();
}
