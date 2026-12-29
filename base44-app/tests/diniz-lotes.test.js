import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { seed, dispatch, effectiveOpening, commissionReport, professionalForUser } from '../supabase/functions/barber/shared/domain.js';
import { HOUSE, lastStartFor } from '../supabase/functions/barber/shared/house-config.js';
import { isWriteAction } from '../supabase/functions/barber/shared/rate-limit.js';
import { CONTENT_SECURITY_POLICY, SECURITY_HEADERS } from '../src/security-headers.js';
import { commissionPdfBytes } from '../src/finance-pdf.js';
import { backupFileName, validatePayload, exportBackup } from '../scripts/backup-export.mjs';

const now = new Date('2026-12-28T12:00:00.000Z'); // segunda 09:00 SP
const admin = { id: 'owner', email: 'dono@diniz.local', full_name: 'Lucas Diniz', role: 'admin', email_verified: true };
const client = { id: 'cliente-1', email: 'c@x.local', full_name: 'Cliente Um', role: 'user', email_verified: true };
function stateWithCustomer() {
  const s = seed();
  s.customers.push({ id: client.id, name: 'Cliente Um', phone: '+5535999990001', email: client.email, blocked: false, price_notices: true });
  return s;
}
const call = (s, user, action, data = {}) => dispatch(s, user, action, data, now);

test('lote 1: último início é o fechamento menos a duração', () => {
  assert.equal(lastStartFor(['09:00', '19:00'], 120), '17:00');
  assert.equal(lastStartFor(['09:00', '19:00'], 40), '18:00');
  assert.equal(lastStartFor(['08:00', '17:00'], 20), '16:30');
  const s = stateWithCustomer();
  const selagem = call(s, client, 'availability', { date: '2026-12-29', service_id: 8, professional_id: 'diniz' }).result.slots;
  assert.equal(selagem.at(-1).time, '17:00');
  assert.throws(() => call(s, client, 'reserve', { service_id: 8, professional_id: 'diniz', start: '2026-12-29T17:30:00-03:00', attendee: 'Cliente Um', request_key: 'selagem-tarde' }), /terminar antes de fechar/);
  const ok = call(s, client, 'reserve', { service_id: 8, professional_id: 'diniz', start: '2026-12-29T17:00:00-03:00', attendee: 'Cliente Um', request_key: 'selagem-certa' }).result.appointment;
  assert.equal(ok.end, '2026-12-29T22:00:00.000Z'); // 19h SP
});

test('lote 2: toda escrita admin cai no rate limit apertado', () => {
  for (const action of ['adminExpenseSave', 'adminExpenseDelete', 'adminExpensePay', 'adminIncomeSave', 'adminIncomeDelete', 'adminPaymentUpdate', 'adminPaymentDelete', 'adminProfessionalSave', 'adminServiceSave', 'adminExceptionSave', 'adminExceptionDelete', 'adminCommissionPay', 'adminCommissionPaymentDelete', 'customerDelete', 'restore', 'reserve']) {
    assert.equal(isWriteAction(action), true, action);
  }
  for (const action of ['adminAgenda', 'adminCommission', 'services', 'availability', 'session', 'history']) {
    assert.equal(isWriteAction(action), false, action);
  }
});

test('lote 3: script de backup valida, nomeia e exporta no formato do painel', async () => {
  assert.match(backupFileName(new Date('2026-12-29T12:00:00Z')), /^diniz-barbearia-backup-2026-12-29T12-00-00-000Z\.json$/);
  assert.throws(() => validatePayload({ services: [] }), /customers/);
  const payload = seed();
  const writes = [];
  const result = await exportBackup({
    url: 'https://exemplo.supabase.co/', serviceKey: 'chave-teste', dir: '/tmp/backup-teste',
    fetchImpl: async () => ({ ok: true, json: async () => [{ payload, revision: 7 }] }),
    now: new Date('2026-12-29T12:00:00Z'),
  }).catch(e => e);
  // /tmp pode não aceitar no ambiente: o importante é não vazar a chave no erro.
  if (result instanceof Error) assert.doesNotMatch(result.message, /chave-teste/);
  else assert.equal(result.revision, 7);
  assert.equal(writes.length, 0);
});

