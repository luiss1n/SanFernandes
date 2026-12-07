# SAN FERNANDES — novo fluxo do cliente

Desenho das melhorias propostas na crítica de design. Wireframes aprovados e implementados em 07/12/2026. O fluxo público agora utiliza três etapas e validação por e-mail dentro da última.

## Estrutura

1. Serviço: cabeçalho compacto, cinco serviços de reserva direta, preços/duração e grupo separado de luzes/platinado sob consulta. Sem apresentação grande antes das opções.
2. Dia e horário: faixa de dias próximos, acesso ao calendário completo e horários livres agrupados por manhã e tarde. Seleção preservada ao voltar. Aviso de possível atraso antes da confirmação.
3. Dados e confirmação: opção de atendimento para si ou outra pessoa. Primeiro acesso pede nome, telefone e e-mail; depois exibe a validação por código dentro da mesma etapa. O telefone não é verificado pelo e-mail.

O quarto wireframe mobile representa o estado de validação da terceira etapa, não uma etapa adicional no indicador. Usuário já conectado pula os campos de cadastro e o código, revisa quem será atendido e confirma a reserva. “Outra pessoa” revela o nome de quem será atendido, sem alterar o titular da conta ou o limite por telefone.

## Navegação e resumo

- Acesso direto a “Meus agendamentos” no cabeçalho, com histórico e ações existentes. A autenticação pode ser solicitada ao abrir essa área.
- No celular, resumo e ação principal ficam na parte inferior visível, com espaço reservado no conteúdo para não cobrir campos, foco ou mensagens. Com teclado aberto, a interface deve manter o campo e a próxima ação acessíveis.
- No computador, resumo lateral acompanha o fluxo e permite revisar serviço, duração, valor, dia e hora.
- O avanço após escolher serviço é acionado por “Escolher horário”; a etapa seguinte começa no topo, sem fazer o cliente percorrer todos os serviços novamente. O foco acompanha o título da etapa.
- Voltar conserva os dados informados; uma mudança de serviço/data reconsulta disponibilidade e exige escolher novamente um horário compatível.
- Detalhes do expediente ficam em “Ver horários da barbearia”. O almoço e as exceções existentes continuam na lógica, sem alterar as regras.

## Regras preservadas

- Preços e durações seguem o escopo. O combo tem estimativa de 70 minutos e continua reservando 60 minutos na agenda.
- O código e os horários mostrados são ilustrativos. A disponibilidade é revalidada no servidor na confirmação; pedir um código não segura o horário.
- O segundo agendamento continua pendente de aprovação conforme as regras existentes. A tela final precisa distinguir “Confirmado” de “Aguardando o barbeiro”.
- Limite de dois futuros por telefone, reservas para terceiros, cancelamentos/remarcações e avisos de atraso continuam válidos.
- O horário só deve ser apresentado como reservado após resposta bem-sucedida da API. Em conflito, voltar aos horários com os dados do cliente preservados e uma explicação.
- Reenvio de código respeita os limites existentes. Não enviar mensagens reais durante a elaboração do wireframe.

## Visual e acessibilidade para implementação

Wireframes intencionalmente em cinza. A versão implementada deve manter preto e branco da marca, azul para seleção/foco, verde para confirmação e âmbar para atraso/pendência. Movimento curto e redução de movimento seguem `docs/DESIGN_SYSTEM.md`.

Controles de pelo menos 44px, rótulos visíveis, progresso textual, uso por teclado e campo único de código com autocomplete de OTP. A barra inferior não pode ocultar conteúdo nem causar rolagem horizontal em 375px.
