# Base de agendamento — plano de implementação

## Objetivo e limites desta entrega

Construir uma primeira versão local utilizável: catálogo, autenticação, reservas, agenda do barbeiro, aprovações, atrasos, bloqueios, pagamentos e notificações no painel. Integrações externas terão configuração e estados explícitos; não enviar mensagens reais nem contratar serviços nesta etapa.

Execução direta autorizada pelo usuário após a entrevista; sem nova rodada de perguntas. Implementação nativa na branch `codex/base-agendamento`.

## Decisões de implementação

- Flask, templates HTML e JavaScript sem framework. SQLAlchemy com SQLite local; driver PostgreSQL disponível para evolução. Não declarar PostgreSQL validado sem rodar seus testes.
- Horários apresentados em America/Sao_Paulo; persistência em UTC.
- Corte + barba ocupa 60 minutos, tem duração estimada de 70; corte ocupa 60, pezinho 15. Grade de 30 minutos. Previsão de atraso separada da reserva, incluindo marcação manual pelo barbeiro.
- Cliente confirma e-mail por OTP no Supabase Auth; telefone continua obrigatório como contato, sem indicação falsa de verificação. O limite de duas reservas continua por telefone. Risco residual: a posse do telefone não é comprovada por e-mail.
- Simulação explícita de códigos somente em desenvolvimento. Produção deve rejeitar esse modo. Confirmar e-mail não transforma automaticamente o telefone em verificado.
- Alteração pelo cliente de reserva concluída, com pagamentos ou marcada como falta gera solicitação pendente para o barbeiro; não altera histórico ou pagamentos sem decisão. Remarcação aprovada passa pelas mesmas regras de disponibilidade.
- Aprovação automática do segundo agendamento no início via comando de manutenção e leitura das agendas. Reservas pendentes continuam ocupando horário. Remarcação de reserva futura preserva aprovação existente; ao trazer uma reserva passada para o futuro, recalcular limite e necessidade de aprovação do segundo horário. O limite é por telefone, contando reservas futuras ativas.
- Recuperação de telefone: barbeiro inicia troca após contato com cliente, envia código ao e-mail já confirmado e registra código informado. Isso confirma acesso ao e-mail, não ao novo telefone. Troca de e-mail e recuperação sem acesso a ele ficam fora da automação desta primeira etapa.
- Nenhuma notificação WhatsApp real sem provedor configurado. Eventos no painel persistem e a interface informa esse limite. Lembretes de 12h/1h gerados por comando idempotente, sem disparo retroativo, usando a data da última programação após remarcações.
- Luzes e platinado exibem consulta; cadastro manual exige informar valor e duração, sem preço público inventado.
- Horizonte de dois meses de calendário, incluindo o último dia equivalente quando o mês é menor.
- Preços e durações são cópias no agendamento. Correções e devoluções usam registros financeiros separados; receita recebida usa data efetiva do movimento.
- Transações de escrita serializadas na aplicação: BEGIN IMMEDIATE no SQLite e advisory lock transacional no PostgreSQL. Toda reserva, remarcação e bloqueio passa pelo mesmo lock. Proteção contra acesso SQL direto será uma etapa de endurecimento antes da publicação.

## Estrutura

- `barber/models.py`: tabelas e esquema inicial versionado.
- `barber/scheduling.py`: disponibilidade, previsão, reserva e alterações.
- `barber/auth.py`: e-mail OTP, Supabase, sessão e limites de tentativas.
- `barber/__init__.py`: aplicação, transações, API, CLI e autorização.
- `barber/templates/`, `barber/static/`: reserva pública e agenda administrativa.
- `tests/test_system.py`: testes reais de API e banco isolado.

## Etapas e verificação

1. Escrever testes de regras, autorização, dinheiro, limites e concorrência; observar falha antes da implementação.
2. Implementar esquema, transações e regras; executar `python -m unittest discover -s tests -v`.
3. Implementar autenticação, API e notificações; executar a mesma suíte.
4. Construir telas com catálogo, horário, confirmação por código, reservas próprias e ações do barbeiro; verificar visualmente desktop e celular.
5. Rever o resultado, documentar execução e limites reais. Não publicar nem afirmar integrações testadas com dados externos.

## Direção visual provisória

Interface de agenda com foco no horário, sem fotos fictícias: azul petróleo `#183B42`, marfim `#F8F7F3`, branco `#FFFFFF`, texto `#172A2E`, borda `#D6DFDC`, aviso `#785214`. Tipografia sans-serif do sistema; títulos grandes somente na entrada pública, dados e ações legíveis no painel. Catálogo à esquerda e reserva à direita no desktop; fluxo em coluna no celular. Estados e avisos têm texto, sem depender somente de cor.

## Bloqueios de publicação

Configuração Supabase, SMTP de produção, confirmação do canal dos avisos, domínio/contatos/privacidade, validação PostgreSQL, backup e restauração. Nenhuma configuração externa ou envio foi autorizado nesta execução.
