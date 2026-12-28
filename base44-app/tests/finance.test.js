import test from 'node:test';
import assert from 'node:assert/strict';
import { seed, dispatch } from '../supabase/functions/barber/shared/domain.js';
import { flowBars, categoryBars, categoryLabel, comparisonView, dueAlertText, EXPENSE_CATEGORY_BUTTONS } from '../src/finance.js';
import { readFileSync } from 'node:fs';

const admin = { id: 'barber', role: 'admin' };
const client = { id: 'alice', email: 'alice@example.test', role: 'user', full_name: 'Alice' };
const now = new Date('2026-12-28T15:00:00Z'); // 28/12 12h em São Paulo
const finance = (s, date = '2026-12-28') => dispatch(s, admin, 'adminAgenda', { date }, now).result.finance;
const save = (s, data, user = admin) => dispatch(s, user, 'adminExpenseSave', data, now);

test('lançar, editar e excluir gasto; só o barbeiro acessa', () => {
  const s = seed();
  const { expense } = save(s, { amount_cents: 8000, category: 'product', date: '2026-12-10', note: 'pomada', recurring: false }).result;
  assert.equal(finance(s).expense_cents, 8000);
  save(s, { id: expense.id, amount_cents: 9500, category: 'supplier', date: '2026-12-11', note: '', recurring: false });
  assert.equal(finance(s).expense_cents, 9500);
  assert.equal(finance(s).by_category[0].category, 'supplier');
  dispatch(s, admin, 'adminExpenseDelete', { id: expense.id }, now);
  assert.equal(finance(s).expense_cents, 0);
  assert.throws(() => save(s, { amount_cents: 100, category: 'product', date: '2026-12-10', note: '', recurring: false }, client), /exclusivo do barbeiro/);
  assert.throws(() => dispatch(s, client, 'adminExpenseDelete', { id: 'x' }, now), /exclusivo do barbeiro/);
  assert.throws(() => dispatch(s, null, 'adminExpenseSave', { amount_cents: 100, category: 'product', date: '2026-12-10', recurring: false }, now), /entrar na conta/);
});

test('validação: valor, categoria, data e recorrência', () => {
  const s = seed();
  assert.throws(() => save(s, { amount_cents: 0, category: 'product', date: '2026-12-10', recurring: false }), /valor válido/);
  assert.throws(() => save(s, { amount_cents: -500, category: 'product', date: '2026-12-10', recurring: false }), /valor válido/);
  assert.throws(() => save(s, { amount_cents: 100, category: 'viagem', date: '2026-12-10', recurring: false }), /categoria/);
  assert.throws(() => save(s, { amount_cents: 100, category: 'rent', date: '2026-02-30', recurring: false }), /data válida/);
  assert.throws(() => save(s, { amount_cents: 100, category: 'rent', date: '2026-12-10' }), /repete todo mês/);
});

test('fluxo do mês: entra (pagamentos) × sai × sobra, por categoria e dia a dia', () => {
  const s = seed();
  s.appointments.push({ id: 'a1', customer_id: null, created_by: 'barber', phone: '+5535999990000', attendee: 'Cliente', service_id: 1, service_name: 'Corte de cabelo', start: '2026-12-05T12:00:00Z', end: '2026-12-05T13:00:00Z', expected_minutes: 60, delay_minutes: 0, price_cents: 3000, status: 'completed', origin: 'manual', revision: 0, request_key: 'k1', scheduled_at: '2026-12-05T12:00:00Z' });
  s.payments.push({ id: 'p1', appointment_id: 'a1', amount: 30000, method: 'pix', reason: '', request_key: 'pk1', received_at: '2026-12-05T13:00:00Z' });
  save(s, { amount_cents: 8000, category: 'product', date: '2026-12-10', note: '', recurring: false });
  save(s, { amount_cents: 2000, category: 'energy', date: '2026-12-10', note: '', recurring: false });
  save(s, { amount_cents: 5000, category: 'product', date: '2026-11-20', note: '', recurring: false }); // outro mês
  const f = finance(s);
  assert.equal(f.income_cents, 30000);
  assert.equal(f.expense_cents, 10000);
  assert.equal(f.balance_cents, 20000);
  assert.deepEqual(f.by_category, [
    { category: 'product', cents: 8000, percent: 80 },
    { category: 'energy', cents: 2000, percent: 20 },
  ]);
  assert.equal(f.daily_flow.length, 28); // até hoje
  assert.equal(f.daily_flow[4].income_cents, 30000);
  assert.equal(f.daily_flow[9].expense_cents, 10000);
  assert.equal(f.daily_flow[27].balance_cents, 20000);
});

