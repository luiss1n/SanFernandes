# Adaptação Base44 — plano de implementação

**Objetivo:** versão publicável com agendamento mobile, tab bar Liquid Glass e backend Base44.
**Design:** `BASE44_DESIGN.md`. Execução nativa, sequencial; manter a instalação Flask intacta.

1. Criar testes Node para catálogo, grade/almoço, horizonte, sobreposição, propriedade das reservas, limites por telefone, pagamentos e atualizações concorrentes. Observar falha antes de criar os módulos.
2. Implementar domínio puro e persistência com revisão; função Base44 autenticada e entidade privada. Testar gravação atômica com armazenamento concorrente de QA; separar identidade autenticada de campos enviados.
3. Construir SPA Vite com serviços, datas, horários, confirmação, histórico/alterações, conta e administração operacional. SDK real em produção; QA usa servidor isolado, nunca fallback automático.
4. Implementar tab bar com seleção por toque/arraste, teclado, cancelamento de gesto, prefers-reduced-motion/transparency, safe areas e rodapé sem sobreposição. Verificar ações reais pelo navegador.
5. Rodar testes Node/Python, build e navegador 375/768/1280. Documentar configuração, autenticação, inicialização do banco, backup e deploy, com limitações explícitas. Revisar alterações antes da entrega; sem mover dados reais automaticamente.

## Atenção na revisão

- Duas confirmações simultâneas: só uma ocupa o mesmo horário.
- Falha de rede após gravação: chave idempotente permite repetir sem duplicar.
- Troca rápida de datas: resposta atrasada não substitui a data selecionada.
- Tab bar com teclado e gesto cancelado: seleção e foco continuam coerentes.
- Erro de login ou servidor: preservar seleção e nunca anunciar reserva não confirmada.
