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

// Grade de inícios do sistema (segunda a sábado, 9h às 18h30, de 30 em 30).
// Usada quando a disponibilidade não responde a lista: dia passado
// (registro de controle) e serviço sob consulta (duração combinada na
// hora). O servidor continua validando grade, almoço, bloqueio e choque.
export function gridTimes() {
  const times = [];
  for (let i = 0; i < 20; i++) {
    const t = `${String(9 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`;
    if (t < '11:30' || t >= '13:00') times.push(t);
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
