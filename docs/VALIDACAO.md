# Validação da primeira base local

Data: 07/12/2026. Escopo: uma barbearia, um profissional, desenvolvimento local. Nenhuma mensagem externa foi enviada.

## Testes de regras e API

Comando: `.venv/bin/python -m unittest discover -s tests -v`.

32 testes passaram, usando bancos SQLite temporários. Cobertura: concorrência real entre duas reservas; sobreposição; almoço; duração e aviso do combo; último horário; horizonte; aprovação do segundo agendamento; limite compartilhado por telefone sem compartilhar histórico; reserva para terceiros; remarcação atômica; limite após remarcação de reserva passada; autorização; CSRF; bloqueio de cliente e período; código inválido; recuperação de telefone; pagamentos divididos; devoluções; reenvio de pagamento sem duplicar receita; alterações protegidas e pedidos obsoletos; auditoria; preço histórico; confirmação automática; lembretes sem duplicação ou envio retroativo após remarcação; proibição da simulação em produção.

O teste do Supabase substitui somente a chamada de rede para verificar que ela não prende o banco da agenda. Ele não comprova envio real nem configura SMTP.

## Navegador

Script: `tests/browser_smoke.cjs`, Playwright com Chrome sem interface, em banco descartável de QA. Fluxos verificados: selecionar serviço e horário, autenticar com código simulado, reservar, remarcar, entrar como barbeiro, informar atraso e registrar pagamento. Capturas em 1440px e 375px; verificação de ausência de rolagem horizontal e erros de JavaScript. Capturas públicas e administrativas inspecionadas visualmente.

Para repetir, usar um banco novo a cada execução:

```sh
# Terminal 1: somente QA; nunca usar para atender clientes reais.
.venv/bin/python tests/qa_server.py

# Terminal 2: precisa de Playwright Node disponível e Chrome instalado.
node tests/browser_smoke.cjs
```

O servidor de QA usa horário fixo e banco temporário; os dados são descartados ao encerrá-lo. A credencial documentada no próprio script é exclusivamente desse ambiente. Não é uma conta do sistema local persistente. As dependências de navegador são de verificação, não da aplicação; o script aceita `BARBER_BASE_URL`, `BARBER_BROWSER_CHANNEL` e `BARBER_SCREENSHOTS`. Reinicie o servidor antes de repetir o teste.

Nesta máquina, Playwright foi usado do runtime fornecido pelo Codex, via `NODE_PATH`; não foi adicionado ao produto.

## Revisão e correções

A revisão independente encontrou quatro problemas: remarcação contornando o limite, lembrete retroativo após remarcação, auditoria sem dados anteriores e bloqueio do banco durante chamada de e-mail. Todos foram corrigidos e possuem testes. O teste de navegador também revelou uma rota incorreta de remarcação, corrigida e validada pelo fluxo completo.

O fluxo formal de revisão de diff não conseguiu definir uma base: o repositório ainda não tem commit inicial ou remoto. Foi realizada revisão dos arquivos e fluxos da nova implementação. Não houve commit, push ou PR nesta etapa.

Registro do fluxo formal: `Code review: skipped (ce-code-review unavailable)` — base de diff inexistente em repositório sem commit inicial; substituída por inspeção dos arquivos, revisão independente das regras e testes reais de API/navegador. Isso não equivale a revisão completa de produção.

## Limites reais

- Supabase Auth/SMTP reais não configurados nem testados.
- WhatsApp/SMS e demais notificações externas não implementados; eventos aparecem no painel. O painel atualiza a cada 30 segundos enquanto visível e sem janela de ação aberta.
- PostgreSQL não executado; driver e lock previstos não equivalem à validação real de produção.
- Acesso direto ao banco não tem restrição de sobreposição independente do backend; configurar permissões antes de publicar.
- Backups, restauração, hospedagem e HTTPS ainda não validados.
- Visões semanal/mensal, histórico consolidado e indicadores ampliados permanecem para a próxima etapa.
- Identidade visual provisória, telefone e endereço públicos pendentes.
- Nenhum teste manual em Safari ou aparelho físico foi executado.


