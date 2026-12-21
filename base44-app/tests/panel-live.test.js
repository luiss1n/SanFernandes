import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newBookings, increasedWeekDays, shouldDeferPanelRefresh, weekBars, soundEnabled, darkEnabled, createAlertSoundPlayer, soundButtonLabel } from '../src/panel-live.js';

const base = Date.parse('2026-12-21T15:00:00-03:00');
const appt = (id, extra = {}) => ({ id, origin: 'online', status: 'confirmed', scheduled_at: '2026-12-21T15:01:00-03:00', ...extra });

test('reserva nova: só online, ativa, depois da base e não avisada', () => {
  const list = [
    appt('nova'),
    appt('manual', { origin: 'manual' }),
    appt('velha', { scheduled_at: '2026-12-21T14:59:00-03:00' }),
    appt('cancelada', { status: 'cancelled' }),
    appt('pendente', { status: 'pending' }),
    appt('avisada'),
  ];
  assert.deepEqual(newBookings(list, { baselineAt: base, alertedIds: new Set(['avisada']) }).map(a => a.id), ['nova', 'pendente']);
});

test('primeira carga não avisa (sem linha de base)', () => {
  assert.deepEqual(newBookings([appt('x')], {}), []);
  assert.deepEqual(newBookings(null, { baselineAt: base }), []);
});

test('semana: só dias cuja contagem subiu', () => {
  const before = [{ date: '2026-12-21', appointments_count: 2 }, { date: '2026-12-22', appointments_count: 1 }, { date: '2026-12-23', appointments_count: 3 }];
  const after = [{ date: '2026-12-21', appointments_count: 2 }, { date: '2026-12-22', appointments_count: 2 }, { date: '2026-12-23', appointments_count: 2 }];
  assert.deepEqual(increasedWeekDays(before, after), ['2026-12-22']);
  assert.deepEqual(increasedWeekDays(null, after), []);
});

test('atualização silenciosa adia com modal aberto, aba escondida ou fora do painel', () => {
  assert.equal(shouldDeferPanelRefresh({ hash: '#painel', dialogOpen: true }), true);
  assert.equal(shouldDeferPanelRefresh({ hash: '#painel', hidden: true }), true);
  assert.equal(shouldDeferPanelRefresh({ hash: '#agendar' }), true);
  assert.equal(shouldDeferPanelRefresh({ hash: '#painel' }), false);
});

test('gráfico: barras proporcionais ao previsto, mínimo visível com atendimento', () => {
  const bars = weekBars([
    { date: '2026-12-21', appointments_count: 4, expected_cents: 12000 },
    { date: '2026-12-22', appointments_count: 1, expected_cents: 300 },
    { date: '2026-12-23', appointments_count: 0, expected_cents: 0 },
    { date: 'lixo', appointments_count: 9, expected_cents: 99999 },
  ]);
  assert.deepEqual(bars.map(b => b.percent), [100, 8, 0]);
  assert.deepEqual(weekBars(null), []);
});

test('preferências: som ligado por padrão, escuro só se escolhido', () => {
  assert.equal(soundEnabled(null), true);
  assert.equal(soundEnabled('off'), false);
  assert.equal(darkEnabled('dark'), true);
  assert.equal(darkEnabled(null), false);
});

test('som: sem gesto não cria contexto; unlock no gesto cria, resume e play reutiliza', async () => {
  let created = 0;
  class FakeAudioContext {
    constructor() {
      created++;
      this.state = 'suspended';
      this.currentTime = 0;
      this.destination = {};
      this.starts = [];
      this.resumeCalls = 0;
    }
    async resume() {
      this.resumeCalls++;
      this.state = 'running';
      this.currentTime = 2;
    }
    createOscillator() {
      const starts = this.starts;
      return {
        frequency: { value: 0 },
        type: '',
        connect: node => node,
        start: when => starts.push(when),
        stop: () => {},
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect: node => node,
      };
    }
  }
  const player = createAlertSoundPlayer({ AudioContextCtor: FakeAudioContext, isEnabled: () => true });

  // Refresh silencioso antes de qualquer gesto: nem contexto nasce.
  assert.equal(await player.play(), false);
  assert.equal(created, 0);
  assert.equal(player.unlocked, false);

  // Gesto: contexto nasce e é resumido ali, não no alerta.
  assert.equal(await player.unlock(), true);
  assert.equal(created, 1);
  assert.equal(player.context.resumeCalls, 1);
  assert.equal(player.unlocked, true);

  // Alerta reutiliza o mesmo contexto rodando e agenda os dois tons.
  assert.equal(await player.play(), true);
  assert.equal(created, 1);
  assert.deepEqual(player.context.starts, [2, 2.16]);
});

