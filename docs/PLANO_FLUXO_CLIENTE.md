# Implementação do fluxo aprovado do cliente

Autorização: usuário aprovou os wireframes e pediu implementação, com refinamento tipográfico no computador.

## Decisões

- Três etapas persistentes: serviço, dia/horário, dados/confirmação. OTP é um estado da terceira etapa.
- Área pública em módulo `booking.js`; painel e histórico continuam nas rotas e componentes existentes.
- Resumo lateral no desktop e barra inferior no mobile, com área reservada para não cobrir conteúdo. Teclado e foco devem continuar acessíveis.
- Disponibilidade revalidada na confirmação. Voltar preserva campos e seleção; mudar serviço/data invalida o horário. Em conflito, mostrar horários atualizados preservando os dados pessoais.
- Nome de terceiro só aparece quando selecionada “Outra pessoa”. Usuário autenticado revisa e confirma sem repetir cadastro/OTP.
- “Meus agendamentos” abre diretamente o histórico ou solicita login. Sair da conta fica na própria área de agendamentos.
- Fonte de títulos Space Grotesk; corpo e controles Manrope. Arquivos e licenças do Google Fonts hospedados no projeto, com `font-display: swap`. Escala de 12/14/16px para apoio/conteúdo e títulos de 24/32/48px, pesos 400/500/600; contraste e foco mantidos.
- Sem alteração de preços, durações, banco, senha, integração real de mensagens ou dashboard administrativo.

## Implementação e evidências

1. Adaptar o teste de navegador para o novo contrato e observar a falha antes de implementar.
2. Construir template, controlador do fluxo, tipografia e estilos responsivos.
3. Verificar envio único, dados preservados ao voltar, reserva para terceiro, usuário autenticado, código inválido/reenvio e recuperação de conflito.
4. Reexecutar a suíte de regras e o fluxo administrativo existente; conferir 375, 768, 1280 e 1440px, teclado, redução de movimento e fontes carregadas.
5. Reiniciar somente o servidor local preservando dados e credenciais; registrar limitações reais.
