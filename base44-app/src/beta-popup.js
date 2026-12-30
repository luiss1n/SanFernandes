// Popup de boas-vindas da versão de teste. Funções puras: quem decide se
// mostra e qual passo a passo de instalação cabe no aparelho.

export const BETA_POPUP_KEY = 'sf-beta-popup-v1';

// Plataforma para o passo a passo de instalação. iPad moderno se apresenta
// como Mac com toque; maxTouchPoints desempata.
export function detectPlatform(userAgent = '', maxTouchPoints = 0) {
  const ua = String(userAgent);
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Macintosh/i.test(ua) && maxTouchPoints > 1) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

// Mostra uma única vez, só para visitante/cliente na tela de agendar.
// Nunca para o barbeiro, nem na prévia "ver como cliente" (atrapalharia o
// teste dele e marcaria o popup como visto no aparelho errado), nem sobre
// a página de privacidade, nem com o app já instalado (quem instalou não
// precisa de boas-vindas nem de instrução de instalação).
export function shouldShowBetaPopup({ seen = false, admin = false, preview = false, route = 'agendar', standalone = false, visits = 2 } = {}) {
  // Primeira visita é para agendar, não para fechar popup: o convite
  // de instalar aparece da segunda visita em diante.
  if (seen || admin || preview || standalone || visits < 2) return false;
  return route === 'agendar';
}

// Passo a passo curto por plataforma; desktop não tem botão de instalar.
export function installSteps(platform) {
  if (platform === 'ios') return [
    'Toque em Compartilhar, o quadrado com a seta para cima, na barra do Safari.',
    'Escolha "Adicionar à Tela de Início".',
    'Confirme em "Adicionar". O selo da barbearia vira o ícone do app.',
  ];
  if (platform === 'android') return [
    'Abra o menu do navegador (três pontinhos ou três tracinhos).',
    'Escolha "Instalar aplicativo" ou "Adicionar à tela inicial".',
    'Confirme. O selo da barbearia vira o ícone do app.',
  ];
  return [];
}
