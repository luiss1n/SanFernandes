import { HOUSE, openingForDay, minutesOf, lastStartFor } from './house-config.js';

export class RuleError extends Error {
  constructor(message, status = 409) { super(message); this.status = status; }
}
const fail = (message, status) => { throw new RuleError(message, status); };
const ACTIVE = ['confirmed', 'pending'];
export const dayOf = value => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
const timeOf = value => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value));
const uid = () => crypto.randomUUID();
function text(value, label, min = 2, max = 120) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) fail(`Informe ${label}.`, 400);
  return value.trim();
}
function int(value, min = 0, max = 10000000) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail('Informe um valor válido.', 400);
  return value;
}
function phone(value) {
  const digits = typeof value === 'string' ? value.replace(/\D/g, '') : '';
  const local = digits.startsWith('55') && digits.length === 13 ? digits.slice(2) : digits;
  if (!/^[1-9]{2}9\d{8}$/.test(local)) fail('Informe o celular no formato (XX) XXXXX-XXXX.', 400);
  return `+55${local}`;
}
function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(`${value}T12:00:00Z`)) || new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) !== value) fail('Escolha uma data válida.', 400);
  return value;
}
function instant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) fail('Escolha um horário válido.', 400);
  date(value.slice(0, 10));
  return new Date(value).toISOString();
}
function horizon(now) {
  const [y, m, d] = dayOf(now).split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 2, 0)).getUTCDate();
  return new Date(Date.UTC(y, m + 1, Math.min(d, last))).toISOString().slice(0, 10);
}
export function seed() {
  return {
    services: HOUSE.services.map(sv => ({ ...sv, consultation: false, price_from: Boolean(sv.price_from), active: true })),
    professionals: HOUSE.professionals.map(pro => ({ ...pro })),
    customers: [], appointments: [], payments: [], expenses: [], incomes: [], requests: [], blocks: [],
    schedule_exceptions: [], commission_payments: [], audit: [], notices: [],
  };
}
// Funcionamento vem da configuração da casa (house-config.js):
// [abre, fecha] por dia da semana. Último início = fecha menos a
// duração do serviço, na grade de 30 em 30 — serviço longo não
// termina depois do fechamento.
export const OPENING = HOUSE.opening;
export function openingFor(day) { return openingForDay(day); }
// Exceção de horário (feriado/folga/horário especial): a do profissional
// vence a da casa inteira (professional_id null) no mesmo dia.
export function exceptionFor(s, day, professionalId) {
  const list = Array.isArray(s.schedule_exceptions) ? s.schedule_exceptions : [];
  return list.find(e => e.date === day && e.professional_id === professionalId)
    || list.find(e => e.date === day && !e.professional_id)
    || null;
}
export function effectiveOpening(s, day, professionalId = 'diniz') {
  const exception = exceptionFor(s, day, professionalId);
  if (exception) return exception.closed ? null : [exception.open, exception.close];
  return openingFor(day);
}
function checkSlot(s, start, minutes, now, manual = false, exclude, allowPast = false, professionalId = 'diniz') {
  const day = dayOf(start), t = timeOf(start), n = new Date(start);
  const past = n <= now;
  if (past && !allowPast) fail('Esse horário já passou. Escolha outro horário.');
  if (!manual && day > horizon(now)) fail('Reservas online estão disponíveis para os próximos dois meses.');
  const opening = effectiveOpening(s, day, professionalId);
  const lastStart = lastStartFor(opening, minutes);
  if (!opening || !lastStart || !/^\d{2}:(00|30)$/.test(t) || n.getUTCSeconds() || n.getUTCMilliseconds() || t < opening[0] || t > lastStart) {
    const exception = exceptionFor(s, day, professionalId);
    if (exception?.closed) fail(`A barbearia não abre nesse dia${exception.reason ? ` (${exception.reason})` : ''}. Escolha outro dia.`);
    fail(`Escolha um horário dentro do funcionamento: ${HOUSE.openingText}. O serviço precisa terminar antes de fechar.`);
  }
  const end = new Date(n.getTime() + minutes * 60000).toISOString();
  for (const a of s.appointments) {
    const blocking = past && allowPast ? a.status !== 'cancelled' : ACTIVE.includes(a.status);
    if (a.id === exclude || !blocking || (a.professional_id || 'diniz') !== professionalId || dayOf(a.start) !== day || a.start >= end || a.end <= start) continue;
    fail(past ? 'Já existe um atendimento nesse horário. Escolha outro horário.' : 'Esse horário acabou de ser ocupado. Escolha outro horário.');
  }
  if (s.blocks.some(b => (!b.professional_id || b.professional_id === professionalId) && b.start < end && b.end > start)) fail('Esse horário está bloqueado pelo barbeiro.');
  return end;
}
function warning(s, start, exclude, professionalId = 'diniz') {
  let end = 0;
  for (const a of s.appointments.filter(a => ACTIVE.includes(a.status) && a.id !== exclude && (a.professional_id || 'diniz') === professionalId && dayOf(a.start) === dayOf(start) && a.start < start).sort((a, b) => a.start.localeCompare(b.start))) {
    end = Math.max(end, Date.parse(a.start)) + (a.expected_minutes + a.delay_minutes) * 60000;
  }
  return end > Date.parse(start);
}
const paid = (s, id) => s.payments.filter(p => p.appointment_id === id).reduce((sum, p) => sum + p.amount, 0);
// Resumo do mês do painel: só o que entrou, sem lançamento de despesas.
// Recebido soma payments pela data do pagamento (received_at), na mesma
// convenção de fuso do dayOf, incluindo devoluções negativas — pagamento
// de atendimento de outro mês conta no mês em que o dinheiro entrou.
// Concluídos conta appointments completed pelo dia do atendimento.
// Ticket médio é recebido do mês dividido pelos concluídos do mês; sem
// concluído, é null (a interface mostra travessão, não R$ 0,00 enganoso).
function monthSummary(s, day) {
  const month = day.slice(0, 7);
  const [year, mon] = month.split('-').map(Number);
  const previous = new Date(Date.UTC(year, mon - 2, 1)).toISOString().slice(0, 7);
  const inMonth = (value, ref) => dayOf(value).slice(0, 7) === ref;
  const received = ref => s.payments.filter(p => inMonth(p.received_at, ref));
  const monthPayments = received(month);
  const incomes = Array.isArray(s.incomes) ? s.incomes : [];
  const received_cents = monthPayments.reduce((sum, p) => sum + p.amount, 0)
    + incomes.filter(i => i.date.slice(0, 7) === month).reduce((sum, i) => sum + i.amount_cents, 0);
  const completed = s.appointments.filter(a => a.status === 'completed' && inMonth(a.start, month));
  const completed_count = completed.length;
  const by_method = { pix: 0, cash: 0, card: 0 };
  for (const p of monthPayments) if (p.method in by_method) by_method[p.method] += p.amount;
  for (const i of incomes) if (i.date.slice(0, 7) === month && i.method in by_method) by_method[i.method] += i.amount_cents;
  // Ranking por nome gravado no atendimento (service_name): renomear o
  // serviço no catálogo não reescreve o histórico do mês.
  const serviceCounts = new Map();
  const hourCounts = new Map();
  for (const a of completed) {
    serviceCounts.set(a.service_name, (serviceCounts.get(a.service_name) || 0) + 1);
    const hour = `${timeOf(a.start).slice(0, 2)}:00`;
    hourCounts.set(hour, (hourCounts.get(hour) || 0) + 1);
  }
  const top_services = [...serviceCounts].map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR')).slice(0, 3);
  const peak = [...hourCounts].map(([hour, count]) => ({ hour, count }))
    .sort((a, b) => b.count - a.count || a.hour.localeCompare(b.hour))[0] || null;
  return {
    month,
    previous_month: previous,
    received_cents,
    previous_received_cents: received(previous).reduce((sum, p) => sum + p.amount, 0) + incomes.filter(i => i.date.slice(0, 7) === previous).reduce((sum, i) => sum + i.amount_cents, 0),
    completed_count,
    average_ticket_cents: completed_count ? Math.round(received_cents / completed_count) : null,
    by_method,
    top_services,
    peak_hour: peak,
  };
}
// Diferença em dias de calendário entre duas datas YYYY-MM-DD (já no fuso
// de São Paulo via dayOf); meio-dia UTC evita qualquer efeito de horário.
const dayDiff = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);
function addDays(day, count) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + count)).toISOString().slice(0, 10);
}
// Próximos 7 dias a partir de hoje (não do dia selecionado no painel):
// quantos atendimentos valem (confirmado/pendente/concluído) e quanto
// somam. Cancelado e falta ficam fora da contagem e do previsto.
function weekSummary(s, now, professionalId = null) {
  const today = dayOf(now);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i);
    const list = s.appointments.filter(a => dayOf(a.start) === date && ['confirmed', 'pending', 'completed'].includes(a.status) && (!professionalId || (a.professional_id || 'diniz') === professionalId));
    return { date, appointments_count: list.length, expected_cents: list.reduce((sum, a) => sum + a.price_cents, 0) };
  });
}
// Clientes sumidos: sem atendimento concluído há 30 dias ou mais. O vínculo
// é por customer_id ou, em atendimento manual órfão (customer_id null), pelo
// telefone igual ao do cadastro. Quem nunca concluiu entra se não tem nenhum
// atendimento não-cancelado ou se o mais recente foi há 30 dias ou mais —
// atendimento futuro não-cancelado segura o cliente fora da lista. Não há
// data de cadastro no estado, então nada é inventado: last_completed_at e
// days_since são null para quem nunca concluiu.
function awayCustomers(s, now) {
  const today = dayOf(now);
  const eligible = [];
  for (const c of s.customers) {
    const mine = s.appointments.filter(a => a.customer_id === c.id || (a.customer_id === null && a.phone === c.phone));
    const lastCompleted = mine.filter(a => a.status === 'completed').sort((a, b) => b.start.localeCompare(a.start))[0] || null;
    const days_since = lastCompleted ? dayDiff(dayOf(lastCompleted.start), today) : null;
    let away;
    if (lastCompleted) away = days_since >= 30;
    else {
      const recent = mine.filter(a => a.status !== 'cancelled').sort((a, b) => b.start.localeCompare(a.start))[0] || null;
      away = !recent || dayDiff(dayOf(recent.start), today) >= 30;
    }
    if (away) eligible.push({ id: c.id, name: c.name, phone: c.phone, last_completed_at: lastCompleted?.start || null, days_since });
  }
  eligible.sort((a, b) => (a.days_since === null ? 0 : 1) - (b.days_since === null ? 0 : 1)
    || (b.days_since || 0) - (a.days_since || 0)
    || a.name.localeCompare(b.name, 'pt-BR')
    || String(a.id).localeCompare(String(b.id)));
  return { total: eligible.length, customers: eligible.slice(0, 10) };
}

