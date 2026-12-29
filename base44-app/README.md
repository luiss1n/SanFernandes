# DINIZ BARBEARIA — branch cliente/diniz-barbearia (Render + Supabase)

Versão da Diniz Barbearia (Lambari/MG): dois profissionais (Diniz e
Alemão), catálogo e horários reais, gestão e comissão. Prévia em
https://diniz-barbearia.onrender.com/. Banco, login Google e site
próprios, separados de qualquer outro cliente.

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
   - `SITE_ORIGIN=https://diniz-barbearia.onrender.com`
   - `OWNER_USER_ID` com o UUID do dono, após o primeiro login dele
     na prévia (Authentication → Users no painel)
   - `BARBER_STATE_ID` é opcional; o padrão é `main`

## Prévia (Render)

Static Site a partir desta branch, root `base44-app`, build
`npm install && npm run build`, publish `dist`. Variáveis públicas de
build (sem segredo):

- `VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co`
- `VITE_SUPABASE_ANON_KEY` com a chave anon do projeto

O Render não guarda segredo nenhum; a service role nunca sai do
Supabase.
