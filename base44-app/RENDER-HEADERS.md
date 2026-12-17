# Headers de cache no Render (configurar uma vez no Dashboard)

O Render **não** lê arquivo `_headers` (isso é Netlify/Cloudflare Pages).
Headers de Static Site no Render são definidos no Dashboard do serviço
(Headers) ou num Blueprint `render.yaml` na raiz do repo. Como o serviço
atual foi criado pelo Dashboard (com variáveis de ambiente lá), o caminho
seguro é adicionar as regras no Dashboard, sem adotar Blueprint agora —
Blueprint reconfiguraria o serviço inteiro e poderia mexer nas variáveis.

Regras a adicionar (path / name / value):

| Path | Name | Value |
|---|---|---|
| `/` | `Cache-Control` | `no-cache` |
| `/index.html` | `Cache-Control` | `no-cache` |
| `/sw.js` | `Cache-Control` | `no-cache` |
| `/assets/*` | `Cache-Control` | `public, max-age=31536000, immutable` |

Por quê: hoje o HTML responde `Cache-Control: public, max-age=0,
s-maxage=300` — a borda (Cloudflare) pode servir HTML de até 5 minutos
atrás, e é esse HTML que aponta para JS/CSS velhos. Com `no-cache` no
HTML e no `sw.js`, navegador e borda revalidam sempre; os assets têm hash
no nome, então cache forte neles é seguro e rápido.

Mesmo sem essas regras, o verificador de versão do app
(`src/update-check.js`) fura o cache da borda com query única e recarrega
sozinho em momento seguro. As regras são a segunda camada: quem abre o
site pela primeira vez no dia já cai na versão atual.

Depois de salvar no Dashboard, conferir com:
`curl -sI https://san-fernandes.onrender.com/ | grep -i cache-control`
