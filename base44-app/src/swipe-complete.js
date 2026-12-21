// Gesto A+C: arrastar o cartão pra direita conclui, com Desfazer.
// Regras puras do gesto, testáveis sem navegador.

// Limiar: 40% da largura do cartão, preso entre 88px (celular estreito
// não exige arrasto longo demais) e 160px (desktop largo não conclui
// com um empurrãozinho).
export const swipeThreshold = width => Math.max(88, Math.min(160, Math.round(width * 0.4)));

export const shouldCompleteSwipe = (dx, width) => dx >= swipeThreshold(width);

// O cartão acompanha o dedo só pra direita e para em 65% da largura,
// pra nunca sair da tela nem esconder o fundo verde inteiro.
export const swipeOffset = (dx, width) => Math.max(0, Math.min(dx, Math.round(width * 0.65)));

// Gesto horizontal dominante: rolagem vertical da lista nunca conclui.
// Exige folga mínima pra decidir e o eixo X vencendo o Y com margem.
export const isHorizontalSwipe = (dx, dy) => dx > 12 && dx > Math.abs(dy) * 1.4;

// Só atendimento ativo (mesma regra do botão Concluir) pode arrastar.
export const canSwipeComplete = status => ['confirmed', 'pending'].includes(status);

// Desfazer só faz sentido sem pagamento lançado; com pagamento o
// servidor recusa reabrir, então o aviso nem oferece o botão.
export const canUndoComplete = appointment => !(Number(appointment?.paid_cents) > 0);

export const UNDO_MS = 6000;