## SAN FERNANDES — dashboard e identidade visual

Atualização de 07/12/2026: 38 testes de API/regras aprovados, incluindo os novos indicadores financeiros, pagamentos divididos, devoluções com saldo negativo, fuso, limites de datas e reservas pendentes em dias diferentes da agenda.

A validação de navegador passou em 375, 768, 1280 e 1440px. Cobriu cadastro/OTP simulado, reserva, remarcação, troca de data com resposta pendente, pagamento, filtros financeiros independentes da agenda, período inválido, lista de aprovação, cores distintas por forma de pagamento, tabela alternativa ao gráfico, foco dentro do modal, Escape/restauração de foco e redução de movimento. Capturas do dashboard e da área pública foram inspecionadas. Nenhum erro de JavaScript foi observado; o HTTP400 do filtro inválido foi uma resposta esperada do teste.

O servidor de QA agora usa por padrão a porta 5057, separada da instalação persistente na 5055. `BARBER_QA_SEED_CHARTS=1` adiciona exemplos financeiros somente ao banco temporário, para conferir as cores e o gráfico com valores. Sem essa variável, o banco de QA começa vazio. Não houve inclusão de dados de exemplo no banco de uso local.

A revisão independente desta mudança apontou acoplamento entre filtro inválido e atualização de agenda, horários antigos durante nova consulta, pendências fora do dia selecionado e overflow em uma data extrema. Foram corrigidos, com regressões na API ou no navegador. O teste de teclado também encontrou uma saída de foco do modal, corrigida com contenção explícita.

O teste automatizado de movimento confirma a preferência reduzida; não é uma medição universal de fluidez em todos os aparelhos. Não houve nova validação de Supabase/SMTP, PostgreSQL, Safari ou dispositivo físico nesta etapa.


## Fluxo público em etapas e fontes — 07/12/2026

Suíte de regras/API: 38 testes aprovados. Teste dedicado `tests/browser_booking.cjs` aprovado: etapas, foco, voltar com dados preservados, reserva para terceiro, código incorreto, correção de nome/telefone com código reutilizado, conflito de horário após autenticação, retomada com sessão confirmada, falha temporária do histórico sem perder confirmação, consulta/cancelamento e carregamento das fontes locais.

Validação em 375, 768, 1280 e 1440px, sem overflow horizontal. Barra mobile dentro da viewport, tipografia desktop conferida por fontes carregadas e capturas. Movimento reduzido verificado. A versão adaptada de `browser_smoke.cjs` também passou com reserva, remarcação, segundo agendamento pendente, painel administrativo, pagamento e filtros.

A revisão independente encontrou duas falhas: dados antigos ao reutilizar OTP após corrigir cadastro e erro não tratado ao abrir histórico após sucesso. Ambas corrigidas. Nenhum envio real foi efetuado e não houve mudança de banco, preço, senha ou integração externa.

Persistem as limitações de verificação em Safari e celular físico; o comportamento com teclado virtual real não foi comprovado por estes testes desktop emulados.

## Preparação do repositório — 07/12/2026

Suíte completa: 41 testes aprovados. Os três testes adicionais cobrem arquivos privados ignorados pelo Git, inicialização concorrente do SQLite sem duplicar o catálogo e repetição de `init-db` preservando registros. `pip check` não encontrou dependências incompatíveis.

Em banco temporário, foram executados `init-db` duas vezes, criação administrativa pelo terminal e uma requisição HTTP com resposta 200 pelo Gunicorn com dois workers. A verificação local passou no macOS; os comandos para Windows foram documentados, mas não executados nesta etapa. O teste não valida carga, autenticação externa nem PostgreSQL.

README e configuração descrevem execução local, variáveis, responsabilidades dos arquivos e limitações. Não houve publicação no GitHub, configuração de hospedagem ou domínio.
