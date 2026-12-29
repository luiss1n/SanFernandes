// PDF do mês gerado no navegador, sem biblioteca: monta um PDF A4 de
// uma página na mão (texto WinAnsi + retângulos dos gráficos). Peso
// zero no bundle além deste arquivo pequeno.
import { categoryLabel, flowBars, categoryBars } from './finance.js';
import { HOUSE } from '../supabase/functions/barber/shared/house-config.js';

const money = value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((Number(value) || 0) / 100);
const esc = text => String(text ?? '')
  .replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  // WinAnsi cobre acentos do pt-BR; fora disso vira '?'.
  .replace(/[^\x20-\x7e\xa0-\xff]/g, '?');

export function financePdfBytes(finance, label) {
  if (!finance) return null;
  const ops = [];
  const text = (x, y, size, value, bold = false, color = '0.1 0.1 0.1') => {
    ops.push(`${color} rg BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td (${esc(value)}) Tj ET`);
  };
  const rect = (x, y, w, h, color) => { if (w > 0 && h > 0) ops.push(`${color} rg ${x} ${y} ${w.toFixed(1)} ${h.toFixed(1)} re f`); };
  const GREEN = '0.12 0.48 0.24', BLUE = '0.11 0.31 0.85', GRAY = '0.38 0.38 0.4', LINE = '0.87 0.87 0.86';

  text(48, 792, 20, HOUSE.name, true);
  text(48, 770, 13, `Gestão do mês - ${label || finance.month}`, false, GRAY);
  rect(48, 758, 499, 1, LINE);

  const cards = [
    ['Entrou no mês', finance.income_cents, GREEN],
    ['Saiu no mês', finance.expense_cents, BLUE],
    ['Sobrou', finance.balance_cents, '0.1 0.1 0.1'],
    ['A sair (60 dias)', finance.upcoming_cents, '0.1 0.1 0.1'],
  ];
  cards.forEach(([name, cents, color], i) => {
    const x = 48 + i * 128;
    text(x, 730, 10, name, false, GRAY);
    text(x, 708, 16, money(cents), true, color);
  });

  let y = 672;
  text(48, y, 13, 'Para onde foi o dinheiro', true); y -= 22;
  const cats = categoryBars(finance.by_category);
  if (!cats.length) { text(48, y, 11, 'Nenhum gasto lançado neste mês.', false, GRAY); y -= 20; }
  for (const c of cats.slice(0, 10)) {
    text(48, y, 11, c.label);
    rect(150, y - 2, 240 * c.width_percent / 100, 11, BLUE);
    text(400, y, 11, money(c.cents), true);
    text(505, y, 11, `${c.percent}%`, false, GRAY);
    y -= 22;
  }

  y -= 14;
  text(48, y, 13, 'Fluxo do mês, dia a dia', true); y -= 10;
  const bars = flowBars(finance.daily_flow);
  const base = y - 90;
  rect(48, base, 499, 1, LINE);
  const slot = bars.length ? 499 / bars.length : 0;
  bars.forEach((b, i) => {
    const x = 48 + i * slot;
    rect(x + 1, base, Math.max(1, slot / 2 - 2), 84 * b.income_percent / 100, GREEN);
    rect(x + slot / 2, base, Math.max(1, slot / 2 - 2), 84 * b.expense_percent / 100, BLUE);
    if (b.day === 1 || b.day % 5 === 0) text(x, base - 14, 8, String(b.day), false, GRAY);
  });
  text(48, base - 32, 10, 'Verde: entrou    Azul: saiu', false, GRAY);
  y = base - 58;

  text(48, y, 13, 'Próximas saídas', true); y -= 22;
  const upcoming = Array.isArray(finance.upcoming) ? finance.upcoming.slice(0, 8) : [];
  if (!upcoming.length) { text(48, y, 11, 'Nenhuma conta a pagar nos próximos 60 dias.', false, GRAY); y -= 20; }
  for (const u of upcoming) {
    const when = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(`${u.date}T12:00:00Z`));
    text(48, y, 11, `${categoryLabel(u.category)}${u.note ? ` · ${u.note}` : ''}`);
    text(360, y, 11, when, false, GRAY);
    text(460, y, 11, `-${money(u.amount_cents)}`, true, BLUE);
    y -= 20;
    if (y < 64) break;
  }
  text(48, 40, 9, `Gerado pelo painel da ${HOUSE.name}.`, false, GRAY);

  return buildPdf(ops);
}

function buildPdf(ops) {
  const stream = ops.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  // Latin-1: cada caractere vira um byte, acentos inclusos.
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}

// PDF do fechamento de comissão de um profissional no período:
// recebido, comissão, já pago, saldo e os lançamentos um a um.
export function commissionPdfBytes(report) {
  if (!report?.professional) return null;
  const ops = [];
  const text = (x, y, size, value, bold = false, color = '0.1 0.1 0.1') => {
    ops.push(`${color} rg BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td (${esc(value)}) Tj ET`);
  };
  const rect = (x, y, w, h, color) => { if (w > 0 && h > 0) ops.push(`${color} rg ${x} ${y} ${w.toFixed(1)} ${h.toFixed(1)} re f`); };
  const GRAY = '0.38 0.38 0.4', LINE = '0.87 0.87 0.86', GOLD = '0.62 0.48 0.18';
  const day = value => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`));
  text(48, 792, 20, HOUSE.name, true);
  text(48, 770, 13, `Fechamento de comissão - ${report.professional.name} (${report.professional.commission_percent}%)`, false, GRAY);
  text(48, 752, 11, `Período: ${day(report.from)} a ${day(report.to)}`, false, GRAY);
  rect(48, 740, 499, 1, LINE);
  const cards = [
    ['Recebido no período', report.received_cents],
    ['Comissão', report.commission_cents],
    ['Já pago', report.paid_cents],
    ['Saldo a pagar', report.balance_cents],
  ];
  cards.forEach(([name, cents], i) => {
    const x = 48 + i * 128;
    text(x, 712, 10, name, false, GRAY);
    text(x, 690, 16, money(cents), true, i === 3 ? GOLD : '0.1 0.1 0.1');
  });
  let y = 652;
  text(48, y, 13, 'Lançamentos', true); y -= 22;
  if (!report.entries.length) { text(48, y, 11, 'Nenhum recebimento no período.', false, GRAY); y -= 20; }
  for (const e of report.entries.slice(0, 22)) {
    text(48, y, 11, `${day(e.received_date)} · ${e.attendee} · ${e.service_name}`);
    text(400, y, 11, money(e.received_cents), false, GRAY);
    text(480, y, 11, money(e.commission_cents), true);
    y -= 20;
    if (y < 110) break;
  }
  if (report.entries.length > 22) { text(48, y, 10, `E mais ${report.entries.length - 22} lançamentos no painel.`, false, GRAY); y -= 20; }
  y -= 8;
  text(48, y, 13, 'Pagamentos da comissão', true); y -= 22;
  const pays = (report.payments || []).filter(x => x.from === report.from && x.to === report.to);
  if (!pays.length) { text(48, y, 11, 'Nenhum pagamento registrado neste período.', false, GRAY); y -= 20; }
  for (const x of pays.slice(0, 6)) {
    text(48, y, 11, `${day(x.date)}${x.note ? ` · ${x.note}` : ''}`);
    text(480, y, 11, money(x.amount_cents), true);
    y -= 20;
  }
  text(48, 40, 9, `Gerado pelo painel da ${HOUSE.name}.`, false, GRAY);
  return buildPdf(ops);
}