test('gasto futuro é compromisso: não entra no realizado, aparece nas próximas saídas', () => {
  const s = seed();
  save(s, { amount_cents: 70000, category: 'rent', date: '2027-01-05', note: 'aluguel', recurring: false });
  save(s, { amount_cents: 3000, category: 'product', date: '2026-12-30', note: '', recurring: false });
  const f = finance(s);
  assert.equal(f.expense_cents, 0);
  assert.equal(f.balance_cents, 0);
  assert.equal(f.upcoming_cents, 73000);
  assert.deepEqual(f.upcoming.map(u => u.date), ['2026-12-30', '2027-01-05']);
});

test('recorrente mensal: projeta ocorrência do mês e futuras, sem duplicar', () => {
  const s = seed();
  save(s, { amount_cents: 70000, category: 'rent', date: '2026-10-05', note: 'aluguel', recurring: true });
  const f = finance(s);
  assert.equal(f.expense_cents, 70000); // só a ocorrência de dezembro no realizado
  assert.deepEqual(f.upcoming.map(u => u.date), ['2026-12-05', '2027-01-05', '2027-02-05']); // dez vencida não paga + futuras
  // Mês passado também enxerga a ocorrência dele.
  assert.equal(finance(s, '2026-11-15').expense_cents, 70000);
  // Dia 31 em mês curto cai no último dia.
  const s2 = seed();
  save(s2, { amount_cents: 1000, category: 'energy', date: '2026-01-31', note: '', recurring: true });
  assert.equal(finance(s2, '2026-02-15').daily_flow.length, 28); // mês passado: fluxo do mês inteiro
  const feb = dispatch(s2, admin, 'adminAgenda', { date: '2026-02-28' }, new Date('2026-03-10T15:00:00Z')).result.finance;
  assert.equal(feb.expense_cents, 1000);
  assert.equal(feb.daily_flow[27].expense_cents, 1000); // 28/02
});

test('backup antigo sem despesas restaura; backup novo leva as despesas', () => {
  const s = seed();
  save(s, { amount_cents: 8000, category: 'product', date: '2026-12-10', note: 'pomada', recurring: false });
  const backup = dispatch(s, admin, 'backup', {}, now).result;
  const restored = seed();
  const counts = dispatch(restored, admin, 'restore', { backup }, now).result.counts;
  assert.equal(counts.expenses, 1);
  assert.equal(finance(restored).expense_cents, 8000);
  const old = structuredClone(backup);
  delete old.payload.expenses;
  const restoredOld = seed();
  dispatch(restoredOld, admin, 'restore', { backup: old }, now);
  assert.deepEqual(restoredOld.expenses, []);
  assert.equal(finance(restoredOld).expense_cents, 0);
  const broken = structuredClone(backup);
  broken.payload.expenses[0].category = 'viagem';
  assert.throws(() => dispatch(seed(), admin, 'restore', { backup: broken }, now), /categoria de despesa/);
});

test('estado antigo sem a lista de despesas nasce vazio sem quebrar a agenda', () => {
  const s = seed();
  delete s.expenses;
  const agenda = dispatch(s, admin, 'adminAgenda', { date: '2026-12-28' }, now);
  assert.equal(agenda.result.finance.expense_cents, 0);
  assert.deepEqual(s.expenses, []);
});

test('helpers do gráfico: barras proporcionais e rótulos', () => {
  const bars = flowBars([
    { date: '2026-12-01', income_cents: 10000, expense_cents: 5000, balance_cents: 5000 },
    { date: '2026-12-02', income_cents: 0, expense_cents: 0, balance_cents: 5000 },
  ]);
  assert.equal(bars[0].income_percent, 100);
  assert.equal(bars[0].expense_percent, 50);
  assert.equal(bars[1].income_percent, 0);
  assert.deepEqual(flowBars(null), []);
  const cats = categoryBars([{ category: 'rent', cents: 70000, percent: 88 }, { category: 'product', cents: 10000, percent: 12 }]);
  assert.equal(cats[0].label, 'Aluguel');
  assert.equal(cats[0].width_percent, 100);
  assert.equal(cats[1].width_percent, 14);
  assert.equal(categoryLabel('desconhecida'), 'Outro');
});


const pay = (s, id, amount, received_at) => s.payments.push({ id, appointment_id: 'a1', amount, method: 'pix', reason: '', request_key: `pk-${id}`, received_at });

