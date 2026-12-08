# Notas de ambiente — SAN FERNANDES (Base Code)

Aplicação: SPA Vite em `base44-app/` (HTML/CSS/JS puro, sem framework) falando com o
backend hospedado do Base44 via `@base44/sdk` (`functions.invoke('barber')`). Não há
backend local; o código Flask em `barber/` é a versão anterior e não é servido aqui.

## Executar

```sh
docker compose -f docker-compose.base44.yml up -d   # http://localhost:3000
docker compose -f docker-compose.base44.yml logs -f web
```

O contêiner roda Node 24 a partir do código montado (`npm ci` no start, depois Vite
em modo desenvolvimento com hot reload). Porta interna 5173 → host 3000.

## Pontos não óbvios

- `vite.config.base44.mjs` (raiz) é um wrapper só da prévia: importa a configuração
  original `base44-app/vite.config.js`, fixa a raiz em `base44-app/` e, apenas quando
  `BASE44_PREVIEW_MODE=1`, escuta em `0.0.0.0` e libera `.${BASE44_SANDBOX_HOST_DOMAIN}`
  no `server.allowedHosts`. Fora do sandbox não altera nada. O Vite 8 não suporta mais
  `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS`, por isso o wrapper.
- `VITE_BASE44_APP_ID` é entregue pelo arquivo `/run/base44/app.env` (segredo) e o Vite
  o expõe em `import.meta.env` a partir do ambiente do processo. Sem ele a interface
  mostra "A agenda ainda está sendo preparada" — é o estado de configuração pendente
  esperado, não um defeito de build.
- `npm ci` na raiz instala `base44-app/` pelo `postinstall`. No npm 12 é preciso
  `npm ci --allow-remote=all` (dependência Deno do CLI); o npm 11 do Node 24 aceita
  `--allow-remote=all` sem erro.

## Validar

```sh
docker compose -f docker-compose.base44.yml exec -T web npm test   # 10 testes de domínio
docker compose -f docker-compose.base44.yml exec -T web npm run build
```

Teste de navegador (usa a simulação de QA, nunca dados reais): suba
`node tests/server.js` em `base44-app/` (127.0.0.1:5173) e rode `node tests/browser.cjs`;
requer Google Chrome (`npx playwright install --with-deps chrome`).

## Depende da conta Base44

Criar/vincular o app, `entities push`, `functions deploy`, papel `admin` do barbeiro,
`setup` + `base44 secrets set BARBER_STATE_ID`, `deploy --build` e a publicação em si
só acontecem com o CLI autenticado na conta do proprietário. Ver `base44-app/README.md`.
