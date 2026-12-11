# SAN FERNANDES — branch de migração (Render + Supabase)

Mesma interface, regras e login Google da versão atual, fora do Base44
(sem o selo). Produção continua no Base44 até o corte; esta branch é o
ambiente de prévia em https://san-fernandes.onrender.com/.

## Estrutura

- `src/` — interface Vite. Só `src/api.js` conhece o Supabase
  (`api(action, data)`, `login()`, `logout()`); o resto não mudou.
- `supabase/migrations/001_barber_state.sql` — tabela do snapshot com
  RLS negando o navegador; só a função acessa.
- `supabase/functions/barber/` — Edge Function (Deno) com as regras em
  `shared/` (domínio, CAS, acesso, rate limit, identidade).
- `tests/` — suíte Node sem rede; `tests/server.js` é o QA local com
  sessões fictícias (`npm run qa`).

## Rodar local

```sh
npm install
cp .env.example .env.local   # preencher VITE_SUPABASE_ANON_KEY
npm run dev                  # interface contra o Supabase de prévia
npm test                     # suíte completa, sem rede
npm run qa                   # QA isolado, dados fictícios, sem Supabase
```

## Banco e função (Supabase)

1. Aplicar `supabase/migrations/001_barber_state.sql` no SQL editor do
   projeto (ou `supabase db push` com o CLI linkado).
2. Publicar a função: `supabase functions deploy barber`
   (o `supabase/config.toml` mantém `verify_jwt = false`; quem decide
   acesso é o `enforceAccess` dentro da função).
3. Segredos da função, só no painel (Edge Functions → Secrets) ou via
   `supabase secrets set`, nunca no Git:
   - `ACCESS_MODE=owner_only` na prévia (`public` só no corte)
   - `SITE_ORIGIN=https://san-fernandes.onrender.com`
   - `OWNER_USER_ID` com o UUID do dono, após o primeiro login dele
     na prévia (Authentication → Users no painel)
   - `BARBER_STATE_ID` é opcional; o padrão é `main`

## Prévia (Render)

Static Site a partir desta branch, root `base44-app`, build
`npm install && npm run build`, publish `dist`. Variáveis públicas de
build (sem segredo):

- `VITE_SUPABASE_URL=https://gyagkzscpaiwbsbltaqt.supabase.co`
- `VITE_SUPABASE_ANON_KEY` com a chave anon do projeto

O Render não guarda segredo nenhum; a service role nunca sai do
Supabase.
