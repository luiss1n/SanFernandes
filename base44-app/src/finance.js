// Gestão (Fase 1): helpers puros da seção de fluxo de caixa do painel.
// Sem biblioteca de gráfico: barras calculadas aqui, desenhadas com CSS.
export const EXPENSE_CATEGORY_LABELS = {
  light: 'Luz',
  water: 'Água',
  internet: 'Internet',
  blades: 'Navalhas',
  product: 'Produto',
  rent: 'Aluguel',
  personal: 'Pessoal',
  commission: 'Comissão',
  other: 'Outro',
  // Legado: gasto antigo continua com nome certo, sem virar botão novo.
  energy: 'Energia',
  supplier: 'Fornecedor',
};
// Botões do lançamento rápido, na ordem que o Diniz fala.
export const EXPENSE_CATEGORY_BUTTONS = ['light', 'water', 'internet', 'blades', 'product', 'rent', 'personal', 'other'];
export const categoryLabel = category => EXPENSE_CATEGORY_LABELS[category] || 'Outro';

// Barras do fluxo diário: cada dia vira uma coluna com entrada (verde) e
// saída (azul) proporcionais ao maior valor do mês. Dia sem movimento
// fica com altura zero, sem inventar dado.
export function flowBars(dailyFlow) {
  const days = Array.isArray(dailyFlow) ? dailyFlow.filter(d => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date || '')) : [];
  const max = Math.max(0, ...days.flatMap(d => [Number(d.income_cents) || 0, Number(d.expense_cents) || 0]));
  return days.map(d => ({
    date: d.date,
    day: Number(d.date.slice(8)),
    income_cents: Number(d.income_cents) || 0,
    expense_cents: Number(d.expense_cents) || 0,
    balance_cents: Number(d.balance_cents) || 0,
    income_percent: max ? Math.round((Number(d.income_cents) || 0) / max * 100) : 0,
    expense_percent: max ? Math.round((Number(d.expense_cents) || 0) / max * 100) : 0,
  }));
}

// Barras horizontais de gasto por categoria, proporcionais à maior.
export function categoryBars(byCategory) {
  const rows = Array.isArray(byCategory) ? byCategory.filter(r => r && r.category) : [];
  const max = Math.max(0, ...rows.map(r => Number(r.cents) || 0));
  return rows.map(r => ({
    category: r.category,
    label: categoryLabel(r.category),
    cents: Number(r.cents) || 0,
    percent: Number(r.percent) || 0,
    width_percent: max ? Math.round((Number(r.cents) || 0) / max * 100) : 0,
  }));
}

// Comparativo do sobrou vs. mês passado até o mesmo dia. Vermelho é só
// para baixa; alta fica verde e empate/sem base fica neutro.
export function comparisonView(comparison) {
  if (!comparison || comparison.status === 'none' || !comparison.has_previous) {
    return {
      status: 'none',
      arrow: '',
      percent_label: '',
      difference_cents: 0,
      through_day: Number(comparison?.through_day) || null,
    };
  }
  const status = ['down', 'up', 'flat'].includes(comparison.status) ? comparison.status : 'flat';
  return {
    status,
    arrow: status === 'down' ? '↓' : status === 'up' ? '↑' : '→',
    percent_label: comparison.percent === null || comparison.percent === undefined
      ? ''
      : `${Math.abs(Number(comparison.percent) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`,
    difference_cents: Number(comparison.difference_cents) || 0,
    through_day: Number(comparison.through_day) || null,
  };
}

// Texto do aviso de vencimento: "Luz vencendo dia 10", vencida ou hoje.
export function dueAlertText(alert) {
  if (!alert) return '';
  const label = categoryLabel(alert.category);
  const day = Number(String(alert.date || '').slice(8)) || '';
  if (alert.overdue || alert.days_until < 0) return `${label} venceu dia ${day} e ainda não foi marcada paga`;
  if (alert.days_until === 0) return `${label} vence hoje, dia ${day}`;
  if (alert.days_until === 1) return `${label} vencendo amanhã, dia ${day}`;
  return `${label} vencendo dia ${day} (daqui a ${alert.days_until} dias)`;
}

// Época do mês (grill 2): do dia 1 ao dia 10 as contas vêm pra frente
// do painel; depois os cortes do dia voltam a mandar e conta só aparece
// no aviso quando perto do vencimento.
export function panelSeason(today) {
  const day = Number(String(today || '').slice(8)) || 0;
  return { billsFirst: day >= 1 && day <= 10, day };
}
