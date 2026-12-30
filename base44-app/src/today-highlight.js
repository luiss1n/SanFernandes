// Cartão "Ainda hoje" do passo 1 do agendamento: próximos horários livres
// do serviço de corte mais simples, para quem quer cortar hoje decidir em
// segundos. Módulo puro, sem DOM e sem rede — quem busca a disponibilidade
// é o app.js, aqui só mora a escolha do serviço, dos dias a consultar e
// dos horários que entram no cartão.

const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Serviço assumido pelo cartão: o corte mais simples da lista (nome com
// "corte", sem barba/social/consulta, menor duração e depois menor preço).
// Sem corte simples, o primeiro serviço com preço. Consulta nunca entra:
// luzes/platinado não têm horário de grade.
export function pickHighlightService(services) {
  const priced = (services || []).filter(s => s && !s.consultation && s.price_cents !== null && s.price_cents !== undefined);
  if (!priced.length) return null;
  // O destaque é o corte principal da casa: "Cabelo"/"Corte de cabelo"
  // antes de variantes baratas como "Corte simples (1 pente)".
  const main = priced.find(s => ['cabelo', 'corte de cabelo'].includes(normalize(s.name).trim()));
  if (main) return main;
  const simpleCuts = priced.filter(s => {
    const name = normalize(s.name);
    return name.includes('corte') && !name.includes('barba') && !name.includes('social');
  });
  if (!simpleCuts.length) return priced[0];
  return [...simpleCuts].sort((a, b) =>
    (a.reserved_minutes ?? a.expected_minutes ?? 999) - (b.reserved_minutes ?? b.expected_minutes ?? 999)
    || a.price_cents - b.price_cents
    || a.id - b.id)[0];
}

const DAY_MS = 86400000;
const parseDay = day => Date.parse(`${day}T12:00:00Z`);
const formatDay = time => new Date(time).toISOString().slice(0, 10);

// Dias a consultar a partir de hoje: hoje e os próximos, pulando domingo
// (barbearia fechada) e sem passar do horizonte de reserva. No máximo
// `count` dias com a casa aberta — se nenhum tiver vaga, o cartão some.
export function highlightDays(today, horizon, count = 7) {
  const days = [];
  if (!today || Number.isNaN(parseDay(today))) return days;
  for (let offset = 0; days.length < count && offset <= count + 7; offset++) {
    const time = parseDay(today) + offset * DAY_MS;
    const day = formatDay(time);
    if (horizon && day > horizon) break;
    if (new Date(time).getUTCDay() === 0) continue;
    days.push(day);
  }
  return days;
}

const weekdayLabel = day => {
  const label = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' })
    .format(new Date(`${day}T12:00:00Z`));
  return label.charAt(0).toUpperCase() + label.slice(1);
};

// Data por extenso do cartão: "Quinta-feira, 17 de dezembro".
export function highlightDateLabel(day) {
  const date = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(`${day}T12:00:00Z`));
  return `${weekdayLabel(day)}, ${date}`;
}

// Escolhe o primeiro dia com horário livre de verdade: horário passado
// nunca entra (a disponibilidade já filtra, mas o cartão pode ficar
// aberto na tela enquanto o relógio anda, então confere de novo aqui).
// Devolve até 3 horários e o título conforme a distância de hoje.
export function pickHighlight({ today, days, now = new Date() } = {}) {
  if (!today || !Array.isArray(days)) return null;
  const nowTime = now instanceof Date ? now.getTime() : Date.parse(now);
  for (const entry of days) {
    if (!entry?.date || entry.date < today) continue;
    const slots = (entry.slots || [])
      .filter(slot => slot?.start && Date.parse(slot.start) > nowTime)
      .sort((a, b) => a.start.localeCompare(b.start))
      .slice(0, 3);
    if (!slots.length) continue;
    const offset = Math.round((parseDay(entry.date) - parseDay(today)) / DAY_MS);
    const title = offset === 0 ? 'Ainda hoje' : offset === 1 ? 'Amanhã' : weekdayLabel(entry.date);
    return { date: entry.date, offset, title, slots };
  }
  return null;
}
