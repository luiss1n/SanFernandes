// Executar com o CLI autenticado no backend, NA INSTALAÇÃO SEPARADA DE ENSAIO:
// BACKUP_FILE=/caminho/do/backup.json CONFIRM_RESTORE=true npx base44 exec < scripts/restore-backup.ts
// Nunca rode contra a instalação de produção sem ensaio prévio.
// O CLI fornece o cliente autenticado `base44`; nenhuma credencial pertence a este arquivo.
// Grava direto na entidade com CAS (mesmo mecanismo do store.js) e não passa
// pelo limite de 16 KB do entry.ts.
const file = Deno.env.get('BACKUP_FILE');
if (!file) throw new Error('Defina BACKUP_FILE com o caminho do backup JSON.');
const confirm = Deno.env.get('CONFIRM_RESTORE') === 'true';
const backup = JSON.parse(await Deno.readTextFile(file));
if (backup?.version !== 1 || !backup?.payload || typeof backup.payload !== 'object') {
  throw new Error('Backup inválido: versão 1 e payload são obrigatórios.');
}
const user = await base44.auth.me();
if (user.role !== 'admin') throw new Error('Somente a conta do barbeiro pode restaurar o backup.');

const rows = await base44.entities.BarberState.list('created_date', 2);
if (rows.length !== 1) throw new Error('A instalação de destino deve ter exatamente um estado. Rode o setup antes, ou revise o banco.');
const row = rows[0];
const payload = row.payload || {};
const empty = ['customers', 'appointments', 'payments', 'requests', 'blocks', 'lunch', 'audit', 'notices'].every(k => Array.isArray(payload[k]) && payload[k].length === 0);
if (!empty && !confirm) throw new Error('O estado de destino não está vazio. Defina CONFIRM_RESTORE=true para substituir os dados.');

const result = await base44.entities.BarberState.updateMany(
  { id: row.id, revision: row.revision },
  { $set: { revision: row.revision + 1, payload: backup.payload } },
);
if (result.updated !== 1) throw new Error('O estado mudou durante a restauração. Rode novamente.');

const restored = await base44.entities.BarberState.get(row.id);
const same = JSON.stringify(restored.payload) === JSON.stringify(backup.payload);
if (!same) throw new Error('A verificação após a restauração falhou: o estado gravado difere do backup.');
console.log(JSON.stringify({
  restored: true,
  state_id: row.id,
  revision: restored.revision,
  customers: restored.payload.customers.length,
  appointments: restored.payload.appointments.length,
  payments: restored.payload.payments.length,
  verified: same,
}));
