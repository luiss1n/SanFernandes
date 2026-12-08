# SAN FERNANDES no Base44

Pedido de 08/12/2026: adaptar para publicação no Base44, com banco da plataforma, melhorar o agendamento prioritariamente no celular, manter computadores e acrescentar tab bar inspirada no Liquid Glass do iPhone.

Execução direta: a orientação registrada em `PLANO_IMPLEMENTACAO.md` dispensa nova rodada de perguntas. Escolhas técnicas abaixo são decisões do implementador. Não significam que publicação ou integração externa já foi validada.

## Abordagem

Criar `base44-app/` com SPA Vite e módulos JavaScript, fontes locais existentes e função de backend Base44. Preservar o Flask e seu banco durante a transição. Reutilizar regras verificáveis, com testes de paridade nos comportamentos críticos. React não é necessário para esse fluxo; o SDK funciona com JavaScript e a hospedagem aceita o resultado estático do Vite.

Alternativas consideradas: hospedar apenas a interface e continuar dependente de Flask externo mantém dois serviços; substituir todo o repositório elimina uma referência funcional antes da validação remota. A versão separada permite revisar a migração sem mover dados reais.

## Experiência

Padrão público: formulário em três etapas (serviço, horário, confirmação). Celular com tab bar fixa Agendar / Meus horários / Conta, vidro translúcido, indicador arrastável, toque, teclado e texto persistente. Desktop com navegação superior e resumo lateral. Rodapé de confirmação fica acima da tab bar, com espaço reservado e safe areas. Rolagem horizontal de datas somente dentro do seletor.

Dados do formulário preservados durante navegação e conflitos; rascunho de serviço/data/horário em sessionStorage, sem telefone ou nome. Foco no título das etapas, alvos de 44px+, erros com recuperação, estados de carregamento e envio único. Interações de 150–300ms em transform/opacity; preferências de movimento/transparência reduzidos e fallback sem backdrop-filter. Sem prometer controles nativos Apple.

## Banco, autenticação e regras

Login gerenciado pelo Base44. Navegação pública sem autenticação; confirmação, histórico e conta exigem identidade real. Nenhum OTP simulado em produção. Cliente só recebe seus dados; papel admin sempre verificado no backend. O login existente Flask não é migrado automaticamente.

Entidade privada `BarberState` com estado operacional e revisão. Todas as gravações passam por função com service role; `updateMany({id, revision}, {$set: ...})` oferece compare-and-swap em um único registro, conforme documentação oficial. Não usar consultar/depois-criar como proteção de concorrência. ID canônico configurado em segredo no backend após inicialização administrativa. Snapshot único é uma escolha para uma barbearia com um profissional; monitorar tamanho antes de ampliar histórico/unidades. Nenhum acesso público direto à entidade.

Preservar catálogo atual, grade de 30 minutos, almoço e exceção, horizonte de dois meses, reservas por telefone, cópia de preço/duração, avisos de atraso, cancelamento/remarcação, solicitações para histórico protegido e pagamentos em centavos. Administração operacional no mesmo aplicativo, restrita ao barbeiro. Serviço sob consulta não recebe preço inventado. Concluir não registra pagamento.

## Validação e limites

Testes Node do domínio e concorrência de compare-and-swap; suíte Python existente; build Vite; navegador em 375/768/1280px com toque, arraste, teclado, redução de movimento e recuperação de conflito. Dados fictícios somente em servidor de QA separado. Produção nunca usa fallback de demonstração.

Entrega local deve incluir configuração Base44, instruções exatas de vínculo/deploy, limites e evidências. Login remoto, permissões e concorrência na plataforma precisam de validação em conta conectada. Publicar apenas quando a configuração real estiver disponível; não afirmar migração de dados ou teste em iPhone físico sem executar.

Referências: https://docs.base44.com/developers/backend/overview/features ; https://docs.base44.com/developers/backend/resources/entities/entity-schemas ; https://docs.base44.com/developers/backend/resources/entities/security