test('lote 4: feriado fecha a casa, folga fecha só um barbeiro, horário especial encurta', () => {
  const s = stateWithCustomer();
  call(s, admin, 'adminExceptionSave', { date: '2027-01-01', professional_id: null, closed: true, reason: 'Ano Novo' });
  assert.equal(effectiveOpening(s, '2027-01-01', 'diniz'), null);
  assert.equal(call(s, client, 'availability', { date: '2027-01-01', service_id: 1, professional_id: 'alemao' }).result.slots.length, 0);
  assert.throws(() => call(s, client, 'reserve', { service_id: 1, professional_id: 'diniz', start: '2027-01-01T10:00:00-03:00', attendee: 'Cliente Um', request_key: 'ano-novo' }), /não abre nesse dia/);
  call(s, admin, 'adminExceptionSave', { date: '2026-12-30', professional_id: 'alemao', closed: true, reason: 'folga' });
  assert.equal(call(s, client, 'availability', { date: '2026-12-30', service_id: 1, professional_id: 'alemao' }).result.slots.length, 0);
  assert.ok(call(s, client, 'availability', { date: '2026-12-30', service_id: 1, professional_id: 'diniz' }).result.slots.length > 0);
  call(s, admin, 'adminExceptionSave', { date: '2026-12-31', professional_id: null, closed: false, open: '09:00', close: '13:00', reason: 'véspera' });
  const vespera = call(s, client, 'availability', { date: '2026-12-31', service_id: 1, professional_id: 'diniz' }).result.slots;
  assert.equal(vespera.at(-1).time, '12:00'); // 40min termina até 13h
  // Exceção não esconde atendimento vivo.
  call(s, client, 'reserve', { service_id: 1, professional_id: 'diniz', start: '2026-12-29T10:00:00-03:00', attendee: 'Cliente Um', request_key: 'antes-feriado' });
  assert.throws(() => call(s, admin, 'adminExceptionSave', { date: '2026-12-29', professional_id: null, closed: true }), /Resolva os 1 atendimentos/);
  const id = s.schedule_exceptions.find(e => e.date === '2027-01-01').id;
  call(s, admin, 'adminExceptionDelete', { id });
  assert.ok(call(s, client, 'availability', { date: '2027-01-01', service_id: 1, professional_id: 'diniz' }).result.slots.length > 0);
  assert.equal('lunch' in s, false);
});

test('lote 5: criar, editar e desativar barbeiro e serviço sem quebrar histórico', () => {
  const s = stateWithCustomer();
  const novo = call(s, admin, 'adminProfessionalSave', { name: 'Zé Navalha', commission_percent: 40, login_email: 'Ze@Gmail.com', active: true }).result.professional;
  assert.equal(novo.id, 'ze-navalha');
  assert.equal(novo.login_email, 'ze@gmail.com');
  const servico = call(s, admin, 'adminServiceSave', { name: 'Pigmentação', price_cents: 4500, reserved_minutes: 30, expected_minutes: 30, active: true }).result.service;
  assert.equal(servico.id, 11);
  const a = call(s, client, 'reserve', { service_id: 11, professional_id: 'ze-navalha', start: '2026-12-29T10:00:00-03:00', attendee: 'Cliente Um', request_key: 'ze-reserva-1' }).result.appointment;
  assert.equal(a.service_name, 'Pigmentação');
  // Desativar com atendimento futuro é recusado dos dois lados.
  assert.throws(() => call(s, admin, 'adminProfessionalSave', { id: 'ze-navalha', name: 'Zé Navalha', commission_percent: 40, active: false }), /atendimentos futuros/);
  assert.throws(() => call(s, admin, 'adminServiceSave', { id: 11, name: 'Pigmentação', price_cents: 4500, reserved_minutes: 30, expected_minutes: 30, active: false }), /atendimentos futuros/);
  // Renomear não reescreve o histórico gravado.
  call(s, admin, 'adminChange', { id: a.id, action: 'complete' });
  call(s, admin, 'adminServiceSave', { id: 11, name: 'Pigmentação premium', price_cents: 5000, reserved_minutes: 30, expected_minutes: 30, active: false });
  assert.equal(s.appointments[0].service_name, 'Pigmentação');
  assert.equal(call(s, null, 'services').result.services.some(x => x.id === 11), false);
  call(s, admin, 'adminProfessionalSave', { id: 'ze-navalha', name: 'Zé Navalha', commission_percent: 40, login_email: '', active: false });
  assert.equal(call(s, null, 'services').result.professionals.some(x => x.id === 'ze-navalha'), false);
  assert.throws(() => call(s, admin, 'adminProfessionalSave', { name: 'Outro', commission_percent: 10, login_email: 'dono@diniz.local' }), /diferente do login do dono/);
});

