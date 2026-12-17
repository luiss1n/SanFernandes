// Direção do deslize entre páginas do cliente: compara a ordem das abas
// da navegação inferior. Privacidade não é aba, mas entra no fim da fila
// para o deslize ter direção coerente ao abrir e ao voltar dela.
// Painel do barbeiro fica fora: entrar/sair dele não é navegação de aba
// e não anima. Módulo puro para a direção ser testável isolada.
export const PAGE_ORDER = ['agendar', 'horarios', 'conta', 'privacidade'];

// 'forward' = página nova entra deslizando da direita (aba mais à
// direita); 'back' = entra da esquerda. Mesma página, primeira abertura
// ou rota fora da fila devolvem null e nada anima.
export function transitionDirection(from, to) {
  const a = PAGE_ORDER.indexOf(from);
  const b = PAGE_ORDER.indexOf(to);
  if (a === -1 || b === -1 || a === b) return null;
  return b > a ? 'forward' : 'back';
}
