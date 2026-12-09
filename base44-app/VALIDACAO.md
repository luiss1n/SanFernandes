# Validação local — 08/12/2026

## Atualização: acesso restrito no Base44

- 14 testes Node passaram, incluindo ID proprietário, recusa de outra conta, configuração ausente e entrada Google pelo backend com URL de retorno preservada.
- Verificação real de leitura no backend: proprietário acessa; visitantes não acessam sessão, serviços, disponibilidade, histórico ou entidade privada. Nenhuma reserva ou pagamento foi alterado.
- Chrome headless passou novamente: tela restrita oculta navegação; fluxos de agendamento e gestão em ambiente fictício continuam funcionando.
- Build com SDK e ID real: JavaScript 183,24 KB (60,84 KB gzip), CSS 23,69 KB (5,68 KB gzip). Os valores anteriores abaixo são do build sem vínculo configurado.
- Acesso atual e limitações documentados em [ACESSO.md](ACESSO.md). O teste remoto não simula uma segunda conta autenticada; essa recusa está coberta pela regra e pelos testes locais.
- O clique real em “Entrar na conta” no site publicado abriu o seletor de contas Google. A rota estática `/login` retornava o próprio SPA; o cliente agora usa `loginWithProvider('google')`. O teste do cliente falhou antes dessa correção e passou depois. A seleção da conta e a conclusão do OAuth pelo usuário não foram verificadas nesse teste.

## Resultado observado

- `node --test tests/domain.test.js`: 10 testes passaram, 0 falhas.
- Suíte original `.venv/bin/python -m unittest discover -s tests -q`: 41 testes passaram, 0 falhas. A instalação Flask foi preservada.
- `vite build`: passou. JavaScript principal de aproximadamente 79,6 KB, 25,4 KB com gzip; CSS de 23,6 KB, 5,7 KB com gzip. Fontes locais são arquivos separados.
- Bundle de sintaxe da função TypeScript com esbuild, deixando os módulos `npm:` e `base44:` externos: passou. Isso verifica a sintaxe e os imports locais, não a execução do runtime hospedado.
- `git diff HEAD --check`: passou após normalizar apenas espaços finais e quebras de linha das cópias das licenças.
- Busca no `dist/` por `qaLogin`, `qaReset`, `/qa/api` e pelo aviso de ambiente de teste: sem ocorrências. A simulação não integra o build de produção.

## Navegador

### Proporções do painel e título — 09/12/2026

Título atualizado para “Agende seu próximo corte de cabelo”, escala mobile fluida e entrada curta respeitando movimento reduzido. No painel mobile, a data e a ação principal ocupam a largura disponível; ações secundárias usam duas colunas e os valores ficam abaixo dos rótulos. O teste de distribuição da ação principal falhou antes da mudança e passou depois. Painel verificado em 375, 390, 430, 768 e 1280 px, sem overflow; suíte completa do navegador e build passaram. A captura `painel-mobile.png` usa dados fictícios. Safari e iPhone físico não foram verificados.

### Rodapé contínuo no celular — 09/12/2026

O fundo do resumo fixo agora se estende até o fim da tela, por trás da navigation bar, evitando cards visíveis na fresta. O resumo mantém espaço para os controles e para a área segura inferior. A regressão de rodapé falhou antes do ajuste e passou depois em 375, 390 e 430 px; o botão permanece acima da navegação e não há overflow horizontal. A suíte completa de navegador e o build passaram. Safari em iPhone físico e mudança dinâmica das barras do navegador não foram testados.

### Correção da escolha de outra data — 09/12/2026

O campo de data agora permanece visível e solicita `showPicker()` no clique quando disponível, com edição nativa como alternativa. O teste de clique no texto falhou antes da correção e passou depois. A mudança da data atualiza a faixa de dias e consulta novamente os horários; não cria reserva. A conferência visual no Chrome confirmou o campo editável e a troca de data, mas não confirmou a aparência do popup nativo; iPhone físico não foi testado.

