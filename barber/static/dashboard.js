import { h, money } from './ui.js';

const $ = (selector) => document.querySelector(selector);
const dateLabel = (day) => `${day.slice(8,10)}/${day.slice(5,7)}`;
let previousSignature = '';
let lastData = null;
let chartWidth = 0;

export function presetRange(preset, today) {
  const end = today;
  let start = today;
  if (preset === 'month') start = today.slice(0,8) + '01';
  if (preset === 'week') {
    const day = new Date(`${today}T12:00:00Z`);
    const sinceMonday = (day.getUTCDay() + 6) % 7;
    day.setUTCDate(day.getUTCDate() - sinceMonday);
    start = day.toISOString().slice(0,10);
  }
  return {start,end};
}

function renderRevenue(daily, animate=true) {
  const container = $('#revenue-chart');
  const width = Math.max(280, Math.floor(container.clientWidth));
  chartWidth = width;
  const bucketSize = Math.ceil(daily.length / 31);
  const points = [];
  for (let i=0; i<daily.length; i+=bucketSize) {
    const bucket = daily.slice(i,i+bucketSize);
    points.push({date:bucket[0].date,end:bucket.at(-1).date,amount:bucket.reduce((sum,p) => sum+p.amount,0)});
  }
  const max = Math.max(0,...points.map(p => p.amount));
  const min = Math.min(0,...points.map(p => p.amount));
  const high = max === min ? 100 : max;
  const left = width < 400 ? 46 : 56;
  const right = 12;
  const top = 30;
  const plotHeight = 166;
  const plotWidth = width-left-right;
  const y = value => top+(high-value)/(high-min)*plotHeight;
  const zero = y(0);
  const step = plotWidth/points.length;
  const barWidth = Math.min(42,step*.58);
  const showEvery = Math.max(1,Math.ceil(points.length/Math.max(2,Math.floor(plotWidth/48))));
  const numbers = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2});
  const ticks = [high,(high+min)/2,min];
  const grid = ticks.map(v => `<g class="chart-grid"><line x1="${left}" x2="${width-right}" y1="${y(v)}" y2="${y(v)}"/><text x="${left-8}" y="${y(v)+4}" text-anchor="end">${h(numbers.format(v/100))}</text></g>`).join('');
  const bars = points.map((p,i) => {
    const x = left+step*(i+.5);
    const barY = Math.min(y(p.amount),zero);
    const height = Math.abs(y(p.amount)-zero);
    const label = p.date === p.end ? dateLabel(p.date) : `${dateLabel(p.date)} a ${dateLabel(p.end)}`;
    const labelX = Math.min(width-60,Math.max(left+30,x));
    const showLabel = i%showEvery === 0 || (i === points.length-1 && (i-1)%showEvery !== 0);
    return `<g class="chart-point" tabindex="0" role="img" aria-label="${h(label)}: ${h(money(p.amount))}"><rect class="chart-hit" x="${x-step/2}" y="${top}" width="${step}" height="${plotHeight}"/><rect class="chart-bar ${p.amount<0 ? 'negative':'positive'}" x="${x-barWidth/2}" y="${barY}" width="${barWidth}" height="${height}" rx="4"/><text class="chart-tooltip" x="${labelX}" y="${Math.max(18,barY-10)}" text-anchor="middle">${h(money(p.amount))}</text>${showLabel ? `<text class="chart-date" x="${x}" y="224" text-anchor="middle">${h(dateLabel(p.date))}</text>`:''}</g>`;
  }).join('');
  const empty = max === 0 && min === 0;
  container.innerHTML = `<svg class="revenue-svg ${animate ? 'chart-enter':''}" viewBox="0 0 ${width} 244" role="group" aria-labelledby="chart-svg-title chart-svg-desc"><title id="chart-svg-title">Recebimentos líquidos no período</title><desc id="chart-svg-desc">Valores em reais. Azul indica recebimentos positivos e vermelho indica saldo negativo por devoluções.${bucketSize>1 ? ` Cada barra agrupa até ${bucketSize} dias.`:''} Os valores também estão na tabela abaixo.</desc>${grid}<line class="chart-zero" x1="${left}" x2="${width-right}" y1="${zero}" y2="${zero}"/>${bars}${empty ? `<text class="chart-empty" x="${left+plotWidth/2}" y="104" text-anchor="middle">Sem recebimentos neste período</text><text class="chart-date" x="${left+plotWidth/2}" y="125" text-anchor="middle">Registre um pagamento para acompanhar aqui.</text>`:''}</svg>${bucketSize>1 ? `<p class="muted fine">Cada barra agrupa até ${bucketSize} dias. A tabela abaixo mantém os valores diários.</p>` : ''}${min<0 ? '<p class="muted fine">As barras vermelhas indicam saldo negativo por devoluções.</p>' : ''}`;
}

