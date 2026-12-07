# Configuração

O README cobre a execução local padrão. Esta página reúne opções adicionais sem depender de uma hospedagem específica.

| Variável | Padrão | Uso |
| --- | --- | --- |
| `APP_ENV` | `development` | `production` exige autenticação real/chave própria e ativa cookies seguros |
| `AUTH_MODE` | `development` | Simulação local ou `supabase` para acesso real |
| `SECRET_KEY` | Chave local em `instance/` | Chave privada compartilhada pelos processos WSGI |
| `DATABASE_URL` | SQLite em `instance/` | Conexão do banco; manter credenciais fora do Git |
| `SUPABASE_URL` | Vazio | URL HTTPS do projeto de autenticação |
| `SUPABASE_ANON_KEY` | Vazio | Chave pública/anon; não usar service role |
| `BARBER_PHONE` | Vazio | Telefone comercial com país e DDD para links de consulta |

Não há carregamento automático de `.env`. Defina as variáveis no terminal ou no gerenciador de processos antes de iniciar.

## Supabase Auth

Habilite e-mail e confirmação obrigatória, ajuste o template para exibir `{{ .Token }}` e configure SMTP para uso real. Defina `AUTH_MODE=supabase`, `SUPABASE_URL` e `SUPABASE_ANON_KEY` no ambiente.

O backend confirma o código no Supabase antes de criar a sessão local. Isso não verifica o telefone. E-mails de autenticação também não enviam automaticamente avisos e lembretes de atendimento.

Fontes: [código por e-mail](https://supabase.com/docs/guides/auth/auth-email-passwordless), [SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [limites](https://supabase.com/docs/guides/auth/rate-limits).

## Banco

A criação das tabelas e do catálogo compartilha uma transação protegida por lock. A factory faz essa inicialização para simplificar o uso local; `init-db` permite executá-la explicitamente e preserva os registros existentes.

A versão inicial aparece em `schema_versions`, mas não há ainda sequência de migrações para atualizações futuras. Alterações de esquema precisam de migração explícita e teste sobre dados existentes.

`DATABASE_URL` aceita `postgresql://`, `postgres://` ou `postgresql+psycopg://`. O adaptador PostgreSQL ainda não foi validado contra banco remoto nesta etapa. A API deve controlar as alterações; acesso direto ao banco precisa de permissões próprias.

## Execução WSGI opcional — Linux/macOS

Gunicorn está nas dependências para plataformas compatíveis. Defina uma `SECRET_KEY` privada, estável e igual para todos os workers, usando o ambiente do processo. Não cole a chave em código nem em commits.

```sh
python -m flask --app barber init-db
python -m flask --app barber create-admin
# SECRET_KEY deve estar definida no ambiente:
gunicorn --workers 1 --bind 127.0.0.1:5055 wsgi:app
```

`wsgi.py` recusa iniciar sem a chave. Trocar a chave invalida sessões. Um worker basta para o primeiro ambiente de teste; o teste de inicialização concorrente do SQLite não equivale a validação sob carga ou em PostgreSQL.

No Windows, use o servidor local do Flask para desenvolvimento; Gunicorn não é instalado nessa plataforma.

## Disponibilização pública futura

Antes de atender clientes reais: autenticação real, `APP_ENV=production`, chave privada, HTTPS, banco persistente separado do desenvolvimento, conta administrativa própria, manutenção periódica e backup/restauração.

Produção usa cookies seguros e não deve ser testada por HTTP local comum. Nunca transporte `instance/` ou a senha de uma instalação para outra. Domínio e hospedagem serão configurados separadamente; nenhum serviço externo é criado por estes arquivos.
