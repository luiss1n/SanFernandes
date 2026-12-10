import { createClient } from '@base44/sdk';

let client;
const qa = import.meta.env.DEV && import.meta.env.MODE === 'qa';
function getClient() {
  const appId = import.meta.env.VITE_BASE44_APP_ID;
  if (!appId) throw new Error('A agenda ainda está sendo preparada. Tente novamente mais tarde.');
  const appBaseUrl = import.meta.env.VITE_BASE44_APP_BASE_URL || location.origin;
  return client ||= createClient({ appId, appBaseUrl, requiresAuth: false, analytics: { enabled: false } });
}
// O login devolve o token na URL de retorno. Se essa URL tiver um `#`
// (ex.: #conta), o token cai depois do `#` e o SDK não o encontra — ele
// só lê a query — e o site volta a pedir login em loop. Por isso o
// retorno é sempre a URL limpa, sem hash e sem query.
export function loginRedirectUrl(href) {
  const url = new URL(href);
  url.hash = '';
  url.search = '';
  return url.toString();
}
export function tokenFromHash(hash) {
  const query = hash.split('?')[1] || '';
  return new URLSearchParams(query).get('access_token');
}
// Defesa: se um token chegar pelo `#` (aba antiga, favorito), aproveita
// ele do mesmo jeito que o SDK faria e limpa a URL, sem recarregar.
function recoverTokenFromHash() {
  try {
    const token = tokenFromHash(location.hash);
    if (!token) return;
    localStorage.setItem('base44_access_token', token);
    localStorage.setItem('token', token);
    const clean = location.hash.split('?')[0];
    history.replaceState({}, document.title, location.pathname + location.search + clean);
  } catch { /* Armazenamento indisponível não impede o login. */ }
}
recoverTokenFromHash();
export async function api(action, data = {}) {
  try {
    if (qa) {
      const response = await fetch('/qa/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, data }) });
      const result = await response.json();
      if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
      return result;
    }
    const response = await getClient().functions.invoke('barber', { action, data });
    return response.data;
  } catch (e) {
    const message = e.response?.data?.error || e.message || 'Não foi possível acessar a agenda. Tente novamente.';
    throw Object.assign(new Error(message), { status: e.status || e.response?.status });
  }
}
export async function login() {
  if (qa) { await api('qaLogin'); location.reload(); return; }
  getClient().auth.loginWithProvider('google', loginRedirectUrl(location.href));
}
export async function logout() {
  if (qa) { await api('qaLogout'); location.href = '/#agendar'; location.reload(); return; }
  getClient().auth.logout(`${location.origin}/#agendar`);
}
