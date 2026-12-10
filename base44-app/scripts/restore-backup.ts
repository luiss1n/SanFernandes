// Restaurar um backup JSON numa instalação do SAN FERNANDES.
// Executar com o CLI autenticado no backend, NA INSTALAÇÃO DE DESTINO:
// BACKUP_FILE=/caminho/do/backup.json npx base44 exec < scripts/restore-backup.ts
// Nunca rode contra a instalação de produção sem ensaio prévio.
// O CLI fornece o cliente autenticado `base44`; nenhuma credencial pertence a este arquivo.
//
// Como funciona: o script chama a ação `restore` da função `barber`, que roda
// com service role, valida o backup e grava com CAS. A restauração direta na
// entidade não funciona pelo `exec`: a RLS devolve lista vazia ao cliente do
// usuário e não há service token disponível (ensaio S6, 10/12/2026).
// Limite: a requisição total precisa ficar abaixo dos 16 KB do entry.ts.
// Backups maiores seguem sem via de restauração até decisão em contrário.
const file = Deno.env.get('BACKUP_FILE');
if (!file) throw new Error('Defina BACKUP_FILE com o caminho do backup JSON.');
const backup = JSON.parse(await Deno.readTextFile(file));
if (backup?.version !== 1 || !backup?.payload || typeof backup.payload !== 'object') {
  throw new Error('Backup inválido: versão 1 e payload são obrigatórios.');
}
const user = await base44.auth.me();
if (user.role !== 'admin') throw new Error('Somente a conta do barbeiro pode restaurar o backup.');

const body = JSON.stringify({ action: 'restore', data: { backup, confirm: true } });
if (body.length > 15500) {
  throw new Error(`Backup grande demais para a função (${body.length} bytes; limite de 16 KB). Nenhuma via de restauração existe hoje para este tamanho.`);
}
const res = await base44.functions.invoke('barber', { action: 'restore', data: { backup, confirm: true } });
const result = res.data;
if (!result || result.error) throw new Error(`A função recusou o restore: ${result?.error || 'resposta inválida'}.`);

const after = await base44.functions.invoke('barber', { action: 'backup', data: {} });
const same = JSON.stringify(after.data?.payload) === JSON.stringify(backup.payload);
if (!same) throw new Error('A verificação após a restauração falhou: o estado gravado difere do backup.');
console.log(JSON.stringify({
  restored: true,
  message: result.message,
  counts: result.counts,
  verified: same,
}));
