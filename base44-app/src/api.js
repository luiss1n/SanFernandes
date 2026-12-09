import { createClient } from '@base44/sdk';

let client;
const qa = import.meta.env.DEV && import.meta.env.MODE === 'qa';
function getClient() {
  const appId = import.meta.env.VITE_BASE44_APP_ID;
  if (!appId) throw new Error('A agenda ainda está sendo preparada. Tente novamente mais tarde.');
  const appBaseUrl = import.meta.env.VITE_BASE44_APP_BASE_URL || location.origin;
  return client ||= createClient({ appId, appBaseUrl, requiresAuth: false, analytics: { enabled: false } });
}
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
  getClient().auth.loginWithProvider('google', location.href);
}
export async function logout() {
  if (qa) { await api('qaLogout'); location.href = '/#agendar'; location.reload(); return; }
  getClient().auth.logout(`${location.origin}/#agendar`);
}
