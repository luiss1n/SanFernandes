// Configuração única da casa: fonte de verdade da identidade, dos
// horários e do catálogo inicial. Lida pelo front (Vite) e pelo seed da
// Edge Function, para a próxima barbearia ser troca de arquivo, não
// caça a texto espalhado. Dados que o dono edita no painel (preço,
// comissão, equipe, exceções) vivem no estado, não aqui: este arquivo
// só semeia uma casa nova e veste a interface.
export const HOUSE = {
  name: 'Diniz Barbearia',
  displayName: 'DINIZ BARBEARIA',
  tagline: 'Barbearia tradicional desde 2016',
  since: 2016,
  city: 'Lambari',
  state: 'MG',
  address: 'R. Afonso de Vilhena Paiva, 200, Campinho, Lambari - MG',
  whatsapp: '5535999030774',
  instagram: '@barberlucasdiniz',
  logo: '/logo-diniz.png',
  logoSmall: '/logo-diniz-small.webp',
  hoursLabel: 'Segunda 13h às 19h · Terça a sexta 9h às 19h · Sábado 8h às 17h',
  // Funcionamento por dia da semana (0=domingo): [abre, fecha].
  // O último início não mora aqui: é fecha menos a duração do serviço.
  opening: {
    0: null,
    1: ['13:00', '19:00'],
    2: ['09:00', '19:00'],
    3: ['09:00', '19:00'],
    4: ['09:00', '19:00'],
    5: ['09:00', '19:00'],
    6: ['08:00', '17:00'],
  },
  openingText: 'segunda das 13h às 19h, terça a sexta das 9h às 19h, sábado das 8h às 17h',
  // Catálogo real da página pública no AppBarber, lida em 29/12/2026.
  // Barba é "a partir de" R$ 35 (price_from).
  services: [
    { id: 1, name: 'Cabelo', price_cents: 3500, reserved_minutes: 40, expected_minutes: 40 },
    { id: 2, name: 'Barba', price_cents: 3500, reserved_minutes: 40, expected_minutes: 40, price_from: true },
    { id: 3, name: 'Corte e Barba', price_cents: 6000, reserved_minutes: 80, expected_minutes: 80 },
    { id: 4, name: 'Corte infantil', price_cents: 3500, reserved_minutes: 40, expected_minutes: 40 },
    { id: 5, name: 'Corte simples (1 pente)', price_cents: 2500, reserved_minutes: 40, expected_minutes: 40 },
    { id: 6, name: 'Pezinho', price_cents: 1500, reserved_minutes: 20, expected_minutes: 20 },
    { id: 7, name: 'Sobrancelha', price_cents: 1500, reserved_minutes: 20, expected_minutes: 20 },
    { id: 8, name: 'Selagem', price_cents: 6000, reserved_minutes: 120, expected_minutes: 120 },
    { id: 9, name: 'Selagem + corte', price_cents: 8500, reserved_minutes: 120, expected_minutes: 120 },
    { id: 10, name: 'Selagem + corte + barba', price_cents: 11000, reserved_minutes: 120, expected_minutes: 120 },
  ],
  // Percentuais provisórios para demonstração: o combinado real da
  // casa ainda não foi confirmado. Dono 100%, Alemão 50%.
  professionals: [
    { id: 'diniz', name: 'Diniz', commission_percent: 100, active: true, login_email: '' },
    { id: 'alemao', name: 'Alemão', commission_percent: 50, active: true, login_email: '' },
  ],
};

export const openingForDay = day => HOUSE.opening[new Date(`${day}T12:00:00Z`).getUTCDay()] || null;
export const minutesOf = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
export const timeOfMinutes = mins => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
// Último início que ainda termina antes de fechar, na grade de 30 min.
export function lastStartFor(opening, durationMinutes) {
  if (!opening) return null;
  const open = minutesOf(opening[0]);
  const limit = minutesOf(opening[1]) - Math.max(0, Number(durationMinutes) || 0);
  if (limit < open) return null;
  return timeOfMinutes(open + Math.floor((limit - open) / 30) * 30);
}
