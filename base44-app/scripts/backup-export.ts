// Exportar um backup JSON do SAN FERNANDES (produção).
// Executar com o CLI autenticado no backend, na pasta base44-app:
// BACKUP_DIR=/Users/lowcost/Documents/backups-san-fernandes npx base44 exec < scripts/backup-export.ts
// O CLI fornece o cliente autenticado `base44`; nenhuma credencial pertence a este arquivo.
//
// Como funciona: chama a ação `backup` da função `barber` (só admin),
// valida o retorno e grava um arquivo com data/hora no nome.
// Retenção: mantém os 28 backups mais recentes na pasta (6h em 6h = 7 dias)
// e apaga os mais antigos que casem com o padrão de nome.
// ATENÇÃO: o backup contém nome e telefone de clientes. Guarde fora do
// repositório (o repo é público) e, se possível, numa pasta sincronizada
// e/ou criptografada.
const dir = Deno.env.get('BACKUP_DIR');
if (!dir) throw new Error('Defina BACKUP_DIR com a pasta onde gravar o backup.');
const keep = Number(Deno.env.get('BACKUP_KEEP') || '28');

const user = await base44.auth.me();
if (user.role !== 'admin') throw new Error('Somente a conta do barbeiro pode exportar o backup.');

const res = await base44.functions.invoke('barber', { action: 'backup', data: {} });
const backup = res.data;
if (!backup || backup.error || backup.version !== 1 || !backup.payload) {
  throw new Error(`A função recusou o backup: ${backup?.error || 'resposta inválida'}.`);
}

await Deno.mkdir(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const file = `${dir}/san-fernandes-backup-${stamp}.json`;
const text = JSON.stringify(backup);
await Deno.writeTextFile(file, text);

// Rotação: só mexe em arquivos do padrão, nunca em outros arquivos da pasta.
const names = [];
for await (const entry of Deno.readDir(dir)) {
  if (entry.isFile && /^san-fernandes-backup-.*\.json$/.test(entry.name)) names.push(entry.name);
}
names.sort();
const excess = names.slice(0, Math.max(0, names.length - keep));
for (const name of excess) await Deno.remove(`${dir}/${name}`);

console.log(JSON.stringify({
  exported: true,
  file,
  bytes: text.length,
  counts: {
    customers: backup.payload.customers?.length ?? null,
    appointments: backup.payload.appointments?.length ?? null,
    payments: backup.payload.payments?.length ?? null,
  },
  kept: names.length - excess.length,
  removed: excess.length,
}));
