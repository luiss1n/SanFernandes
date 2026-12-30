import { h, money, dayLabel, timeLabel, statusLabel, icon, modal, toast } from './ui.js';
import { attachPhoneMask, formatPhone } from './phone.js';
import { nextAppointment, greeting, countdownLabel } from './next-appointment.js';
import { filterCustomers } from './customer-search.js';
import { reminderLink, comebackLink, monthShareLink } from './whatsapp.js';
import { newBookings, increasedWeekDays, shouldDeferPanelRefresh, mergeWeekBaseline, panelRefreshDue, panelBusyStuck, PANEL_WATCHDOG_MS, PANEL_FETCH_TIMEOUT_MS, weekBars, SOUND_KEY, THEME_KEY, soundEnabled, darkEnabled, createAlertSoundPlayer, soundButtonLabel } from './panel-live.js';
import { isPastDay, consultationFieldsVisible, manualSubmitLabel, pastDayWarning, gridTimes, groupTimes } from './manual-booking.js';
import { EXPENSE_CATEGORY_LABELS, EXPENSE_CATEGORY_BUTTONS, categoryLabel, flowBars, categoryBars, comparisonView, dueAlertText, panelSeason } from './finance.js';
import { financePdfBytes, commissionPdfBytes } from './finance-pdf.js';
import { HOUSE } from '../supabase/functions/barber/shared/house-config.js';
import { shouldCompleteSwipe, swipeOffset, isHorizontalSwipe, canSwipeComplete, canUndoComplete, UNDO_MS } from './swipe-complete.js';

