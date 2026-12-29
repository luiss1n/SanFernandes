// Backup agendável da Diniz Barbearia (Supabase).
//
// Lê a linha única de barber_state com a chave service role e grava o
// mesmo formato que o botão "Exportar backup" do painel, para o botão
// "Restaurar backup" aceitar o arquivo. Rotação: mantém os 28 mais
// recentes (ex.: de 6 em 6 horas, uma semana de cópias).
//
// Uso (na máquina do dono, nunca no navegador nem no Git):
//   SUPABASE_URL=https://<ref>.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=<chave secret do projeto> \
//   BACKUP_DIR=~/backups-diniz-barbearia \
//   node scripts/backup-export.mjs
//
// A chave service role ignora RLS: guarde no gerenciador de senhas e
// injete por variável de ambiente no job. Backup tem dados de
// clientes: nunca commitar, nunca mandar para repositório público.
import { mkdir, readdir, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const KEEP = 28;

export function backupFileName(now = new Date()) {
  return `diniz-barbearia-backup-${now.toISOString().replace(/[:.]/g, '-')}.json`;
}

export function validatePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Payload do estado inválido.');
  for (const key of ['services', 'customers', 'appointments', 'payments']) {
    if (!Array.isArray(payload[key])) throw new Error(`Payload sem a lista ${key}: backup recusado.`);
  }
  return payload;
}

export async function exportBackup({ url, serviceKey, dir, fetchImpl = fetch, now = new Date(), keep = KEEP }) {
  if (!url || !serviceKey) throw new Error('Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.');
  const response = await fetchImpl(`${url.replace(/\/$/, '')}/rest/v1/barber_state?id=eq.main&select=payload,revision`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  });
  if (!response.ok) throw new Error(`Supabase respondeu ${response.status} ao ler o estado.`);
  const rows = await response.json();
  if (!Array.isArray(rows) || !rows.length) throw new Error('Estado main não encontrado: setup já foi rodado?');
  const payload = validatePayload(rows[0].payload);
  const backup = { version: 1, exported_at: now.toISOString(), payload };
  await mkdir(dir, { recursive: true });
  const file = join(dir, backupFileName(now));
  await writeFile(file, JSON.stringify(backup, null, 2), { mode: 0o600 });
  const files = (await readdir(dir)).filter(name => name.startsWith('diniz-barbearia-backup-') && name.endsWith('.json')).sort();
  for (const old of files.slice(0, Math.max(0, files.length - keep))) await unlink(join(dir, old));
  return { file, revision: rows[0].revision, counts: { customers: payload.customers.length, appointments: payload.appointments.length, payments: payload.payments.length } };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const dir = (process.env.BACKUP_DIR || '~/backups-diniz-barbearia').replace(/^~/, process.env.HOME || '~');
  exportBackup({ url: process.env.SUPABASE_URL, serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY, dir })
    .then(result => console.log(`OK ${result.file} (revisão ${result.revision}, ${result.counts.appointments} atendimentos)`))
    .catch(error => { console.error(`ERRO ${error.message}`); process.exitCode = 1; });
}
