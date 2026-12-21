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

// Ritmo do painel vivo, igual em todo navegador/aparelho: tenta a cada
// 15s. O timer que chama é um watchdog de 5s, porque Safari/Chrome
// estrangulam setInterval em segundo plano e o iOS pode congelar timers
// do app instalado; quando qualquer gatilho acorda (intervalo, voltar
// para a aba/app, foco, pageshow, rede de volta, toque), o tick só
// busca se já venceu o ritmo — clique nunca é necessário, mas um toque
// depois de estrangulamento põe o painel em dia na hora.
export const PANEL_POLL_MS = 15000;
export const PANEL_WATCHDOG_MS = 5000;
// Requisição silenciosa pendurada (rede trocando, função fria) não pode
// travar o ciclo para sempre: passou disso, o próximo tick tenta de novo
// e a guarda de versão descarta a resposta velha quando ela chegar.
export const PANEL_FETCH_TIMEOUT_MS = 12000;
export const panelRefreshDue = ({ now, lastAttemptAt, intervalMs = PANEL_POLL_MS } = {}) =>
  !lastAttemptAt || now - lastAttemptAt >= intervalMs;
export const panelBusyStuck = ({ now, busySince, timeoutMs = PANEL_FETCH_TIMEOUT_MS + 5000 } = {}) =>
  Boolean(busySince) && now - busySince >= timeoutMs;

// Linha de base da semana: dia cuja busca falhou mantém a contagem
// antiga, para o próximo ciclo tentar de novo. Avançar a base mesmo com
// falha fazia a reserva daquele dia nunca avisar (armadilha provada em
// QA: uma falha de rede e o aviso sumia para sempre).
export function mergeWeekBaseline(previousWeek, nextWeek, failedDays = []) {
  if (!Array.isArray(nextWeek)) return previousWeek;
  const failed = new Set(failedDays);
  const before = new Map((Array.isArray(previousWeek) ? previousWeek : []).map(d => [d?.date, d]));
  return nextWeek.map(d => failed.has(d?.date) && before.has(d.date) ? before.get(d.date) : d);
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
// Desktop e iOS destravam diferente. No Chrome basta criar/resumir o
// AudioContext num gesto. No Safari do iPhone o contexto pode ficar
// 'suspended'/'interrupted' se nenhum som for iniciado dentro do gesto
// confiável (touchend/click): resume() sozinho, e tons agendados só
// depois de um await (fora da pilha do gesto), podem sair mudos mesmo
// com o botão dizendo ligado. Por isso unlock()/activate() fazem tudo
// de forma síncrona na chamada: criam o contexto, chamam resume(),
// tocam um buffer silencioso de 1 amostra e, no activate(), já agendam
// o bipe — tudo dentro do gesto. O await só confirma o estado depois.
// O rótulo só vira "Som ligado" com ctx.state === 'running' de verdade.
// Chave do silencioso do iPhone pode abafar Web Audio: nada aqui fura
// isso; a vibração do painel continua como reserva.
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

  // Parte síncrona do destravamento, para rodar dentro do gesto:
  // resume() disparado e buffer silencioso iniciado na mesma pilha.
  const kick = context => {
    let resumed = Promise.resolve(context.state === 'running');
    if (context.state === 'suspended' || context.state === 'interrupted') {
      try { resumed = Promise.resolve(context.resume()).then(() => context.state === 'running'); }
      catch { resumed = Promise.resolve(false); }
    }
    try {
      if (context.createBuffer && context.createBufferSource) {
        const source = context.createBufferSource();
        source.buffer = context.createBuffer(1, 1, context.sampleRate || 44100);
        source.connect(context.destination);
        source.start(0);
      }
    } catch { /* destravamento é melhor esforço, nunca quebra o painel */ }
    return resumed.catch(() => false);
  };

  const scheduleTones = context => {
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
  };

  const beginUnlock = () => {
    interacted = true;
    if (!isEnabled()) return null;
    const context = ensureContext();
    if (!context) return null;
    return { context, resumed: kick(context) };
  };

  return {
    get interacted() { return interacted; },
    get unlocked() { return ctx?.state === 'running'; },
    get context() { return ctx; },

    // Chamar em gesto real (pointerdown/touchend/click/keydown).
    async unlock() {
      try {
        const begun = beginUnlock();
        return begun ? await begun.resumed : false;
      } catch {
        return false;
      }
    },

    // Botão "Ativar som": destrava e toca o bipe de teste agendando os
    // tons ainda dentro do clique, sem await antes — é o que o iOS
    // exige para o primeiro som sair.
    async activate() {
      try {
        const begun = beginUnlock();
        if (!begun) return false;
        scheduleTones(begun.context);
        return await begun.resumed;
      } catch {
        return false;
      }
    },

    // Aviso de reserva nova. Sem gesto anterior não cria contexto nem
    // tenta tocar: o aviso visual continua sendo o caminho, sem erro.
    async play() {
      if (!interacted || !isEnabled()) return false;
      try {
        const context = ensureContext();
        if (!context) return false;
        if (context.state !== 'running' && !(await kick(context))) return false;
        scheduleTones(context);
        return true;
      } catch {
        return false;
      }
    },
  };
}
