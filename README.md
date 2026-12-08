# SAN FERNANDES

**Para abrir este repositório no Base44:** siga [BASE44_INICIO.md](BASE44_INICIO.md). Ele contém o caminho pelo navegador e o texto pronto para colar no chat do Base Code. Os comandos Node.js na raiz apontam para a versão `base44-app/`; as instruções Flask abaixo continuam disponíveis para a instalação original.

Sistema web de agendamento e gestão para uma barbearia com um profissional. O cliente escolhe serviço, dia e horário; o barbeiro acompanha reservas, atendimentos e pagamentos em um painel financeiro.

O projeto está em desenvolvimento. É possível executá-lo localmente sem contratar serviços externos, usando SQLite e códigos de acesso simulados. Hospedagem pública e domínio próprio serão preparados posteriormente.

A adaptação independente para o Base44 está em [base44-app/](base44-app/README.md), com agendamento mobile e tab bar inspirada no Liquid Glass. Ela tem execução e configuração próprias; a instalação Flask descrita abaixo continua preservada. A publicação e as integrações reais do Base44 ainda precisam de validação.

## Funcionalidades

**Cliente:** agendamento em três etapas, reserva para si ou outra pessoa, resumo com preço e duração, indicação de atraso, consulta de reservas, cancelamento e remarcação. Luzes e platinado ficam separados como serviços sob consulta.

**Barbeiro:** agenda diária, cadastro manual, bloqueios, aprovação de reservas e pedidos de alteração, registro de atrasos/faltas/conclusões, pagamentos divididos, descontos e devoluções. Dashboard com recebimentos, saldo a receber, ticket médio e formas de pagamento.

A interface usa a identidade preta e branca da SAN FERNANDES com cores de interação e gráficos. As fontes Space Grotesk e Manrope são servidas localmente; as licenças estão em `barber/static/fonts/`.

## Tecnologias

| Parte | Tecnologia |
| --- | --- |
| Backend e API | Python e Flask |
| Persistência | SQLAlchemy e SQLite local |
| Banco alternativo | Driver PostgreSQL/psycopg; validação remota pendente |
| Interface | HTML/Jinja, CSS e JavaScript em módulos nativos |
| Autenticação real opcional | Supabase Auth por código de e-mail |
| Execução WSGI opcional | Gunicorn em Linux/macOS |
| Testes | unittest e scripts Playwright |

Não é necessário Node.js para executar a aplicação. Node e Playwright são usados somente nos testes opcionais de navegador.

## Requisitos

- Git para clonar o repositório.
- Python 3.12 com `venv` e `pip`; a versão de referência está em `.python-version`.
- Navegador atualizado.

SQLite acompanha o Python. Não é preciso instalar servidor de banco para experimentar o sistema.

## Executar localmente

Clone este repositório pelo botão **Code** do GitHub ou baixe o ZIP. Abra o terminal na pasta que contém `requirements.txt`.

### macOS e Linux

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m flask --app barber init-db
python -m flask --app barber create-admin
python -m flask --app barber run --host 127.0.0.1 --port 5055
```

### Windows — PowerShell

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m flask --app barber init-db
.\.venv\Scripts\python.exe -m flask --app barber create-admin
.\.venv\Scripts\python.exe -m flask --app barber run --host 127.0.0.1 --port 5055
```

Os caminhos diretos no Windows dispensam ativar o ambiente virtual. Gunicorn não é instalado nessa plataforma; o servidor do Flask atende ao desenvolvimento local.

`create-admin` pede uma senha de pelo menos 12 caracteres e sua confirmação. **Não existe senha administrativa padrão no repositório.** Executar o comando novamente substitui a senha atual dessa instalação.

Abra:

