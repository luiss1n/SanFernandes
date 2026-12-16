// Detecta versão nova do site comparando o arquivo principal (com hash do
// Vite) do HTML fresco com o que está rodando. Usado no app instalado,
// onde o iOS retoma a tela sem recarregar.
export function mainAsset(html) {
  const match = String(html || '').match(/assets\/index-[\w-]+\.js/);
  return match ? match[0] : null;
}
export function hasNewVersion(currentAsset, freshHtml) {
  const fresh = mainAsset(freshHtml);
  return Boolean(currentAsset && fresh && fresh !== currentAsset);
}
