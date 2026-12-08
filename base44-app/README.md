# SAN FERNANDES — versão Base44

Agendamento prioritariamente no celular, com suporte a computadores. Esta pasta contém um aplicativo independente; o sistema Flask e seu banco local continuam preservados na pasta superior.

## O que está implementado

- Agendamento em três etapas, resumo fixo no celular e lateral no computador.
- Tab bar Agendar / Meus horários / Conta com vidro translúcido, indicador arrastável, toque e teclado. É uma implementação web inspirada no Liquid Glass, não um componente nativo da Apple.
- Datas por rolagem horizontal ou calendário, horários separados por período, avisos de atraso, seleção preservada no login e recuperação de conflito.
- Cadastro de contato, reserva para outra pessoa, histórico, remarcação, cancelamento e arquivo de calendário `.ics`.
- Painel do barbeiro: agenda, reserva manual, aprovações, faltas, bloqueios, almoço, pagamentos divididos/devoluções, preços, clientes e exportação de backup.
- Backend Base44 com autenticação real, entidade privada e atualização atômica por revisão para impedir gravações concorrentes incompatíveis.
- Preferências de movimento e transparência reduzidos, fallback sem blur, foco visível e áreas reservadas para os controles inferiores.

## Estado da entrega

Build, testes do domínio e testes de navegador locais estão descritos em [VALIDACAO.md](VALIDACAO.md). **Ainda não está publicado nem validado em uma conta real do Base44.** O aplicativo ainda precisa ser criado/vinculado e o login, permissões e concorrência precisam ser conferidos na plataforma antes de receber clientes.

Não há migração automática do SQLite, de senhas ou de contas antigas. O código gerenciado pelo Base44 usa sua própria autenticação. O painel financeiro antigo com gráficos permanece disponível no Flask; esta versão entrega a operação diária com recebimentos e saldo a receber. A recuperação de telefone por OTP e as rotinas antigas de lembretes não foram migradas. WhatsApp/SMS/e-mails externos não são enviados por esta versão.

## Executar e testar

Requer Node.js 20.19+ com npm; recomendamos Node.js 24. Em um terminal nesta pasta:

```sh
npm ci
npm test
npm run build
```

O CLI oficial tem uma dependência Deno em `npm.jsr.io`. Se o npm 12 recusar essa dependência com `EALLOWREMOTE`, use `npm ci --allow-remote=all` nesta pasta. Não é necessário mudar a configuração global do npm.

Para uma prévia local com **dados fictícios em memória**, sem acessar o banco real:

```sh
npm run qa
```

Abra http://127.0.0.1:5173. O aviso amarelo identifica o ambiente de teste. Dados e login simulados existem somente no servidor `tests/server.js` e no modo Vite `qa`; não são incluídos no build de produção. Reiniciar esse servidor descarta seus dados fictícios.

Em outro terminal, com Google Chrome instalado:

```sh
npm run test:browser
```

Esse teste reinicia o estado fictício de QA. Não o execute contra outra instalação: ele está fixado em `127.0.0.1:5173`.

## Criar e publicar no Base44

Os comandos abaixo são o procedimento preparado; não foram executados contra uma conta real nesta entrega.

1. Instale as dependências, autentique sua conta e crie o aplicativo vinculado:

   ```sh
   npm ci
   npx base44 login
   npx base44 link --create --name "SAN FERNANDES"
   npx base44 entities push
   npx base44 functions deploy
   ```

2. Configure no Base44 os métodos de login desejados. Garanta que a conta do barbeiro tenha o papel `admin` **dentro deste aplicativo**. Ser colaborador do projeto não deve ser tratado como prova de autorização administrativa no sistema.

3. Inicialize o estado operacional usando a conta administrativa:

   ```sh
   npx base44 exec < scripts/setup.ts
   ```

   O resultado contém um `id`. Configure-o como segredo do backend:

   ```sh
   npx base44 secrets set BARBER_STATE_ID=ID_RETORNADO
   ```

   Substitua `ID_RETORNADO` pelo identificador real. Repita `setup` apenas para conferir o estado existente; não crie estados paralelos nem troque o ID de uma instalação que já tenha reservas sem uma migração revisada.

4. Compile e publique com o ID do aplicativo injetado pelo CLI:

   ```sh
   npx base44 deploy --build
   ```

   Para desenvolver com o backend remoto, copie `.env.example` para `.env.local`, preencha `VITE_BASE44_APP_ID` com o ID real e rode `npm run dev`. Não coloque tokens administrativos em variáveis `VITE_*`: elas ficam visíveis no navegador. O número comercial `VITE_BARBER_WHATSAPP` é opcional e público; sem ele o botão de consulta não inventa um contato.

5. Antes de divulgar o endereço, faça uma reserva com uma conta cliente, tente acessar a entidade diretamente (deve negar), confira outra conta sem acesso ao histórico alheio e confirme que duas reservas concorrentes para o mesmo período não são aceitas. Teste também pagamentos, reenvio de confirmação após falha de rede e Safari/iPhone físico.

## Dados e capacidade

`BarberState` mantém um snapshot operacional com `revision`. Leituras/gravações diretas são negadas em todas as permissões da entidade, inclusive criação. A função verifica usuário/papel e aplica `updateMany({ id, revision }, { $set: ... })`; só considera a alteração concluída quando `updated === 1`. Serviço, preço e duração são validados no servidor.

O snapshot único simplifica a consistência para uma barbearia com um profissional, mas cresce com o histórico e a auditoria. **O volume máximo e a latência precisam ser medidos na conta real.** Antes de ampliar o histórico ou atender outras unidades, particione a persistência preservando as garantias de concorrência. Não há um limite artificial de 750 KB que bloqueie cancelamentos ou pagamentos; os limites reais da plataforma continuam se aplicando.

O painel exporta backup JSON apenas para administradores. Exportação não comprova restauração: restauração e migração precisam ser testadas em uma instalação separada antes do uso real. Nunca versione backups, `.env.local`, `base44/.app.jsonc` ou credenciais.

## Estrutura

```text
src/                     Interface, tab bar e integração com o SDK
base44/entities/         Entidade privada do banco
base44/functions/barber/ Entrada autenticada da API
base44/shared/           Regras e atualização por revisão
scripts/setup.ts         Inicialização administrativa via CLI
tests/                   Domínio, servidor fictício e navegador
public/fonts/            Fontes locais com licenças
```

Referências: [estrutura de projetos](https://docs.base44.com/developers/backend/overview/project-structure), [funções](https://docs.base44.com/developers/backend/resources/backend-functions/overview) e [atualizações concorrentes](https://docs.base44.com/developers/backend/resources/entities/entity-schemas#concurrent-updates).
