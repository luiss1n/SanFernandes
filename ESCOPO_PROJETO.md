# Escopo do sistema — SAN FERNANDES

Atualizado em 07/12/2026 após entrevista com o responsável pelo projeto.

Este documento consolida as decisões da conversa. A referência inicial é `Projeto_Barbearia_Requisitos.docx`, versão 0.1, fornecida pelo usuário. As decisões abaixo prevalecem sobre propostas divergentes daquele documento. Pontos ainda não decididos estão identificados; não devem virar regras silenciosamente durante a implementação.

## Situação do projeto

A construção da primeira versão local foi iniciada em 07/12/2026. Há catálogo, reservas, autenticação simulada e adaptador Supabase Auth, agenda administrativa, pagamentos, bloqueios, atrasos e avisos no painel. A integração real com Supabase/SMTP, os envios externos e a implantação ainda não foram validados.

## Objetivo

Centralizar a agenda online e presencial de uma barbearia com um profissional, permitir reservas pelo cliente e oferecer ao barbeiro controle de atendimentos, pagamentos e comunicação pelo celular.

## Decisões confirmadas

### Serviços

| Serviço | Preço | Tempo na agenda | Observação |
| --- | --- | --- | --- |
| Corte de cabelo | R$ 30,00 | 60 minutos | Reserva online |
| Corte de cabelo + barba | R$ 55,00 | 60 minutos | Pode durar 70 minutos na prática; próximo horário fica disponível após 60 minutos, com aviso de possível atraso ao cliente seguinte |
| Somente barba | R$ 25,00 | 30 minutos | Reserva online |
| Somente pezinho | R$ 10,00 | 15 minutos | Duração confirmada na atualização do escopo |
| Corte social | R$ 20,00 | 30 minutos | Reserva online |
| Luzes | Em aberto | Em aberto | Consulta de disponibilidade pelo WhatsApp antes de agendar |
| Platinado | Em aberto | Em aberto | Consulta de disponibilidade pelo WhatsApp antes de agendar |

Luzes e platinado terão preço em aberto, informado pelo barbeiro durante a consulta. O fluxo de registro desses serviços na agenda ainda precisa ser definido.

### Expediente e disponibilidade

- Atendimento de segunda a sábado.
- Horário informado: das 9h às 19h; último início de atendimento às 18h30, inclusive para serviços de 60 minutos. O barbeiro termina o serviço e fecha, mesmo depois das 19h.
- Grade de horários com inícios a cada 30 minutos: 9h, 9h30, 10h etc.
- Almoço das 11h30 às 13h. Nesse intervalo, os inícios ficam bloqueados por padrão, incluindo 11h30.
- O barbeiro pode desbloquear o horário de 11h30 conforme precisar. A extensão desse desbloqueio para o restante do almoço não foi definida.
- Um atendimento iniciado antes do almoço pode ultrapassar 11h30.
- Se esse atendimento também ultrapassar 13h, o horário das 13h continua disponível, com aviso de possível atraso antes de o cliente confirmar.
- Corte + barba às 9h bloqueia 9h30 e permite novo atendimento às 10h, mesmo se o primeiro terminar às 10h10. O cliente seguinte recebe aviso de possível atraso antes de confirmar.
- Fora das exceções de atraso acima, não permitir sobreposição entre agendamentos.
- Reservas presenciais e online usam a mesma agenda.
- É permitido agendar poucos minutos antes do início, se houver disponibilidade; exemplo confirmado: às 12h50 para 13h.
- O cliente pode agendar até dois meses à frente. Datas mais distantes podem ser cadastradas manualmente pelo barbeiro.
- O barbeiro pode bloquear horários específicos ou dias inteiros para folgas, feriados e imprevistos.
- Se houver agendamentos no período, impedir o bloqueio até que o barbeiro resolva essas reservas.

### Clientes e identificação

