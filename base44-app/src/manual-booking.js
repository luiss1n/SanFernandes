// Regras puras do "Novo atendimento" simplificado (opção 1 + 5):
// serviço com preço da tabela, horários tocáveis e aviso de dia passado.
// Sem DOM aqui para poder testar isolado; quem monta a tela é o admin.js.
import { money } from './ui.js';

// Comparação de dias no formato YYYY-MM-DD (fuso de São Paulo já resolvido
// por quem chama: `today` vem da sessão do servidor).
export const isPastDay = (day, today) => /^\d{4}-\d{2}-\d{2}$/.test(day || '') && day < today;

// Valor e duração só existem para serviço sob consulta (sem preço fixo).
// Nos demais, preço e tempo vêm do cadastro do serviço e os campos somem.
export const consultationFieldsVisible = service => Boolean(service?.consultation);

// Botão final mostra o valor que vai ser registrado.
export function manualSubmitLabel(service, consultationPriceCents) {
  if (!service) return 'Agendar';
  if (!service.consultation) return `Agendar · ${money(service.price_cents)}`;
  return Number.isSafeInteger(consultationPriceCents) && consultationPriceCents > 0
    ? `Agendar · ${money(consultationPriceCents)}`
    : 'Agendar';
}

const weekdayLabel = day => new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
}).format(new Date(`${day}T12:00:00Z`));

// Aviso da opção 5: dia escolhido antes de hoje pede confirmação antes de
// registrar (anotação de controle). Retorna null quando não precisa avisar.
export function pastDayWarning(day, today) {
  if (!isPastDay(day, today)) return null;
  return {
    title: 'Esse dia já passou.',
    text: `Você escolheu ${weekdayLabel(day)} e hoje é ${weekdayLabel(today)}. Quer registrar mesmo assim, pra controle?`,
    backLabel: 'Voltar e trocar',
    confirmLabel: 'Sim, registrar',
  };
}

// Grade de inícios da Diniz por dia da semana: seg 13h-18h30,
// ter-sex 9h-18h30, sáb 8h-16h30, domingo fechado (grade de 30 em 30).
// Usada quando a disponibilidade não responde a lista: dia passado
// (registro de controle) e serviço sob consulta. O servidor continua
// validando grade, bloqueio e choque.
const OPENING = { 0: null, 1: ['13:00', '18:30'], 2: ['09:00', '18:30'], 3: ['09:00', '18:30'], 4: ['09:00', '18:30'], 5: ['09:00', '18:30'], 6: ['08:00', '16:30'] };
export function gridTimes(day) {
  const opening = day ? OPENING[new Date(`${day}T12:00:00Z`).getUTCDay()] : OPENING[2];
  if (!opening) return [];
  const times = [];
  for (let mins = Number(opening[0].slice(0, 2)) * 60 + Number(opening[0].slice(3)); mins <= Number(opening[1].slice(0, 2)) * 60 + Number(opening[1].slice(3)); mins += 30) {
    times.push(`${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`);
  }
  return times;
}

// Horários livres agrupados igual à tela do cliente: manhã e tarde.
export function groupTimes(times) {
  const list = [...new Set(times || [])].sort();
  return [
    { label: 'Manhã', times: list.filter(t => t < '12:00') },
    { label: 'Tarde', times: list.filter(t => t >= '12:00') },
  ].filter(group => group.times.length);
}
