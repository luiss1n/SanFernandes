// Para onde o barbeiro cai ao abrir o site.
//
// Regra: só no carregamento inicial (init), uma única vez, e só quando
// não há intenção explícita de rota:
// - sem hash (abriu o endereço raiz) -> painel;
// - retorno do login Google (URL limpa com ?code=, hash vazio ou
//   #agendar) -> painel.
// Link direto #conta, #horarios, #painel ou #agendar digitado/compartilhado
// é intenção explícita e nunca é desviado. Depois do carregamento, a
// navegação manual do admin (Agendar, Meus horários, Minha conta) não
// passa por aqui: quem chama é só o init, não o hashchange. Cliente e
// visitante nunca são redirecionados.
export function shouldLandOnPanel({ admin, hash, loginReturn }) {
  if (!admin) return false;
  if (hash === '') return true;
  return hash === '#agendar' && Boolean(loginReturn);
}