- Cadastro com nome completo e número de WhatsApp. O nome completo será a identificação exibida do cliente; ele não foi definido como identificador único de autenticação.
- Confirmar o e-mail com código do Supabase Auth antes do primeiro agendamento online. O telefone permanece como contato obrigatório; confirmar o e-mail não comprova a posse do telefone. Essa decisão substitui a proposta de OTP por WhatsApp ou SMS.
- Manter a sessão no mesmo celular, permitindo novas reservas sem pedir código a cada vez. A primeira implementação usa sessão de até 30 dias.
- O barbeiro pode iniciar a troca manual do telefone após falar com o cliente. O cliente recebe código no e-mail confirmado e informa ao barbeiro, que registra o código para concluir a troca. O novo número não passa a ser considerado verificado por esse processo.
- O cliente pode reservar para outra pessoa usando o próprio número, informando o nome de quem será atendido.
- Confirmações e lembretes vão para o WhatsApp de quem fez a reserva.
- O limite de reservas é por número, incluindo reservas próprias e para outras pessoas.

### Limites e aprovação

- O cliente pode manter até dois agendamentos futuros.
- O primeiro é confirmado sem aprovação manual.
- Somente o segundo precisa de aprovação do barbeiro.
- O segundo ocupa o horário enquanto aguarda decisão, sem expiração antecipada definida.
- O barbeiro pode aprovar ou recusar. A recusa libera o horário.
- Se chegar a hora do atendimento sem decisão, o segundo agendamento é confirmado automaticamente.
- O barbeiro também pode desmarcar o agendamento; o cliente recebe aviso pelo WhatsApp.
- O barbeiro pode cadastrar manualmente mais de dois agendamentos futuros para o mesmo número.

### Cancelamentos, remarcações e faltas

- O cliente pode cancelar ou remarcar pelo sistema, inclusive faltando menos de 30 minutos.
- O cliente também pode cancelar ou remarcar depois que o horário do atendimento passar.
- A regra de antecedência mínima de 30 minutos foi substituída pela autorização posterior de alterações a qualquer momento.
- O barbeiro recebe notificação de cancelamento e remarcação no painel e pelo WhatsApp.
- Registrar faltas sem restringir novos agendamentos automaticamente.
- O barbeiro pode bloquear manualmente um cliente para impedir novas reservas.
- Reservas futuras de um cliente bloqueado são mantidas até o barbeiro decidir sobre elas.
- Se o cliente tentar cancelar ou remarcar atendimento concluído, com pagamento registrado ou marcado como falta, criar pedido para aprovação do barbeiro. Manter o atendimento e os pagamentos até a decisão. A aprovação não gera estorno automático; eventuais devoluções são lançadas manualmente.
- Pedidos de remarcação protegida não bloqueiam o novo horário enquanto pendentes; a disponibilidade é conferida novamente na aprovação. Essa é uma escolha da primeira implementação, sujeita a ajuste.
- Separar tempo reservado e duração estimada: corte + barba continua ocupando 60 minutos, com previsão de 70; corte comum ocupa e tem previsão de 60. O barbeiro pode informar atraso adicional por um botão no painel; a previsão dos próximos horários considera esse tempo.

### Pagamentos e valores

- O pagamento ocorre diretamente com a barbearia; não foi solicitada cobrança integrada ao site.
- O cliente pode pagar antes do atendimento, com registro manual pelo barbeiro.
- Formas aceitas: dinheiro, cartão e Pix.
- Permitir dividir um pagamento entre formas diferentes, informadas manualmente.
- Permitir concluir atendimento com pagamento parcial ou ainda pendente.
- O barbeiro pode informar manualmente descontos ou outro valor efetivamente cobrado.
- Em cancelamento de serviço pago antecipadamente, o barbeiro decide e registra manualmente eventual devolução.
- Alterações gerais nos preços não alteram o valor dos agendamentos existentes.
- Ao alterar preços gerais, enviar aviso pelo WhatsApp a todos os clientes que aceitem esse tipo de comunicação.
- O cliente pode optar por não receber avisos gerais de mudança de preços.

### Comunicação

