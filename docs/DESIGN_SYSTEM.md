# SAN FERNANDES — sistema visual v1

## Direção e auditoria inicial

Pedido: identidade SAN FERNANDES em preto e branco, gráficos coloridos, seleção de agendamento com cores claras e animações fluidas. O dashboard segue a proposta já desenhada; os valores vêm do banco, nunca do wireframe.

A auditoria inicial encontrou a marca provisória Lucas Barber, cores de azul petróleo fixas em componentes, ausência de tokens de movimento e painel limitado à agenda diária. A mudança aplica a nova marca a títulos, navegação e favicon, organiza tokens e acrescenta gráficos com dados reais.

Padrões de página: dashboard administrativo e formulário de agendamento público. Preservar reservas, pagamentos e permissões. Sem nova biblioteca, fontes remotas, serviços pagos ou alteração de dados locais.

## Tokens

| Categoria | Tokens | Uso |
| --- | --- | --- |
| Marca | preto `#111111`, branco `#FFFFFF` | Wordmark, navegação e ação principal |
| Superfícies | `#F5F5F5`, `#FFFFFF`, bordas `#E4E4E7` | Fundo e painéis |
| Texto | `#18181B`, secundário `#62626B` | Leitura e hierarquia |
| Interação | azul `#2563EB`, superfície `#EFF6FF` | Serviço e horário selecionados, foco e gráfico de recebimentos |
| Sucesso | verde `#15803D`, superfície `#F0FDF4` | Confirmação e pagamentos recebidos |
| Atenção | âmbar `#A16207`, superfície `#FFFBEB` | Pendências e atrasos |
| Erro | vermelho `#B91C1C`, superfície `#FEF2F2` | Falhas e devolução líquida negativa |
| Séries | Pix azul `#2563EB`, dinheiro âmbar `#D97706`, cartão violeta `#7C3AED` | Gráficos e legendas persistentes |
| Espaçamento | 4, 8, 12, 16, 24, 32, 48px | Ritmo entre controles e seções |
| Tipografia | sans-serif local; 12, 14, 16, 20, 24, 32, 48px | Sem carregamento de fonte externa |
| Bordas | 1px; raios 6, 10, 16px | Controles, cartões e painéis |
| Movimento | rápido 150ms, padrão 200ms, gráfico 200ms | Apenas transform e opacity; sem espera artificial |
| Curva | cubic-bezier(.16,1,.3,1) | Resposta direta, sem bounce |

`prefers-reduced-motion` desliga animações. As ações respondem imediatamente; carregamentos dependem do servidor e são indicados, sem prometer tempo de rede zero.

## Componentes e estados

| Componente | Variantes/estados | Comportamento e acessibilidade |
| --- | --- | --- |
| Botão | primário preto, secundário, discreto; foco, pressionado, carregando, desabilitado | Alvo de pelo menos 44px, foco azul, texto de ação; bloquear reenvio durante operação e anunciar processamento |
| Serviço | padrão e selecionado azul suave | `aria-pressed`, borda estável, ativação por teclado; nome, preço e duração visíveis |
| Horário | disponível, selecionado azul, aviso âmbar | Cor acompanhada de texto/estado; revalidar no servidor antes de confirmar |
| Campo | padrão, foco, inválido | Rótulo visível; validação nativa e erro com orientação; não apagar campos durante falha |
| Modal | aberto/fechado | `<dialog>`, foco contido, Escape, restauração ao acionador; entrada curta sem atrasar ação |
| Indicador | recebido, a receber, concluídos, ticket médio | Valor real, rótulo e definição; sem variação percentual inventada |
| Gráfico diário | valores positivos, negativos e vazio | SVG local, legenda, pontos com foco e tabela de dados alternativa; devoluções podem resultar em barras negativas |
| Formas de pagamento | Pix/dinheiro/cartão | Donut apenas com distribuição válida não negativa; valores e rótulos sempre presentes; saldo negativo mostrado textualmente |
| Filtro | hoje, semana, mês, personalizado | Atualiza somente a visão financeira; agenda mantém seu dia próprio; resultados antigos não sobrescrevem filtros recentes |
| Navegação | lateral no desktop, compacta no celular | Mesmos destinos e ações, sem sidebar permanente ocupando o celular |

## Contratos dos indicadores

- Recebido: soma líquida dos movimentos pela data do recebimento no período.
- A receber: saldo atual de atendimentos concluídos cuja data pertence ao período, limitado a zero por atendimento. Não é uma reconstrução histórica da dívida.
- Concluídos: quantidade pela data do atendimento no período.
- Ticket médio: líquido recebido dos atendimentos concluídos e quitados do período dividido pela quantidade desses atendimentos. Pagamentos divididos não duplicam a contagem.
- Futuro previsto: valor combinado das reservas futuras ativas, separado da receita recebida.
- Nunca chamar recebimentos de lucro: despesas não fazem parte desta versão.

## Plano e verificação

1. Testes de autorização, datas, saldo, pagamentos divididos, devoluções e fuso antes da API do dashboard.
2. Consulta financeira em módulo próprio, sem mudar esquema ou dados persistidos.
3. Atualizar marca, navegação, cartões, gráficos e seleção pública usando tokens.
4. Evitar reconsultas redundantes e recriações de elementos sem mudança; animações de entrada somente quando o dado muda.
5. Executar a suíte completa e validar reserva/remarcação/pagamento, filtros, teclado, redução de movimento e ausência de overflow em 375, 768 e 1280px.

## Migração

Mudança visual compatível com os IDs e rotas existentes. API nova `/api/admin/dashboard` preserva `/api/admin/summary`. Bancos e senhas existentes são mantidos. Wireframes antigos continuam como histórico da proposta, com marca provisória; não são dados da aplicação.


## Fluxo do cliente e tipografia — implementação aprovada

Área pública com Manrope para corpo/controles e Space Grotesk para títulos e preços, servidas localmente com licenças em `barber/static/fonts/`. Título desktop de 48px, serviços de 21px e preços de 24px; no mobile, título de 28px e serviços de 17px. Pesos 400/500/600, sem substituir a tipografia operacional do dashboard.

Agendamento em três etapas, foco no título ao avançar e dados preservados ao voltar. Rodapé da reserva lateral no computador e fixo no celular, com espaço reservado no conteúdo. Campo único para OTP, reenvio com intervalo de 60s e indicação explícita do código simulado. A sessão já confirmada evita repetir OTP. “Meus agendamentos” abre o histórico diretamente; conta anônima autentica antes de acessar.
