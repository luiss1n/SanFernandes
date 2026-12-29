# Backup da Diniz Barbearia

Três caminhos, do mais simples ao automático:

1. **Exportar pelo painel** — botão "Exportar backup" baixa o JSON.
2. **Restaurar pelo painel** — botão "Restaurar backup": escolhe o
   arquivo e digita o nome da barbearia para confirmar. Substitui
   todos os dados atuais; exporte antes se tiver dúvida.
3. **Automático no Mac do dono** — `scripts/backup-export.mjs` lê o
   estado no Supabase e grava o mesmo formato, com rotação de 28
   cópias. Agende de 6 em 6 horas (launchd ou cron).

## Agendar no Mac (launchd)

A chave service role fica no gerenciador de senhas e entra por
variável de ambiente no job — nunca no Git, nunca no chat.

```bash
mkdir -p ~/backups-diniz-barbearia
SUPABASE_URL=https://qtbegcybmudyyodjdtkt.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=<chave secret do projeto Diniz> \
BACKUP_DIR=~/backups-diniz-barbearia \
node scripts/backup-export.mjs
```

Confira a saída `OK ...` e o arquivo gerado. Para o job automático,
crie um LaunchAgent em `~/Library/LaunchAgents/` chamando o comando
acima a cada 21600 segundos, fora de `~/Documents` (o macOS bloqueia
launchd lá). Guarde uma cópia fora do Mac (iCloud/Drive), de
preferência criptografada: backup tem dados de clientes.

## Restaurar em emergência

Painel do dono → "Restaurar backup" → arquivo mais recente → digitar
o nome da barbearia. Depois confira agenda, gestão e equipe. Se o
site nem abrir, o problema é outro (Render/Supabase pausado): o
backup espera a função voltar.