function renderMethods(methods) {
  const labels = {pix:'Pix',cash:'Dinheiro',card:'Cartão'};
  const colors = {pix:'blue',cash:'amber',card:'purple'};
  const total = Object.values(methods).reduce((sum,n) => sum+n,0);
  const distribution = total>0 && Object.values(methods).every(n => n>=0);
  const radius = 74;
  const circle = 2*Math.PI*radius;
  let offset = 0;
  const segments = distribution ? ['pix','cash','card'].map(key => {
    const length = methods[key]/total*circle;
    const part = `<circle class="donut-segment ${colors[key]}" cx="110" cy="110" r="${radius}" stroke-dasharray="${length} ${circle-length}" stroke-dashoffset="${-offset}" transform="rotate(-90 110 110)"/>`;
    offset += length;
    return part;
  }).join('') : '';
  $('#payment-chart').innerHTML = `<svg viewBox="0 0 220 220" role="img" aria-labelledby="method-chart-title"><title id="method-chart-title">${distribution ? 'Distribuição dos recebimentos por forma de pagamento':'Sem distribuição positiva no período. Consulte os saldos abaixo.'}</title><circle class="donut-base" cx="110" cy="110" r="${radius}"/>${segments}<text class="donut-caption" x="110" y="103" text-anchor="middle">${total<0 ? 'Saldo líquido':'Total recebido'}</text><text class="donut-total" x="110" y="129" text-anchor="middle">${h(money(total))}</text></svg>`;
  $('#payment-methods').innerHTML = ['pix','cash','card'].map(key => `<div class="method-row"><span><i class="legend-dot ${colors[key]}" aria-hidden="true"></i>${labels[key]}</span><strong>${money(methods[key])}</strong><small>${distribution ? `${Math.round(methods[key]/total*100)}%`:'—'}</small></div>`).join('')+(total<0 || Object.values(methods).some(n => n<0) ? '<p class="muted fine">O saldo inclui devoluções. Não há distribuição percentual para valores negativos.</p>':'');
}

export function renderDashboard(data) {
  const signature = JSON.stringify(data);
  if (signature === previousSignature) return;
  previousSignature = signature;
  lastData = data;
  $('#summary').innerHTML = `<article class="summary-item metric-main"><span>Recebido no período</span><strong>${money(data.received_cents)}</strong><small>Pagamentos menos devoluções</small></article><article class="summary-item"><span>A receber</span><strong>${money(data.outstanding_cents)}</strong><small>Saldo atual de serviços concluídos</small></article><article class="summary-item"><span>Atendimentos concluídos</span><strong>${data.completed_count}</strong><small>Realizados no período</small></article><article class="summary-item"><span>Ticket médio</span><strong>${money(data.average_paid_cents)}</strong><small>${data.settled_count} ${data.settled_count===1 ? 'atendimento quitado':'atendimentos quitados'}</small></article>`;
  $('#chart-period').textContent = `${dateLabel(data.from)}/${data.from.slice(0,4)} a ${dateLabel(data.to)}/${data.to.slice(0,4)} · Valores em reais`;
  renderRevenue(data.daily);
  renderMethods(data.methods);
  $('#revenue-table').innerHTML = `<table><caption class="sr-only">Recebimentos líquidos por dia</caption><thead><tr><th scope="col">Data</th><th scope="col">Recebido líquido</th></tr></thead><tbody>${data.daily.map(p => `<tr><td>${h(dateLabel(p.date))}/${h(p.date.slice(0,4))}</td><td>${money(p.amount)}</td></tr>`).join('')}</tbody></table>`;
  $('#future-value').textContent = money(data.future_cents);
  $('#popular-services').innerHTML = data.services.length ? data.services.map((s,i) => `<div class="rank-row"><span class="rank-number">${i+1}</span><span>${h(s.name)}</span><strong>${s.count}</strong></div>`).join('') : '<p class="muted">Conclua atendimentos para ver os serviços mais feitos neste período.</p>';
}

const container = $('#revenue-chart');
if (container && typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => {
    if (lastData && Math.abs(container.clientWidth-chartWidth)>1) renderRevenue(lastData.daily,false);
  }).observe(container);
}