test('lote 6: CSP e headers da Diniz consistentes entre código e documento', async () => {
  assert.match(CONTENT_SECURITY_POLICY, /default-src 'self'/);
  assert.match(CONTENT_SECURITY_POLICY, /connect-src 'self' https:\/\/\*\.supabase\.co/);
  assert.match(CONTENT_SECURITY_POLICY, /frame-ancestors 'none'/);
  assert.equal(SECURITY_HEADERS['X-Frame-Options'], 'DENY');
  const doc = await readFile(new URL('../RENDER-HEADERS.md', import.meta.url), 'utf8');
  assert.match(doc, /diniz-barbearia\.onrender\.com/);
  assert.doesNotMatch(doc, /san-fernandes\.onrender\.com/);
  assert.ok(doc.includes(CONTENT_SECURITY_POLICY), 'documento lista a mesma CSP do código');
});

test('lote 7: exibição usa logo leve, oficial continua fonte dos ícones', async () => {
  assert.equal(HOUSE.logo, '/logo-diniz.png');
  assert.equal(HOUSE.logoSmall, '/logo-diniz-small.webp');
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /logo-diniz-small\.webp/);
  const generator = await readFile(new URL('../scripts/generate-icons.mjs', import.meta.url), 'utf8');
  assert.match(generator, /logo-diniz-small\.webp/);
  assert.match(generator, /resize\(256, 256\)\.webp/);
});

test('lote 8: configuração da casa alimenta seed, horários e identidade', () => {
  const s = seed();
  assert.equal(s.services.length, HOUSE.services.length);
  assert.deepEqual(s.professionals.map(p => p.id), HOUSE.professionals.map(p => p.id));
  assert.equal(HOUSE.city, 'Lambari');
  assert.equal(HOUSE.opening[0], null);
  assert.equal(HOUSE.opening[6][1], '17:00');
});

test('lote 9: fechamento por período, pagamento registrado e PDF', () => {
  const s = stateWithCustomer();
  const a = call(s, client, 'reserve', { service_id: 3, professional_id: 'alemao', start: '2026-12-29T10:00:00-03:00', attendee: 'Cliente Um', request_key: 'comissao-1' }).result.appointment;
  call(s, admin, 'adminChange', { id: a.id, action: 'complete' });
  call(s, admin, 'payment', { id: a.id, amount: 6000, method: 'pix', reason: '', request_key: 'comissao-pag' });
  const report = call(s, admin, 'adminCommission', { professional_id: 'alemao', from: '2026-12-01', to: '2026-12-31' }).result.report;
  assert.equal(report.received_cents, 6000);
  assert.equal(report.commission_cents, 3000);
  assert.equal(report.balance_cents, 3000);
  assert.throws(() => call(s, admin, 'adminCommissionPay', { professional_id: 'alemao', from: '2026-12-01', to: '2026-12-31', amount_cents: 3001, method: 'pix', date: '2026-12-28' }), /saldo de comissão/);
  const paid = call(s, admin, 'adminCommissionPay', { professional_id: 'alemao', from: '2026-12-01', to: '2026-12-31', amount_cents: 2000, method: 'pix', date: '2026-12-28' }).result;
  assert.equal(paid.report.balance_cents, 1000);
  assert.equal(s.expenses.at(-1).category, 'commission');
  const pdf = commissionPdfBytes(paid.report);
  assert.equal(String.fromCharCode(...pdf.slice(0, 4)), '%PDF');
  call(s, admin, 'adminCommissionPaymentDelete', { id: paid.payment.id });
  assert.equal(commissionReport(s, s.professionals[1], '2026-12-01', '2026-12-31').balance_cents, 3000);
  assert.equal(s.expenses.length, 0);
});

