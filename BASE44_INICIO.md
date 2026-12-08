# Abrir a SAN FERNANDES no Base44

Repositório: https://github.com/luiss1n/SanFernandes

## Pelo navegador, sem instalar Node.js no seu computador

1. Entre no **Base Code** do Base44 com sua conta: https://app.base44.com . Acesse a área Base Code; a integração GitHub do editor de aplicativos tem outro fluxo.
2. Conecte seu GitHub e autorize acesso ao repositório `luiss1n/SanFernandes`.
3. Selecione esse repositório ou cole seu endereço. Use a branch `main`.
4. No chat do projeto importado, cole o texto abaixo.

A raiz agora contém `package.json`, lockfile e `.nvmrc`. `npm ci` instala a aplicação em `base44-app/`; `npm run dev` serve a interface em `0.0.0.0:5173`; `npm run build` gera `base44-app/dist/`. Esses comandos são para o ambiente do Base44, não precisam ser executados no computador de quem está importando pelo navegador.

## Texto para colar no chat do Base Code

```text
Prepare este repositório luiss1n/SanFernandes para executar a SAN FERNANDES usando o backend, banco, autenticação e hospedagem do Base44. Continue a implementação existente.

Leia BASE44_INICIO.md, base44-app/README.md, base44-app/VALIDACAO.md, ESCOPO_PROJETO.md, docs/BASE44_DESIGN.md e docs/BASE44_PLANO.md antes de alterar o projeto.

A aplicação a executar está em base44-app/. Os comandos da raiz já apontam para ela: npm ci, npm run dev e npm run build. Use Node.js 24; a prévia precisa escutar em 0.0.0.0:5173. O build fica em base44-app/dist/. O código Flask em barber/ é a versão anterior e deve continuar preservado. Configure a prévia para usar esta SPA Vite, mantendo seus arquivos atuais.

Mantenha a identidade SAN FERNANDES preta e branca, as fontes locais, o agendamento em três etapas e a prioridade para celular com suporte a desktop. Preserve a tab bar Agendar / Meus horários / Conta inspirada no Liquid Glass, com toque, arraste, teclado, movimento reduzido e rodapé sem sobreposição. Preserve preços, durações e regras de agenda existentes. Não invente dados reais, contatos ou pagamentos.

Crie ou vincule o backend Base44 apropriado para este projeto. A configuração está em base44-app/base44/config.jsonc, a entidade privada BarberState em base44-app/base44/entities/, a função barber em base44-app/base44/functions/barber/ e as regras em base44-app/base44/shared/. Execute os comandos do CLI para esses recursos a partir de base44-app/, onde está o config.jsonc. Preserve a verificação de identidade/papel no servidor, RLS negando CRUD direto e o compare-and-swap updateMany({id, revision}) com verificação de updated === 1. Não substitua isso por consulta seguida de gravação sem proteção de concorrência.

Configure o ID real do aplicativo no ambiente da interface (VITE_BASE44_APP_ID, nunca um token), autenticação real e a conta do barbeiro com papel admin. Inicialize o estado com scripts/setup.ts conforme o README e grave BARBER_STATE_ID como segredo exclusivo do backend. Nunca exponha service role ou credenciais no navegador. Reaproveite um estado existente; não duplique nem substitua dados reais. Se o seu ambiente precisar adaptar o formato de configuração ou de funções, preserve o comportamento e teste a adaptação.

Rode npm test, npm run build e os testes de navegador disponíveis. Valide na plataforma real: cliente sem acesso ao histórico alheio, entidade privada inacessível diretamente, duas confirmações concorrentes aceitando apenas uma, repetição sem duplicar reserva/pagamento, cancelamento, remarcação e pagamentos. Confira 375, 768 e 1280 px. Verifique capacidade e latência do snapshot e backup/restauração antes do uso real.

Confira também os alertas de dependências registrados em base44-app/VALIDACAO.md. Resolva-os com versões compatíveis e testes antes de declarar produção pronta. Não aplique automaticamente npm audit fix --force, pois a sugestão observada rebaixa o SDK/CLI e pode remover APIs necessárias.

A simulação em tests/server.js serve apenas ao QA local. Use dados e login reais no aplicativo publicado; se o backend não estiver configurado, mantenha o estado de configuração pendente. Não use a simulação como solução de produção.

Apresente a prévia e conclua a publicação quando os recursos e testes reais estiverem confirmados. Se faltar autorização da conta, plano ou capacidade do seu ambiente, informe exatamente o bloqueio e a ação necessária; não anuncie publicação ou migração sem verificar. Não é preciso recomeçar o design nem recriar as regras já implementadas.
```

## O que a conexão não resolve sozinha

Importar o repositório permite ao Base Code ler e executar o projeto. Criar/vincular os serviços Base44, definir a identidade administrativa, configurar segredos e publicar ainda depende das permissões e recursos disponíveis na conta. O texto acima orienta esse trabalho, mas não é um comando mágico que dispense essas configurações.

O fluxo Base Code e seus controles podem variar conforme a conta. Se a prévia informar que `VITE_BASE44_APP_ID` ou a agenda ainda não foi configurada, peça ao Base Code para concluir o vínculo e a inicialização descritos acima; não troque a interface para o modo QA para esconder o problema.

Documentação: https://docs.base44.com/base-code/getting-started e https://docs.base44.com/developers/app-code/local-development/github .
