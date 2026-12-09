# Acesso durante os testes

Site: https://san-fernandes-72ee05b7.base44.app

O backend gerenciado usa o app `6b18ad0b7b8f0b8572ee05b7`. O projeto importado de código é outro app: `6b184d7415f223eefd17ea0b`.

O site exige login (`public_settings: public_with_login`). A função `barber` exige que o ID autenticado seja exatamente o segredo `OWNER_USER_ID`, com `ACCESS_MODE=owner_only`. Configuração ausente ou inválida bloqueia o acesso. Outra conta, mesmo administrativa, é recusada. A entidade BarberState permanece inacessível diretamente pelo cliente.

O botão de entrada usa o provedor Google do Base44 diretamente. A hospedagem estática não contém uma tela própria em `/login`. Em prévias em outro domínio, configure `VITE_BASE44_APP_BASE_URL` com o endereço do backend acima para autenticar e retornar à prévia.

A opção nativa de app privado requer upgrade no plano atual. Esta proteção permite que terceiros vejam a página de entrada ou de acesso recusado; eles não recebem o conteúdo dinâmico nem os dados da agenda. Arquivos estáticos não devem conter segredos.

Não publique para clientes enquanto os testes e ajustes estiverem em andamento. Não altere `ACCESS_MODE` para `public` nem remova o login obrigatório sem autorização do proprietário. A configuração local omite `visibility` para preservar a exigência de login na plataforma.

O CLI pode disponibilizar o site mesmo sem `--publish`: não use deploy como prévia privada. Valide as permissões antes e depois de qualquer deploy.

Verificação somente de leitura, com CLI autenticado no backend:

```sh
npx base44 exec < scripts/verify-access.ts
```

Ela confirma acesso do proprietário, recusa de visitantes e proteção da entidade, sem modificar a agenda. Os testes locais de acesso cobrem também outra conta e configuração incompleta.
