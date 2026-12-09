// Executar com o CLI autenticado no backend: npx base44 exec < scripts/verify-access.ts
// Somente leituras. Não cria usuários, reservas nem pagamentos.
import { createClient } from 'npm:@base44/sdk@0.8.64';

async function verify() {
const appId = Deno.env.get('BASE44_APP_ID');
if (!appId) throw new Error('Defina o vínculo com o backend antes de verificar.');
const anonymous = createClient({ appId, requiresAuth: false, analytics: { enabled: false } });
const me = await base44.auth.me();
const session = (await base44.functions.invoke('barber', { action: 'session' })).data;
if (session.user?.id !== me.id || !session.user.admin) throw new Error('A conta do proprietário não foi reconhecida.');
const catalog = (await base44.functions.invoke('barber', { action: 'services' })).data.services;
if (catalog.length !== 7) throw new Error('Catálogo incompleto.');

for (const action of ['session', 'services', 'availability', 'history']) {
  let denied = false;
  try { await anonymous.functions.invoke('barber', { action, data: {} }); }
  catch (e) { denied = [401, 403].includes(e.status || e.response?.status); }
  if (!denied) throw new Error(`A operação ${action} não foi bloqueada para visitantes.`);
}
let privateDataDenied = false;
try {
  await anonymous.entities.BarberState.list();
  // Lista retornada sem erro = exposição, mesmo que vazia.
  // Uma RLS mal configurada que devolvesse lista vazia passava no teste antigo.
  privateDataDenied = false;
} catch (e) { privateDataDenied = [401, 403].includes(e.status || e.response?.status); }
if (!privateDataDenied) throw new Error('A entidade privada expôs dados ou não negou o acesso com 401/403.');
console.log(JSON.stringify({ owner_access: 'passed', catalog: 'passed', anonymous_operations: 'denied', private_data: 'denied', real_agenda_modified: false }));
}

await verify().catch(e => {
  console.error('Verificação de acesso falhou:', e.status || e.response?.status || '', e.message);
  Deno.exitCode = 1;
});
