// Helpers puros da experiência jovem (15–35): status da casa, primeiro
// horário entre barbeiros, descrição curta do serviço e repetição do
// último corte. Sem DOM e sem rede para testar isolado.
import { HOUSE } from '../supabase/functions/barber/shared/house-config.js';

const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const hourLabel = time => time.endsWith(':00') ? `${Number(time.slice(0, 2))}h` : `${Number(time.slice(0, 2))}h${time.slice(3)}`;

// Aberto agora pelo horário regular da casa (exceções de feriado/folga
// vivem no estado e só a disponibilidade conhece; por isso o texto diz
// "horário da casa" e nunca promete vaga).
export function openStatus(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const get = type => parts.find(p => p.type === type)?.value;
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  const current = Number(get('hour')) * 60 + Number(get('minute'));
  const today = HOUSE.opening[weekday];
  if (today && current >= minutes(today[0]) && current < minutes(today[1])) {
    return { open: true, label: `Aberto agora · fecha ${hourLabel(today[1])}` };
  }
  if (today && current < minutes(today[0])) {
    return { open: false, label: `Abre hoje às ${hourLabel(today[0])}` };
  }
  for (let offset = 1; offset <= 7; offset++) {
    const next = HOUSE.opening[(weekday + offset) % 7];
    if (!next) continue;
    const when = offset === 1 ? 'amanhã' : ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][(weekday + offset) % 7];
    return { open: false, label: `Abre ${when} às ${hourLabel(next[0])}` };
  }
  return { open: false, label: HOUSE.hoursLabel };
}

// Primeiro horário: junta a disponibilidade de todos os barbeiros,
// um botão por horário, guardando quem atende naquele horário. Em
// empate fica o primeiro da lista (ordem da casa). Aviso de atraso só
// entra se todos os livres naquele horário tiverem aviso.
export function mergeSlots(groups) {
  const byStart = new Map();
  for (const group of groups || []) {
    for (const slot of group?.slots || []) {
      if (!slot?.start) continue;
      const current = byStart.get(slot.start);
      if (!current) {
        byStart.set(slot.start, { ...slot, professional_id: group.professional_id, professional_name: group.professional_name });
      } else if (current.warning && !slot.warning) {
        byStart.set(slot.start, { ...slot, professional_id: group.professional_id, professional_name: group.professional_name });
      }
    }
  }
  return [...byStart.values()].sort((a, b) => a.start.localeCompare(b.start));
}

// Etiqueta curta e factual do serviço, derivada do nome/duração —
// nada de "mais pedido" sem dado.
export function serviceTag(service) {
  const name = normalize(service?.name);
  const mins = Number(service?.expected_minutes) || 0;
  if (name.includes('infantil')) return 'Pra criançada';
  if (name.includes('corte e barba') || name.includes('corte + barba')) return 'Completo';
  if (name.includes('selagem') && name.includes('corte')) return 'Completo';
  if (mins && mins <= 20) return 'Rapidinho';
  if (name === 'cabelo' || name === 'corte de cabelo') return 'O clássico';
  return '';
}

export function serviceDetail(service) {
  const mins = Number(service?.expected_minutes) || 0;
  const tag = serviceTag(service);
  return [mins ? `${mins} min` : '', tag].filter(Boolean).join(' · ');
}

// Último corte guardado no aparelho para "de novo o de sempre".
// Só ids de serviço/barbeiro: nenhum dado pessoal.
export function parseLastBooking(raw) {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!value || !Number.isInteger(value.service_id)) return null;
    return {
      service_id: value.service_id,
      professional_id: typeof value.professional_id === 'string' && value.professional_id ? value.professional_id : 'any',
    };
  } catch { return null; }
}

// Contagem regressiva curta para o próximo horário em Meus horários.
export function countdownLabel(start, now = new Date()) {
  const diff = Date.parse(start) - now.getTime();
  if (Number.isNaN(diff)) return '';
  if (diff <= 0) return 'É agora';
  const mins = Math.round(diff / 60000);
  if (mins < 60) return `Faltam ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Faltam ${hours}h${mins % 60 ? ` ${mins % 60}min` : ''}`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'É amanhã' : `Faltam ${days} dias`;
}
