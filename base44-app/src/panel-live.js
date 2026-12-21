// Painel vivo: detecção de reserva nova, gráfico da semana, preferências
// e o tocador do aviso sonoro. O DOM e a vibração ficam no admin.js; o
// AudioContext entra injetado para o destravamento ser testável sem
// navegador.

// Reserva nova = agendamento online (não manual do barbeiro), ativo,
// criado depois da linha de base (primeira carga do painel) e ainda não
// avisado. Primeira carga nunca avisa: baselineAt nasce no primeiro render.
export function newBookings(appointments, { baselineAt, alertedIds } = {}) {
  if (!Array.isArray(appointments) || !baselineAt) return [];
  const seen = alertedIds instanceof Set ? alertedIds : new Set(alertedIds || []);
  return appointments.filter(a =>
    a && a.id && !seen.has(a.id) &&
    a.origin === 'online' &&
    ['confirmed', 'pending'].includes(a.status) &&
    a.scheduled_at && Date.parse(a.scheduled_at) > baselineAt);
}

// Dias da semana cuja contagem subiu desde a última leitura: são os dias
// que vale buscar para achar a reserva nova fora do dia selecionado.
export function increasedWeekDays(previousWeek, nextWeek) {
  if (!Array.isArray(previousWeek) || !Array.isArray(nextWeek)) return [];
  const before = new Map(previousWeek.map(d => [d?.date, Number(d?.appointments_count) || 0]));
  return nextWeek
    .filter(d => d?.date && before.has(d.date) && (Number(d.appointments_count) || 0) > before.get(d.date))
    .map(d => d.date);
}

// Atualização silenciosa adia quando atrapalharia: modal aberto, aba
// escondida ou fora do painel. Falha de rede só espera o próximo ciclo.
export function shouldDeferPanelRefresh({ hash, dialogOpen, hidden } = {}) {
  return hash !== '#painel' || Boolean(dialogOpen) || Boolean(hidden);
}

// Barras do gráfico da semana: altura proporcional ao previsto; dia sem
// previsto mas com atendimento ganha altura mínima visível.
export function weekBars(week) {
  if (!Array.isArray(week)) return [];
  const days = week.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d?.date || ''));
  const max = Math.max(0, ...days.map(d => Number(d.expected_cents) || 0));
  return days.map(d => {
    const cents = Number(d.expected_cents) || 0;
    const count = Number(d.appointments_count) || 0;
    const percent = max > 0 ? Math.round(cents / max * 100) : 0;
    return { date: d.date, count, cents, percent: count && percent < 8 ? 8 : percent };
  });
}

export const SOUND_KEY = 'sf-panel-sound';
export const THEME_KEY = 'sf-panel-theme';
export const soundEnabled = stored => stored !== 'off';
export const darkEnabled = stored => stored === 'dark';

// "Som ligado" na preferência não significa áudio destravado: sem gesto
// na página o navegador pode manter o AudioContext suspenso. O rótulo
// pede a ativação explícita até o contexto estar rodando.
export const soundButtonLabel = (enabled, unlocked) =>
  !enabled ? 'Som desligado' : unlocked ? 'Som ligado' : 'Ativar som';

// Tocador do aviso de reserva nova.
//
// O ponto crítico é QUANDO o AudioContext nasce: criado fora de gesto
// (por exemplo no refresh silencioso de 30s), ele pode nascer
// 'suspended' e o resume() assíncrono não destravar a tempo dos
// osciladores agendados. Por isso unlock() deve ser chamado no
// pointerdown/keydown: cria e resume dentro do gesto, e play() reutiliza
// esse mesmo contexto já rodando. Se ele voltar a suspender, play()
// espera o resume() antes de agendar, usando o currentTime já andando.
export function createAlertSoundPlayer({ AudioContextCtor, isEnabled = () => true } = {}) {
  let ctx = null;
  let interacted = false;

  const ensureContext = () => {
    if (!ctx) {
      const Ctor = AudioContextCtor
        || (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    return ctx;
  };

  const resume = async context => {
    if (context.state === 'suspended' || context.state === 'interrupted') {
      await context.resume();
    }
    return context.state === 'running';
  };

  return {
    get interacted() { return interacted; },
    get unlocked() { return ctx?.state === 'running'; },
    get context() { return ctx; },

    // Chamar em gesto real do usuário. Registra a interação mesmo com o
    // som desligado (para o botão poder ligar depois), mas só cria o
    // contexto se o som estiver ligado na preferência.
    async unlock() {
      interacted = true;
      if (!isEnabled()) return false;
      try {
        const context = ensureContext();
        return context ? await resume(context) : false;
      } catch {
        return false;
      }
    },

    // Sem gesto anterior não cria contexto nem tenta tocar: o aviso
    // visual continua sendo o caminho, sem erro no console.
    async play() {
      if (!interacted || !isEnabled()) return false;
      try {
        const context = ensureContext();
        if (!context || !(await resume(context))) return false;
        const startAt = context.currentTime;
        [880, 1174].forEach((freq, i) => {
          const osc = context.createOscillator();
          const gain = context.createGain();
          const at = startAt + i * 0.16;
          osc.frequency.value = freq;
          osc.type = 'sine';
          gain.gain.setValueAtTime(0.0001, at);
          gain.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.15);
          osc.connect(gain).connect(context.destination);
          osc.start(at);
          osc.stop(at + 0.16);
        });
        return true;
      } catch {
        // Som é enfeite: bloqueio do navegador nunca quebra o painel.
        return false;
      }
    },
  };
}
