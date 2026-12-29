# Headers no Render — Diniz Barbearia (configurar uma vez no Dashboard)

Serviço: Static Site `diniz-barbearia`
(https://diniz-barbearia.onrender.com), branch `cliente/diniz-barbearia`.

O Render **não** lê arquivo `_headers` (isso é Netlify/Cloudflare
Pages). Headers de Static Site são definidos no Dashboard do serviço
(Headers) ou num Blueprint `render.yaml`. Como o serviço foi criado
pelo Dashboard (variáveis de ambiente lá), o caminho seguro é
adicionar as regras no Dashboard, sem adotar Blueprint agora.

## Cache (atualização rápida e confiável)

| Path | Name | Value |
|---|---|---|
| `/` | `Cache-Control` | `no-cache` |
| `/index.html` | `Cache-Control` | `no-cache` |
| `/sw.js` | `Cache-Control` | `no-cache` |
| `/assets/*` | `Cache-Control` | `public, max-age=31536000, immutable` |

HTML e service worker sempre revalidam; assets têm hash no nome,
então cache forte neles é seguro. O verificador de versão do app é a
segunda camada.

## Segurança (todas as rotas)

Adicionar para o path `/*`:

| Name | Value |
|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self' https://*.supabase.co wss://*.supabase.co; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` |
| `X-Frame-Options` | `DENY` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` |

A CSP foi desenhada para este app e validada no QA local com os
mesmos valores (`src/security-headers.js`): scripts/fontes próprios,
API e login no Supabase, imagens próprias, PDF e backup gerados via
blob. `style-src 'unsafe-inline'` é necessário porque gráficos usam
`style="width/height"` calculado; script inline não existe no app.

Depois de salvar no Dashboard, conferir:

```bash
curl -sI https://diniz-barbearia.onrender.com/ | grep -iE 'cache-control|content-security|x-frame|referrer'
```

E abrir o site logado uma vez (login Google, painel e um PDF) para
confirmar que nada quebrou antes de demonstrar.