- O barbeiro recebe notificações automáticas no painel e no número de WhatsApp que já usa com os clientes.
- Os clientes recebem confirmação e lembretes automáticos pelo WhatsApp.
- Lembretes: 12 horas e 1 hora antes do atendimento.
- Se a reserva ocorrer depois do horário de um lembrete, enviar a confirmação e somente os lembretes cujo horário ainda não passou.
- Exemplo validado: reserva às 14h para atendimento às 18h; confirmação às 14h e lembrete às 17h.
- Avisar o cliente quando o barbeiro cancelar seu agendamento.
- O objetivo de custo continua sendo evitar cobranças recorrentes além de domínio e despesas equivalentes aceitas. OTP por SMS foi considerado, mas o acesso passou a usar código por e-mail via Supabase. O serviço padrão de e-mail é destinado a testes; configurar SMTP e validar limites/custos antes da produção. Não há orçamento aprovado para mensagens.
- A mudança de autenticação para e-mail não substitui automaticamente os avisos de WhatsApp solicitados antes. Os avisos no painel estão no escopo local; o canal externo dos lembretes e avisos continua pendente de configuração e validação de custo.

## Base técnica e funcional herdada da proposta

Os itens abaixo permanecem como base de planejamento do documento original, sem terem sido revalidados individualmente nesta entrevista:

- Site responsivo com catálogo, disponibilidade, reservas próprias e painel administrativo.
- Agenda diária, semanal e mensal; cadastro manual; administração de serviços, preços, expediente e bloqueios.
- Histórico de clientes, atendimentos, alterações e responsáveis pelas operações.
- Separação entre estado do atendimento e situação financeira.
- Dashboard de receita recebida, valores previstos, atendimentos, faltas, ticket médio, frequência e serviços procurados. Não apresentar receita como lucro.
- Valores monetários em centavos e preservação de preço e duração registrados na reserva.
- Autorização no servidor, proteção de dados de outros clientes, sessões seguras e segredos somente no backend.
- Proteções contra abuso de OTP, limite de tentativas, reenvios e gastos; parâmetros ainda sujeitos a validação.
- Reserva e remarcação atômicas; falha ao remarcar não pode apagar a reserva anterior.
- Falha de notificação não cancela uma reserva válida; evitar efeitos duplicados em reenvios e webhooks.
- Migrações versionadas, ambientes de teste separados, backups e teste de restauração antes do piloto.
- Proposta de stack: HTML/CSS/JavaScript, Python/Flask, PostgreSQL/Supabase, Render e GitHub. Não representa infraestrutura já configurada nem confirmação de custos.
- Usar mensagens simuladas durante o desenvolvimento, até validar integração real.

A restrição de intervalos sem sobreposição proposta no documento original precisa ser adaptada às exceções de atraso confirmadas nesta entrevista. A duração reservada e a previsão de término não poderão ser tratadas como se fossem sempre iguais.