let day, version = 0, professionalFilter = 'all', staffMode = null;
const paymentKeys = new Map();
// Painel vivo (itens 4 e 8): linha de base da primeira carga, IDs já
// avisados, última semana lida e timer único de atualização silenciosa.
let liveBaselineAt = 0, liveWeek = null, liveTimer = null, liveContext = null, liveBusy = false, liveBusySince = 0, liveLastAttemptAt = 0;
const liveAlerted = new Set();
// Linha de base e IDs avisados sobrevivem ao reload de atualização
// automática (sessionStorage): reserva feita enquanto a página
// recarregava para a versão nova ainda avisa, sem repetir aviso velho.
try {
  liveBaselineAt = Number(sessionStorage.getItem('sf-panel-baseline')) || 0;
  for (const id of JSON.parse(sessionStorage.getItem('sf-panel-alerted') || '[]')) liveAlerted.add(id);
} catch {}
const persistLiveState = () => {
  try {
    sessionStorage.setItem('sf-panel-baseline', String(liveBaselineAt));
    sessionStorage.setItem('sf-panel-alerted', JSON.stringify([...liveAlerted].slice(-100)));
  } catch {}
};
let liveAlerts = [];
// Gesto A+C: aviso "Atendimento concluído" com Desfazer por alguns
// segundos. O estado vive fora do render pra sobreviver ao refresh.
let undoComplete = null, undoTimer = null;
const undoBar = () => undoComplete ? `<div class="undo-bar" role="status"><span>Atendimento concluído${undoComplete.canUndo ? '' : ' · pagamento já lançado, sem desfazer'}</span>${undoComplete.canUndo ? '<button type="button" class="undo-button" id="undo-complete">Desfazer</button>' : ''}</div>` : '';
const pref = key => { try { return localStorage.getItem(key); } catch { return null; } };
const setPref = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
const applyPanelTheme = () => document.body.classList.toggle('panel-dark', location.hash === '#painel' && darkEnabled(pref(THEME_KEY)));
// O AudioContext nasce e é resumido no gesto (pointerdown/keydown), não
// no refresh silencioso: fora de gesto ele pode nascer suspenso e o
// aviso de reserva nova sair mudo mesmo com "Som ligado" na tela.
const alertSound = createAlertSoundPlayer({ isEnabled: () => soundEnabled(pref(SOUND_KEY)) });
const soundButtonState = () => {
  const enabled = soundEnabled(pref(SOUND_KEY));
  return { enabled, unlocked: alertSound.unlocked, label: soundButtonLabel(enabled, alertSound.unlocked) };
};
const updateSoundButton = () => {
  const button = document.querySelector('#panel-sound');
  if (!button) return;
  const { enabled, unlocked, label } = soundButtonState();
  button.textContent = label;
  button.setAttribute('aria-pressed', String(enabled && unlocked));
};
if (typeof window !== 'undefined') {
  const unlockFromGesture = event => {
    // O próprio botão trata o clique (destrava + bipe de teste); se o
    // pointerdown dele destravasse antes, o clique seguinte desligaria.
    if (event.target?.closest?.('#panel-sound')) return;
    void alertSound.unlock().then(updateSoundButton);
  };
  window.addEventListener('pointerdown', unlockFromGesture);
  // iOS: touchend é o gesto confiável para destravar o áudio.
  window.addEventListener('touchend', unlockFromGesture);
  window.addEventListener('keydown', unlockFromGesture);
  window.addEventListener('hashchange', applyPanelTheme);
}
const vibrateAlert = () => { try { navigator.vibrate?.([90, 50, 90]); } catch {} };
const methods = '<option value="pix">Pix</option><option value="cash">Dinheiro</option><option value="card">Cartão</option>';
const cents = value => Math.round(Number(String(value).replace(',', '.')) * 100);
const methodLabels = { pix: 'Pix', cash: 'Dinheiro', card: 'Cartão' };
const monthLabel = month => { const label = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T12:00:00Z`)); return label.charAt(0).toUpperCase() + label.slice(1); };
function monthSection(month, finance) {
  if (!month) return '';
  const label = monthLabel(month.month);
  const diff = month.received_cents - month.previous_received_cents;
  const comparison = !month.previous_received_cents
    ? 'Sem movimento no mês anterior'
    : `${diff >= 0 ? '+' : '−'}${money(Math.abs(diff))} (${diff >= 0 ? '+' : '−'}${Math.abs(Math.round(diff / month.previous_received_cents * 100))}%) vs. mês anterior`;
  const methods = Object.entries(methodLabels).map(([key, name]) => `<div class="month-method"><span>${name}</span><strong>${money(month.by_method?.[key] || 0)}</strong></div>`).join('');
  const top = Array.isArray(month.top_services) ? month.top_services.filter(s => s?.name).slice(0, 3) : [];
  const peak = month.peak_hour?.hour ? `<p class="month-peak">Horário de pico: <strong>${h(peakHourLabel(month.peak_hour.hour))}</strong> · ${Number(month.peak_hour.count) || 0} ${Number(month.peak_hour.count) === 1 ? 'atendimento' : 'atendimentos'}</p>` : '';
  const extras = top.length || peak ? `<div class="month-extras">${top.length ? `<div class="month-top"><h3>Serviços mais procurados</h3><ol>${top.map((s, i) => `<li><span>${i + 1}.</span> ${h(s.name)} <small>· ${Number(s.count) || 0} ${Number(s.count) === 1 ? 'atendimento' : 'atendimentos'}</small></li>`).join('')}</ol></div>` : ''}${peak}</div>` : '';
  return `<section class="month-summary" aria-label="Resumo do mês"><div class="month-heading"><h2>Resumo do mês</h2><div class="month-heading-side"><span>${h(label)}</span>${finance ? '<button type="button" class="button secondary" data-finance-pdf>Exportar PDF</button>' : ''}${waButton(monthShareLink(month, label), 'Compartilhar no WhatsApp')}</div></div><div class="month-metrics"><article><span>Recebido no mês</span><strong>${money(month.received_cents)}</strong><small>${h(comparison)}</small></article><article><span>Atendimentos concluídos</span><strong>${month.completed_count}</strong><small>${month.completed_count === 1 ? 'Concluído neste mês' : 'Concluídos neste mês'}</small></article><article><span>Ticket médio</span><strong>${month.average_ticket_cents === null ? '—' : money(month.average_ticket_cents)}</strong><small>Recebido por atendimento concluído</small></article><article><span>Mês anterior</span><strong>${money(month.previous_received_cents)}</strong><small>Recebido no mês anterior</small></article></div><div class="month-methods">${methods}</div>${extras}</section>`;
}

// Gestão (Fase 1): fluxo entra × sai × sobra do mês, gráfico de gastos
// por categoria, fluxo diário e próximas saídas. Campo ausente (servidor
// antigo) não renderiza nada, como nas demais seções do painel.
function financeSection(finance, today) {
  if (!finance || typeof finance !== 'object') return '';
  const label = monthLabel(finance.month);
  const cats = categoryBars(finance.by_category);
  const bars = flowBars(finance.daily_flow);
  const upcoming = Array.isArray(finance.upcoming) ? finance.upcoming : [];
  const expenses = Array.isArray(finance.expenses) ? finance.expenses : [];
  const compare = comparisonView(finance.comparison);
  // Vermelho somente em baixa vs. mês passado (até o mesmo dia).
  const balanceClass = compare.status === 'down' ? 'finance-down' : compare.status === 'up' ? 'finance-in' : '';
  const compareText = compare.status === 'none'
    ? `Sem movimento até o dia ${compare.through_day || ''} do mês passado`
    : `${compare.arrow} ${compare.percent_label ? `${compare.percent_label} · ` : ''}${compare.difference_cents > 0 ? '+' : ''}${money(compare.difference_cents)} vs. mês passado até o dia ${compare.through_day}`;
  const catChart = cats.length ? `<div class="finance-chart"><h3>Para onde foi o dinheiro</h3>${cats.map(c => `<div class="finance-cat"><span class="finance-cat-label">${h(c.label)}</span><span class="finance-cat-track"><span class="finance-cat-bar" style="width:${c.width_percent}%"></span></span><strong>${money(c.cents)}</strong><small>${c.percent}%</small></div>`).join('')}</div>` : '<p class="finance-empty">Nenhum gasto lançado neste mês ainda.</p>';
  const flowChart = bars.some(b => b.income_cents || b.expense_cents) ? `<div class="finance-chart"><h3>Fluxo do mês, dia a dia</h3><div class="finance-flow" role="img" aria-label="Entradas e saídas por dia em ${h(label)}">${bars.map(b => `<span class="finance-day" title="${b.day}: entrou ${money(b.income_cents)}, saiu ${money(b.expense_cents)}"><span class="finance-day-bars"><span class="finance-bar in" style="height:${b.income_percent}%"></span><span class="finance-bar out" style="height:${b.expense_percent}%"></span></span><small>${b.day}</small></span>`).join('')}</div><p class="finance-legend"><span class="finance-dot in"></span> Entrou <span class="finance-dot out"></span> Saiu</p></div>` : '';
  const payButton = u => `<button type="button" class="button secondary finance-pay" data-expense-pay="${h(u.expense_id)}" data-expense-date="${h(u.date)}">Marcar paga</button>`;
  const alerts = Array.isArray(finance.due_alerts) ? finance.due_alerts : [];
  const alertBox = alerts.length ? `<div class="finance-alerts" role="status"><strong>${alerts.length === 1 ? 'Conta vencendo' : `Daqui a pouco vencem ${money(finance.due_alerts_cents)} de contas`}</strong>${alerts.map(u => `<div class="management-row"><div><strong>${h(dueAlertText(u))}</strong><p>${h(dayLabel(u.date))} · ${money(u.amount_cents)}${u.note ? ` · ${h(u.note)}` : ''}</p></div>${payButton(u)}</div>`).join('')}</div>` : '';
  const upcomingList = upcoming.length ? `<div class="finance-upcoming"><h3>Próximas saídas</h3>${upcoming.map(u => `<div class="management-row"><div><strong>${h(categoryLabel(u.category))}${u.note ? ` · ${h(u.note)}` : ''}</strong><p>${h(dayLabel(u.date))}${u.overdue ? ' · vencida, não marcada paga' : ''}${u.recurring ? ' · repete todo mês' : ''}</p></div><div class="actions"><strong class="finance-out">−${money(u.amount_cents)}</strong>${payButton(u)}</div></div>`).join('')}</div>` : '';
  const incomes = Array.isArray(finance.incomes) ? finance.incomes : [];
  const payments = Array.isArray(finance.payments) ? finance.payments : [];
  const incomeList = incomes.length || payments.length ? `<details class="finance-expenses" data-details-key="finance-incomes"><summary>Entradas lançadas (${incomes.length + payments.length})</summary>${incomes.map(i => `<div class="management-row"><div><strong>${h(i.note || 'Entrada manual')}</strong><p>${h(dayLabel(i.date))} · ${h(methodLabels[i.method] || i.method)} · lançamento manual</p></div><div class="actions"><strong class="finance-in">+${money(i.amount_cents)}</strong><button class="text-button" data-income-edit="${h(i.id)}">Editar</button><button class="text-button danger" data-income-delete="${h(i.id)}">Excluir</button></div></div>`).join('')}${payments.map(pay => `<div class="management-row"><div><strong>${h(pay.attendee || 'Atendimento')}</strong><p>${h(dayLabel(pay.date))} · ${h(methodLabels[pay.method] || pay.method)}${pay.reason ? ` · ${h(pay.reason)}` : ''}</p></div><div class="actions"><strong class="finance-in">${pay.amount < 0 ? '−' : '+'}${money(Math.abs(pay.amount))}</strong><button class="text-button" data-payment-edit="${h(pay.id)}">Corrigir</button><button class="text-button danger" data-payment-delete="${h(pay.id)}">Excluir</button></div></div>`).join('')}</details>` : '';
  const expenseList = expenses.length ? `<details class="finance-expenses" data-details-key="finance-expenses"><summary>Gastos lançados (${expenses.length})</summary>${expenses.map(e => `<div class="management-row"><div><strong>${h(categoryLabel(e.category))}${e.note ? ` · ${h(e.note)}` : ''}</strong><p>${h(dayLabel(e.date))}${e.date > today ? ' · compromisso futuro' : ''}${e.recurring ? ' · repete todo mês' : ''}</p></div><div class="actions"><strong class="finance-out">−${money(e.amount_cents)}</strong><button class="text-button" data-expense-edit="${h(e.id)}">Editar</button><button class="text-button danger" data-expense-delete="${h(e.id)}">Excluir</button></div></div>`).join('')}</details>` : '';
  return `<section class="finance" aria-label="Gestão do mês"><div class="month-heading"><h2>Gestão</h2><div class="month-heading-side"><span>${h(label)}</span><button type="button" class="button secondary" id="income-new">+ Lançar entrada</button><button type="button" class="button secondary" data-finance-pdf>Exportar PDF</button><button type="button" class="button finance-launch" id="expense-new">+ Lançar gasto</button></div></div><div class="month-metrics"><article><span>Entrou no mês</span><strong class="finance-in">${money(finance.income_cents)}</strong><small>Pagamentos recebidos</small></article><article><span>Saiu no mês</span><strong class="finance-out">${money(finance.expense_cents)}</strong><small>Gastos já realizados</small></article><article><span>Sobrou</span><strong class="${balanceClass}">${money(finance.balance_cents)}</strong><small>Entrou menos saiu</small><small class="finance-compare ${compare.status}">${h(compareText)}</small></article><article><span>A sair (60 dias)</span><strong>${money(finance.upcoming_cents)}</strong><small>Contas a pagar e compromissos</small></article></div>${alertBox}${catChart}${flowChart}${upcomingList}${incomeList}${expenseList}</section>`;
}
const customerRow = c => `<div class="management-row"><div><strong>${h(c.name)}</strong><p>${h(c.email)} · ${h(formatPhone(c.phone))}</p></div><div class="actions"><button class="text-button ${c.blocked ? '' : 'danger'}" data-customer="${h(c.id)}" data-blocked="${!c.blocked}">${c.blocked ? 'Liberar reservas' : 'Bloquear novas reservas'}</button><button class="text-button danger" data-customer-delete="${h(c.id)}">Excluir dados</button></div></div>`;
const customerCount = (shown, total) => shown === total ? `${total} ${total === 1 ? 'cliente' : 'clientes'}` : `${shown} de ${total} clientes`;
// Botão de WhatsApp reutilizável; href null (telefone inválido) não renderiza.
const waButton = (href, label, extra = '') => href ? `<a class="wa-button ${extra}" href="${h(href)}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')}<span>${h(label)}</span></a>` : '';
const peakHourLabel = hour => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hour || ''));
  if (!match) return String(hour || '');
  return match[2] === '00' ? `${Number(match[1])}h` : `${Number(match[1])}h${match[2]}`;
};
// Previsto da semana em formato curto: R$ 90, R$ 45,50 ou R$ 1,2 mil.
const compactMoney = centsValue => {
  const value = Number(centsValue) || 0;
  if (Math.abs(value) >= 100000) return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 }).format(value / 100);
  return value % 100 === 0 ? `R$ ${value / 100}` : money(value);
};
// Faixa dos próximos 7 dias; clicar troca o dia da agenda como o #admin-date.
// Campo ausente ou vazio não aparece (servidor antigo não quebra a tela).
function weekStrip(week, selected, today) {
  if (!Array.isArray(week)) return '';
  const days = week.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d?.date || ''));
  if (!days.length) return '';
  return `<section class="week-strip" aria-label="Próximos 7 dias"><p class="week-title">Próximos 7 dias</p><div class="week-days">${days.map(d => {
    const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d.date}T12:00:00Z`));
    const count = Number(d.appointments_count) || 0;
    const isToday = d.date === today, isSelected = d.date === selected;
    const label = `${dayLabel(d.date)}${isToday ? ' (hoje)' : ''}: ${count} ${count === 1 ? 'atendimento' : 'atendimentos'}, previsto ${money(d.expected_cents)}`;
    return `<button type="button" class="week-day${isSelected ? ' selected' : ''}${isToday ? ' today' : ''}" data-week-day="${d.date}" aria-pressed="${isSelected}" aria-label="${h(label)}"><span class="week-dow">${h(weekday)}${isToday ? '<i class="week-dot" aria-hidden="true"></i>' : ''}</span><strong>${Number(d.date.slice(8))}</strong><span class="week-count">${count ? `${count} atend.` : 'livre'}</span><span class="week-value">${h(compactMoney(d.expected_cents))}</span></button>`;
  }).join('')}</div></section>`;
}
// Gráfico da semana (item 10): barras do previsto por dia, dos mesmos
// dados week da faixa; clicar numa barra troca o dia como na faixa.
function weekChart(week, selected, today) {
  const bars = weekBars(week);
  if (!bars.length) return '';
  return `<section class="week-chart" aria-label="Gráfico da semana"><p class="week-title">Previsto nos próximos 7 dias</p><div class="week-bars">${bars.map(b => {
    const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${b.date}T12:00:00Z`));
    const label = `${dayLabel(b.date)}${b.date === today ? ' (hoje)' : ''}: ${b.count} ${b.count === 1 ? 'atendimento' : 'atendimentos'}, previsto ${money(b.cents)}`;
    return `<button type="button" class="week-bar-col${b.date === selected ? ' selected' : ''}${b.date === today ? ' today' : ''}" data-week-day="${b.date}" aria-pressed="${b.date === selected}" aria-label="${h(label)}"><span class="week-bar-value">${h(compactMoney(b.cents))}</span><span class="week-bar-track"><span class="week-bar" style="height:${b.percent}%"></span></span><span class="week-bar-count">${b.count || ''}</span><span class="week-bar-dow">${h(weekday.replace('.', ''))} ${Number(b.date.slice(8))}</span></button>`;
  }).join('')}</div></section>`;
}
// Clientes sumidos em <details> próprio, colado no de Clientes: é lista de
// ação ocasional, então não ocupa a tela principal, mas o contador no
// título avisa sem precisar abrir. Zerado continua visível com mensagem
// positiva para o barbeiro saber que a conferência rodou.
function awaySection(away) {
  if (!away || !Array.isArray(away.customers)) return '';
  const total = Number.isFinite(away.total) ? away.total : away.customers.length;
  const rows = away.customers.map(c => {
    const last = c.days_since === null || c.days_since === undefined
      ? 'sem atendimento concluído ainda'
      : c.days_since === 0 ? 'último atendimento hoje'
      : `último atendimento há ${c.days_since} ${c.days_since === 1 ? 'dia' : 'dias'}`;
    return `<div class="management-row"><div><strong>${h(c.name)}</strong><p>${h(formatPhone(c.phone))} · ${h(last)}</p></div>${waButton(comebackLink(c), 'Chamar no WhatsApp')}</div>`;
  }).join('');
  const note = total > away.customers.length ? `<p class="away-note">Mostrando os ${away.customers.length} mais sumidos de ${total}.</p>` : '';
  return `<details class="panel" data-details-key="away"><summary>Clientes sumidos (30 dias sem cortar) <span class="away-count">${total}</span></summary>${away.customers.length ? rows + note : '<p class="away-empty">Nenhum cliente sumido no momento. A clientela está em dia!</p>'}</details>${undoBar()}`;
}
// Quebra do recebido do dia por método, dentro do cartão Recebido no dia.
const dayMethods = byMethod => byMethod && typeof byMethod === 'object'
  ? `<div class="day-methods">${Object.entries(methodLabels).map(([key, name]) => `<span>${name} <strong>${money(byMethod[key] || 0)}</strong></span>`).join('')}</div>`
  : '';

function professionalsSection(data) {
  const pros = Array.isArray(data.professionals) ? data.professionals : [];
  if (!pros.length) return '';
  const active = pros.filter(pro => pro.active !== false);
  const title = staffMode ? 'Minha agenda' : pros.map(pro => pro.name).join(' e ');
  return `<section class="panel professionals-panel"><div class="professionals-head"><div><p class="eyebrow">EQUIPE</p><h2>${h(title)}</h2></div>${staffMode ? '' : `<div class="professional-filter" role="group" aria-label="Filtrar agenda por barbeiro"><button type="button" data-professional-filter="all" aria-pressed="${professionalFilter === 'all'}">Todos</button>${active.map(pro => `<button type="button" data-professional-filter="${h(pro.id)}" aria-pressed="${professionalFilter === pro.id}">${h(pro.name)}</button>`).join('')}</div><button type="button" class="button secondary" id="professional-new">+ Novo barbeiro</button>`}</div><div class="professional-grid">${pros.map(pro => `<article class="professional-summary${pro.active === false ? ' inactive' : ''}"><span class="professional-initial">${h(pro.name.slice(0, 1))}</span><div><strong>${h(pro.name)}${pro.active === false ? ' · desativado' : ''}</strong><p>${pro.day_appointments} ${pro.day_appointments === 1 ? 'atendimento' : 'atendimentos'} no dia · ${pro.month_completed} ${pro.month_completed === 1 ? 'concluído' : 'concluídos'} no mês</p><p>Recebido no mês <b>${money(pro.month_received_cents)}</b></p><p>Comissão (${pro.commission_percent}%) <b>${money(pro.month_commission_cents)}</b></p>${!staffMode && pro.login_email ? `<p>Login: ${h(pro.login_email)}</p>` : ''}</div><div class="actions">${staffMode ? '' : `<button class="text-button" data-professional-edit="${h(pro.id)}">Editar</button>`}<button class="text-button" data-commission="${h(pro.id)}">Fechamento</button></div></article>`).join('')}</div>${staffMode ? '' : '<p class="fine-print">Percentuais de comissão provisórios para demonstração, até confirmar o combinado da casa. O login do barbeiro é o e-mail Google dele: ele entra e vê só a própria agenda e comissão.</p>'}</section>`;
}
function exceptionsSection(data) {
  const list = Array.isArray(data.schedule_exceptions) ? data.schedule_exceptions : [];
  const pros = Array.isArray(data.professionals) ? data.professionals : [];
  const nameOf = id => pros.find(pro => pro.id === id)?.name || 'Casa toda';
  const rows = list.map(e => `<div class="management-row"><div><strong>${h(dayLabel(e.date))} · ${e.professional_id ? h(nameOf(e.professional_id)) : 'Casa toda'}</strong><p>${e.closed ? 'Fechado o dia todo' : `Horário especial: ${h(e.open)} às ${h(e.close)}`}${e.reason ? ` · ${h(e.reason)}` : ''}</p></div>${staffMode ? '' : `<div class="actions"><button class="text-button" data-exception-edit="${h(e.id)}">Editar</button><button class="text-button danger" data-exception-delete="${h(e.id)}">Remover</button></div>`}</div>`).join('');
  return `<details class="panel" data-details-key="exceptions"><summary>Feriados e folgas (${list.length})</summary>${rows || '<p>Nenhum feriado ou folga programado. Horário normal valendo.</p>'}${staffMode ? '' : '<button type="button" class="button secondary" id="exception-new">+ Programar feriado ou folga</button>'}</details>`;
}
function servicesSection(data) {
  const list = Array.isArray(data.services) ? data.services : [];
  return `<details class="panel" data-details-key="services"><summary>Serviços e preços</summary>${list.map(sv => `<div class="management-row"><div><strong>${h(sv.name)}${sv.active === false ? ' · desativado' : ''}</strong><p>${sv.consultation ? 'Sob consulta' : `${sv.price_from ? 'a partir de ' : ''}${money(sv.price_cents)} · Reserva ${sv.reserved_minutes} min · Estimativa ${sv.expected_minutes} min`}</p></div>${staffMode ? '' : `<button class="text-button" data-service-edit="${sv.id}">Editar serviço</button>`}</div>`).join('')}${staffMode ? '' : '<button type="button" class="button secondary" id="service-new">+ Novo serviço</button>'}</details>`;
}
// Cartão do atendimento. Ativo (confirmado/pendente) ganha o gesto
// A+C: arrastar pra direita revela o fundo verde e conclui; o botão
// Concluir continua sendo o caminho principal.
const appointmentCard = a => {
  const inner = `<div class="admin-time">${h(timeLabel(a.start))}<small>${h(timeLabel(a.end))}</small></div><div class="appointment-info"><span class="badge ${h(a.status)}">${h(statusLabel[a.status])}</span><h2>${h(a.attendee)}</h2><p>${h(a.service_name)} · com <b>${h(a.professional_name || HOUSE.professionals[0].name)}</b> · ${h(formatPhone(a.phone))}</p><p>${money(a.price_cents)} · Recebido ${money(a.paid_cents)}${a.delay_minutes ? ` · Atraso ${a.delay_minutes} min` : ''}</p><div class="actions">${['confirmed', 'pending'].includes(a.status) ? `<button class="button secondary" data-admin="complete" data-id="${a.id}">Concluir</button><button class="text-button" data-admin="no_show" data-id="${a.id}">Marcar falta</button>${waButton(reminderLink(a), 'Lembrar no WhatsApp')}` : ''}${a.status === 'pending' ? `<button class="button secondary" data-admin="approve" data-id="${a.id}">Aprovar reserva</button><button class="text-button danger" data-admin="refuse" data-id="${a.id}">Recusar reserva</button>` : ''}${a.status !== 'cancelled' ? `<button class="button secondary" data-payment="${a.id}">Registrar pagamento</button>` : ''}${!staffMode && ['confirmed', 'pending'].includes(a.status) ? `<button class="text-button" data-delay="${a.id}">Informar atraso</button><button class="text-button" data-price="${a.id}">Ajustar valor</button>` : ''}${a.status !== 'cancelled' ? `<button class="text-button danger" data-admin="cancel" data-id="${a.id}">Cancelar</button>` : ''}</div></div>`;
  if (!canSwipeComplete(a.status)) return `<article class="admin-appointment">${inner}</article>`;
  return `<div class="swipe-wrap"><div class="swipe-bg" aria-hidden="true"><span>Concluir ✓</span></div><article class="admin-appointment swipe-card" data-swipe-complete="${a.id}">${inner}</article></div>`;
};

export async function renderAdmin(root, { api, services, today, ownerName, staffProfessional = null, refreshServices, onClientPreview, onLogout }, { silent = false } = {}) {
  staffMode = staffProfessional;
  day ||= today;
  if (!liveBaselineAt) { liveBaselineAt = Date.now(); persistLiveState(); }
  liveContext = { root, api, services, today, ownerName, staffProfessional, refreshServices, onClientPreview, onLogout };
  applyPanelTheme();
  startPanelLive();
  const request = ++version;
  const preservedBefore = root.querySelector('.admin-heading') ? { scrollY: window.scrollY, search: root.querySelector('#customer-search')?.value || '', searchFocused: document.activeElement?.id === 'customer-search', openDetails: Object.fromEntries([...root.querySelectorAll('details[data-details-key]')].map(d => [d.dataset.detailsKey, d.open])) } : null;
  if (!silent && !preservedBefore) root.innerHTML = '<p class="loading" role="status">Abrindo a agenda do barbeiro…</p>';
  const refresh = () => renderAdmin(root, { api, services, today, ownerName, staffProfessional, refreshServices, onClientPreview, onLogout });
  const soundState = soundButtonState();
  const topActions = `<div class="admin-top-actions"><button type="button" class="button secondary" id="panel-sound" aria-pressed="${soundState.enabled && soundState.unlocked}">${soundState.label}</button><button type="button" class="button secondary" id="panel-theme" aria-pressed="${darkEnabled(pref(THEME_KEY))}">${darkEnabled(pref(THEME_KEY)) ? 'Modo claro' : 'Modo escuro'}</button>${onClientPreview ? '<button type="button" class="button secondary" id="client-preview">Ver como cliente</button>' : ''}${onLogout ? '<button type="button" class="text-button danger" id="admin-logout">Sair</button>' : ''}</div>`;
  const bindTopActions = () => {
    const soundButton = root.querySelector('#panel-sound');
    if (soundButton) soundButton.onclick = async () => {
      const { enabled, unlocked } = soundButtonState();
      if (enabled && unlocked) {
        setPref(SOUND_KEY, 'off');
        updateSoundButton();
        return;
      }
      setPref(SOUND_KEY, 'on');
      const running = await alertSound.activate();
      updateSoundButton();
      if (!running) toast('Som ainda não destravou. Toque de novo em Ativar som e confira a chave do silencioso do iPhone.');
    };
    const themeButton = root.querySelector('#panel-theme');
    if (themeButton) themeButton.onclick = () => { const dark = !darkEnabled(pref(THEME_KEY)); setPref(THEME_KEY, dark ? 'dark' : 'light'); applyPanelTheme(); themeButton.textContent = dark ? 'Modo claro' : 'Modo escuro'; themeButton.setAttribute('aria-pressed', String(dark)); };
    const preview = root.querySelector('#client-preview'); if (preview) preview.onclick = () => onClientPreview();
    const logoutButton = root.querySelector('#admin-logout'); if (logoutButton) logoutButton.onclick = async () => { try { await onLogout(); } catch (e) { toast(e.message); } };
  };
  const nextCard = data => {
    if (day !== today) return '';
    const next = nextAppointment(data.appointments);
    if (!next) return '';
    try { if (sessionStorage.getItem('sf-next-dismissed') === next.id) return ''; } catch {}
    return `<section class="next-card" aria-label="Próximo atendimento"><button type="button" class="next-close" data-next-dismiss="${next.id}" aria-label="Fechar aviso do próximo atendimento">×</button><p class="eyebrow">PRÓXIMO ATENDIMENTO</p><strong class="next-hour">${h(timeLabel(next.start))}</strong><p class="next-who"><b>${h(next.attendee)}</b> · ${h(next.service_name)} com ${h(next.professional_name || HOUSE.professionals[0].name)} · ${money(next.price_cents)}</p><span class="next-pill">${h(countdownLabel(next))}</span><div class="next-actions"><button class="button" data-admin="complete" data-id="${next.id}">Concluir</button><button class="button secondary" data-admin="no_show" data-id="${next.id}">Marcar falta</button>${waButton(reminderLink(next), 'Lembrar no WhatsApp', 'wa-on-dark')}</div></section>`;
  };
  try {
    const data = await api('adminAgenda', { date: day }, silent ? { timeoutMs: PANEL_FETCH_TIMEOUT_MS } : {});
    if (request !== version || location.hash !== '#painel') return;
    let fresh = newBookings(data.appointments, { baselineAt: liveBaselineAt, alertedIds: liveAlerted });
    const increased = increasedWeekDays(liveWeek, data.week).filter(d => d !== day);
    const failedDays = [];
    for (const otherDay of increased) {
      try {
        const other = await api('adminAgenda', { date: otherDay }, silent ? { timeoutMs: PANEL_FETCH_TIMEOUT_MS } : {});
        fresh = fresh.concat(newBookings(other.appointments, { baselineAt: liveBaselineAt, alertedIds: liveAlerted }));
      } catch { failedDays.push(otherDay); }
    }
    liveWeek = mergeWeekBaseline(liveWeek, data.week, failedDays);
    fresh = fresh.filter((a, i) => fresh.findIndex(b => b.id === a.id) === i);
    if (fresh.length) {
      fresh.forEach(a => { liveAlerted.add(a.id); liveAlerts.push(a); });
      persistLiveState();
      void alertSound.play(); vibrateAlert();
    }
    const preserved = preservedBefore;
    const visibleAppointments = data.appointments.filter(a => professionalFilter === 'all' || (a.professional_id || 'diniz') === professionalFilter);
    const customersSection = staffMode ? '' : `<details class="panel" data-details-key="customers"><summary>Clientes</summary>${data.customers.length ? `<div class="customer-search"><input type="search" id="customer-search" placeholder="Buscar por nome ou telefone" aria-label="Buscar cliente por nome, telefone ou e-mail" autocomplete="off"><p class="customer-count" id="customer-count" role="status">${customerCount(data.customers.length, data.customers.length)}</p></div><div id="customer-list">${data.customers.map(customerRow).join('')}</div>` : '<p>Nenhum cliente cadastrado.</p>'}</details>`;
    root.innerHTML = `<div class="page-heading admin-heading"><div><p class="eyebrow">${staffMode ? 'MINHA AGENDA' : 'PAINEL DO BARBEIRO'}</p><h1 tabindex="-1">${h(greeting())}${ownerName ? `, ${h(ownerName)}` : ''}</h1><p class="subtitle">${h(dayLabel(day))} · ${h(HOUSE.displayName)}</p></div>${topActions}</div>${liveAlerts.length ? `<div class="live-alerts">${liveAlerts.map(a => `<section class="live-alert" role="status"><div><strong>Reserva nova</strong><p>${h(a.attendee)} · ${h(a.service_name)} com ${h(a.professional_name || HOUSE.professionals[0].name)} · ${h(dayLabel(a.start.slice(0, 10)))} às ${h(timeLabel(a.start))}</p></div><button type="button" class="live-alert-close" data-live-dismiss="${h(a.id)}" aria-label="Fechar aviso de reserva nova">×</button></section>`).join('')}</div>` : ''}${!staffMode && panelSeason(today).billsFirst ? financeSection(data.finance, today) : ''}${professionalsSection(data)}${nextCard(data)}${weekStrip(data.week, day, today)}${weekChart(data.week, day, today)}<div class="admin-toolbar"><label>Dia da agenda<input type="date" id="admin-date" value="${day}"></label><button class="button" id="manual">Novo atendimento</button>${staffMode ? '' : '<button class="button secondary" id="block">Bloquear período</button><button class="button secondary" id="backup">Exportar backup</button><button class="button secondary" id="restore">Restaurar backup</button>'}</div><div class="metrics"><article><span>Recebido no dia</span><strong>${money(data.received_cents)}</strong><small>Movimentos pela data do pagamento</small>${dayMethods(data.day_by_method)}</article><article><span>A receber</span><strong>${money(data.due_cents)}</strong><small>Atendimentos concluídos deste dia</small></article><article><span>Atendimentos</span><strong>${data.appointments.filter(a => a.status !== 'cancelled').length}</strong><small>Reservas ativas e atendimentos do dia</small></article></div>${staffMode ? '' : monthSection(data.month, data.finance)}${!staffMode && !panelSeason(today).billsFirst ? financeSection(data.finance, today) : ''}<p id="admin-error" class="error" role="alert"></p><div class="admin-list">${visibleAppointments.length ? visibleAppointments.map(appointmentCard).join('') : '<div class="empty"><span>' + icon('calendar') + '</span><h2>Agenda livre por aqui.</h2><p>As reservas deste dia aparecem aqui.</p></div>'}</div>${data.blocks.length ? `<section class="panel"><h2>Períodos bloqueados</h2>${data.blocks.map(b => `<div class="management-row"><div><strong>${h(timeLabel(b.start))}–${h(timeLabel(b.end))}</strong><p>${h(b.reason)}</p></div>${staffMode ? '' : `<button class="text-button" data-unblock="${b.id}">Liberar</button>`}</div>`).join('')}</section>` : ''}${data.requests.length ? `<section class="panel"><h2>Pedidos de alteração</h2>${data.requests.map(r => `<div class="management-row"><div><strong>${h(r.appointment.attendee)}</strong><p>${r.action === 'cancel' ? 'Cancelar atendimento' : `Remarcar para ${h(dayLabel(r.start.slice(0, 10)))} às ${h(timeLabel(r.start))}`}</p></div><div class="actions"><button class="button secondary" data-decide="${r.id}" data-approve="true">Aprovar pedido</button><button class="text-button danger" data-decide="${r.id}" data-approve="false">Recusar pedido</button></div></div>`).join('')}</section>` : ''}${servicesSection(data)}${exceptionsSection(data)}${staffMode ? '' : awaySection(data.away_customers)}${customersSection}`;
    bindTopActions();
    root.querySelectorAll('[data-professional-filter]').forEach(el => el.onclick = () => { professionalFilter = el.dataset.professionalFilter; refresh(); });
    root.querySelectorAll('[data-live-dismiss]').forEach(el => el.onclick = () => { liveAlerts = liveAlerts.filter(a => a.id !== el.dataset.liveDismiss); el.closest('.live-alert')?.remove(); });
    if (preserved) {
      const searchInput = root.querySelector('#customer-search');
      if (searchInput && preserved.search) searchInput.value = preserved.search;
      root.querySelectorAll('details[data-details-key]').forEach(d => { if (d.dataset.detailsKey in preserved.openDetails) d.open = preserved.openDetails[d.dataset.detailsKey]; });
      window.scrollTo(0, preserved.scrollY);
      if (preserved.searchFocused && searchInput) searchInput.focus({ preventScroll: true });
    }
    const dismissNext = root.querySelector('[data-next-dismiss]');
    if (dismissNext) dismissNext.onclick = () => { try { sessionStorage.setItem('sf-next-dismissed', dismissNext.dataset.nextDismiss); } catch {} dismissNext.closest('.next-card')?.remove(); };
    const act = async (action, values) => { await api(action, values); toast('Agenda atualizada.'); await refresh(); };
    const guarded = (selector, fn) => root.querySelectorAll(selector).forEach(el => el.onclick = async () => {
      if (el.disabled) return; el.disabled = true;
      try { await fn(el); } catch (e) { const error = root.querySelector('#admin-error'); if (error) error.textContent = e.message; }
      finally { if (el.isConnected) el.disabled = false; }
    });
    const showUndo = a => {
      undoComplete = { id: a.id, canUndo: canUndoComplete(a) };
      clearTimeout(undoTimer);
      undoTimer = setTimeout(() => { undoComplete = null; root.querySelector('.undo-bar')?.remove(); }, UNDO_MS);
    };
    const completeWithUndo = async a => {
      if (new Date(a.start).getTime() > Date.now()) {
        modal('Concluir atendimento futuro?', `<p>${h(a.attendee)} · ${h(a.service_name)} com ${h(a.professional_name || HOUSE.professionals[0].name)}</p><p>Esse atendimento está marcado para ${h(dayLabel(a.start.slice(0, 10)))} às ${h(timeLabel(a.start))}, ainda no futuro. Quer concluir mesmo assim?</p><button class="button" type="submit">Concluir mesmo assim</button>`, async () => { await api('adminChange', { id: a.id, action: 'complete' }); showUndo(a); toast('Atendimento concluído.'); await refresh(); });
        return;
      }
      await api('adminChange', { id: a.id, action: 'complete' });
      showUndo(a);
      await refresh();
    };
    const undoButton = root.querySelector('#undo-complete');
    if (undoButton) undoButton.onclick = async () => {
      if (undoButton.disabled || !undoComplete) return;
      undoButton.disabled = true;
      try {
        await api('adminChange', { id: undoComplete.id, action: 'reopen' });
        undoComplete = null; clearTimeout(undoTimer);
        toast('Conclusão desfeita.');
        await refresh();
      } catch (e) {
        undoComplete = null; clearTimeout(undoTimer);
        root.querySelector('.undo-bar')?.remove();
        const error = root.querySelector('#admin-error'); if (error) error.textContent = e.message;
      }
    };
    // Gesto A+C nos cartões ativos (toque e mouse). Começar em botão,
    // link ou campo não arrasta; rolagem vertical cancela o gesto.
    root.querySelectorAll('[data-swipe-complete]').forEach(card => {
      const a = data.appointments.find(x => x.id === card.dataset.swipeComplete);
      if (!a) return;
      let startX = 0, startY = 0, tracking = false, dragging = false, width = 0;
      const wrap = card.closest('.swipe-wrap');
      const reset = () => {
        card.classList.remove('dragging');
        card.classList.add('swipe-return');
        card.style.transform = '';
        wrap?.style.setProperty('--swipe-progress', '0');
        setTimeout(() => card.classList.remove('swipe-return'), 260);
      };
      card.addEventListener('pointerdown', e => {
        if ((e.pointerType === 'mouse' && e.button !== 0) || e.target.closest('button, a, input, select, textarea, label')) return;
        startX = e.clientX; startY = e.clientY; tracking = true; dragging = false;
        width = card.getBoundingClientRect().width;
      });
      card.addEventListener('pointermove', e => {
        if (!tracking) return;
        const dx = e.clientX - startX, dy = e.clientY - startY;
        if (!dragging) {
          if (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) { tracking = false; return; }
          if (!isHorizontalSwipe(dx, dy)) return;
          dragging = true;
          card.classList.add('dragging');
          card.dataset.draggingSince = String(Date.now());
          try { card.setPointerCapture(e.pointerId); } catch {}
        }
        const offset = swipeOffset(dx, width);
        card.style.transform = `translateX(${offset}px)`;
        wrap?.style.setProperty('--swipe-progress', String(Math.min(1, offset / Math.max(1, width * 0.4))));
      });
      const finish = async e => {
        if (!tracking) return;
        tracking = false;
        if (!dragging) return;
        dragging = false;
        const dx = e.clientX - startX;
        // O clique que nasce do arrasto não pode apertar botão nenhum.
        card.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); }, { capture: true, once: true });
        if (!shouldCompleteSwipe(dx, width)) { reset(); return; }
        card.classList.remove('dragging');
        card.classList.add('swipe-return');
        card.style.transform = `translateX(${Math.round(width * 0.65)}px)`;
        try { await completeWithUndo(a); }
        catch (err) {
          reset();
          const error = root.querySelector('#admin-error'); if (error) error.textContent = err.message;
        }
      };
      card.addEventListener('pointerup', finish);
      card.addEventListener('pointercancel', () => { tracking = false; if (dragging) { dragging = false; reset(); } });
    });
    root.querySelector('#admin-date').onchange = e => { day = e.target.value; if (day) refresh(); };
    root.querySelectorAll('[data-week-day]').forEach(el => el.onclick = () => { if (el.dataset.weekDay !== day) { day = el.dataset.weekDay; refresh(); } });
    guarded('[data-admin]', el => {
      const a = data.appointments.find(a => a.id === el.dataset.id), action = el.dataset.admin;
      if (['cancel', 'refuse', 'no_show'].includes(action)) {
        modal(action === 'no_show' ? 'Registrar falta neste atendimento?' : 'Cancelar este agendamento?', `<p>${h(a.attendee)} · ${h(a.service_name)} com ${h(a.professional_name || HOUSE.professionals[0].name)} · ${h(timeLabel(a.start))}</p><button class="button danger-fill" type="submit">${action === 'no_show' ? 'Registrar falta' : 'Cancelar agendamento'}</button>`, () => act('adminChange', { id: a.id, action }));
      } else if (action === 'complete') return completeWithUndo(a);
      else return act('adminChange', { id: a.id, action });
    });
    guarded('[data-payment]', el => {
      const a = data.appointments.find(a => a.id === el.dataset.payment);
      if (!paymentKeys.has(a.id)) paymentKeys.set(a.id, crypto.randomUUID());
      const key = paymentKeys.get(a.id);
      modal('Registrar movimento financeiro', `<p>${h(a.attendee)} · ${h(a.service_name)}</p><p>Recebido: ${money(a.paid_cents)} · Valor combinado: ${money(a.price_cents)}</p><div class="form-stack"><label>Valor em reais<input name="amount" type="number" step="0.01" min="-100000" max="100000" required placeholder="0,00"></label><label>Forma de pagamento<select name="method">${methods}</select></label><label>Motivo (obrigatório para devolução)<input name="reason" maxlength="200" placeholder="Ex.: devolução parcial"></label><p class="field-note">Para devolver, informe um valor negativo. Concluir o atendimento não registra pagamento.</p><button class="button" type="submit">Registrar movimento</button></div>`, async values => { await act('payment', { id: a.id, amount: cents(values.get('amount')), method: values.get('method'), reason: values.get('reason'), request_key: key }); paymentKeys.delete(a.id); });
    });
    guarded('[data-delay]', el => {
      modal('Informar atraso', '<label>Atraso estimado em minutos<input type="number" name="minutes" min="0" max="240" required></label><button class="button" type="submit">Salvar atraso</button>', values => act('adminChange', { id: el.dataset.delay, action: 'delay', minutes: Number(values.get('minutes')) }));
    });
    guarded('[data-price]', el => {
      const a = data.appointments.find(a => a.id === el.dataset.price);
      modal('Ajustar valor do atendimento', `<label>Valor combinado em reais<input type="number" name="price" min="0" max="100000" step="0.01" value="${a.price_cents / 100}" required></label><p>O histórico dos pagamentos será mantido.</p><button class="button" type="submit">Salvar valor</button>`, values => act('adminChange', { id: a.id, action: 'price', price_cents: cents(values.get('price')) }));
    });
    guarded('#manual', () => {
      // Novo atendimento simplificado (opção 1 + 5): serviço com preço da
      // tabela, dia pelo botão de calendário, horários livres tocáveis e
      // aviso com confirmação quando o dia já passou. Valor/duração só
      // aparecem para serviço sob consulta.
      let key = crypto.randomUUID();
      const catalog = services.filter(sv => sv.active !== false);
      const state = { professionalId: staffMode?.id || (professionalFilter === 'all' ? (data.professionals.find(pro => pro.active !== false)?.id || HOUSE.professionals[0].id) : professionalFilter), serviceId: catalog[0]?.id, day, time: '', custom: false, pastConfirmedFor: null, slotsToken: 0 };
      const serviceOf = () => catalog.find(sv => sv.id === state.serviceId);
      const dayText = value => `${new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`))}, ${dayLabel(value)}`;
      modal('Novo atendimento', `<div class="form-stack manual-form"><label>Nome de quem será atendido<input name="attendee" minlength="2" maxlength="120" required autocomplete="off"></label><label>Telefone com DDD<input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="15" placeholder="(35) 99999-9999" required></label><fieldset class="manual-group"><legend>Barbeiro</legend><div class="professional-picker">${(data.professionals||[]).filter(pro => pro.active !== false).map(pro=>`<button type="button" class="professional-card ${state.professionalId===pro.id?'selected':''}" data-manual-professional="${h(pro.id)}" aria-pressed="${state.professionalId===pro.id}"><span class="professional-initial">${h(pro.name.slice(0,1))}</span><span><strong>${h(pro.name)}</strong><small>Barbeiro</small></span></button>`).join('')}</div></fieldset><fieldset class="manual-group"><legend>Serviço</legend><div class="manual-services">${catalog.map(sv => `<button type="button" class="manual-service" data-manual-service="${sv.id}" aria-pressed="${sv.id === state.serviceId}"><span class="manual-service-name">${h(sv.name)}<small>${sv.consultation ? 'valor combinado na hora' : `${sv.reserved_minutes} min reservados`}</small></span><strong>${sv.consultation ? 'sob consulta' : money(sv.price_cents)}</strong></button>`).join('')}</div></fieldset><div id="manual-consultation" hidden><p class="field-note">Serviço sob consulta: informe o valor e a duração combinados.</p><div class="manual-consultation-fields"><label>Valor combinado, em reais<input name="price" type="number" min="0" max="100000" step="0.01" inputmode="decimal"></label><label>Duração combinada, em minutos<input name="duration" type="number" min="15" max="480" step="15" inputmode="numeric"></label></div></div><div class="manual-group"><span class="manual-legend">Dia</span><label class="date-button manual-date"><span class="date-button-face">${icon('calendar')}<span id="manual-day-label">${h(dayText(state.day))}</span><span class="date-button-chevron" aria-hidden="true">${icon('back')}</span></span><input type="date" id="manual-date" aria-label="Escolher o dia" value="${state.day}"></label><div id="manual-past-warning"></div></div><div class="manual-group"><span class="manual-legend" id="manual-slots-legend">Horários livres</span><div id="manual-slots" aria-live="polite"></div><button type="button" class="text-button manual-custom-toggle" id="manual-custom-toggle" aria-expanded="false">Outro horário</button><label id="manual-custom" hidden>Horário do encaixe<input type="time" id="manual-custom-time" step="1800"></label></div><button class="button manual-submit" type="submit" id="manual-submit">${h(manualSubmitLabel(serviceOf()))}</button></div>`, values => {
        const service = serviceOf();
        if (!service) throw new Error('Escolha um serviço.');
        if (isPastDay(state.day, today) && state.pastConfirmedFor !== state.day) throw new Error('Esse dia já passou. Confirme no aviso para registrar mesmo assim, ou volte e troque o dia.');
        const time = state.custom ? document.querySelector('#manual-custom-time')?.value : state.time;
        if (!/^\d{2}:\d{2}$/.test(time || '')) throw new Error('Escolha um horário.');
        const consultation = consultationFieldsVisible(service);
        const priceCents = consultation ? cents(values.get('price')) : undefined;
        const duration = consultation ? Number(values.get('duration')) : undefined;
        if (consultation && (!priceCents || !duration)) throw new Error('Informe o valor e a duração combinados para esse serviço.');
        return act('adminReserve', { attendee: values.get('attendee'), phone: values.get('phone'), service_id: service.id, professional_id: state.professionalId, start: `${state.day}T${time}:00-03:00`, price_cents: priceCents, duration, request_key: key });
      });
      const dialog = document.querySelector('#dialog');
      attachPhoneMask(dialog.querySelector('input[name="phone"]'));
      const submit = dialog.querySelector('#manual-submit');
      const priceInput = dialog.querySelector('input[name="price"]');
      const refreshSubmit = () => {
        submit.textContent = manualSubmitLabel(serviceOf(), priceInput?.value ? cents(priceInput.value) : undefined);
        submit.disabled = isPastDay(state.day, today) && state.pastConfirmedFor !== state.day;
      };
      const renderWarning = () => {
        const warning = pastDayWarning(state.day, today);
        const box = dialog.querySelector('#manual-past-warning');
        if (!warning || state.pastConfirmedFor === state.day) { box.innerHTML = ''; refreshSubmit(); return; }
        box.innerHTML = `<div class="manual-past" role="alertdialog" aria-label="${h(warning.title)}"><strong>${h(warning.title)}</strong><p>${h(warning.text)}</p><div class="manual-past-actions"><button type="button" class="button secondary" id="manual-past-back">${h(warning.backLabel)}</button><button type="button" class="button" id="manual-past-confirm">${h(warning.confirmLabel)}</button></div></div>`;
        box.querySelector('#manual-past-back').onclick = () => {
          state.day = today; state.time = ''; state.pastConfirmedFor = null; key = crypto.randomUUID();
          dialog.querySelector('#manual-date').value = today;
          dialog.querySelector('#manual-day-label').textContent = dayText(today);
          renderWarning(); loadManualSlots();
          dialog.querySelector('#manual-date').focus();
        };
        box.querySelector('#manual-past-confirm').onclick = () => { state.pastConfirmedFor = state.day; renderWarning(); submit.focus(); };
        refreshSubmit();
      };
      const renderSlots = times => {
        const box = dialog.querySelector('#manual-slots');
        const groups = groupTimes(times);
        dialog.querySelector('#manual-slots-legend').textContent = isPastDay(state.day, today) ? 'Horário do atendimento' : 'Horários livres';
        if (!groups.length) {
          box.innerHTML = '<p class="manual-slots-empty">Nenhum horário livre nesse dia. Troque o dia ou use “Outro horário” para encaixar.</p>';
          return;
        }
        box.innerHTML = groups.map(group => `<h3 class="period">${icon(group.label === 'Manhã' ? 'sun' : 'afternoon')}<span>${group.label}</span><small>${group.times.length} ${group.times.length === 1 ? 'horário' : 'horários'}</small></h3><div class="slots manual-slots">${group.times.map(t => `<button type="button" class="slot${!state.custom && t === state.time ? ' selected' : ''}" data-manual-time="${t}" aria-pressed="${!state.custom && t === state.time}">${t}</button>`).join('')}</div>`).join('');
        box.querySelectorAll('[data-manual-time]').forEach(el => el.onclick = () => {
          state.time = el.dataset.manualTime; state.custom = false; key = crypto.randomUUID();
          box.querySelectorAll('[data-manual-time]').forEach(other => { const on = other === el; other.classList.toggle('selected', on); other.setAttribute('aria-pressed', String(on)); });
        });
      };
      const loadManualSlots = async () => {
        const service = serviceOf();
        const token = ++state.slotsToken;
        // Dia passado e sob consulta: a disponibilidade não lista (passado
        // não é reservável online; sob consulta não tem duração fixa), então
        // mostra a grade e o servidor valida choque, almoço e bloqueio.
        if (!service || service.consultation || isPastDay(state.day, today)) {
          // Sob consulta hoje: só horários que ainda vêm (anotação de hoje
          // cedo continua possível pelo "Outro horário").
          const nowTime = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
          const times = gridTimes(state.day, service?.reserved_minutes || 40).filter(t => state.day !== today || isPastDay(state.day, today) || t > nowTime);
          renderSlots(times); return;
        }
        dialog.querySelector('#manual-slots').innerHTML = '<p class="manual-slots-empty" role="status">Buscando horários livres…</p>';
        try {
          const result = await api('availability', { date: state.day, service_id: service.id, professional_id: state.professionalId });
          if (token !== state.slotsToken || !dialog.open) return;
          const times = result.slots.map(slot => slot.time);
          if (state.time && !times.includes(state.time)) state.time = '';
          renderSlots(times);
        } catch (e) {
          if (token !== state.slotsToken || !dialog.open) return;
          dialog.querySelector('#manual-slots').innerHTML = `<p class="manual-slots-empty">${h(e.message)}</p>`;
        }
      };
      dialog.querySelectorAll('[data-manual-professional]').forEach(el => el.onclick = () => {
        state.professionalId = el.dataset.manualProfessional; state.time = ''; key = crypto.randomUUID();
        dialog.querySelectorAll('[data-manual-professional]').forEach(other => { other.classList.toggle('selected', other === el); other.setAttribute('aria-pressed', String(other === el)); });
        loadManualSlots();
      });
      dialog.querySelectorAll('[data-manual-service]').forEach(el => el.onclick = () => {
        state.serviceId = Number(el.dataset.manualService); state.time = ''; key = crypto.randomUUID();
        dialog.querySelectorAll('[data-manual-service]').forEach(other => other.setAttribute('aria-pressed', String(other === el)));
        dialog.querySelector('#manual-consultation').hidden = !consultationFieldsVisible(serviceOf());
        refreshSubmit(); loadManualSlots();
      });
      const dateInput = dialog.querySelector('#manual-date');
      dateInput.onchange = () => {
        if (!dateInput.value) return;
        state.day = dateInput.value; state.time = ''; key = crypto.randomUUID();
        dialog.querySelector('#manual-day-label').textContent = dayText(state.day);
        renderWarning(); loadManualSlots();
      };
      dateInput.onclick = () => { if (typeof dateInput.showPicker === 'function') { try { dateInput.showPicker(); } catch { dateInput.focus(); } } };
      const customToggle = dialog.querySelector('#manual-custom-toggle');
      customToggle.onclick = () => {
        state.custom = !state.custom; key = crypto.randomUUID();
        dialog.querySelector('#manual-custom').hidden = !state.custom;
        customToggle.setAttribute('aria-expanded', String(state.custom));
        customToggle.textContent = state.custom ? 'Voltar aos horários livres' : 'Outro horário';
        if (state.custom) dialog.querySelector('#manual-custom-time').focus();
        loadManualSlots();
      };
      priceInput.addEventListener('input', refreshSubmit);
      renderWarning();
      loadManualSlots();
    });
    const professionalForm = pro => {
      modal(pro ? `Editar ${pro.name}` : 'Novo barbeiro', `<div class="form-stack"><label>Nome<input name="name" value="${h(pro?.name || '')}" required maxlength="120"></label><label>Comissão sobre o recebido, em %<input name="commission_percent" type="number" min="0" max="100" step="1" value="${pro?.commission_percent ?? 50}" required></label><label>E-mail Google do barbeiro (login dele)<input name="login_email" type="email" value="${h(pro?.login_email || '')}" placeholder="barbeiro@gmail.com" autocomplete="off"></label><p class="field-note">Com o e-mail cadastrado, ele entra com a conta Google dele e vê só a própria agenda e a própria comissão. Deixe vazio para não dar login.</p><label class="checkbox"><input name="active" type="checkbox"${pro?.active === false ? '' : ' checked'}> Barbeiro ativo (aparece para agendar)</label><button class="button" type="submit">Salvar barbeiro</button></div>`, values => act('adminProfessionalSave', { id: pro?.id, name: values.get('name'), commission_percent: Number(values.get('commission_percent')), login_email: values.get('login_email'), active: values.get('active') === 'on' }));
    };
    guarded('#professional-new', () => professionalForm(null));
    guarded('[data-professional-edit]', el => professionalForm((data.professionals || []).find(x => x.id === el.dataset.professionalEdit)));
    const commissionForm = async proId => {
      const pro = (data.professionals || []).find(x => x.id === proId);
      const monthStart = `${today.slice(0, 7)}-01`;
      let report = null;
      const load = async (from, to) => { report = (await api('adminCommission', { professional_id: proId, from, to })).report; };
      await load(monthStart, today);
      const renderReport = () => {
        const box = document.querySelector('#commission-report');
        if (!box || !report) return;
        const pays = (report.payments || []).filter(x => x.from === report.from && x.to === report.to);
        box.innerHTML = `<div class="month-metrics"><article><span>Recebido</span><strong>${money(report.received_cents)}</strong></article><article><span>Comissão (${report.professional.commission_percent}%)</span><strong>${money(report.commission_cents)}</strong></article><article><span>Já pago</span><strong>${money(report.paid_cents)}</strong></article><article><span>Saldo</span><strong>${money(report.balance_cents)}</strong></article></div>${report.entries.length ? `<details class="finance-expenses"><summary>Lançamentos (${report.entries.length})</summary>${report.entries.map(e => `<div class="management-row"><div><strong>${h(e.attendee)}</strong><p>${h(dayLabel(e.received_date))} · ${h(e.service_name)} · recebido ${money(e.received_cents)}</p></div><strong>${money(e.commission_cents)}</strong></div>`).join('')}</details>` : '<p>Nenhum recebimento no período.</p>'}${pays.length ? pays.map(x => `<div class="management-row"><div><strong>Pagamento registrado</strong><p>${h(dayLabel(x.date))} · ${h(methodLabels[x.method] || x.method)}${x.note ? ` · ${h(x.note)}` : ''}</p></div><div class="actions"><strong>${money(x.amount_cents)}</strong>${staffMode ? '' : `<button type="button" class="text-button danger" data-commission-pay-delete="${h(x.id)}">Excluir</button>`}</div></div>`).join('') : ''}`;
        box.querySelectorAll('[data-commission-pay-delete]').forEach(el => el.onclick = async () => {
          await api('adminCommissionPaymentDelete', { id: el.dataset.commissionPayDelete });
          await load(report.from, report.to); renderReport(); toast('Pagamento de comissão excluído.');
        });
        const amount = document.querySelector('input[name="pay_amount"]');
        if (amount && report.balance_cents > 0) amount.value = String(report.balance_cents / 100).replace('.', ',');
      };
      modal(`Fechamento de ${pro?.name || 'comissão'}`, `<div class="form-stack"><div class="manual-consultation-fields"><label>De<input type="date" name="from" value="${monthStart}" required></label><label>Até<input type="date" name="to" value="${today}" required></label></div><button type="button" class="button secondary" id="commission-load">Ver período</button><div id="commission-report"></div><button type="button" class="button secondary" id="commission-pdf">Exportar PDF do fechamento</button>${staffMode ? '' : `<div class="form-stack"><h3>Registrar pagamento da comissão</h3><label>Valor em reais<input name="pay_amount" type="text" inputmode="decimal" placeholder="0,00"></label><label>Forma<select name="pay_method">${methods}</select></label><label>Data do pagamento<input type="date" name="pay_date" value="${today}"></label><label>Observação (opcional)<input name="pay_note" maxlength="200"></label><p class="field-note">O pagamento entra como gasto de comissão na gestão.</p></div><button class="button" type="submit">Registrar pagamento</button>`}</div>`, async values => {
        if (staffMode) return;
        const result = await api('adminCommissionPay', { professional_id: proId, from: values.get('from'), to: values.get('to'), amount_cents: cents(values.get('pay_amount')), method: values.get('pay_method'), date: values.get('pay_date'), note: values.get('pay_note') });
        toast(result.message || 'Comissão paga.');
        await refresh();
      });
      const dialog = document.querySelector('#dialog');
      renderReport();
      dialog.querySelector('#commission-load').onclick = async () => {
        try { await load(dialog.querySelector('input[name="from"]').value, dialog.querySelector('input[name="to"]').value); renderReport(); }
        catch (e) { toast(e.message); }
      };
      dialog.querySelector('#commission-pdf').onclick = () => {
        const bytes = commissionPdfBytes(report);
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        const link = document.createElement('a'); link.href = url; link.download = `comissao-${report.professional.id}-${report.from}-a-${report.to}.pdf`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast('PDF do fechamento gerado.');
      };
    };
    guarded('[data-commission]', el => commissionForm(el.dataset.commission));
    const exceptionForm = exception => {
      const pros = (data.professionals || []).filter(pro => pro.active !== false);
      modal(exception ? 'Editar feriado ou folga' : 'Programar feriado ou folga', `<div class="form-stack"><label>Dia<input type="date" name="date" value="${exception?.date || today}" required></label><label>Para quem<select name="professional_id"><option value="">Casa toda</option>${pros.map(pro => `<option value="${h(pro.id)}"${exception?.professional_id === pro.id ? ' selected' : ''}>Só ${h(pro.name)}</option>`).join('')}</select></label><label class="checkbox"><input name="closed" type="checkbox"${exception?.closed === false ? '' : ' checked'}> Fechado o dia todo</label><div class="manual-consultation-fields" id="exception-hours"><label>Abre às<input type="time" name="open" step="1800" value="${exception?.open || '09:00'}"></label><label>Fecha às<input type="time" name="close" step="1800" value="${exception?.close || '13:00'}"></label></div><label>Motivo (opcional)<input name="reason" maxlength="120" placeholder="Ex.: feriado, folga" value="${h(exception?.reason || '')}"></label><button class="button" type="submit">Salvar</button></div>`, values => act('adminExceptionSave', { id: exception?.id, date: values.get('date'), professional_id: values.get('professional_id') || null, closed: values.get('closed') === 'on', open: values.get('open'), close: values.get('close'), reason: values.get('reason') }));
      const dialog = document.querySelector('#dialog');
      const closedInput = dialog.querySelector('input[name="closed"]');
      const sync = () => { dialog.querySelector('#exception-hours').hidden = closedInput.checked; };
      closedInput.addEventListener('change', sync); sync();
    };
    guarded('#exception-new', () => exceptionForm(null));
    guarded('[data-exception-edit]', el => exceptionForm((data.schedule_exceptions || []).find(e => e.id === el.dataset.exceptionEdit)));
    guarded('[data-exception-delete]', el => modal('Remover esta exceção?', '<p>O horário normal volta a valer nesse dia.</p><button class="button danger-fill" type="submit">Remover exceção</button>', () => act('adminExceptionDelete', { id: el.dataset.exceptionDelete })));
    const serviceForm = sv => {
      modal(sv ? `Editar ${sv.name}` : 'Novo serviço', `<div class="form-stack"><label>Nome<input name="name" value="${h(sv?.name || '')}" required maxlength="120"></label><label class="checkbox"><input name="consultation" type="checkbox"${sv?.consultation ? ' checked' : ''}> Sob consulta (valor combinado na hora)</label><div id="service-fields"><label>Preço em reais<input name="price" type="text" inputmode="decimal" value="${sv?.price_cents != null ? String(sv.price_cents / 100).replace('.', ',') : ''}" placeholder="35"></label><label class="checkbox"><input name="price_from" type="checkbox"${sv?.price_from ? ' checked' : ''}> Preço é “a partir de”</label><div class="manual-consultation-fields"><label>Tempo reservado (min)<input name="reserved" type="number" min="5" max="480" step="5" value="${sv?.reserved_minutes || 40}"></label><label>Duração estimada (min)<input name="expected" type="number" min="5" max="480" step="5" value="${sv?.expected_minutes || 40}"></label></div></div><label class="checkbox"><input name="active" type="checkbox"${sv?.active === false ? '' : ' checked'}> Serviço ativo (aparece para agendar)</label><button class="button" type="submit">Salvar serviço</button></div>`, async values => {
        await api('adminServiceSave', { id: sv?.id, name: values.get('name'), consultation: values.get('consultation') === 'on', price_cents: cents(values.get('price')), price_from: values.get('price_from') === 'on', reserved_minutes: Number(values.get('reserved')), expected_minutes: Number(values.get('expected')), active: values.get('active') === 'on' });
        await refreshServices(); services = (await api('services')).services;
        toast('Serviço salvo.'); await refresh();
      });
      const dialog = document.querySelector('#dialog');
      const consultationInput = dialog.querySelector('input[name="consultation"]');
      const sync = () => { dialog.querySelector('#service-fields').hidden = consultationInput.checked; };
      consultationInput.addEventListener('change', sync); sync();
    };
    guarded('#service-new', () => serviceForm(null));
    guarded('[data-service-edit]', el => serviceForm((data.services || []).find(sv => sv.id === Number(el.dataset.serviceEdit))));
    guarded('#restore', () => {
      modal('Restaurar backup', `<div class="form-stack"><p><strong>Isso substitui todos os dados atuais</strong> pelos do arquivo: agenda, clientes, pagamentos, gastos e equipe. Não tem volta, então exporte um backup antes se tiver dúvida.</p><label>Arquivo de backup (.json)<input type="file" name="backup_file" accept="application/json,.json" required></label><label>Para confirmar, digite o nome da barbearia<input name="confirm_name" autocomplete="off" required placeholder="${h(HOUSE.name)}"></label><button class="button danger-fill" type="submit">Restaurar e substituir tudo</button></div>`, async values => {
        if ((values.get('confirm_name') || '').trim().toLowerCase() !== HOUSE.name.toLowerCase()) throw new Error(`Digite ${HOUSE.name} para confirmar a restauração.`);
        const file = values.get('backup_file');
        if (!file || !file.size) throw new Error('Escolha o arquivo de backup.');
        if (file.size > 1048576) throw new Error('Arquivo maior que 1 MB: não é um backup desta agenda.');
        let backup;
        try { backup = JSON.parse(await file.text()); } catch { throw new Error('Arquivo inválido: não é um backup em JSON.'); }
        const result = await api('restore', { backup, confirm: true });
        toast(result.message || 'Backup restaurado.');
        await refreshServices(); services = (await api('services')).services;
        await refresh();
      });
    });
    guarded('#block', () => modal('Bloquear um período', `<div class="form-stack"><label>Início<input name="start" type="datetime-local" value="${day}T09:00" required></label><label>Fim<input name="end" type="datetime-local" value="${day}T10:00" required></label><label>Motivo<input name="reason" required minlength="2" maxlength="120"></label><button class="button" type="submit">Bloquear período</button></div>`, values => act('block', { start: `${values.get('start')}:00-03:00`, end: `${values.get('end')}:00-03:00`, reason: values.get('reason') })));

    const expenseForm = expense => {
      // Lançamento mais rápido que a memória: tocar na categoria,
      // digitar o valor, salvar. Data é hoje; o resto fica discreto.
      const selected = expense?.category && EXPENSE_CATEGORY_BUTTONS.includes(expense.category) ? expense.category : '';
      const chips = EXPENSE_CATEGORY_BUTTONS.map(value => `<button type="button" class="expense-chip${value === selected ? ' selected' : ''}" data-expense-category="${value}" aria-pressed="${value === selected}">${EXPENSE_CATEGORY_LABELS[value]}</button>`).join('');
      const dueDay = expense?.recurring ? Number(expense.date.slice(8)) : 10;
      modal(expense ? 'Editar gasto' : 'Lançar gasto', `<div class="form-stack expense-quick"><div class="expense-chips" role="group" aria-label="Categoria do gasto">${chips}</div><input type="hidden" name="category" value="${selected}"><label class="expense-amount">Valor<input name="amount" type="text" inputmode="decimal" autocomplete="off" required placeholder="40" value="${expense ? String(expense.amount_cents / 100).replace('.', ',') : ''}"><small>em reais, ex.: 40 ou 40,50</small></label><details class="expense-more"><summary>Data, observação e conta fixa</summary><div class="form-stack"><label>Data<input name="date" type="date" required value="${expense?.date || today}"></label><label>Observação (opcional)<input name="note" maxlength="200" placeholder="Ex.: caixa de navalhas" value="${h(expense?.note || '')}"></label><label class="checkbox"><input name="recurring" type="checkbox"${expense?.recurring ? ' checked' : ''}> Conta fixa, repete todo mês</label><label class="due-day" hidden>Vence todo dia<input name="due_day" type="number" min="1" max="31" value="${dueDay}"></label><p class="field-note">Conta fixa avisa 5 dias antes de vencer e só sai do aviso quando marcar paga. Data futura vira compromisso.</p></div></details><button class="button expense-save" type="submit">${expense ? 'Salvar gasto' : 'Salvar gasto'}</button></div>`, async values => {
        if (!values.get('category')) throw new Error('Escolha a categoria do gasto.');
        const recurring = values.get('recurring') === 'on';
        let date = values.get('date');
        if (recurring && !expense) {
          // Fixo novo nasce no próximo vencimento (ex.: dia 10).
          const wanted = Math.min(31, Math.max(1, Number(values.get('due_day')) || 10));
          const [y, m] = today.split('-').map(Number);
          const make = (yy, mm) => `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(wanted, new Date(Date.UTC(yy, mm, 0)).getUTCDate())).padStart(2, '0')}`;
          date = make(y, m) >= today ? make(y, m) : make(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1);
        }
        const result = await api('adminExpenseSave', { id: expense?.id, amount_cents: cents(values.get('amount')), category: values.get('category'), date, note: values.get('note'), recurring });
        toast(result.message || 'Gasto lançado.');
        await refresh();
      });
      const dialog = document.querySelector('#dialog');
      dialog.querySelectorAll('[data-expense-category]').forEach(chip => {
        chip.onclick = () => {
          dialog.querySelectorAll('[data-expense-category]').forEach(c => { c.classList.toggle('selected', c === chip); c.setAttribute('aria-pressed', String(c === chip)); });
          dialog.querySelector('input[name="category"]').value = chip.dataset.expenseCategory;
          dialog.querySelector('input[name="amount"]').focus();
        };
      });
      const recurringInput = dialog.querySelector('input[name="recurring"]');
      const dueDayLabel = dialog.querySelector('.due-day');
      const syncDueDay = () => { dueDayLabel.hidden = !recurringInput.checked; };
      recurringInput.addEventListener('change', syncDueDay); syncDueDay();
      if (expense) dialog.querySelector('input[name="amount"]').focus(); else dialog.querySelector('[data-expense-category]')?.focus();
    };
    guarded('#expense-new', () => expenseForm(null));
    guarded('[data-expense-edit]', el => expenseForm((data.finance?.expenses || []).find(e => e.id === el.dataset.expenseEdit)));
    guarded('[data-expense-delete]', el => {
      const e = (data.finance?.expenses || []).find(x => x.id === el.dataset.expenseDelete);
      modal('Excluir este gasto?', `<p>${h(categoryLabel(e?.category))}${e?.note ? ` · ${h(e.note)}` : ''} · ${money(e?.amount_cents || 0)}${e?.recurring ? ' · repete todo mês (exclui a série toda)' : ''}</p><button class="button danger-fill" type="submit">Excluir gasto</button>`, async () => { await api('adminExpenseDelete', { id: el.dataset.expenseDelete }); toast('Gasto excluído.'); await refresh(); });
    });
    guarded('[data-expense-pay]', async el => {
      const result = await api('adminExpensePay', { id: el.dataset.expensePay, date: el.dataset.expenseDate });
      toast(result.message || 'Conta marcada como paga.');
      await refresh();
    });
    guarded('[data-unblock]', el => act('unblock', { id: el.dataset.unblock }));
    guarded('[data-decide]', el => act('decide', { id: el.dataset.decide, approve: el.dataset.approve === 'true' }));
    const bindCustomers = () => guarded('[data-customer]', el => {
      const blocked = el.dataset.blocked === 'true';
      modal(blocked ? 'Bloquear novas reservas deste cliente?' : 'Liberar reservas deste cliente?', `<p>Os agendamentos já existentes serão mantidos.</p><button class="button ${blocked ? 'danger-fill' : ''}" type="submit">${blocked ? 'Bloquear novas reservas' : 'Liberar reservas'}</button>`, () => act('customerBlock', { id: el.dataset.customer, blocked }));
    });
    const bindCustomerDelete = () => guarded('[data-customer-delete]', el => {
      const c = data.customers.find(c => c.id === el.dataset.customerDelete);
      if (!c) return;
      modal('Excluir os dados deste cliente?', `<p><strong>${h(c.name)}</strong> · ${h(formatPhone(c.phone))}</p><p>O cadastro será apagado e os atendimentos antigos ficarão anônimos (“Cliente removido”, sem telefone nem e-mail), mantendo só valores e datas para o caixa. <strong>Isso não tem volta.</strong></p><p>Se houver atendimento futuro ativo, a exclusão é recusada: cancele antes.</p><div class="form-stack"><label>Para confirmar, digite o nome do cliente<input name="confirm_name" autocomplete="off" required placeholder="${h(c.name)}"></label><button class="button danger-fill" type="submit">Excluir dados para sempre</button></div>`, async values => {
        const result = await api('customerDelete', { id: c.id, confirm_name: values.get('confirm_name') });
        toast(result.message || 'Dados do cliente excluídos.');
        await refresh();
      });
    });
    bindCustomers();
    bindCustomerDelete();
    const incomeForm = income => {
      modal(income ? 'Editar entrada' : 'Lançar entrada', `<div class="form-stack"><label>Valor em reais<input name="amount" type="text" inputmode="decimal" autocomplete="off" required placeholder="40" value="${income ? String(income.amount_cents / 100).replace('.', ',') : ''}"></label><label>Forma de pagamento<select name="method">${methods}</select></label><label>Data<input name="date" type="date" required value="${income?.date || today}"></label><label>Observação (opcional)<input name="note" maxlength="200" placeholder="Ex.: corte avulso sem agenda" value="${h(income?.note || '')}"></label><button class="button" type="submit">${income ? 'Salvar entrada' : 'Salvar entrada'}</button></div>`, async values => {
        await api('adminIncomeSave', { id: income?.id, amount_cents: cents(values.get('amount')), method: values.get('method'), date: values.get('date'), note: values.get('note') });
        toast('Entrada lançada.'); await refresh();
      });
      const dialog = document.querySelector('#dialog');
      if (income) dialog.querySelector('select[name="method"]').value = income.method;
      dialog.querySelector('input[name="amount"]').focus();
    };
    guarded('#income-new', () => incomeForm(null));
    guarded('[data-income-edit]', el => incomeForm((data.finance?.incomes || []).find(i => i.id === el.dataset.incomeEdit)));
    guarded('[data-income-delete]', el => {
      const i = (data.finance?.incomes || []).find(x => x.id === el.dataset.incomeDelete);
      modal('Excluir esta entrada?', `<p>${h(i?.note || 'Entrada manual')} · ${money(i?.amount_cents || 0)}</p><button class="button danger-fill" type="submit">Excluir entrada</button>`, async () => { await api('adminIncomeDelete', { id: el.dataset.incomeDelete }); toast('Entrada excluída.'); await refresh(); });
    });
    guarded('[data-payment-edit]', el => {
      const pay = (data.finance?.payments || []).find(x => x.id === el.dataset.paymentEdit);
      modal('Corrigir pagamento', `<p>${h(pay?.attendee || 'Atendimento')}</p><div class="form-stack"><label>Valor em reais<input name="amount" type="text" inputmode="decimal" autocomplete="off" required value="${pay ? String(pay.amount / 100).replace('.', ',') : ''}"></label><label>Forma de pagamento<select name="method">${methods}</select></label><label>Data em que entrou<input name="date" type="date" required value="${pay?.date || today}"></label><label>Motivo (devolução)<input name="reason" maxlength="200" value="${h(pay?.reason || '')}"></label><button class="button" type="submit">Salvar correção</button></div>`, async values => {
        await api('adminPaymentUpdate', { id: el.dataset.paymentEdit, amount: cents(values.get('amount')), method: values.get('method'), date: values.get('date'), reason: values.get('reason') });
        toast('Pagamento corrigido.'); await refresh();
      });
      const dialog = document.querySelector('#dialog');
      if (pay) dialog.querySelector('select[name="method"]').value = pay.method;
    });
    guarded('[data-payment-delete]', el => {
      const pay = (data.finance?.payments || []).find(x => x.id === el.dataset.paymentDelete);
      modal('Excluir este pagamento?', `<p>${h(pay?.attendee || 'Atendimento')} · ${money(pay?.amount || 0)}</p><button class="button danger-fill" type="submit">Excluir pagamento</button>`, async () => { await api('adminPaymentDelete', { id: el.dataset.paymentDelete }); toast('Pagamento excluído.'); await refresh(); });
    });
    guarded('[data-finance-pdf]', () => {
      const label = monthLabel(data.finance.month);
      const bytes = financePdfBytes(data.finance, label);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const link = document.createElement('a'); link.href = url; link.download = `gestao-${data.finance.month}.pdf`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('PDF do mês gerado.');
    });
    const searchInput = root.querySelector('#customer-search');
    if (searchInput) searchInput.addEventListener('input', () => {
      const found = filterCustomers(data.customers, searchInput.value);
      root.querySelector('#customer-count').textContent = customerCount(found.length, data.customers.length);
      root.querySelector('#customer-list').innerHTML = found.length ? found.map(customerRow).join('') : '<p class="customer-empty">Nenhum cliente encontrado para essa busca.</p>';
      bindCustomers();
      bindCustomerDelete();
    });
    if (preserved?.search && searchInput) searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    guarded('#backup', async () => {
      const backup = await api('backup');
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a'); link.href = url; link.download = `diniz-barbearia-backup-${day}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Backup exportado. Guarde o arquivo em local protegido.');
    });
  } catch (e) {
    if (silent) return; // rede falhou no ciclo silencioso: mantém a tela e tenta no próximo
    if (location.hash !== '#painel') return;
    root.innerHTML = `<div class="admin-heading"><div><p class="eyebrow">PAINEL DO BARBEIRO</p></div>${topActions}</div><div class="error-box" role="alert">${h(e.message)}</div><button class="button" id="admin-retry">Tentar novamente</button>`;
    bindTopActions();
    root.querySelector('#admin-retry').onclick = refresh;
  }
}