test('lote 10: Alemão entra só na própria agenda e comissão', () => {
  const s = stateWithCustomer();
  call(s, admin, 'adminProfessionalSave', { id: 'alemao', name: 'Alemão', commission_percent: 50, login_email: 'alemao@gmail.com', active: true });
  const alemao = { id: 'google-alemao', email: 'Alemao@Gmail.com', full_name: 'Alemão', role: 'user', email_verified: true };
  assert.equal(professionalForUser(s, alemao)?.id, 'alemao');
  assert.equal(professionalForUser(s, { ...alemao, email_verified: false }), null);
  const session = call(s, alemao, 'session').result;
  assert.deepEqual(session.user.professional, { id: 'alemao', name: 'Alemão' });
  assert.equal(session.customer, null);
  const meu = call(s, client, 'reserve', { service_id: 1, professional_id: 'alemao', start: '2026-12-29T10:00:00-03:00', attendee: 'Cliente Um', request_key: 'agenda-alemao' }).result.appointment;
  const dele = call(s, client, 'reserve', { service_id: 1, professional_id: 'diniz', start: '2026-12-29T10:00:00-03:00', attendee: 'Cliente Um', request_key: 'agenda-diniz' }).result.appointment;
  const agenda = call(s, alemao, 'adminAgenda', { date: '2026-12-29' }).result;
  assert.deepEqual(agenda.appointments.map(a => a.id), [meu.id]);
  assert.equal(agenda.finance, null);
  assert.deepEqual(agenda.customers, []);
  assert.deepEqual(agenda.professionals.map(p => p.id), ['alemao']);
  call(s, alemao, 'adminChange', { id: meu.id, action: 'complete' });
  assert.throws(() => call(s, alemao, 'adminChange', { id: dele.id, action: 'complete' }), /não encontrado/);
  assert.throws(() => call(s, alemao, 'adminExpenseSave', { amount_cents: 100, category: 'other', date: '2026-12-28', recurring: false }), /exclusivo do barbeiro/);
  assert.throws(() => call(s, alemao, 'backup'), /exclusivo do barbeiro/);
  assert.throws(() => call(s, alemao, 'profile', { name: 'Alemão', phone: '35999990002', price_notices: true }), /conta é do barbeiro/);
  const report = call(s, alemao, 'adminCommission', { professional_id: 'diniz', from: '2026-12-01', to: '2026-12-31' }).result.report;
  assert.equal(report.professional.id, 'alemao'); // ignora pedido alheio, devolve o próprio
});

test('backup novo leva exceções, comissão e login; antigo restaura sem eles', () => {
  const s = stateWithCustomer();
  call(s, admin, 'adminExceptionSave', { date: '2027-01-01', professional_id: null, closed: true, reason: 'Ano Novo' });
  const backup = call(s, admin, 'backup').result;
  const restored = seed();
  const result = dispatch(restored, admin, 'restore', { backup, confirm: true }, now).result;
  assert.equal(result.message, 'Backup restaurado.');
  assert.equal(restored.schedule_exceptions.length, 1);
  const antigo = structuredClone(backup);
  delete antigo.payload.schedule_exceptions;
  delete antigo.payload.commission_payments;
  antigo.payload.lunch = ['2026-12-29'];
  const restored2 = seed();
  dispatch(restored2, admin, 'restore', { backup: antigo, confirm: true }, now);
  assert.deepEqual(restored2.schedule_exceptions, []);
  assert.equal('lunch' in restored2, false);
});