O teste `tests/browser.cjs` passou em Google Chrome headless, usando servidor de QA isolado com dados fictícios e o mesmo domínio de regras do backend.

Cobertura executada:

- Recuperação de falha temporária ao abrir a agenda.
- Catálogo com os preços existentes e navegação mobile.
- Tab bar por toque, arraste, setas, Home e Enter depois de gesto cancelado.
- Rodapé de confirmação sem sobreposição com a tab bar.
- Atualização de horários com rede lenta, impedindo avanço durante a revalidação.
- Login simulado exclusivamente no QA, com seleção preservada.
- Reserva para outra pessoa, conflito real com outra sessão e recuperação sem apagar os dados.
- Confirmação, download de calendário `.ics`, remarcação e cancelamento.
- Conta administrativa, conclusão e registro de pagamento.
- Ausência de overflow da página em 375, 768 e 1280 px.
- Preferência de movimento reduzido e ausência de erros JavaScript na execução.

Capturas locais: `/tmp/san-fernandes-base44-qa/`. O aviso amarelo nas imagens identifica o QA, não faz parte do aplicativo publicado. Capturas não comprovam fluidez em dispositivo físico.

## Revisão e correções

A inspeção independente identificou problemas de cancelamento de gesto/teclado, avanço durante revalidação, respostas antigas do histórico e ausência dos avisos de preço prometidos na preferência. Foram corrigidos, com reprodução antes da correção quando aplicável. A inspeção final da árvore atual não apontou outro defeito concreto impeditivo para a entrega local.

Code review: skipped (ce-code-review unavailable) — o pipeline formal foi interrompido pelo limite de uso, sem receipt completo. A revisão manual independente foi concluída na retomada; ela não substitui um receipt formal nem testes remotos.

Não há lint ou typecheck completos configurados para esta versão. O build e os testes não devem ser apresentados como uma auditoria integral de segurança ou acessibilidade.

## Pendências antes do uso real

1. Criar/vincular o aplicativo e autenticar a conta no CLI do Base44. Não houve publicação ou alteração em dados remotos nesta entrega.
2. Configurar login e conta administrativa, executar setup e definir `BARBER_STATE_ID`.
3. Validar login, escopo das contas, negação do CRUD direto na entidade e atualização concorrente atômica na plataforma real. O teste local de CAS não comprova o comportamento do serviço remoto.
4. Medir capacidade e latência do snapshot com volume representativo. Particionar antes de ampliar unidades ou histórico; não existe manutenção automática de histórico nesta entrega.
5. Ensaiar backup/restauração em instalação separada, antes de migrar dados reais. Nenhum banco, senha ou conta do Flask foi migrado.
6. Verificar Safari e iPhone/Android físicos, inclusive teclado virtual, safe areas, brilho/contraste e gesto de arraste.

Os comandos preparados e os limites funcionais estão em [README.md](README.md).

## Preparação para importação do repositório — 08/12/2026

A raiz recebeu `package.json`, lockfile e `.nvmrc` para o Base Code identificar a aplicação web e delegar para `base44-app/`. Foram executados pela raiz `npm ci`, `npm test` (10 testes) e `npm run build`, com sucesso. `npm run dev -- --port 5174` iniciou o Vite com `--host 0.0.0.0`. `BASE44_INICIO.md` contém o texto de continuidade para o chat do Base Code e as configurações reais ainda necessárias.

O `npm audit` da instalação reportou 9 alertas (8 altos e 1 baixo), originados nas cadeias `@base44/sdk -> socket.io-client -> engine.io-client -> ws` e `base44 -> miniflare/esbuild`, incluindo `sharp` e `undici`. O relatório considera dependências transitivas e de ferramentas; não houve análise completa de explorabilidade nem implantação. A sugestão automática envolve rebaixar o SDK/CLI, portanto não foi aplicado `npm audit fix --force`. A resolução compatível desses alertas continua pendente antes de declarar a instalação pronta para produção.
