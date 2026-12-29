import { HOUSE } from '../supabase/functions/barber/shared/house-config.js';
// Links de WhatsApp (wa.me) do painel: lembrete de horário, chamada de
// cliente sumido e compartilhamento do fechamento do mês.
// Módulo puro, sem DOM e sem imports, para ser testável isolado — por isso o
// formatador de moeda é duplicado aqui (1 linha, mesmo Intl de ui.js) em vez
// de importar ui.js, que carrega toast/modal e quebraria essa pureza.
const money = value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((Number(value) || 0) / 100);

// Telefone gravado como +55DDDXXXXXXXXX; o wa.me quer só dígitos com o 55.
// Aceita também o formato exibido (DDD) XXXXX-XXXX, recolocando o 55.
// Sem telefone aproveitável devolve '' e quem chama não renderiza o botão.
function whatsappDigits(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 12 || digits.length === 13) return digits.startsWith('55') ? digits : '';
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return '';
}

const firstName = name => String(name || '').trim().split(/\s+/)[0] || '';
const greeting = name => (firstName(name) ? `Olá, ${firstName(name)}!` : 'Olá!');
const link = (phone, message) => {
  const digits = whatsappDigits(phone);
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : null;
};

// Lembrete educado do horário marcado. Reserva pendente ainda não é horário
// garantido, então a mensagem avisa que aguarda confirmação em vez de
// lembrar como se já estivesse confirmado.
export function reminderLink(appointment) {
  if (!appointment) return null;
  const start = new Date(appointment.start);
  const when = Number.isNaN(start.getTime()) ? '' : `, ${new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' }).format(start)}, às ${new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(start)}`;
  const service = appointment.service_name ? `: ${appointment.service_name}` : '';
  const message = appointment.status === 'pending'
    ? `${greeting(appointment.attendee)} Aqui é da ${HOUSE.name}. Recebemos seu pedido de horário${service}${when}. Ele ainda está aguardando confirmação — já te avisamos por aqui. Obrigado!`
    : `${greeting(appointment.attendee)} Passando para lembrar do seu horário na ${HOUSE.name}${service}${when}. Se precisar remarcar, é só responder por aqui. Até lá!`;
  return link(appointment.phone, message);
}

// Chamada de retorno para cliente sumido. Quem nunca concluiu atendimento
// (days_since null) recebe convite de primeira visita, sem "sentimos sua
// falta" de quem ainda nem veio. O número de dias não entra na mensagem
// para não soar como vigilância.
export function comebackLink(customer) {
  if (!customer) return null;
  const message = customer.days_since === null || customer.days_since === undefined
    ? `${greeting(customer.name)} Aqui é da ${HOUSE.name}. Vimos que você se cadastrou com a gente, mas ainda não veio conhecer a casa. Que tal agendar seu primeiro horário? É só responder esta mensagem que a gente marca. Te esperamos!`
    : `Fala${firstName(customer.name) ? `, ${firstName(customer.name)}` : ''}! Aqui é da ${HOUSE.name}. Faz tempo que você não corta com a gente — bora agendar pra essa semana? É só responder esta mensagem que a gente marca um horário pra você. Te esperamos!`;
  return link(customer.phone, message);
}

const peakLabel = hour => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hour || ''));
  if (!match) return String(hour || '');
  return match[2] === '00' ? `${Number(match[1])}h` : `${Number(match[1])}h${match[2]}`;
};

// Fechamento do mês para compartilhar sem destinatário fixo: o WhatsApp
// abre a lista de conversas e o barbeiro escolhe para quem mandar.
// Campos ausentes são omitidos em vez de virar zero inventado.
export function monthShareLink(month, label) {
  if (!month) return null;
  const title = label || month.month || '';
  const lines = [`Fechamento do mês — ${HOUSE.name}`];
  if (title) lines.push(title.charAt(0).toUpperCase() + title.slice(1));
  lines.push('');
  let received = `Recebido: ${money(month.received_cents)}`;
  if (month.previous_received_cents) {
    const diff = (Number(month.received_cents) || 0) - month.previous_received_cents;
    received += ` (${diff >= 0 ? '+' : '−'}${money(Math.abs(diff))}, ${diff >= 0 ? '+' : '−'}${Math.abs(Math.round(diff / month.previous_received_cents * 100))}% vs. mês anterior)`;
  }
  lines.push(received);
  lines.push(`Atendimentos concluídos: ${Number(month.completed_count) || 0}`);
  lines.push(`Ticket médio: ${month.average_ticket_cents === null || month.average_ticket_cents === undefined ? '—' : money(month.average_ticket_cents)}`);
  if (month.by_method) {
    lines.push(`Pix: ${money(month.by_method.pix)} · Dinheiro: ${money(month.by_method.cash)} · Cartão: ${money(month.by_method.card)}`);
  }
  const top = Array.isArray(month.top_services) ? month.top_services.filter(s => s?.name).slice(0, 3) : [];
  if (top.length) {
    lines.push(`Mais procurados: ${top.map((s, i) => `${i + 1}. ${s.name} (${Number(s.count) || 0})`).join(' · ')}`);
  }
  if (month.peak_hour?.hour) {
    const count = Number(month.peak_hour.count) || 0;
    lines.push(`Horário de pico: ${peakLabel(month.peak_hour.hour)} · ${count} ${count === 1 ? 'atendimento' : 'atendimentos'}`);
  }
  return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
}

// Compartilhar o horário reservado, sem destinatário fixo: o WhatsApp
// abre a lista de conversas e o cliente escolhe para quem mandar.
// A mensagem leva só serviço, dia, hora e o nome da barbearia — nenhum
// dado pessoal do cliente (nome, telefone) entra nela. Reserva pendente
// ainda não é horário garantido, então o texto diz "pedi" em vez de
// "reservei".
export function appointmentShareLink(appointment) {
  if (!appointment) return null;
  const start = new Date(appointment.start);
  const when = Number.isNaN(start.getTime()) ? '' : `, ${new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' }).format(start)}, às ${new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(start)}`;
  const service = appointment.service_name ? `: ${appointment.service_name}` : '';
  const message = appointment.status === 'pending'
    ? `Pedi um horário na ${HOUSE.name}${service}${when}. Agora é só aguardar a confirmação do barbeiro.`
    : `Reservei meu horário na ${HOUSE.name}${service}${when}. Te espero lá!`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