// Gestão (Fase 1): despesas do barbeiro. Data futura = compromisso
// (saída futura), não entra no realizado até o dia chegar. Recorrente
// mensal é projetada por cálculo, sem materializar linhas: a ocorrência
// de cada mês cai no mesmo dia do lançamento (ou no último dia do mês).
// Categorias com a cara da barbearia (grill 28/12/2026). 'energy' e
// 'supplier' ficam aceitas só para gasto antigo/backup não quebrar;
// a tela oferece as oito primeiras. 'personal' é gasto pessoal tirado
// do caixa e entra como gasto normalmente.
export const EXPENSE_CATEGORIES = ['light', 'water', 'internet', 'blades', 'product', 'rent', 'personal', 'commission', 'other', 'energy', 'supplier'];
const lastDayOfMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function expenseOccurrences(expense, fromDay, toDay) {
  if (!expense.recurring) return expense.date >= fromDay && expense.date <= toDay ? [expense.date] : [];
  const [y, m, d] = expense.date.split('-').map(Number);
  const out = [];
  let cy = y, cm = m;
  while (true) {
    const day = `${cy}-${String(cm).padStart(2, '0')}-${String(Math.min(d, lastDayOfMonth(cy, cm))).padStart(2, '0')}`;
    if (day > toDay) break;
    if (day >= fromDay && day >= expense.date) out.push(day);
    cm++; if (cm > 12) { cm = 1; cy++; }
    if (out.length > 240) break;
  }
  return out;
}
// Pagamento de ocorrência: conta fixa/futura nasce compromisso e só sai
// do aviso quando marcada paga. Gasto rápido já lançado (navalhas hoje)
// não é compromisso: já saiu do caixa. Realizado no fluxo é uma vez só:
// pagou adiantado, conta no dia do pagamento; pagou atrasado, continua
// contando no vencimento, sem duplicar nem mudar de mês.
const paidOccurrences = e => Array.isArray(e.paid_occurrences) ? e.paid_occurrences : [];
const paidAt = (e, occ) => paidOccurrences(e).find(x => x && x.date === occ)?.paid_at || null;
function expenseRealized(e, fromDay, toDay) {
  const dues = new Set(expenseOccurrences(e, fromDay, toDay));
  for (const x of paidOccurrences(e)) if (x && x.paid_at >= fromDay && x.paid_at <= toDay) dues.add(x.date);
  const out = [];
  for (const due of dues) {
    const paid = paidAt(e, due);
    const realized = paid && paid < due ? paid : due;
    if (realized >= fromDay && realized <= toDay) out.push(realized);
  }
  return out;
}
const isCommitment = e => e.recurring || e.commitment === true;
function expenseCommitments(e, today) {
  if (!isCommitment(e)) return [];
  const out = [];
  // Vencida não paga: só a ocorrência mais recente, para não empilhar
  // meses de aviso se ele esquecer de marcar.
  const past = expenseOccurrences(e, addDays(today, -370), today).filter(occ => !paidAt(e, occ));
  if (past.length) out.push(past[past.length - 1]);
  for (const occ of expenseOccurrences(e, addDays(today, 1), addDays(today, 60))) {
    if (!paidAt(e, occ)) out.push(occ);
  }
  return out;
}
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);
function financeSummary(s, day, now) {
  const today = dayOf(now);
  const month = day.slice(0, 7);
  const [year, mon] = month.split('-').map(Number);
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(lastDayOfMonth(year, mon)).padStart(2, '0')}`;
  const realizedEnd = monthEnd < today ? monthEnd : today;
  const incomes = Array.isArray(s.incomes) ? s.incomes : [];
  const income_cents = s.payments.filter(p => { const d = dayOf(p.received_at); return d >= monthStart && d <= realizedEnd; })
    .reduce((sum, p) => sum + p.amount, 0)
    + incomes.filter(i => i.date >= monthStart && i.date <= realizedEnd).reduce((sum, i) => sum + i.amount_cents, 0);
  const expenses = Array.isArray(s.expenses) ? s.expenses : [];
  let expense_cents = 0;
  const byCategory = new Map();
  const expenseByDay = new Map();
  if (realizedEnd >= monthStart) for (const e of expenses) {
    for (const occ of expenseRealized(e, monthStart, realizedEnd)) {
      expense_cents += e.amount_cents;
      byCategory.set(e.category, (byCategory.get(e.category) || 0) + e.amount_cents);
      expenseByDay.set(occ, (expenseByDay.get(occ) || 0) + e.amount_cents);
    }
  }
  const incomeByDay = new Map();
  for (const p of s.payments) {
    const d = dayOf(p.received_at);
    if (d.slice(0, 7) === month) incomeByDay.set(d, (incomeByDay.get(d) || 0) + p.amount);
  }
  for (const i of incomes) if (i.date.slice(0, 7) === month) incomeByDay.set(i.date, (incomeByDay.get(i.date) || 0) + i.amount_cents);
  const daily_flow = [];
  if (realizedEnd >= monthStart) {
    let balance = 0;
    for (let d = monthStart; d <= realizedEnd; d = addDays(d, 1)) {
      const income = incomeByDay.get(d) || 0, expense = expenseByDay.get(d) || 0;
      balance += income - expense;
      daily_flow.push({ date: d, income_cents: income, expense_cents: expense, balance_cents: balance });
    }
  }
  // Compromissos não pagos: vencida mais recente + próximos 60 dias.
  // Aviso de vencimento: vencendo em até 5 dias ou já vencida.
  const upcoming = [];
  for (const e of expenses) {
    for (const occ of expenseCommitments(e, today)) {
      upcoming.push({ expense_id: e.id, date: occ, amount_cents: e.amount_cents, category: e.category, note: e.note, recurring: e.recurring, days_until: daysBetween(today, occ), overdue: occ < today });
    }
  }
  upcoming.sort((a, b) => a.date.localeCompare(b.date) || b.amount_cents - a.amount_cents);
  const due_alerts = upcoming.filter(u => u.days_until <= 5);
  // Comparativo justo com o mês passado: realizado até o mesmo dia do
  // mês nos dois lados (mês em andamento não compara com mês inteiro).
  // Vermelho na tela só quando o sobrou está em baixa nesse recorte.
  let comparison = null;
  if (realizedEnd >= monthStart) {
    const throughDay = Number(realizedEnd.slice(8));
    const prevYear = mon === 1 ? year - 1 : year;
    const prevMon = mon === 1 ? 12 : mon - 1;
    const previousMonth = `${prevYear}-${String(prevMon).padStart(2, '0')}`;
    const prevStart = `${previousMonth}-01`;
    const prevEnd = `${previousMonth}-${String(Math.min(throughDay, lastDayOfMonth(prevYear, prevMon))).padStart(2, '0')}`;
    const prevIncome = s.payments.filter(p => { const d = dayOf(p.received_at); return d >= prevStart && d <= prevEnd; })
      .reduce((sum, p) => sum + p.amount, 0)
      + incomes.filter(i => i.date >= prevStart && i.date <= prevEnd).reduce((sum, i) => sum + i.amount_cents, 0);
    let prevExpense = 0;
    for (const e of expenses) prevExpense += expenseRealized(e, prevStart, prevEnd).length * e.amount_cents;
    const currentBalance = income_cents - expense_cents;
    const previousBalance = prevIncome - prevExpense;
    const difference = currentBalance - previousBalance;
    const hasPrevious = prevIncome !== 0 || prevExpense !== 0;
    comparison = {
      previous_month: previousMonth,
      through_day: throughDay,
      current_balance_cents: currentBalance,
      previous_balance_cents: previousBalance,
      difference_cents: difference,
      // Percentual só faz sentido com base positiva; com sobrou passado
      // zero/negativo, a tela mostra a diferença em reais, sem %.
      percent: hasPrevious && previousBalance > 0 ? Math.round(difference / previousBalance * 1000) / 10 : null,
      status: !hasPrevious ? 'none' : difference < 0 ? 'down' : difference > 0 ? 'up' : 'flat',
      has_previous: hasPrevious,
    };
  }
  return {
    month,
    income_cents,
    expense_cents,
    balance_cents: income_cents - expense_cents,
    comparison,
    upcoming_cents: upcoming.reduce((sum, u) => sum + u.amount_cents, 0),
    due_alerts,
    due_alerts_cents: due_alerts.reduce((sum, u) => sum + u.amount_cents, 0),
    by_category: [...byCategory].map(([category, cents]) => ({ category, cents, percent: expense_cents ? Math.round(cents / expense_cents * 100) : 0 }))
      .sort((a, b) => b.cents - a.cents),
    daily_flow,
    upcoming: upcoming.slice(0, 10),
    expenses: [...expenses].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 50),
    incomes: incomes.filter(i => i.date.slice(0, 7) === month).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 50),
    payments: s.payments.filter(p => dayOf(p.received_at).slice(0, 7) === month)
      .sort((a, b) => b.received_at.localeCompare(a.received_at)).slice(0, 50)
      .map(p => ({ id: p.id, appointment_id: p.appointment_id, amount: p.amount, method: p.method, reason: p.reason, date: dayOf(p.received_at), attendee: s.appointments.find(a => a.id === p.appointment_id)?.attendee || '' })),
  };
}
function professionalSummary(s, day) {
  const month = day.slice(0, 7);
  return (Array.isArray(s.professionals) ? s.professionals : []).map(pro => {
    const mine = s.appointments.filter(a => (a.professional_id || 'diniz') === pro.id);
    const dayList = mine.filter(a => dayOf(a.start) === day && a.status !== 'cancelled');
    const monthCompleted = mine.filter(a => a.status === 'completed' && dayOf(a.start).slice(0, 7) === month);
    const ids = new Set(mine.map(a => a.id));
    const received_cents = s.payments.filter(p => ids.has(p.appointment_id) && dayOf(p.received_at).slice(0, 7) === month).reduce((sum, p) => sum + p.amount, 0);
    return { ...pro, day_appointments: dayList.length, month_completed: monthCompleted.length, month_received_cents: received_cents, month_commission_cents: Math.round(received_cents * pro.commission_percent / 100) };
  });
}
const visible = (s, a, now) => ({ ...a, status: a.status === 'pending' && Date.parse(a.start) <= now.getTime() ? 'confirmed' : a.status, paid_cents: paid(s, a.id), change_pending: s.requests.some(r => r.appointment_id === a.id && r.status === 'pending') });
function futureCount(s, number, now, exclude) {
  return s.appointments.filter(a => a.phone === number && a.id !== exclude && ACTIVE.includes(a.status) && Date.parse(a.start) > now.getTime()).length;
}
function event(s, user, action, entity, now) {
  s.audit.push({ id: uid(), actor: user.id, action, entity, at: now.toISOString() });
}
function notify(s, a, message, now) {
  s.notices.push({ id: uid(), customer_id: a.customer_id, message, at: now.toISOString(), delivery_status: 'panel_only' });
}
function change(s, a, action, start, now, admin) {
  if (!['cancel', 'reschedule'].includes(action)) fail('Ação inválida.', 400);
  if (a.status === 'cancelled') fail('Esse agendamento já foi cancelado.');
  let target, end, others;
  if (action === 'reschedule') {
    target = instant(start);
    others = futureCount(s, a.phone, now, a.id);
    if (!admin && others >= 2) fail('Você já tem dois agendamentos futuros. Cancele um antes de remarcar.');
    end = checkSlot(s, target, (Date.parse(a.end) - Date.parse(a.start)) / 60000, now, admin, a.id, false, a.professional_id || 'diniz');
  }
  if (!admin && (['completed', 'no_show'].includes(a.status) || s.payments.some(p => p.appointment_id === a.id))) {
    if (s.requests.some(r => r.appointment_id === a.id && r.status === 'pending')) fail('Já existe um pedido aguardando o barbeiro.');
    s.requests.push({ id: uid(), appointment_id: a.id, revision: a.revision, action, start: target || null, status: 'pending' });
    return true;
  }
  if (action === 'cancel') a.status = 'cancelled';
  else {
    if (Date.parse(a.start) <= now.getTime() && !admin) a.status = others ? 'pending' : 'confirmed';
    if (['completed', 'no_show'].includes(a.status)) a.status = 'confirmed';
    a.start = target; a.end = end; a.delay_minutes = 0; a.scheduled_at = now.toISOString();
  }
  a.revision++;
  notify(s, a, action === 'cancel' ? 'Seu agendamento foi cancelado.' : 'Seu agendamento foi remarcado.', now);
  return false;
}

// Fechamento de comissão por período: incide sobre o recebido
// (payments pela data em que o dinheiro entrou) dos atendimentos do
// profissional. Comissão por lançamento usa arredondamento acumulado
// para a soma das linhas fechar com o total do período.
export function commissionReport(s, professional, from, to) {
  const mine = new Map(s.appointments.filter(a => (a.professional_id || 'diniz') === professional.id).map(a => [a.id, a]));
  const entries = s.payments
    .filter(pay => mine.has(pay.appointment_id) && dayOf(pay.received_at) >= from && dayOf(pay.received_at) <= to)
    .sort((a, b) => a.received_at.localeCompare(b.received_at))
    .map(pay => {
      const a = mine.get(pay.appointment_id);
      return { payment_id: pay.id, appointment_id: a.id, attendee: a.attendee, service_name: a.service_name, appointment_date: dayOf(a.start), received_date: dayOf(pay.received_at), method: pay.method, received_cents: pay.amount, commission_cents: 0 };
    });
  let received = 0, commissionSoFar = 0;
  for (const entry of entries) {
    received += entry.received_cents;
    const target = Math.round(received * professional.commission_percent / 100);
    entry.commission_cents = target - commissionSoFar;
    commissionSoFar = target;
  }
  const payments = (Array.isArray(s.commission_payments) ? s.commission_payments : [])
    .filter(x => x.professional_id === professional.id)
    .sort((a, b) => b.date.localeCompare(a.date));
  const paid_cents = payments.filter(x => x.from === from && x.to === to).reduce((sum, x) => sum + x.amount_cents, 0);
  return {
    professional: { id: professional.id, name: professional.name, commission_percent: professional.commission_percent },
    from, to, entries,
    received_cents: received,
    commission_cents: commissionSoFar,
    paid_cents,
    balance_cents: commissionSoFar - paid_cents,
    payments,
  };
}
// Login individual do barbeiro: o dono cadastra o e-mail no painel e
// só e-mail verificado pelo provedor casa com o cadastro. Sem senha
// nova, sem metadado do cliente concedendo papel.
export function professionalForUser(s, user) {
  if (!user?.id || user.email_verified !== true || !user.email) return null;
  const email = user.email.trim().toLowerCase();
  return (Array.isArray(s.professionals) ? s.professionals : [])
    .find(pro => pro.active && pro.login_email && pro.login_email.trim().toLowerCase() === email) || null;
}
const emailValue = value => {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Informe um e-mail válido para o login do barbeiro.', 400);
  return email;
};
const timeValue = (value, label) => {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):(00|30)$/.test(value)) fail(`Informe ${label} na grade de 30 minutos.`, 400);
  return value;
};

function validateBackup(p) {
  const keys = ['services', 'customers', 'appointments', 'payments', 'requests', 'blocks', 'audit', 'notices'];
  for (const k of keys) if (!Array.isArray(p[k])) fail('Backup inválido: lista ausente.', 400);
  if (!p.services.length) fail('Backup inválido: catálogo vazio.', 400);
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  const isId = v => typeof v === 'string' && !!v;
  const isInstant = v => typeof v === 'string' && Number.isFinite(Date.parse(v));
  const isMinutes = v => v === null || Number.isSafeInteger(v);
  const noDuplicates = (list, label) => {
    const seen = new Set();
    for (const item of list) {
      if (seen.has(item.id)) fail(`Backup inválido: ${label} duplicado.`, 400);
      seen.add(item.id);
    }
  };
  for (const sv of p.services) {
    if (!isObj(sv)) fail('Backup inválido: serviço inválido.', 400);
    if (!Number.isSafeInteger(sv.id) || typeof sv.name !== 'string' || !sv.name.trim()) fail('Backup inválido: serviço sem nome.', 400);
    if (sv.price_cents !== null && !Number.isSafeInteger(sv.price_cents)) fail('Backup inválido: preço de serviço.', 400);
    if (!isMinutes(sv.reserved_minutes) || !isMinutes(sv.expected_minutes)) fail('Backup inválido: duração de serviço.', 400);
    if (sv.reserved_minutes !== null && sv.expected_minutes !== null && sv.expected_minutes < sv.reserved_minutes) fail('Backup inválido: duração estimada menor que o tempo reservado.', 400);
    if (typeof sv.consultation !== 'boolean' || typeof sv.active !== 'boolean') fail('Backup inválido: serviço incompleto.', 400);
  }
  noDuplicates(p.services, 'serviço');
  const professionalIds = new Set(HOUSE.professionals.map(pro => pro.id));
  if (p.professionals !== undefined) {
    if (!Array.isArray(p.professionals) || !p.professionals.length) fail('Backup inválido: profissionais.', 400);
    for (const pro of p.professionals) {
      if (!isObj(pro) || !isId(pro.id) || typeof pro.name !== 'string' || !pro.name.trim() || !Number.isSafeInteger(pro.commission_percent) || pro.commission_percent < 0 || pro.commission_percent > 100 || typeof pro.active !== 'boolean' || (pro.login_email !== undefined && typeof pro.login_email !== 'string')) fail('Backup inválido: profissional incompleto.', 400);
    }
    noDuplicates(p.professionals, 'profissional');
    professionalIds.clear(); for (const pro of p.professionals) professionalIds.add(pro.id);
  }
  const serviceIds = new Set(p.services.map(sv => sv.id));
  for (const c of p.customers) {
    if (!isObj(c)) fail('Backup inválido: cliente inválido.', 400);
    if (!isId(c.id) || typeof c.name !== 'string' || !c.name.trim() || typeof c.phone !== 'string' || !c.phone) fail('Backup inválido: cliente incompleto.', 400);
    if (c.email !== undefined && typeof c.email !== 'string') fail('Backup inválido: cliente incompleto.', 400);
    if (typeof c.blocked !== 'boolean' || typeof c.price_notices !== 'boolean') fail('Backup inválido: cliente incompleto.', 400);
  }
  noDuplicates(p.customers, 'cliente');
  const customerIds = new Set(p.customers.map(c => c.id));
  for (const a of p.appointments) {
    if (!isObj(a)) fail('Backup inválido: agendamento inválido.', 400);
    if (!isId(a.id) || !isId(a.created_by) || typeof a.phone !== 'string' || typeof a.attendee !== 'string' || !a.attendee.trim()) fail('Backup inválido: agendamento incompleto.', 400);
    // Telefone vazio só é aceito em atendimento anonimizado pela exclusão
    // LGPD (sem vínculo e com nome removido); nos demais é dado faltando.
    if (!a.phone && !(a.customer_id === null && a.attendee === 'Cliente removido')) fail('Backup inválido: agendamento incompleto.', 400);
    if (!Number.isSafeInteger(a.service_id) || !serviceIds.has(a.service_id)) fail('Backup inválido: agendamento sem serviço válido.', 400);
    if (typeof a.service_name !== 'string' || !a.service_name.trim()) fail('Backup inválido: agendamento incompleto.', 400);
    if (!isInstant(a.start) || !isInstant(a.end) || Date.parse(a.start) >= Date.parse(a.end)) fail('Backup inválido: horário de agendamento.', 400);
    if (!['confirmed', 'pending', 'cancelled', 'completed', 'no_show'].includes(a.status)) fail('Backup inválido: agendamento incompleto.', 400);
    if (a.customer_id !== null && !customerIds.has(a.customer_id)) fail('Backup inválido: agendamento sem cliente válido.', 400);
    if (!Number.isSafeInteger(a.price_cents) || !Number.isSafeInteger(a.expected_minutes) || !Number.isSafeInteger(a.delay_minutes) || a.delay_minutes < 0 || !Number.isSafeInteger(a.revision) || a.revision < 0) fail('Backup inválido: agendamento incompleto.', 400);
    if (a.professional_id !== undefined && !professionalIds.has(a.professional_id)) fail('Backup inválido: agendamento sem profissional válido.', 400);
    if (!['manual', 'online'].includes(a.origin) || typeof a.request_key !== 'string' || !a.request_key || !isInstant(a.scheduled_at)) fail('Backup inválido: agendamento incompleto.', 400);
  }
  noDuplicates(p.appointments, 'agendamento');
  const appointmentIds = new Set(p.appointments.map(a => a.id));
  for (const pay of p.payments) {
    if (!isObj(pay)) fail('Backup inválido: pagamento inválido.', 400);
    if (!isId(pay.id) || !isId(pay.appointment_id) || !appointmentIds.has(pay.appointment_id)) fail('Backup inválido: pagamento sem agendamento válido.', 400);
    if (!Number.isSafeInteger(pay.amount) || !['pix', 'cash', 'card'].includes(pay.method)) fail('Backup inválido: pagamento incompleto.', 400);
    if (typeof pay.reason !== 'string' || typeof pay.request_key !== 'string' || !pay.request_key || !isInstant(pay.received_at)) fail('Backup inválido: pagamento incompleto.', 400);
  }
  noDuplicates(p.payments, 'pagamento');
  for (const r of p.requests) {
    if (!isObj(r)) fail('Backup inválido: pedido inválido.', 400);
    if (!isId(r.id) || !isId(r.appointment_id) || !appointmentIds.has(r.appointment_id)) fail('Backup inválido: pedido sem agendamento válido.', 400);
    if (!Number.isSafeInteger(r.revision) || r.revision < 0 || !['cancel', 'reschedule'].includes(r.action) || !['pending', 'approved', 'refused'].includes(r.status)) fail('Backup inválido: pedido incompleto.', 400);
    if (r.start !== null && !isInstant(r.start)) fail('Backup inválido: pedido incompleto.', 400);
  }
  noDuplicates(p.requests, 'pedido');
  for (const b of p.blocks) {
    if (!isObj(b)) fail('Backup inválido: bloqueio inválido.', 400);
    if (!isId(b.id) || !isInstant(b.start) || !isInstant(b.end) || Date.parse(b.start) >= Date.parse(b.end) || typeof b.reason !== 'string' || !b.reason.trim()) fail('Backup inválido: bloqueio incompleto.', 400);
  }
  noDuplicates(p.blocks, 'bloqueio');
  if (p.lunch !== undefined && !Array.isArray(p.lunch)) fail('Backup inválido: almoço.', 400); // resíduo antigo, ignorado
  if (p.schedule_exceptions !== undefined) {
    if (!Array.isArray(p.schedule_exceptions)) fail('Backup inválido: exceções de horário.', 400);
    for (const e of p.schedule_exceptions) {
      if (!isObj(e) || !isId(e.id) || typeof e.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.date) || typeof e.closed !== 'boolean' || typeof e.reason !== 'string') fail('Backup inválido: exceção de horário incompleta.', 400);
      if (e.professional_id !== null && e.professional_id !== undefined && !professionalIds.has(e.professional_id)) fail('Backup inválido: exceção sem profissional válido.', 400);
      if (!e.closed && (typeof e.open !== 'string' || typeof e.close !== 'string' || e.close <= e.open)) fail('Backup inválido: horário especial da exceção.', 400);
    }
    noDuplicates(p.schedule_exceptions, 'exceção de horário');
  }
  if (p.commission_payments !== undefined) {
    if (!Array.isArray(p.commission_payments)) fail('Backup inválido: pagamentos de comissão.', 400);
    for (const x of p.commission_payments) {
      if (!isObj(x) || !isId(x.id) || !professionalIds.has(x.professional_id) || !Number.isSafeInteger(x.amount_cents) || x.amount_cents <= 0) fail('Backup inválido: pagamento de comissão incompleto.', 400);
      if (!['pix', 'cash', 'card'].includes(x.method) || typeof x.note !== 'string') fail('Backup inválido: pagamento de comissão incompleto.', 400);
      for (const k of ['from', 'to', 'date']) if (typeof x[k] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x[k])) fail('Backup inválido: data de comissão.', 400);
    }
    noDuplicates(p.commission_payments, 'pagamento de comissão');
  }
  for (const e of p.audit) {
    if (!isObj(e)) fail('Backup inválido: registro de auditoria inválido.', 400);
    if (!isId(e.id) || !isId(e.actor) || typeof e.action !== 'string' || !e.action || typeof e.entity !== 'string' || !e.entity || !isInstant(e.at)) fail('Backup inválido: registro de auditoria incompleto.', 400);
  }
  noDuplicates(p.audit, 'registro de auditoria');
  // Despesas (Fase 1): backup antigo não tem a lista e continua válido;
  // se vier, cada lançamento é conferido como os demais.
  if (p.expenses !== undefined) {
    if (!Array.isArray(p.expenses)) fail('Backup inválido: despesas.', 400);
    for (const e of p.expenses) {
      if (!isObj(e)) fail('Backup inválido: despesa inválida.', 400);
      if (!isId(e.id) || !Number.isSafeInteger(e.amount_cents) || e.amount_cents <= 0) fail('Backup inválido: despesa incompleta.', 400);
      if (!EXPENSE_CATEGORIES.includes(e.category)) fail('Backup inválido: categoria de despesa.', 400);
      if (typeof e.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.date) || new Date(`${e.date}T12:00:00Z`).toISOString().slice(0, 10) !== e.date) fail('Backup inválido: data de despesa.', 400);
      if (typeof e.note !== 'string' || e.note.length > 200 || typeof e.recurring !== 'boolean') fail('Backup inválido: despesa incompleta.', 400);
      if (e.commitment !== undefined && typeof e.commitment !== 'boolean') fail('Backup inválido: despesa incompleta.', 400);
      if (e.paid_occurrences !== undefined && (!Array.isArray(e.paid_occurrences) || e.paid_occurrences.some(x => !isObj(x) || typeof x.date !== 'string' || typeof x.paid_at !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || !/^\d{4}-\d{2}-\d{2}$/.test(x.paid_at)))) fail('Backup inválido: pagamento de despesa.', 400);
    }
    noDuplicates(p.expenses, 'despesa');
  }
  if (p.incomes !== undefined) {
    if (!Array.isArray(p.incomes)) fail('Backup inválido: entradas.', 400);
    for (const i of p.incomes) {
      if (!isObj(i)) fail('Backup inválido: entrada inválida.', 400);
      if (!isId(i.id) || !Number.isSafeInteger(i.amount_cents) || i.amount_cents === 0) fail('Backup inválido: entrada incompleta.', 400);
      if (!['pix', 'cash', 'card'].includes(i.method)) fail('Backup inválido: entrada incompleta.', 400);
      if (typeof i.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(i.date) || new Date(`${i.date}T12:00:00Z`).toISOString().slice(0, 10) !== i.date) fail('Backup inválido: data de entrada.', 400);
      if (typeof i.note !== 'string' || i.note.length > 200) fail('Backup inválido: entrada incompleta.', 400);
    }
    noDuplicates(p.incomes, 'entrada');
  }
  for (const n of p.notices) {
    if (!isObj(n)) fail('Backup inválido: aviso inválido.', 400);
    if (!isId(n.id) || (n.customer_id !== null && !customerIds.has(n.customer_id))) fail('Backup inválido: aviso sem cliente válido.', 400);
    if (typeof n.message !== 'string' || !n.message.trim() || !isInstant(n.at) || typeof n.delivery_status !== 'string' || !n.delivery_status) fail('Backup inválido: aviso incompleto.', 400);
  }
  noDuplicates(p.notices, 'aviso');
}

export function dispatch(s, user, action, data = {}, now = new Date()) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('Dados inválidos.', 400);
  let normalized = false;
  const result = value => ({ result: value, write: normalized });
  const changed = value => ({ result: value, write: true });
  const admin = user?.role === 'admin';
  const customer = s.customers.find(c => c.id === user?.id);
  const requireLogin = () => { if (!user?.id) fail('Você precisa entrar na conta para continuar.', 401); };
  const requireAdmin = () => { requireLogin(); if (!admin) fail('Acesso exclusivo do barbeiro.', 403); };
  const requireCustomer = () => { requireLogin(); if (!customer) fail('Complete seu nome e telefone para reservar.', 422); return customer; };
  const appointment = id => { const a = s.appointments.find(a => a.id === id); if (!a || (!admin && !(staffPro && (a.professional_id || 'diniz') === staffPro.id) && a.customer_id !== user?.id)) fail('Agendamento não encontrado.', 404); return a; };
  // A5: a auto-confirmação era só visual em visible(); o status gravado
  // ficava 'pending' e o barbeiro não conseguia aprovar/recusar. Normaliza
  // no início de cada chamada: pendente com início já passado vira
  // 'confirmed' de verdade, e a normalização persiste junto com a próxima
  // escrita (leituras passam a escrever só quando há algo a normalizar).
  // Estado anterior à Fase 1 não tem despesas: nasce vazio e persiste
  // junto com a próxima escrita, sem migração separada.
  if (!Array.isArray(s.expenses)) { s.expenses = []; normalized = true; }
  if (!Array.isArray(s.incomes)) { s.incomes = []; normalized = true; }
  if (!Array.isArray(s.professionals) || !s.professionals.length) { s.professionals = seed().professionals; normalized = true; }
  if (!Array.isArray(s.schedule_exceptions)) { s.schedule_exceptions = []; normalized = true; }
  if (!Array.isArray(s.commission_payments)) { s.commission_payments = []; normalized = true; }
  if ('lunch' in s) { delete s.lunch; normalized = true; }
  for (const pro of s.professionals) if (typeof pro.login_email !== 'string') { pro.login_email = ''; normalized = true; }
  const staffPro = admin ? null : professionalForUser(s, user);
  for (const a of s.appointments) if (!a.professional_id) { a.professional_id = HOUSE.professionals[0].id; a.professional_name = HOUSE.professionals[0].name; normalized = true; }
  for (const a of s.appointments) {
    if (a.status === 'pending' && Date.parse(a.start) <= now.getTime()) { a.status = 'confirmed'; a.revision++; normalized = true; }
  }

  if (action === 'session') return result({ user: user ? { id: user.id, email: user.email, name: user.full_name, admin, professional: staffPro ? { id: staffPro.id, name: staffPro.name } : null } : null, customer: staffPro ? null : customer || null, today: dayOf(now), horizon: horizon(now) });
  if (action === 'services') return result({ services: s.services.filter(x => x.active), professionals: s.professionals.filter(x => x.active) });
  if (action === 'availability') {
    const day = date(data.date);
    const service = s.services.find(x => x.id === data.service_id && x.active);
    if (!service) fail('Escolha um serviço disponível.', 404);
    const original = data.exclude ? appointment(data.exclude) : null;
    const professional = s.professionals.find(x => x.id === (data.professional_id || original?.professional_id || 'diniz') && x.active);
    if (!professional) fail('Escolha um barbeiro disponível.', 404);
    const duration = original ? (Date.parse(original.end) - Date.parse(original.start)) / 60000 : service.reserved_minutes;
    const slots = [];
    const opening = effectiveOpening(s, day, professional.id);
    const lastStart = lastStartFor(opening, duration);
    if (!service.consultation && opening && lastStart) for (let mins = minutesOf(opening[0]); mins <= minutesOf(lastStart); mins += 30) {
      const t = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
      const start = instant(`${day}T${t}:00-03:00`);
      try { checkSlot(s, start, duration, now, false, original?.id, false, professional.id); slots.push({ start, time: t, warning: warning(s, start, original?.id, professional.id) }); }
      catch (e) { if (!(e instanceof RuleError)) throw e; }
    }
    return result({ slots, professional });
  }
  const STAFF_ACTIONS = ['adminAgenda', 'adminReserve', 'adminChange', 'adminCommission'];
  if (action.startsWith('admin') && !(staffPro && STAFF_ACTIONS.includes(action))) requireAdmin();
  if (['service', 'block', 'unblock', 'customerBlock', 'customerDelete', 'backup', 'restore'].includes(action)) requireAdmin();
  if (staffPro && ['profile', 'history', 'reserve', 'change'].includes(action)) fail('Esta conta é do barbeiro: use o painel da sua agenda.', 403);
  if (action === 'profile') {
    requireLogin();
    const name = text(data.name, 'seu nome'), number = phone(data.phone);
    if (typeof data.price_notices !== 'boolean') fail('Informe a preferência de avisos.', 400);
    if (customer && customer.phone !== number) fail('Para trocar o telefone, entre em contato com o barbeiro.');
    const phoneOwner = s.customers.find(c => c.phone === number && c.id !== user.id);
    if (phoneOwner) fail('Não foi possível salvar esses dados. Fale com o barbeiro.', 409);
    if (customer) Object.assign(customer, { name, price_notices: data.price_notices });
    else s.customers.push({ id: user.id, name, phone: number, email: user.email, blocked: false, price_notices: data.price_notices });
    // A2b: vincula agendamentos manuais órfãos feitos com este telefone antes do cadastro.
    for (const a of s.appointments.filter(a => a.phone === number && a.customer_id === null)) a.customer_id = user.id;
    event(s, user, action, user.id, now);
    return changed({ message: 'Dados salvos.' });
  }
  if (action === 'history') {
    requireLogin();
    return result({ appointments: s.appointments.filter(a => a.customer_id === user.id).sort((a, b) => b.start.localeCompare(a.start)).map(a => visible(s, a, now)), notifications: s.notices.filter(n => n.customer_id === user.id).slice(-30).reverse() });
  }
  if (action === 'reserve' || action === 'adminReserve') {
    const manual = action === 'adminReserve';
    const key = text(data.request_key, 'a identificação da reserva', 8, 100);
    const start = instant(data.start);
    const service = s.services.find(x => x.id === data.service_id && x.active);
    if (!service || (service.consultation && !manual)) fail('Esse serviço precisa de consulta com o barbeiro.', 400);
    // Para reserva manual, o telefone vem do formulário do barbeiro.
    // Para reserva online, vem do cadastro do cliente logado.
    const number = manual ? phone(data.phone) : requireCustomer().phone;
    const c = manual
      ? s.customers.find(cust => cust.phone === number) || null
      : requireCustomer();
    if (c?.blocked) fail('Entre em contato com o barbeiro para agendar.', 403);
    const attendee = text(data.attendee || c?.name, 'o nome de quem será atendido');
    if (staffPro && data.professional_id && data.professional_id !== staffPro.id) fail('Você só lança atendimento na sua própria agenda.', 403);
    const professional = s.professionals.find(x => x.id === (staffPro ? staffPro.id : data.professional_id || 'diniz') && x.active);
    if (!professional) fail('Escolha um barbeiro disponível.', 404);
    const existing = s.appointments.find(a => a.request_key === key && a.created_by === user.id);
    if (existing) {
      if (existing.service_id !== service.id || existing.start !== start || existing.attendee !== attendee || existing.phone !== number || (existing.professional_id || 'diniz') !== professional.id) fail('Essa identificação já foi usada. Inicie uma nova reserva.');
      return result({ appointment: visible(s, existing, now) });
    }
    const count = futureCount(s, number, now);
    if (!manual && count >= 2) fail('Você já tem dois agendamentos futuros. Cancele ou remarque um deles.');
    const minutes = service.consultation ? int(data.duration, 15, 480) : service.reserved_minutes;
    const end = checkSlot(s, start, minutes, now, manual, undefined, manual, professional.id);
    const a = { id: uid(), customer_id: c?.id || null, created_by: user.id, phone: number, attendee, service_id: service.id, service_name: service.name, professional_id: professional.id, professional_name: professional.name, start, end, expected_minutes: service.consultation ? minutes : service.expected_minutes, delay_minutes: 0, price_cents: service.consultation ? int(data.price_cents) : service.price_cents, status: !manual && count ? 'pending' : 'confirmed', origin: manual ? 'manual' : 'online', revision: 0, request_key: key, scheduled_at: now.toISOString() };
    s.appointments.push(a); event(s, user, action, a.id, now); notify(s, a, 'Agendamento registrado. Consulte os detalhes em Meus horários.', now);
    return changed({ appointment: visible(s, a, now) });
  }
  if (action === 'change' || action === 'adminChange') {
    requireLogin(); const a = appointment(data.id);
    if (staffPro && !['complete', 'no_show', 'reopen', 'approve', 'refuse', 'cancel'].includes(data.action)) fail('Na sua agenda você conclui, marca falta, aprova ou cancela atendimentos.', 403);
    if (action === 'change' || ['cancel', 'reschedule'].includes(data.action)) {
      const requested = change(s, a, data.action, data.start, now, action === 'adminChange');
      event(s, user, requested ? 'requestChange' : data.action, a.id, now);
      return changed({ appointment: visible(s, a, now), requested, message: requested ? 'Pedido enviado ao barbeiro.' : 'Agendamento atualizado.' });
    }
    const current = visible(s, a, now).status;
    // Concluir, falta, atraso, valor e reabrir são só do barbeiro:
    // pela ação 'change' o cliente só cancela/remarca (acima).
    if (action !== 'adminChange') fail('Ação inválida.', 400);
    if (data.action === 'reopen') {
      // Desfazer do arrastar pra concluir: volta pra confirmado, mas
      // nunca por cima de pagamento já lançado.
      if (current !== 'completed') fail('Esse atendimento não está concluído.');
      if (s.payments.some(p => p.appointment_id === a.id)) fail('Já existe pagamento lançado neste atendimento, então ele não pode ser reaberto.');
      a.status = 'confirmed';
    } else if (['approve', 'refuse'].includes(data.action)) {
      if (current !== 'pending') fail('Essa reserva não está aguardando aprovação.');
      a.status = data.action === 'approve' ? 'confirmed' : 'cancelled';
    } else if (['complete', 'no_show'].includes(data.action)) {
      if (!ACTIVE.includes(current)) fail('Esse atendimento não está ativo.');
      a.status = data.action === 'complete' ? 'completed' : 'no_show';
    } else if (data.action === 'delay' || data.action === 'price') {
      if (!ACTIVE.includes(current)) fail('Esse atendimento não está ativo.');
      if (data.action === 'delay') a.delay_minutes = int(data.minutes, 0, 240);
      else a.price_cents = int(data.price_cents);
    } else fail('Ação inválida.', 400);
    a.revision++; event(s, user, data.action, a.id, now);
    return changed({ appointment: visible(s, a, now) });
  }
  if (action === 'payment') {
    requireLogin(); if (!admin && !staffPro) fail('Acesso exclusivo do barbeiro.', 403);
    const a = appointment(data.id), amount = int(data.amount, -10000000), reason = typeof data.reason === 'string' ? data.reason.trim() : '';
    const key = text(data.request_key, 'a identificação do pagamento', 8, 100);
    if (!amount || !['pix', 'cash', 'card'].includes(data.method) || reason.length > 200) fail('Informe valor e forma de pagamento válidos.', 400);
    const existing = s.payments.find(p => p.request_key === key);
    if (existing) {
      if (existing.appointment_id !== a.id || existing.amount !== amount || existing.method !== data.method || existing.reason !== reason) fail('Identificação já usada em outro movimento.');
      return result({ message: 'Movimento já registrado.' });
    }
    if (amount < 0 && (!reason || paid(s, a.id) + amount < 0)) fail('Informe o motivo e limite a devolução ao valor recebido.');
    s.payments.push({ id: uid(), appointment_id: a.id, amount, method: data.method, reason, request_key: key, received_at: now.toISOString() });
    a.revision++; event(s, user, action, a.id, now);
    return changed({ message: 'Movimento registrado.' });
  }
  if (action === 'adminAgenda') {
    const day = date(data.date);
    const own = a => !staffPro || (a.professional_id || 'diniz') === staffPro.id;
    const appointments = s.appointments.filter(a => dayOf(a.start) === day && own(a)).sort((a, b) => a.start.localeCompare(b.start)).map(a => visible(s, a, now));
    const ownIds = new Set(s.appointments.filter(own).map(a => a.id));
    const payments = s.payments.filter(p => dayOf(p.received_at) === day && (!staffPro || ownIds.has(p.appointment_id)));
    const dayIncomes = staffPro ? [] : (Array.isArray(s.incomes) ? s.incomes : []).filter(i => i.date === day);
    const day_by_method = { pix: 0, cash: 0, card: 0 };
    for (const p of payments) if (p.method in day_by_method) day_by_method[p.method] += p.amount;
    for (const i of dayIncomes) if (i.method in day_by_method) day_by_method[i.method] += i.amount_cents;
    const exceptions = [...s.schedule_exceptions]
      .filter(e => e.date >= addDays(dayOf(now), -7) && (!staffPro || !e.professional_id || e.professional_id === staffPro.id))
      .sort((a, b) => a.date.localeCompare(b.date));
    const base = {
      appointments,
      blocks: s.blocks.filter(b => dayOf(b.start) <= day && dayOf(b.end) >= day && (!staffPro || !b.professional_id || b.professional_id === staffPro.id)),
      requests: s.requests.filter(r => r.status === 'pending' && ownIds.has(r.appointment_id)).map(r => ({ ...r, appointment: visible(s, appointment(r.appointment_id), now) })),
      received_cents: payments.reduce((sum, p) => sum + p.amount, 0) + dayIncomes.reduce((sum, i) => sum + i.amount_cents, 0),
      due_cents: appointments.filter(a => a.status === 'completed').reduce((sum, a) => sum + Math.max(0, a.price_cents - a.paid_cents), 0),
      day_by_method,
      week: weekSummary(s, now, staffPro?.id || null),
      services: s.services,
      professionals: professionalSummary(s, day).filter(pro => !staffPro || pro.id === staffPro.id),
      schedule_exceptions: exceptions,
      staff: staffPro ? { id: staffPro.id, name: staffPro.name } : null,
    };
    if (staffPro) return result({ ...base, away_customers: null, month: null, finance: null, customers: [] });
    return result({ ...base, away_customers: awayCustomers(s, now), month: monthSummary(s, day), finance: financeSummary(s, day, now), customers: s.customers });
  }
  if (action === 'adminProfessionalSave') {
    const name = text(data.name, 'o nome do profissional');
    const commission_percent = int(data.commission_percent, 0, 100);
    const login_email = emailValue(data.login_email || '');
    if (login_email && login_email === (user.email || '').toLowerCase()) fail('O login do barbeiro precisa ser diferente do login do dono.', 400);
    if (login_email && s.professionals.some(x => x.id !== data.id && x.login_email === login_email)) fail('Esse e-mail já é o login de outro barbeiro.', 409);
    let pro = data.id ? s.professionals.find(x => x.id === data.id) : null;
    if (data.id && !pro) fail('Profissional não encontrado.', 404);
    const active = typeof data.active === 'boolean' ? data.active : pro?.active !== false;
    if (pro && pro.active && !active) {
      const future = s.appointments.filter(a => (a.professional_id || 'diniz') === pro.id && ACTIVE.includes(a.status) && Date.parse(a.end) > now.getTime());
      if (future.length) fail(`Resolva os ${future.length} atendimentos futuros de ${pro.name} antes de desativar.`);
      if (s.professionals.filter(x => x.active).length <= 1) fail('A casa precisa de pelo menos um barbeiro ativo.');
    }
    if (!pro) {
      const slug = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'barbeiro';
      let id = slug, n = 2;
      while (s.professionals.some(x => x.id === id)) id = `${slug}-${n++}`;
      pro = { id, name, commission_percent, active, login_email };
      s.professionals.push(pro);
    } else {
      Object.assign(pro, { name, commission_percent, active, login_email });
      // Histórico mantém o nome gravado; agenda viva acompanha a troca.
      for (const a of s.appointments) if (a.professional_id === pro.id && ACTIVE.includes(a.status)) a.professional_name = pro.name;
    }
    event(s, user, action, pro.id, now);
    return changed({ message: 'Profissional salvo.', professional: pro });
  }
  if (action === 'adminExceptionSave') {
    const exceptionDate = date(data.date);
    const professional_id = data.professional_id || null;
    if (professional_id && !s.professionals.some(x => x.id === professional_id)) fail('Profissional não encontrado.', 404);
    if (typeof data.closed !== 'boolean') fail('Informe se a casa fecha nesse dia.', 400);
    const reason = typeof data.reason === 'string' ? data.reason.trim() : '';
    if (reason.length > 120) fail('Motivo muito longo.', 400);
    const open = data.closed ? null : timeValue(data.open, 'o horário de abertura');
    const close = data.closed ? null : timeValue(data.close, 'o horário de fechamento');
    if (!data.closed && close <= open) fail('O fechamento precisa ser depois da abertura.', 400);
    // Não esconde atendimento vivo: exceção que deixa reserva fora do
    // horário é recusada até o dono resolver com o cliente.
    const conflicts = s.appointments.filter(a => ACTIVE.includes(a.status) && dayOf(a.start) === exceptionDate
      && (!professional_id || (a.professional_id || 'diniz') === professional_id)
      && (data.closed || timeOf(a.start) < open || timeOf(a.end) > close));
    if (conflicts.length) fail(`Resolva os ${conflicts.length} atendimentos desse dia antes de mudar o horário.`);
    let exception = data.id ? s.schedule_exceptions.find(e => e.id === data.id) : null;
    if (data.id && !exception) fail('Exceção não encontrada.', 404);
    if (!exception) exception = s.schedule_exceptions.find(e => e.date === exceptionDate && (e.professional_id || null) === professional_id) || null;
    if (exception) Object.assign(exception, { date: exceptionDate, professional_id, closed: data.closed, open, close, reason });
    else { exception = { id: uid(), date: exceptionDate, professional_id, closed: data.closed, open, close, reason }; s.schedule_exceptions.push(exception); }
    event(s, user, action, exception.id, now);
    return changed({ message: data.closed ? 'Dia fechado na agenda.' : 'Horário especial salvo.', exception });
  }
  if (action === 'adminExceptionDelete') {
    if (!s.schedule_exceptions.some(e => e.id === data.id)) fail('Exceção não encontrada.', 404);
    s.schedule_exceptions = s.schedule_exceptions.filter(e => e.id !== data.id);
    event(s, user, action, data.id, now);
    return changed({ message: 'Exceção removida. Horário normal de volta.' });
  }
  if (action === 'adminCommission') {
    const from = date(data.from), to = date(data.to);
    if (to < from) fail('O fim do período precisa ser depois do início.', 400);
    const pro = staffPro || s.professionals.find(x => x.id === data.professional_id);
    if (!pro) fail('Profissional não encontrado.', 404);
    return result({ report: commissionReport(s, pro, from, to) });
  }
  if (action === 'adminCommissionPay') {
    const pro = s.professionals.find(x => x.id === data.professional_id);
    if (!pro) fail('Profissional não encontrado.', 404);
    const from = date(data.from), to = date(data.to), payDate = date(data.date);
    if (to < from) fail('O fim do período precisa ser depois do início.', 400);
    const amount_cents = int(data.amount_cents, 1);
    if (!['pix', 'cash', 'card'].includes(data.method)) fail('Escolha a forma de pagamento.', 400);
    const note = typeof data.note === 'string' ? data.note.trim() : '';
    if (note.length > 200) fail('Observação muito longa.', 400);
    const report = commissionReport(s, pro, from, to);
    if (amount_cents > report.balance_cents) fail(`O saldo de comissão do período é ${report.balance_cents} centavos. Confira o valor.`);
    const expense = { id: uid(), amount_cents, category: 'commission', date: payDate, note: note || `Comissão de ${pro.name}`, recurring: false, commitment: false, paid_occurrences: [] };
    s.expenses.push(expense);
    const payment = { id: uid(), professional_id: pro.id, from, to, amount_cents, method: data.method, date: payDate, note, expense_id: expense.id };
    s.commission_payments.push(payment);
    event(s, user, action, payment.id, now);
    return changed({ message: 'Comissão paga e lançada na gestão.', payment, report: commissionReport(s, pro, from, to) });
  }
  if (action === 'adminCommissionPaymentDelete') {
    const payment = s.commission_payments.find(x => x.id === data.id);
    if (!payment) fail('Pagamento de comissão não encontrado.', 404);
    s.commission_payments = s.commission_payments.filter(x => x.id !== data.id);
    if (payment.expense_id) s.expenses = s.expenses.filter(e => e.id !== payment.expense_id);
    event(s, user, action, data.id, now);
    return changed({ message: 'Pagamento de comissão excluído.' });
  }
  if (action === 'adminExpenseSave') {
    const amount_cents = int(data.amount_cents, 1);
    if (!EXPENSE_CATEGORIES.includes(data.category)) fail('Escolha uma categoria de gasto.', 400);
    const expenseDate = date(data.date);
    const note = typeof data.note === 'string' ? data.note.trim() : '';
    if (note.length > 200) fail('Observação muito longa.', 400);
    if (typeof data.recurring !== 'boolean') fail('Informe se o gasto se repete todo mês.', 400);
    let expense = data.id ? s.expenses.find(e => e.id === data.id) : null;
    if (data.id && !expense) fail('Gasto não encontrado.', 404);
    const commitment = data.recurring || expenseDate > dayOf(now) || expense?.commitment === true;
    if (expense) Object.assign(expense, { amount_cents, category: data.category, date: expenseDate, note, recurring: data.recurring, commitment });
    else { expense = { id: uid(), amount_cents, category: data.category, date: expenseDate, note, recurring: data.recurring, commitment, paid_occurrences: [] }; s.expenses.push(expense); }
    event(s, user, action, expense.id, now);
    return changed({ message: expenseDate > dayOf(now) ? 'Gasto futuro registrado como compromisso.' : 'Gasto lançado.', expense });
  }
  if (action === 'adminExpensePay') {
    const expense = s.expenses.find(e => e.id === data.id);
    if (!expense) fail('Gasto não encontrado.', 404);
    const occ = date(data.date);
    if (!expenseOccurrences(expense, occ, occ).includes(occ)) fail('Vencimento não encontrado para este gasto.', 404);
    if (!Array.isArray(expense.paid_occurrences)) expense.paid_occurrences = [];
    if (!expense.paid_occurrences.some(x => x.date === occ)) {
      expense.paid_occurrences.push({ date: occ, paid_at: dayOf(now) });
      event(s, user, action, expense.id, now);
    }
    return changed({ message: 'Conta marcada como paga.', expense });
  }
  if (action === 'adminExpenseDelete') {
    if (!s.expenses.some(e => e.id === data.id)) fail('Gasto não encontrado.', 404);
    s.expenses = s.expenses.filter(e => e.id !== data.id);
    event(s, user, action, data.id, now);
    return changed({ message: 'Gasto excluído.' });
  }
  // Entrada manual (grill 2): dinheiro que entrou sem atendimento na
  // agenda, ou que faltou lançar. Editar/excluir livre, só barbeiro.
  if (action === 'adminIncomeSave') {
    const amount_cents = int(data.amount_cents, -10000000);
    if (!amount_cents || !['pix', 'cash', 'card'].includes(data.method)) fail('Informe valor e forma de pagamento válidos.', 400);
    const incomeDate = date(data.date);
    const note = typeof data.note === 'string' ? data.note.trim() : '';
    if (note.length > 200) fail('Observação muito longa.', 400);
    let income = data.id ? s.incomes.find(i => i.id === data.id) : null;
    if (data.id && !income) fail('Entrada não encontrada.', 404);
    if (income) Object.assign(income, { amount_cents, method: data.method, date: incomeDate, note });
    else { income = { id: uid(), amount_cents, method: data.method, date: incomeDate, note }; s.incomes.push(income); }
    event(s, user, action, income.id, now);
    return changed({ message: 'Entrada lançada.', income });
  }
  if (action === 'adminIncomeDelete') {
    if (!s.incomes.some(i => i.id === data.id)) fail('Entrada não encontrada.', 404);
    s.incomes = s.incomes.filter(i => i.id !== data.id);
    event(s, user, action, data.id, now);
    return changed({ message: 'Entrada excluída.' });
  }
  // Correção de pagamento de atendimento já lançado: valor, forma, data
  // e motivo editáveis; excluir também. O total recebido do atendimento
  // nunca fica negativo.
  if (action === 'adminPaymentUpdate') {
    const pay = s.payments.find(p => p.id === data.id);
    if (!pay) fail('Pagamento não encontrado.', 404);
    const amount = int(data.amount, -10000000);
    const reason = typeof data.reason === 'string' ? data.reason.trim() : '';
    if (!amount || !['pix', 'cash', 'card'].includes(data.method) || reason.length > 200) fail('Informe valor e forma de pagamento válidos.', 400);
    const payDate = date(data.date);
    if (paid(s, pay.appointment_id) - pay.amount + amount < 0) fail('O total recebido do atendimento não pode ficar negativo.');
    Object.assign(pay, { amount, method: data.method, reason, received_at: `${payDate}T15:00:00.000Z` });
    event(s, user, action, pay.id, now);
    return changed({ message: 'Pagamento corrigido.', payment: pay });
  }
  if (action === 'adminPaymentDelete') {
    const pay = s.payments.find(p => p.id === data.id);
    if (!pay) fail('Pagamento não encontrado.', 404);
    if (paid(s, pay.appointment_id) - pay.amount < 0) fail('Excluir deixaria o total recebido negativo. Corrija a devolução antes.');
    s.payments = s.payments.filter(p => p.id !== data.id);
    event(s, user, action, data.id, now);
    return changed({ message: 'Pagamento excluído.' });
  }
  if (action === 'decide') {
    requireLogin(); if (!admin && !staffPro) fail('Acesso exclusivo do barbeiro.', 403);
    const r = s.requests.find(r => r.id === data.id && r.status === 'pending');
    if (!r || typeof data.approve !== 'boolean') fail('Pedido não encontrado ou decisão inválida.', 404);
    const a = appointment(r.appointment_id);
    if (data.approve) {
      if (r.revision !== a.revision) fail('O atendimento mudou. Recuse o pedido antigo e revise a situação.');
      change(s, a, r.action, r.start, now, true);
    }
    r.status = data.approve ? 'approved' : 'refused'; event(s, user, action, r.id, now);
    notify(s, a, data.approve ? 'Seu pedido de alteração foi aprovado.' : 'Seu pedido de alteração foi recusado. Entre em contato com o barbeiro.', now);
    return changed({ message: 'Pedido resolvido.' });
  }
  if (action === 'block') {
    const start = instant(data.start), end = instant(data.end), reason = text(data.reason, 'o motivo');
    if (end <= start) fail('O fim do bloqueio deve ser depois do início.', 400);
    if (s.appointments.some(a => ACTIVE.includes(a.status) && (!data.professional_id || (a.professional_id || 'diniz') === data.professional_id) && a.start < end && a.end > start)) fail('Resolva os agendamentos desse período antes de bloquear.');
    s.blocks.push({ id: uid(), start, end, reason, professional_id: data.professional_id && s.professionals.some(x => x.id === data.professional_id) ? data.professional_id : null }); event(s, user, action, start, now);
    return changed({ message: 'Período bloqueado.' });
  }
  if (action === 'unblock') {
    if (!s.blocks.some(b => b.id === data.id)) fail('Bloqueio não encontrado.', 404);
    s.blocks = s.blocks.filter(b => b.id !== data.id); event(s, user, action, data.id, now);
    return changed({ message: 'Horário liberado.' });
  }
  if (action === 'service' || action === 'adminServiceSave') {
    let service = data.id ? s.services.find(x => x.id === data.id) : null;
    if (data.id && !service) fail('Serviço não encontrado.', 404);
    if (action === 'service' && service?.consultation) fail('Serviço não encontrado.', 404);
    const name = data.name !== undefined ? text(data.name, 'o nome do serviço') : service?.name;
    if (!name) fail('Informe o nome do serviço.', 400);
    const consultation = typeof data.consultation === 'boolean' ? data.consultation : Boolean(service?.consultation);
    const reserved = consultation ? null : int(data.reserved_minutes ?? service?.reserved_minutes, 5, 480);
    const expected = consultation ? null : int(data.expected_minutes ?? service?.expected_minutes, 5, 480);
    if (!consultation && expected < reserved) fail('A duração estimada não pode ser menor que o tempo reservado.', 400);
    const price_cents = consultation ? null : int(data.price_cents ?? service?.price_cents);
    const price_from = typeof data.price_from === 'boolean' ? data.price_from : Boolean(service?.price_from);
    const active = typeof data.active === 'boolean' ? data.active : service?.active !== false;
    if (service?.active && !active) {
      const future = s.appointments.filter(a => a.service_id === service.id && ACTIVE.includes(a.status) && Date.parse(a.end) > now.getTime());
      if (future.length) fail(`Resolva os ${future.length} atendimentos futuros de ${service.name} antes de desativar.`);
    }
    const previousPrice = service?.price_cents;
    if (!service) {
      service = { id: Math.max(0, ...s.services.map(x => x.id)) + 1, name, price_cents, reserved_minutes: reserved, expected_minutes: expected, consultation, price_from, active };
      s.services.push(service);
    } else {
      Object.assign(service, { name, price_cents, reserved_minutes: reserved, expected_minutes: expected, consultation, price_from, active });
    }
    if (previousPrice !== undefined && previousPrice !== null && previousPrice !== price_cents) {
      for (const c of s.customers.filter(c => c.price_notices)) {
        notify(s, { customer_id: c.id }, `O preço de ${service.name} foi atualizado. Reservas já feitas mantêm o valor combinado.`, now);
      }
    }
    event(s, user, action, service.id, now);
    return changed({ message: 'Serviço salvo. Reservas existentes mantêm preço e duração.', service });
  }
  if (action === 'customerBlock') {
    const c = s.customers.find(c => c.id === data.id);
    if (!c || typeof data.blocked !== 'boolean') fail('Cadastro inválido.', 400);
    c.blocked = data.blocked; event(s, user, action, data.id, now); return changed({ message: 'Cadastro atualizado.' });
  }
  if (action === 'customerDelete') {
    // Exclusão LGPD a pedido do cliente, executada pelo barbeiro. Apaga o
    // cadastro e anonimiza os atendimentos (inclusive manuais órfãos com o
    // mesmo telefone): nome vira 'Cliente removido', telefone e vínculo
    // somem, avisos e pedidos pendentes são apagados e o motivo dos
    // pagamentos é limpo. Valores, serviços e datas ficam, sem identidade,
    // para o fechamento do caixa não quebrar. A confirmação forte é o nome
    // digitado, conferido também aqui para chamada acidental não apagar.
    const c = s.customers.find(c => c.id === data.id);
    if (!c) fail('Cliente não encontrado.', 404);
    if (c.id === user.id) fail('A conta do barbeiro não pode ser excluída por aqui.');
    const confirmName = typeof data.confirm_name === 'string' ? data.confirm_name.trim().toLowerCase() : '';
    if (!confirmName || confirmName !== c.name.trim().toLowerCase()) fail('Digite o nome do cliente para confirmar a exclusão.', 400);
    const mine = s.appointments.filter(a => a.customer_id === c.id || a.phone === c.phone);
    // Atendimento ativo que ainda não terminou bloqueia: cancelar junto
    // esconderia uma reserva viva do barbeiro e do cliente. Cancela-se
    // antes, com o cliente ciente, e depois exclui.
    if (mine.some(a => ACTIVE.includes(a.status) && Date.parse(a.end) > now.getTime())) {
      fail('Este cliente tem atendimento futuro ativo. Cancele o atendimento antes de excluir os dados.');
    }
    const ids = new Set(mine.map(a => a.id));
    for (const a of mine) {
      a.customer_id = null;
      a.attendee = 'Cliente removido';
      a.phone = '';
      if (a.created_by === c.id) a.created_by = 'removed';
      a.revision++;
    }
    for (const pay of s.payments) if (ids.has(pay.appointment_id)) pay.reason = '';
    s.requests = s.requests.filter(r => !ids.has(r.appointment_id));
    s.notices = s.notices.filter(n => n.customer_id !== c.id);
    // Auditoria antiga não guarda o identificador apagado; o evento novo
    // registra a exclusão sem nome, telefone ou e-mail.
    for (const e of s.audit) {
      if (e.actor === c.id) e.actor = 'removed';
      if (e.entity === c.id) e.entity = 'removed';
    }
    s.customers = s.customers.filter(x => x.id !== c.id);
    event(s, user, action, 'removed', now);
    return changed({ message: 'Dados do cliente excluídos.', anonymized_appointments: mine.length });
  }
  if (action === 'backup') return result({ version: 1, exported_at: now.toISOString(), payload: s });
  if (action === 'restore') {
    const backup = data.backup;
    if (!backup || typeof backup !== 'object' || Array.isArray(backup)) fail('Backup inválido.', 400);
    if (backup.version !== 1) fail('Backup incompatível com esta versão.', 400);
    const payload = backup.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) fail('Backup inválido.', 400);
    validateBackup(payload);
    const empty = ['customers', 'appointments', 'payments', 'expenses', 'incomes', 'requests', 'blocks', 'schedule_exceptions', 'commission_payments', 'audit', 'notices'].every(k => Array.isArray(s[k]) && s[k].length === 0);
    if (!empty && data.confirm !== true) fail('A agenda atual não está vazia. Confirme a restauração para substituir os dados.', 409);
    for (const key of ['services', 'customers', 'appointments', 'payments', 'requests', 'blocks', 'audit', 'notices']) s[key] = structuredClone(payload[key]);
    s.schedule_exceptions = structuredClone(payload.schedule_exceptions || []);
    s.commission_payments = structuredClone(payload.commission_payments || []);
    delete s.lunch;
    s.expenses = structuredClone(payload.expenses || []);
    s.incomes = structuredClone(payload.incomes || []);
    s.professionals = structuredClone(payload.professionals || seed().professionals);
    return changed({ message: 'Backup restaurado.', counts: { customers: s.customers.length, appointments: s.appointments.length, payments: s.payments.length, expenses: s.expenses.length, incomes: s.incomes.length } });
  }
  fail('Ação não encontrada.', 404);
}