## Pendências para integração e publicação
+
+As regras operacionais informadas foram incorporadas. As pendências restantes são de configuração, operação real e limites da primeira versão:
+
+| Prioridade | Ponto | Situação e próxima ação |
+| --- | --- | --- |
+| Crítica | Supabase Auth e SMTP | Adaptador de código por e-mail preparado; faltam URL/chave pública, template com código e SMTP de produção. Nenhum envio real foi feito. |
+| Crítica | Canal externo dos avisos | WhatsApp ainda não integrado. A escolha de e-mail para login não definiu a substituição dos lembretes/avisos de WhatsApp. Nenhuma promessa de gratuidade. |
+| Alta | Telefone como contato | E-mail confirma acesso à conta, mas telefone não é verificado. O limite continua por telefone informado. Uma pessoa pode informar outro número; não apresentar isso como proteção forte contra abuso. |
+| Alta | Infraestrutura | PostgreSQL/Supabase, hospedagem, domínio e rotina de manutenção ainda precisam de configuração e testes no ambiente real. SQLite local não comprova funcionamento PostgreSQL. |
+| Alta | Privacidade e recuperação | Definir responsável, contato, retenção e aviso de privacidade. Recuperação sem acesso ao e-mail exige procedimento manual ainda não implementado. |
+| Alta | Contato e identidade | Nome público confirmado: SAN FERNANDES. Marca em preto e branco, gráficos coloridos e cores semânticas de interação. Logo oficial, endereço e telefone continuam pendentes. |
+| Alta | Backup e indisponibilidade | Executar teste de restauração, configurar backups e detalhar operação quando internet/servidor caírem. A interface oferece erro e nova tentativa; não confirma reserva offline. |
+| Média | Luzes e platinado | Preço público em aberto como solicitado. Cadastro manual exige duração e valor combinados para ocupar a agenda; contato público precisa ser configurado. |
+| Média | Gestão ampliada | Histórico consolidado de clientes, gráficos e todos os indicadores da proposta original serão ampliados após validar a base. A versão local já traz lista de clientes, histórico de reservas, dashboard com recebimentos diários, formas de pagamento, valores a receber, concluídos, ticket médio e serviços mais feitos, além de previsão total. Gráficos e filtros usam dados reais do banco. |
+| Média | Avisos de atraso | Cálculo usa estimativas e minutos adicionais informados pelo barbeiro; não mede automaticamente o tempo real do serviço. |
+
+## Validação necessária antes do piloto

- Duas tentativas simultâneas para o mesmo horário: somente uma aceita, exceto as permissões de atraso explicitamente modeladas.
- Corte + barba às 9h: bloquear 9h30, permitir 10h e apresentar aviso quando aplicável.
- Almoço: bloquear novos inícios de 11h30 até antes de 13h por padrão; respeitar desbloqueio autorizado.
- Atendimento anterior que ultrapasse 13h: permitir a reserva das 13h e exibir aviso antes da confirmação.
- Último início às 18h30, inclusive para corte e corte + barba.
- Aplicar limite por telefone também a reservas para outras pessoas; aceitar exceção manual do barbeiro.
- Segundo agendamento pendente: bloquear horário, permitir aprovação e recusa e confirmar automaticamente no início se continuar pendente.
- Cancelamentos e remarcações tardios preservam histórico e valores conforme a política ainda a definir.
- Conclusão sem pagamento não aumenta receita recebida; pagamento dividido e devolução não duplicam valores.
- Mudança de tabela preserva preço das reservas existentes e respeita opção de não receber avisos gerais.
- Lembretes não são enviados retroativamente; reenvios não duplicam notificações.
- Cliente autenticado não acessa nem altera reservas de outra conta, inclusive quando duas contas informam o mesmo telefone.
- Bloqueio de cliente mantém reservas existentes; bloqueio de período com reservas deve ser impedido.
- Verificar uso em celular, recuperação de falhas, Supabase/SMTP e restauração de backup.
- Reenvio da mesma operação financeira não pode duplicar receita.
- Pedido antigo não pode sobrescrever uma decisão administrativa posterior.

## Fora do escopo atual

Pagamento integrado ao site, fidelidade, campanhas promocionais além dos avisos gerais de preço solicitados, despesas e lucro, aplicativo nativo e SaaS comercial multiempresa. A primeira operação terá somente um barbeiro.

## Identidade e dashboard — atualização de 07/12/2026

Identidade SAN FERNANDES em preto e branco, com seleção azul no agendamento, estados semânticos e gráficos de recebimentos/formas de pagamento em cores. Filtros financeiros independentes do dia da agenda. Movimentos curtos de 150/200ms, com redução de movimento respeitada. Dados fictícios restritos ao banco temporário de QA. Detalhes em `docs/DESIGN_SYSTEM.md`.

## Fluxo público aprovado — implementação

Serviço, dia/horário e dados/confirmação. OTP dentro da etapa final; resumo lateral no computador e inferior no celular. Acesso direto a Meus agendamentos. Fontes Space Grotesk e Manrope hospedadas localmente. Voltar preserva dados; conflito reconsulta horários sem refazer cadastro. Regras anteriores mantidas.