- Cliente: [http://127.0.0.1:5055](http://127.0.0.1:5055).
- Barbeiro: [http://127.0.0.1:5055/admin](http://127.0.0.1:5055/admin).

Use `Ctrl+C` para encerrar. `init-db` pode ser repetido sem apagar registros; não é um comando de limpeza nem um mecanismo de migração de versões futuras.

## Testar o acesso do cliente

Por padrão, `AUTH_MODE=development`: **o código aparece na tela e nenhum e-mail é enviado**. Escolha serviço e horário futuro, preencha dados fictícios e informe o código mostrado.

Esse modo serve para desenvolvimento local e não comprova a posse do e-mail. Para autenticação real, configure Supabase e SMTP conforme [a configuração](docs/CONFIGURACAO.md).

## Dados e variáveis

- Banco local: `instance/barber.db`.
- Chave de sessão: gerada em `instance/session-secret` quando `SECRET_KEY` não está definida.
- `instance/`, `.env` e variantes, bancos, chaves privadas e logs ficam fora do Git.
- `.env.example` documenta as variáveis sem credenciais reais e pode ser versionado.
- O projeto **não carrega `.env` automaticamente**: defina as variáveis no ambiente antes de iniciar. Copiar o exemplo sozinho não ativa integrações.
- Contas e agendamentos de outra instalação não acompanham o clone. Crie sua própria conta do barbeiro.

Não compartilhe `instance/` nem inclua senhas em commits. O `.gitignore` não remove segredos já publicados anteriormente.

## Organização

```text
barber/
  __init__.py       Factory Flask, rotas, autorização e comandos CLI
  models.py         Tabelas e catálogo inicial
  scheduling.py     Disponibilidade, reservas, alterações e lembretes
  auth.py           Código de acesso e adaptador Supabase
  dashboard.py      Consultas e indicadores financeiros
  templates/        Estrutura HTML das telas
  static/
    app.css         Estilos, tokens, tipografia e responsividade
    app.js          Integração da interface, painel e histórico
    booking.js      Fluxo público em etapas
    dashboard.js    Gráficos e indicadores
    ui.js           Formatação e escape de textos
    fonts/          Fontes locais e licenças
tests/              Regras, API e testes de navegador
docs/               Escopo, decisões, validações e wireframes
wsgi.py             Entrada WSGI com SECRET_KEY obrigatória
requirements.txt    Dependências Python
.env.example        Exemplo sem segredos
```

Os desenhos e capturas gerados dos wireframes não são necessários para executar o sistema. Os arquivos-fonte `.wf` e documentos de projeto permanecem em `docs/`.

## Regras principais

- Grade de 30 minutos, segunda a sábado, primeiro início às 9h e último às 18h30.
- Almoço bloqueia novos inícios entre 11h30 e 13h; o barbeiro pode liberar excepcionalmente 11h30.
- Corte + barba ocupa 60 minutos e tem estimativa de 70. Atrasos são previstos separadamente.
- Até dois agendamentos futuros por telefone informado; o segundo aguarda aprovação e é confirmado no início se não houver recusa.
- Reservas online até dois meses à frente, com exceções manuais do barbeiro.
- Alterações de atendimentos concluídos, pagos ou com falta registrada precisam de aprovação.
- Preço e duração da reserva são preservados quando o catálogo muda.
- Concluir um serviço não registra pagamento automaticamente. Recebimentos não representam lucro.

O telefone é um contato: o código de e-mail não comprova sua posse. Contas com o mesmo telefone compartilham o limite de reservas, mas não o acesso ao histórico. Veja [o escopo completo](ESCOPO_PROJETO.md).

## Testes

Com o ambiente virtual ativo:

```sh
python -m unittest discover -s tests -v
```

Os testes usam bancos temporários e não enviam mensagens reais. No Windows, use `.\.venv\Scripts\python.exe` se o ambiente não estiver ativado. Os testes de `.gitignore` precisam de Git e de um clone, não apenas do ZIP; nesse caso é possível executar os testes da aplicação com `python -m unittest discover -s tests -p test_system.py -v`.

Para os testes de navegador, use Node.js, Chrome e Playwright em um ambiente de ferramentas separado. Os scripts precisam resolver `require('playwright')`; disponibilize o pacote via `NODE_PATH` ou configuração equivalente do seu ambiente.

```sh
# Terminal 1, ambiente virtual ativo:
python tests/qa_server.py

# Terminal 2, Playwright disponível:
node tests/browser_booking.cjs
node tests/browser_smoke.cjs
```

QA usa a porta 5057 e banco temporário, separado da instalação local. Reinicie o servidor para repetir os testes com banco novo. Nunca aponte esses scripts para dados reais. Não há lint ou typecheck configurados nesta versão.

## Limitações atuais

- Supabase/SMTP reais precisam de configuração. WhatsApp/SMS e lembretes externos ainda não estão conectados; avisos aparecem no painel.
- A rotina `python -m flask --app barber maintenance` precisa ser executada periodicamente para confirmações e geração de lembretes. Consultar a agenda também reconcilia estados, mas não substitui uma rotina agendada.
- PostgreSQL, restauração de backup, Safari e teclado de celular físico ainda exigem validação específica.
- O servidor local do Flask não é destinado a hospedagem pública. A execução WSGI opcional e suas variáveis estão na [configuração](docs/CONFIGURACAO.md).
- Domínio próprio e disponibilização para clientes reais serão tratados posteriormente.

## Documentação

- [Escopo e regras](ESCOPO_PROJETO.md)
- [Configuração e execução WSGI](docs/CONFIGURACAO.md)
- [Sistema visual](docs/DESIGN_SYSTEM.md)
- [Validações e limitações](docs/VALIDACAO.md)
- [Fluxo do cliente](docs/PLANO_FLUXO_CLIENTE.md)
