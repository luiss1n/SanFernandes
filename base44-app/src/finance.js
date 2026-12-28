// Gestão (Fase 1): helpers puros da seção de fluxo de caixa do painel.
// Sem biblioteca de gráfico: barras calculadas aqui, desenhadas com CSS.
export const EXPENSE_CATEGORY_LABELS = {
  product: 'Produto',
  rent: 'Aluguel',
  energy: 'Energia',
  supplier: 'Fornecedor',
  other: 'Outro',
};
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
