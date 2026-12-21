// Painel vivo: detecção de reserva nova, gráfico da semana e preferências.
// Funções puras para testar sem navegador; o efeito (som, vibração, DOM)
// fica no admin.js.

// Reserva nova = agendamento online (não manual do barbeiro), ativo,
// criado depois da linha de base (primeira carga do painel) e ainda não
// avisado. Primeira carga nunca avisa: baselineAt nasce no primeiro render.
export function newBookings(appointments, { baselineAt, alertedIds } = {}) {
  if (!Array.isArray(appointments) || !baselineAt) return [];
  const seen = alertedIds instanceof Set ? alertedIds : new Set(alertedIds || []);
  return appointments.filter(a =>
    a && a.id && !seen.has(a.id) &&
    a.origin === 'online' &&
    ['confirmed', 'pending'].includes(a.status) &&
    a.scheduled_at && Date.parse(a.scheduled_at) > baselineAt);
}

// Dias da semana cuja contagem subiu desde a última leitura: são os dias
// que vale buscar para achar a reserva nova fora do dia selecionado.
export function increasedWeekDays(previousWeek, nextWeek) {
  if (!Array.isArray(previousWeek) || !Array.isArray(nextWeek)) return [];
  const before = new Map(previousWeek.map(d => [d?.date, Number(d?.appointments_count) || 0]));
  return nextWeek
    .filter(d => d?.date && before.has(d.date) && (Number(d.appointments_count) || 0) > before.get(d.date))
    .map(d => d.date);
}

// Atualização silenciosa adia quando atrapalharia: modal aberto, aba
// escondida ou fora do painel. Falha de rede só espera o próximo ciclo.
export function shouldDeferPanelRefresh({ hash, dialogOpen, hidden } = {}) {
  return hash !== '#painel' || Boolean(dialogOpen) || Boolean(hidden);
}

// Barras do gráfico da semana: altura proporcional ao previsto; dia sem
// previsto mas com atendimento ganha altura mínima visível.
export function weekBars(week) {
  if (!Array.isArray(week)) return [];
  const days = week.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d?.date || ''));
  const max = Math.max(0, ...days.map(d => Number(d.expected_cents) || 0));
  return days.map(d => {
    const cents = Number(d.expected_cents) || 0;
    const count = Number(d.appointments_count) || 0;
    const percent = max > 0 ? Math.round(cents / max * 100) : 0;
    return { date: d.date, count, cents, percent: count && percent < 8 ? 8 : percent };
  });
}

export const SOUND_KEY = 'sf-panel-sound';
export const THEME_KEY = 'sf-panel-theme';
export const soundEnabled = stored => stored !== 'off';
export const darkEnabled = stored => stored === 'dark';
