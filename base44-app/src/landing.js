// Barbeiro só vê o painel.
//
// Regra aprovada: conta administrativa enxerga somente o painel do
// barbeiro. Sem barra inferior de cliente, sem links de cliente no
// cabeçalho e sem rotas de cliente (#agendar, #horarios, #conta) —
// qualquer uma delas, inclusive link direto ou troca manual de hash,
// redireciona para #painel. Isso também cobre o pouso inicial: abrir
// a raiz ou voltar do login Google cai no painel.
//
// A única exceção é o modo de prévia "Ver como cliente", temporário e
// explícito: nele o admin navega pela agenda pública com faixa visível
// e caminho de volta, mas as escritas de cliente ficam bloqueadas
// (confirmar reserva, salvar perfil, cancelar/remarcar) para nenhuma
// reserva nascer em nome do barbeiro por engano. Agendar para um
// cliente de verdade continua sendo o "Novo atendimento" do painel.
//
// Cliente e visitante nunca são redirecionados nem perdem a navegação.
export const CLIENT_ROUTES = ['agendar', 'horarios', 'conta'];

export function shouldRedirectToPanel({ admin, hash, preview = false, loginReturn = false }) {
  if (!admin || preview) return false;
  // loginReturn não muda a regra: com ou sem retorno de login, admin
  // fora da prévia só tem uma tela. O parâmetro fica para os testes
  // cobrirem o retorno do Google explicitamente.
  void loginReturn;
  // Privacidade é página pública de leitura: nem o barbeiro é desviado dela.
  return hash !== '#painel' && hash !== '#privacidade';
}

export function showClientNav({ admin, preview = false }) {
  return !admin || Boolean(preview);
}

export function clientWriteBlocked({ admin, preview = false }) {
  return Boolean(admin && preview);
}
