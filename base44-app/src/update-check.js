// Detecta versão nova do site comparando os arquivos principais (com hash
// do Vite) do HTML fresco com os que estão rodando. Vale para navegador e
// app instalado: ninguém pode ficar preso em versão velha por cache.
//
// Por que cache-busting: o HTML responde com s-maxage na borda
// (Cloudflare/Render), então buscar "/" pode devolver HTML velho por
// minutos mesmo com cache:'no-store' no navegador — o hash "bate" com o
// velho e o verificador nunca recarrega. Query única muda a chave de
// cache da borda e força HTML fresco; o mesmo vale para o reload.
export function mainAsset(html) {
  const match = String(html || '').match(/assets\/index-[\w-]+\.js/);
  return match ? match[0] : null;
}
export function mainStyle(html) {
  const match = String(html || '').match(/assets\/index-[\w-]+\.css/);
  return match ? match[0] : null;
}
export function versionAssets(html) {
  return { js: mainAsset(html), css: mainStyle(html) };
}
// current: string (só JS, compatibilidade) ou { js, css }.
export function hasNewVersion(current, freshHtml) {
  const fresh = versionAssets(freshHtml);
  const running = typeof current === 'string' ? { js: current, css: null } : (current || {});
  if (running.js && fresh.js && fresh.js !== running.js) return true;
  if (running.css && fresh.css && fresh.css !== running.css) return true;
  return false;
}
// URL de verificação com query única: fura cache do navegador e da borda.
export function updateCheckUrl(now = Date.now()) {
  return `/?sf-update=${now}`;
}
// URL para recarregar já na versão nova, preservando a página (hash).
export function freshPageUrl(pathname = '/', hash = '', now = Date.now()) {
  return `${pathname}?sf-update=${now}${hash || ''}`;
}
// Recarregar no meio de um agendamento/formulário atrapalha: adia até um
// momento seguro (troca de página, volta para a aba, próximo ciclo).
export function shouldDeferReload({ busy = false, dialogOpen = false, overlayOpen = false, formDirty = false, bookingStep = 1, rescheduling = false } = {}) {
  return Boolean(busy || dialogOpen || overlayOpen || formDirty || rescheduling || bookingStep > 1);
}
