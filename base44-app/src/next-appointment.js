// Próximo atendimento do painel: primeiro confirmado ou pendente de hoje
// que ainda não terminou, incluindo o que está em andamento.
export function nextAppointment(appointments, now = new Date()) {
  return (appointments || [])
    .filter(a => ['confirmed', 'pending'].includes(a.status) && new Date(a.end) > now)
    .sort((a, b) => new Date(a.start) - new Date(b.start))[0] || null;
}
export function greeting(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(now));
  return hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
}
export function countdownLabel(appointment, now = new Date()) {
  const minutes = Math.round((new Date(appointment.start) - now) / 60000);
  if (minutes > 1) return `em ${minutes} min`;
  if (minutes >= -1) return 'agora';
  return `em andamento há ${Math.abs(minutes)} min`;
}