test('som: contexto que voltou a suspender agenda só depois do resume', async () => {
  class FakeAudioContext {
    constructor() {
      this.state = 'suspended';
      this.currentTime = 5;
      this.destination = {};
      this.starts = [];
    }
    async resume() {
      this.state = 'running';
      this.currentTime = 7;
    }
    createOscillator() {
      const starts = this.starts;
      return {
        frequency: { value: 0 },
        type: '',
        connect: node => node,
        start: when => starts.push(when),
        stop: () => {},
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect: node => node,
      };
    }
  }
  const player = createAlertSoundPlayer({ AudioContextCtor: FakeAudioContext, isEnabled: () => true });
  await player.unlock();
  player.context.state = 'suspended';
  player.context.currentTime = 5;
  assert.equal(await player.play(), true);
  // Nada agendado no relógio parado (5); os tons nascem após o resume (7).
  assert.deepEqual(player.context.starts, [7, 7.16]);
});

test('som: desligado não cria contexto e rótulo pede ativação até destravar', async () => {
  let created = 0;
  class FakeAudioContext { constructor() { created++; this.state = 'running'; } }
  const player = createAlertSoundPlayer({ AudioContextCtor: FakeAudioContext, isEnabled: () => false });
  assert.equal(await player.unlock(), false);
  assert.equal(await player.play(), false);
  assert.equal(created, 0);
  assert.equal(player.interacted, true);

  assert.equal(soundButtonLabel(true, false), 'Ativar som');
  assert.equal(soundButtonLabel(true, true), 'Som ligado');
  assert.equal(soundButtonLabel(false, false), 'Som desligado');
  assert.equal(soundButtonLabel(false, true), 'Som desligado');
});

test('painel: polling de 30s, destravamento no gesto, vibração e tema só no painel', () => {
  const admin = readFileSync(new URL('../src/admin.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.ok(admin.includes('setInterval(tick, 30000)'));
  assert.ok(admin.includes('navigator.vibrate'));
  assert.ok(admin.includes("window.addEventListener('pointerdown', unlockFromGesture)"));
  assert.ok(admin.includes("window.addEventListener('keydown', unlockFromGesture)"));
  assert.ok(admin.includes('alertSound.unlock()'));
  assert.ok(admin.includes('alertSound.play()'));
  assert.ok(!admin.includes('userInteracted'), 'flag solta não destrava áudio');
  assert.ok(admin.includes("location.hash === '#painel' && darkEnabled"));
  assert.ok(admin.includes('preserved'), 'refresh silencioso preserva busca/rolagem');
  assert.ok(css.includes('body.panel-dark'));
  assert.ok(css.includes('.live-alert'));
  assert.ok(css.includes('.week-bar'));
});

test('fontes em woff2 geradas no prebuild a partir dos ttf (leveza)', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.ok(css.includes("manrope.woff2') format('woff2')"));
  assert.ok(css.includes("space-grotesk.woff2') format('woff2')"));
  assert.ok(!css.includes('.ttf'));
  // Os woff2 são gerados no prebuild (binário fora do Git, igual aos ícones);
  // a fonte no repo é o ttf. Ausência do woff2 antes do build é esperada.
  for (const name of ['manrope', 'space-grotesk']) {
    assert.ok(readFileSync(new URL(`../public/fonts/${name}.ttf`, import.meta.url)).length > 0);
  }
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(pkg.scripts.prebuild.includes('generate-fonts'));
  assert.ok(pkg.scripts.prebuild.includes('generate-icons'));
  const gitignore = readFileSync(new URL('../.gitignore', import.meta.url), 'utf8');
  assert.ok(gitignore.includes('public/fonts/*.woff2'));
});
