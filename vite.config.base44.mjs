// Wrapper de desenvolvimento do Base Code para a SPA em base44-app/.
// Carrega a configuração original da aplicação e só acrescenta o necessário para a
// prévia do sandbox: raiz, escuta em 0.0.0.0 e o domínio interno do proxy no
// allowlist do Vite. Fora do sandbox (BASE44_PREVIEW_MODE != "1") nada é alterado.
import { fileURLToPath } from 'node:url';
import baseConfig from './base44-app/vite.config.js';

export default async (env) => {
  const base = typeof baseConfig === 'function' ? await baseConfig(env) : baseConfig;
  const preview = process.env.BASE44_PREVIEW_MODE === '1';
  const host = process.env.BASE44_SANDBOX_HOST_DOMAIN;
  const publicSuffix = process.env.BASE44_PUBLIC_HOST_SUFFIX;
  // O proxy envia Host "<porta>-<id>.SANDBOX_HOST_DOMAIN" nas requisições HTTP e o
  // navegador envia Origin "https://3000-PUBLIC_HOST_SUFFIX" no canal de hot reload.
  const allowedHosts = preview
    ? [...(host ? [`.${host}`] : []), ...(publicSuffix ? [`3000-${publicSuffix}`] : [])]
    : [];
  return {
    ...base,
    root: fileURLToPath(new URL('./base44-app', import.meta.url)),
    server: {
      ...base.server,
      ...(preview ? { host: '0.0.0.0', ...(allowedHosts.length ? { allowedHosts } : {}) } : {}),
    },
  };
};
