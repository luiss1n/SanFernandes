# Migração completa para fora do Base44

Status: proposta para aprovação. Nenhuma integração nova implementada ou publicada.
Branch: codex/migracao-hospedagem, baseada na main em 0deafdb.

## Objetivo e escopo acordado

Preservar interface mobile, desktop, tab bar e regras de negócio, substituindo hospedagem, autenticação, funções e banco do Base44. Não criar e-mail fictício para o barbeiro. Ele usará sua conta Google pessoal e receberá permissão administrativa explicitamente pelo proprietário. Até autorização de abertura, apenas o proprietário poderá acessar os dados.

A main e o site atual permanecem como versão de retorno durante os testes. Esta branch não deve ser apontada para o banco real do Base44 para fazer testes de gravação.

## Arquitetura proposta (a confirmar)

- Interface Vite estática no Render, em site separado, vinculado somente a esta branch durante a validação.
- PostgreSQL no Supabase para dados persistentes.
- Supabase Auth com Google OAuth, callback autorizado no Google e URLs de retorno limitadas aos endereços conhecidos.
- Supabase Edge Function para as operações da agenda. Validação da sessão no servidor, sem confiar em cargo, ID ou e-mail enviados pelo navegador.
- Chaves privilegiadas apenas no backend. RLS bloqueia acesso direto indevido às tabelas e às operações de gravação.
- Cargo administrativo em estrutura controlada pelo servidor, sem permitir que clientes se promovam. Restrição temporária ao ID autenticado do proprietário, fechado quando faltar configuração.

Alternativa considerada: mover apenas a interface e manter serviços Base44. Rejeitada pelo usuário, que escolheu saída completa. Hospedar um backend próprio com PostgreSQL também é possível; a proposta Supabase evita manter um servidor de autenticação e um processo de backend permanentes nesta primeira migração.

## Reaproveitamento e adaptação

A interface já centraliza chamadas em base44-app/src/api.js. Substituir esse cliente pelo novo contrato, preservando api(action, data), login e logout para as telas.

base44/shared/domain.js contém regras de grade, conflitos, pagamentos, histórico e permissões. base44/shared/store.js define persistência por revisão e repetição de conflitos. Reaproveitar as regras; separar estes módulos da pasta Base44 antes de remover SDK e arquivos exclusivos da plataforma.

A implementação inicial pode preservar o snapshot revision/payload em PostgreSQL para reduzir risco de mudança de comportamento. A comparação de revisão e a atualização devem ser uma única operação atômica no banco, jamais uma sequência de leitura e gravação sem condição. Essa forma precisa de teste real de concorrência e medição de tamanho/latência antes de uso por clientes; a partição relacional fica condicionada aos resultados e ao volume real.

## Ordem de implementação e validação

1. Configurar backend novo de teste com migração SQL versionada, RLS, controle de cargos e gravação atômica.
2. Adaptar função e cliente; remover dependências operacionais do Base44 da versão migrada. Manter comportamento de erros, login e logout.
3. Testar localmente com dados fictícios: domínio, acesso anônimo, cliente, admin e proprietário. Testar duas reservas concorrentes e repetição idempotente de reservas/pagamentos.
4. Criar prévia externa isolada e testar login Google real, retorno ao agendamento, remarcação, cancelamento, pagamentos e backup/restauração. Conferir interface móvel, desktop, movimento reduzido e ausência de marca injetada pelo Base44.
5. Inventariar e exportar os registros reais existentes antes de qualquer troca. As sessões, IDs e senhas do Base44 não migram automaticamente. Definir associação entre usuários antigos e novos IDs autenticados; não associar clientes apenas por e-mail não verificado nem por telefone declarado.
6. Fazer ensaio de importação em banco separado e conferir totais de reservas e pagamentos, vínculos de clientes e permissões.
7. Preparar troca sem gravações simultâneas nos dois bancos: janela de manutenção, exportação final, importação e conferência. A reversão após novas gravações exige reconciliação dos dados, não apenas retornar o código.
8. Só integrar na main após revisão e validação. Merge do código e corte de tráfego/dados são passos distintos; não desativar Base44 nem abrir para clientes automaticamente.

## Requisitos externos pendentes

- Aprovação da arquitetura Render + Supabase.
- Projeto Supabase de testes e conta Render do proprietário, sem contratar plano pago.
- Configuração Google OAuth no projeto novo; credenciais por mecanismo de Secrets, nunca no Git ou em conversa.
- ID de usuário do proprietário no provedor novo e método autorizado para promover o barbeiro quando ele se cadastrar.
- Inventário atualizado do banco Base44 e decisão explícita sobre transferência de dados reais para o provedor novo.

## Custos e limites consultados em 09/12/2026

Render Static Sites: gratuitos, sujeitos às franquias de tráfego/build. Não confundir com backend gratuito Render que adormece, ou PostgreSQL gratuito Render que expira.
https://render.com/docs/static-sites

Supabase Free: 500 MB de banco, 50 mil usuários ativos mensais e franquia de Edge Functions; projetos podem pausar após uma semana sem atividade. Não inclui backup automático. Não há garantia de gratuidade ilimitada ou adequação futura ao volume.
https://supabase.com/pricing

## Critérios para integrar na main

- Nenhuma chamada necessária ao Base44 na versão migrada.
- Google OAuth e papéis verificados no ambiente externo.
- Acesso somente ao proprietário até autorização posterior.
- Dados privados inacessíveis a outros usuários e nenhuma chave privilegiada no bundle.
- Conflitos e idempotência validados no PostgreSQL real.
- Importação e restauração ensaiadas; plano de corte e retorno revisado.
- Testes mobile/desktop passando; limitações de Safari físico registradas.
- Configuração de deploy isolada, documentação e segredos fora do Git.