test('comparativo em baixa: sobrou vs mês passado até o mesmo dia', () => {
  const s = seed();
  pay(s, 'prev', 100000, '2026-11-10T13:00:00Z');
  pay(s, 'prev-late', 50000, '2026-11-29T13:00:00Z'); // depois do dia 28: fora do recorte justo
  save(s, { amount_cents: 20000, category: 'product', date: '2026-11-05', note: '', recurring: false });
  pay(s, 'cur', 60000, '2026-12-10T13:00:00Z');
  save(s, { amount_cents: 20000, category: 'product', date: '2026-12-05', note: '', recurring: false });
  const c = finance(s).comparison;
  assert.equal(c.previous_month, '2026-11');
  assert.equal(c.through_day, 28);
  assert.equal(c.previous_balance_cents, 80000);
  assert.equal(c.current_balance_cents, 40000);
  assert.equal(c.difference_cents, -40000);
  assert.equal(c.percent, -50);
  assert.equal(c.status, 'down');
  const view = comparisonView(c);
  assert.equal(view.status, 'down');
  assert.equal(view.arrow, '↓');
  assert.equal(view.percent_label, '50%');
});

test('comparativo em alta: verde, sem vermelho', () => {
  const s = seed();
  pay(s, 'prev', 60000, '2026-11-10T13:00:00Z');
  save(s, { amount_cents: 20000, category: 'rent', date: '2026-11-05', note: '', recurring: false });
  pay(s, 'cur', 80000, '2026-12-10T13:00:00Z');
  save(s, { amount_cents: 20000, category: 'rent', date: '2026-12-05', note: '', recurring: false });
  const c = finance(s).comparison;
  assert.equal(c.status, 'up');
  assert.equal(c.percent, 50);
  assert.equal(comparisonView(c).arrow, '↑');
  // Base passada negativa: percentual não faz sentido, fica só a diferença.
  const s2 = seed();
  save(s2, { amount_cents: 10000, category: 'rent', date: '2026-11-05', note: '', recurring: false });
  const c2 = finance(s2).comparison;
  assert.equal(c2.has_previous, true);
  assert.equal(c2.percent, null);
  assert.equal(c2.status, 'up');
  assert.equal(comparisonView(c2).percent_label, '');
});

test('sem movimento no mês passado: comparativo neutro, sem percentual', () => {
  const s = seed();
  pay(s, 'cur', 30000, '2026-12-10T13:00:00Z');
  const c = finance(s).comparison;
  assert.equal(c.has_previous, false);
  assert.equal(c.status, 'none');
  assert.equal(c.percent, null);
  const view = comparisonView(c);
  assert.equal(view.status, 'none');
  assert.equal(view.arrow, '');
  assert.equal(view.through_day, 28);
  assert.equal(comparisonView(null).status, 'none');
});