// Atualização silenciosa (item 8), igual em todo navegador/aparelho:
// watchdog de 5s buscando a cada 15s, mais todos os gatilhos de retorno
// (visibilitychange, focus, pageshow, online, toque vencido), porque
// cada plataforma estrangula timer de um jeito — Safari/Chrome em
// segundo plano, app instalado do iOS congelando timers, Android
// economizando bateria. Modal realmente aberto adia; arrasto preso há
// mais de 10s não adia para sempre; requisição pendurada expira e o
// próximo ciclo tenta de novo. Sem clique nenhum o painel aberto
// atualiza e avisa sozinho.
function startPanelLive() {
  if (liveTimer) return;
  const draggingNow = () => {
    const card = document.querySelector('.swipe-card.dragging');
    if (!card) return false;
    const since = Number(card.dataset.draggingSince) || 0;
    return !since || Date.now() - since < 10000;
  };
  const tick = () => {
    if (shouldDeferPanelRefresh({ hash: location.hash, dialogOpen: document.querySelector('#dialog')?.open || draggingNow(), hidden: document.hidden })) {
      if (location.hash !== '#painel') applyPanelTheme();
      return;
    }
    if (!liveContext) return;
    if (liveBusy && !panelBusyStuck({ now: Date.now(), busySince: liveBusySince })) return;
    if (!panelRefreshDue({ now: Date.now(), lastAttemptAt: liveLastAttemptAt })) return;
    liveBusy = true;
    liveBusySince = Date.now();
    liveLastAttemptAt = liveBusySince;
    const attempt = liveBusySince;
    renderAdmin(liveContext.root, liveContext, { silent: true })
      .catch(() => {})
      .finally(() => { if (liveBusySince === attempt) { liveBusy = false; liveBusySince = 0; } });
  };
  liveTimer = setInterval(tick, PANEL_WATCHDOG_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  window.addEventListener('focus', tick);
  window.addEventListener('pageshow', tick);
  window.addEventListener('online', tick);
  window.addEventListener('hashchange', tick);
  // Toque só põe em dia se o ritmo já venceu (timer estrangulado);
  // nunca busca a mais por causa de clique.
  window.addEventListener('pointerdown', tick);
  window.addEventListener('touchend', tick);
}