test('cores: saídas em azul, vermelho só na baixa', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.finance-out\{color:#1d4ed8\}/);
  assert.match(css, /\.finance-cat-bar\{[^}]*background:#1d4ed8/);
  assert.match(css, /\.finance-bar\.out\{background:#1d4ed8\}/);
  assert.match(css, /\.finance-dot\.out\{background:#1d4ed8/);
  assert.match(css, /\.finance-down\{color:#b3261e\}/);
  assert.match(css, /\.finance-compare\.down\{color:#b3261e\}/);
  assert.doesNotMatch(css, /finance-negative/);
});

test('categorias do Lucas: botões certos, pessoal é gasto, legado não quebra', () => {
  assert.deepEqual(EXPENSE_CATEGORY_BUTTONS.map(categoryLabel),
    ['Luz', 'Água', 'Internet', 'Navalhas', 'Produto', 'Aluguel', 'Pessoal', 'Outro']);
  const s = seed();
  save(s, { amount_cents: 15000, category: 'personal', date: '2026-12-20', note: 'conta pessoal', recurring: false });
  save(s, { amount_cents: 4000, category: 'blades', date: '2026-12-28', note: '', recurring: false });
  save(s, { amount_cents: 9000, category: 'energy', date: '2026-12-15', note: 'legado', recurring: false });
  const f = finance(s);
  assert.equal(f.expense_cents, 28000);
  assert.equal(f.by_category.find(c => c.category === 'personal').cents, 15000);
  assert.equal(categoryLabel('energy'), 'Energia');
  // Gasto rápido de hoje não vira conta a pagar amanhã.
  assert.deepEqual(f.due_alerts, []);
});

test('aviso de vencimento: 5 dias antes, vencida aparece, marcar paga some sem duplicar', () => {
  const s = seed(); // hoje 28/12/2026
  const luz = save(s, { amount_cents: 18000, category: 'light', date: '2027-01-10', note: '', recurring: true }).result.expense;
  save(s, { amount_cents: 70000, category: 'rent', date: '2026-12-10', note: '', recurring: true });
  let f = finance(s);
  // Luz vence em 13 dias: fora da janela. Aluguel venceu dia 10: aviso.
  assert.deepEqual(f.due_alerts.map(a => [a.category, a.date, a.overdue]), [['rent', '2026-12-10', true]]);
  assert.equal(f.due_alerts_cents, 70000);
  assert.equal(f.expense_cents, 70000); // vencida já conta no saiu do mês
  assert.match(dueAlertText(f.due_alerts[0]), /Aluguel venceu dia 10/);
  // Marcar paga: some do aviso e do a sair, fluxo continua contando 1 vez.
  dispatch(s, admin, 'adminExpensePay', { id: f.due_alerts[0].expense_id, date: '2026-12-10' }, now);
  dispatch(s, admin, 'adminExpensePay', { id: f.due_alerts[0].expense_id, date: '2026-12-10' }, now); // idempotente
  f = finance(s);
  assert.deepEqual(f.due_alerts, []);
  assert.equal(f.expense_cents, 70000);
  assert.ok(!f.upcoming.some(u => u.date === '2026-12-10'));
  // Perto do vencimento entra na janela de 5 dias.
  const jan = dispatch(s, admin, 'adminAgenda', { date: '2027-01-06' }, new Date('2027-01-06T15:00:00Z')).result.finance;
  const luzAlert = jan.due_alerts.find(a => a.expense_id === luz.id);
  assert.equal(luzAlert.days_until, 4);
  assert.match(dueAlertText(luzAlert), /Luz vencendo dia 10 \(daqui a 4 dias\)/);
  // Só barbeiro marca paga; vencimento inventado é recusado.
  assert.throws(() => dispatch(s, client, 'adminExpensePay', { id: luz.id, date: '2027-01-10' }, now), /exclusivo do barbeiro/);
  assert.throws(() => dispatch(s, admin, 'adminExpensePay', { id: luz.id, date: '2027-01-11' }, now), /Vencimento não encontrado/);
});

test('pagou adiantado: entra no saiu do dia do pagamento, não repete no vencimento', () => {
  const s = seed(); // hoje 28/12/2026
  const agua = save(s, { amount_cents: 9000, category: 'water', date: '2027-01-10', note: '', recurring: true }).result.expense;
  assert.equal(finance(s).expense_cents, 0);
  dispatch(s, admin, 'adminExpensePay', { id: agua.id, date: '2027-01-10' }, now);
  const dec = finance(s);
  assert.equal(dec.expense_cents, 9000);
  assert.equal(dec.daily_flow[27].expense_cents, 9000);
  const jan = dispatch(s, admin, 'adminAgenda', { date: '2027-01-15' }, new Date('2027-01-15T15:00:00Z')).result.finance;
  assert.equal(jan.expense_cents, 0); // não duplica em janeiro
  // Backup leva o pagamento e restaura igual.
  const backup = dispatch(s, admin, 'backup', {}, now).result;
  const restored = seed();
  dispatch(restored, admin, 'restore', { backup }, now);
  assert.equal(finance(restored).expense_cents, 9000);
});

test('lançamento rápido na tela: categoria em botão, valor em destaque, hoje por padrão', () => {
  const adminJs = readFileSync(new URL('../src/admin.js', import.meta.url), 'utf8');
  assert.match(adminJs, /data-expense-category/);
  assert.match(adminJs, /expense-chips/);
  assert.match(adminJs, /inputmode="decimal"/);
  assert.match(adminJs, /expense\?\.date \|\| today/);
  assert.match(adminJs, /\+ Lançar gasto/);
  assert.match(adminJs, /Marcar paga/);
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.expense-chip\{[^}]*min-height:52px/);
  assert.match(css, /\.finance-alerts\{/);
});

test('grill 2: época do mês — dia 1 a 10 contas na frente, depois cortes', async () => {
  const { panelSeason } = await import('../src/finance.js');
  assert.equal(panelSeason('2026-12-01').billsFirst, true);
  assert.equal(panelSeason('2026-12-10').billsFirst, true);
  assert.equal(panelSeason('2026-12-11').billsFirst, false);
  assert.equal(panelSeason('2026-12-28').billsFirst, false);
  const admin = readFileSync(new URL('../src/admin.js', import.meta.url), 'utf8');
  assert.match(admin, /panelSeason\(today\)\.billsFirst \? financeSection/);
});

test('grill 2: entrada manual lançar, editar, excluir; entra no fluxo e no resumo', () => {
  const s = seed();
  const { income } = dispatch(s, admin, 'adminIncomeSave', { amount_cents: 4000, method: 'cash', date: '2026-12-20', note: 'corte avulso' }, now).result;
  assert.equal(finance(s).income_cents, 4000);
  assert.equal(finance(s).balance_cents, 4000);
  assert.equal(finance(s).incomes.length, 1);
  assert.equal(dispatch(s, admin, 'adminAgenda', { date: '2026-12-28' }, now).result.month.received_cents, 4000);
  dispatch(s, admin, 'adminIncomeSave', { id: income.id, amount_cents: 4500, method: 'pix', date: '2026-12-21', note: 'corrigido' }, now);
  assert.equal(finance(s).income_cents, 4500);
  assert.throws(() => dispatch(s, client, 'adminIncomeSave', { amount_cents: 100, method: 'pix', date: '2026-12-21', note: '' }, now), /exclusivo do barbeiro/);
  dispatch(s, admin, 'adminIncomeDelete', { id: income.id }, now);
  assert.equal(finance(s).income_cents, 0);
  // Backup leva a entrada; backup antigo sem incomes restaura.
  dispatch(s, admin, 'adminIncomeSave', { amount_cents: 1000, method: 'pix', date: '2026-12-22', note: '' }, now);
  const backup = dispatch(s, admin, 'backup', {}, now).result;
  const restored = seed();
  assert.equal(dispatch(restored, admin, 'restore', { backup }, now).result.counts.incomes, 1);
  const old = structuredClone(backup); delete old.payload.incomes;
  const restoredOld = seed();
  dispatch(restoredOld, admin, 'restore', { backup: old }, now);
  assert.deepEqual(restoredOld.incomes, []);
});

test('grill 2: corrigir e excluir pagamento de atendimento sem total negativo', () => {
  const s = seed();
  s.appointments.push({ id: 'a1', customer_id: null, created_by: 'barber', phone: '+5535999990000', attendee: 'João', service_id: 1, service_name: 'Corte de cabelo', start: '2026-12-05T12:00:00Z', end: '2026-12-05T13:00:00Z', expected_minutes: 60, delay_minutes: 0, price_cents: 3000, status: 'completed', origin: 'manual', revision: 0, request_key: 'k1', scheduled_at: '2026-12-05T12:00:00Z' });
  s.payments.push({ id: 'p1', appointment_id: 'a1', amount: 3000, method: 'pix', reason: '', request_key: 'pk1', received_at: '2026-12-05T13:00:00Z' });
  assert.equal(finance(s).payments[0].attendee, 'João');
  dispatch(s, admin, 'adminPaymentUpdate', { id: 'p1', amount: 3500, method: 'cash', date: '2026-12-06', reason: '' }, now);
  assert.equal(finance(s).income_cents, 3500);
  assert.equal(finance(s).daily_flow[5].income_cents, 3500);
  assert.throws(() => dispatch(s, admin, 'adminPaymentUpdate', { id: 'p1', amount: -100, method: 'cash', date: '2026-12-06', reason: 'x' }, now), /negativo/);
  assert.throws(() => dispatch(s, client, 'adminPaymentDelete', { id: 'p1' }, now), /exclusivo do barbeiro/);
  dispatch(s, admin, 'adminPaymentDelete', { id: 'p1' }, now);
  assert.equal(finance(s).income_cents, 0);
});

test('grill 2: PDF do mês sem biblioteca, com números e gráficos', async () => {
  const { financePdfBytes } = await import('../src/finance-pdf.js');
  const s = seed();
  dispatch(s, admin, 'adminIncomeSave', { amount_cents: 123456, method: 'pix', date: '2026-12-20', note: '' }, now);
  save(s, { amount_cents: 8000, category: 'blades', date: '2026-12-10', note: 'navalhas', recurring: false });
  save(s, { amount_cents: 18500, category: 'light', date: '2027-01-10', note: '', recurring: true });
  const bytes = financePdfBytes(finance(s), 'dezembro de 2026');
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.match(text, /Gestão do mês/);
  assert.match(text, /1\.234,56/);
  assert.match(text, /Navalhas/);
  assert.match(text, /Próximas saídas/);
  assert.match(text, /%%EOF$/);
  assert.equal(financePdfBytes(null, 'x'), null);
});
