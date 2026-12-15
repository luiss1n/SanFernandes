import { h, money, dayLabel, timeLabel, statusLabel, icon, modal, toast } from './ui.js';
import { attachPhoneMask, formatPhone } from './phone.js';
import { nextAppointment, greeting, countdownLabel } from './next-appointment.js';
import { filterCustomers } from './customer-search.js';

let day, version = 0;
const paymentKeys = new Map();
const methods = '<option value="pix">Pix</option><option value="cash">Dinheiro</option><option value="card">Cartão</option>';
const cents = value => Math.round(Number(String(value).replace(',', '.')) * 100);
const methodLabels = { pix: 'Pix', cash: 'Dinheiro', card: 'Cartão' };
function monthSection(month) {
  if (!month) return '';
  const label = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month.month}-01T12:00:00Z`));
  const diff = month.received_cents - month.previous_received_cents;
  const comparison = !month.previous_received_cents
    ? 'Sem movimento no mês anterior'
    : `${diff >= 0 ? '+' : '−'}${money(Math.abs(diff))} (${diff >= 0 ? '+' : '−'}${Math.abs(Math.round(diff / month.previous_received_cents * 100))}%) vs. mês anterior`;
  const methods = Object.entries(methodLabels).map(([key, name]) => `<div class="month-method"><span>${name}</span><strong>${money(month.by_method?.[key] || 0)}</strong></div>`).join('');
  return `<section class="month-summary" aria-label="Resumo do mês"><div class="month-heading"><h2>Resumo do mês</h2><span>${h(label)}</span></div><div class="month-metrics"><article><span>Recebido no mês</span><strong>${money(month.received_cents)}</strong><small>${h(comparison)}</small></article><article><span>Atendimentos concluídos</span><strong>${month.completed_count}</strong><small>Concluídos neste mês</small></article><article><span>Ticket médio</span><strong>${month.average_ticket_cents === null ? '—' : money(month.average_ticket_cents)}</strong><small>Recebido por atendimento concluído</small></article><article><span>Mês anterior</span><strong>${money(month.previous_received_cents)}</strong><small>Recebido no mês anterior</small></article></div><div class="month-methods">${methods}</div></section>`;
}
const customerRow = c => `<div class="management-row"><div><strong>${h(c.name)}</strong><p>${h(c.email)} · ${h(formatPhone(c.phone))}</p></div><button class="text-button ${c.blocked ? '' : 'danger'}" data-customer="${h(c.id)}" data-blocked="${!c.blocked}">${c.blocked ? 'Liberar reservas' : 'Bloquear novas reservas'}</button></div>`;
const customerCount = (shown, total) => shown === total ? `${total} ${total === 1 ? 'cliente' : 'clientes'}` : `${shown} de ${total} clientes`;
export async function renderAdmin(root, { api, services, today, ownerName, refreshServices, onClientPreview, onLogout }) {
  day ||= today;
  const request = ++version;
  root.innerHTML = '<p class="loading" role="status">Abrindo a agenda do barbeiro…</p>';
  const refresh = () => renderAdmin(root, { api, services, today, ownerName, refreshServices, onClientPreview, onLogout });
  const topActions = `<div class="admin-top-actions">${onClientPreview ? '<button type="button" class="button secondary" id="client-preview">Ver como cliente</button>' : ''}${onLogout ? '<button type="button" class="text-button danger" id="admin-logout">Sair</button>' : ''}</div>`;
  const bindTopActions = () => {
    const preview = root.querySelector('#client-preview'); if (preview) preview.onclick = () => onClientPreview();
    const logoutButton = root.querySelector('#admin-logout'); if (logoutButton) logoutButton.onclick = async () => { try { await onLogout(); } catch (e) { toast(e.message); } };
  };
  const nextCard = data => {
    if (day !== today) return '';
    const next = nextAppointment(data.appointments);
    if (!next) return '';
    try { if (sessionStorage.getItem('sf-next-dismissed') === next.id) return ''; } catch {}
    return `<section class="next-card" aria-label="Próximo atendimento"><button type="button" class="next-close" data-next-dismiss="${next.id}" aria-label="Fechar aviso do próximo atendimento">×</button><p class="eyebrow">PRÓXIMO ATENDIMENTO</p><strong class="next-hour">${h(timeLabel(next.start))}</strong><p class="next-who"><b>${h(next.attendee)}</b> · ${h(next.service_name)} · ${money(next.price_cents)}</p><span class="next-pill">${h(countdownLabel(next))}</span><div class="next-actions"><button class="button" data-admin="complete" data-id="${next.id}">Concluir</button><button class="button secondary" data-admin="no_show" data-id="${next.id}">Marcar falta</button></div></section>`;
  };
  try {
    const data = await api('adminAgenda', { date: day });
    if (request !== version || location.hash !== '#painel') return;
    root.innerHTML = `<div class="page-heading admin-heading"><div><p class="eyebrow">PAINEL DO BARBEIRO</p><h1 tabindex="-1">${h(greeting())}${ownerName ? `, ${h(ownerName)}` : ''}</h1><p class="subtitle">${h(dayLabel(day))} · SAN FERNANDES</p></div>${topActions}</div>${nextCard(data)}<div class="admin-toolbar"><label>Dia da agenda<input type="date" id="admin-date" value="${day}"></label><button class="button" id="manual">Novo atendimento</button><button class="button secondary" id="block">Bloquear período</button><button class="button secondary" id="backup">Exportar backup</button></div><div class="metrics"><article><span>Recebido no dia</span><strong>${money(data.received_cents)}</strong><small>Movimentos pela data do pagamento</small></article><article><span>A receber</span><strong>${money(data.due_cents)}</strong><small>Atendimentos concluídos deste dia</small></article><article><span>Atendimentos</span><strong>${data.appointments.filter(a => a.status !== 'cancelled').length}</strong><small>Reservas ativas e atendimentos do dia</small></article></div>${monthSection(data.month)}<div class="admin-lunch"><span>Início às 11h30: <strong>${data.lunch_unlocked ? 'liberado' : 'reservado para almoço'}</strong></span><button class="text-button" id="lunch">${data.lunch_unlocked ? 'Bloquear 11h30' : 'Liberar 11h30'}</button></div><p id="admin-error" class="error" role="alert"></p><div class="admin-list">${data.appointments.length ? data.appointments.map(a => `<article class="admin-appointment"><div class="admin-time">${h(timeLabel(a.start))}<small>${h(timeLabel(a.end))}</small></div><div class="appointment-info"><span class="badge ${h(a.status)}">${h(statusLabel[a.status])}</span><h2>${h(a.attendee)}</h2><p>${h(a.service_name)} · ${h(formatPhone(a.phone))}</p><p>${money(a.price_cents)} · Recebido ${money(a.paid_cents)}${a.delay_minutes ? ` · Atraso ${a.delay_minutes} min` : ''}</p><div class="actions">${['confirmed', 'pending'].includes(a.status) ? `<button class="button secondary" data-admin="complete" data-id="${a.id}">Concluir</button><button class="text-button" data-admin="no_show" data-id="${a.id}">Marcar falta</button>` : ''}${a.status === 'pending' ? `<button class="button secondary" data-admin="approve" data-id="${a.id}">Aprovar reserva</button><button class="text-button danger" data-admin="refuse" data-id="${a.id}">Recusar reserva</button>` : ''}<button class="button secondary" data-payment="${a.id}">Registrar pagamento</button><button class="text-button" data-delay="${a.id}">Informar atraso</button><button class="text-button" data-price="${a.id}">Ajustar valor</button>${a.status !== 'cancelled' ? `<button class="text-button danger" data-admin="cancel" data-id="${a.id}">Cancelar</button>` : ''}</div></div></article>`).join('') : '<div class="empty"><span>' + icon('calendar') + '</span><h2>Agenda livre por aqui.</h2><p>As reservas deste dia aparecem aqui.</p></div>'}</div>${data.blocks.length ? `<section class="panel"><h2>Períodos bloqueados</h2>${data.blocks.map(b => `<div class="management-row"><div><strong>${h(timeLabel(b.start))}–${h(timeLabel(b.end))}</strong><p>${h(b.reason)}</p></div><button class="text-button" data-unblock="${b.id}">Liberar</button></div>`).join('')}</section>` : ''}${data.requests.length ? `<section class="panel"><h2>Pedidos de alteração</h2>${data.requests.map(r => `<div class="management-row"><div><strong>${h(r.appointment.attendee)}</strong><p>${r.action === 'cancel' ? 'Cancelar atendimento' : `Remarcar para ${h(dayLabel(r.start.slice(0, 10)))} às ${h(timeLabel(r.start))}`}</p></div><div class="actions"><button class="button secondary" data-decide="${r.id}" data-approve="true">Aprovar pedido</button><button class="text-button danger" data-decide="${r.id}" data-approve="false">Recusar pedido</button></div></div>`).join('')}</section>` : ''}<details class="panel"><summary>Serviços e preços</summary>${data.services.filter(s => !s.consultation).map(s => `<div class="management-row"><div><strong>${h(s.name)}</strong><p>${money(s.price_cents)} · Reserva ${s.reserved_minutes} min · Estimativa ${s.expected_minutes} min</p></div><button class="text-button" data-service-edit="${s.id}">Editar serviço</button></div>`).join('')}</details><details class="panel"><summary>Clientes</summary>${data.customers.length ? `<div class="customer-search"><input type="search" id="customer-search" placeholder="Buscar por nome ou telefone" aria-label="Buscar cliente por nome, telefone ou e-mail" autocomplete="off"><p class="customer-count" id="customer-count" role="status">${customerCount(data.customers.length, data.customers.length)}</p></div><div id="customer-list">${data.customers.map(customerRow).join('')}</div>` : '<p>Nenhum cliente cadastrado.</p>'}</details>`;
    bindTopActions();
    const dismissNext = root.querySelector('[data-next-dismiss]');
    if (dismissNext) dismissNext.onclick = () => { try { sessionStorage.setItem('sf-next-dismissed', dismissNext.dataset.nextDismiss); } catch {} dismissNext.closest('.next-card')?.remove(); };
    const act = async (action, values) => { await api(action, values); toast('Agenda atualizada.'); await refresh(); };
    const guarded = (selector, fn) => root.querySelectorAll(selector).forEach(el => el.onclick = async () => {
      if (el.disabled) return; el.disabled = true;
      try { await fn(el); } catch (e) { const error = root.querySelector('#admin-error'); if (error) error.textContent = e.message; }
      finally { if (el.isConnected) el.disabled = false; }
    });
    root.querySelector('#admin-date').onchange = e => { day = e.target.value; if (day) refresh(); };
    guarded('#lunch', () => act('lunch', { date: day, unlocked: !data.lunch_unlocked }));
    guarded('[data-admin]', el => {
      const a = data.appointments.find(a => a.id === el.dataset.id), action = el.dataset.admin;
      if (['cancel', 'refuse', 'no_show'].includes(action)) {
        modal(action === 'no_show' ? 'Registrar falta neste atendimento?' : 'Cancelar este agendamento?', `<p>${h(a.attendee)} · ${h(a.service_name)} · ${h(timeLabel(a.start))}</p><button class="button danger-fill" type="submit">${action === 'no_show' ? 'Registrar falta' : 'Cancelar agendamento'}</button>`, () => act('adminChange', { id: a.id, action }));
      } else return act('adminChange', { id: a.id, action });
    });
    guarded('[data-payment]', el => {
      const a = data.appointments.find(a => a.id === el.dataset.payment);
      if (!paymentKeys.has(a.id)) paymentKeys.set(a.id, crypto.randomUUID());
      const key = paymentKeys.get(a.id);
      modal('Registrar movimento financeiro', `<p>${h(a.attendee)} · ${h(a.service_name)}</p><p>Recebido: ${money(a.paid_cents)} · Valor combinado: ${money(a.price_cents)}</p><div class="form-stack"><label>Valor em reais<input name="amount" type="number" step="0.01" min="-100000" max="100000" required placeholder="0,00"></label><label>Forma de pagamento<select name="method">${methods}</select></label><label>Motivo (obrigatório para devolução)<input name="reason" maxlength="200" placeholder="Ex.: devolução parcial"></label><p class="field-note">Para devolver, informe um valor negativo. Concluir o atendimento não registra pagamento.</p><button class="button" type="submit">Registrar movimento</button></div>`, async values => { await act('payment', { id: a.id, amount: cents(values.get('amount')), method: values.get('method'), reason: values.get('reason'), request_key: key }); paymentKeys.delete(a.id); });
    });
    guarded('[data-delay]', el => {
      modal('Informar atraso', '<label>Atraso estimado em minutos<input type="number" name="minutes" min="0" max="240" required></label><button class="button" type="submit">Salvar atraso</button>', values => act('adminChange', { id: el.dataset.delay, action: 'delay', minutes: Number(values.get('minutes')) }));
    });
    guarded('[data-price]', el => {
      const a = data.appointments.find(a => a.id === el.dataset.price);
      modal('Ajustar valor do atendimento', `<label>Valor combinado em reais<input type="number" name="price" min="0" max="100000" step="0.01" value="${a.price_cents / 100}" required></label><p>O histórico dos pagamentos será mantido.</p><button class="button" type="submit">Salvar valor</button>`, values => act('adminChange', { id: a.id, action: 'price', price_cents: cents(values.get('price')) }));
    });
    guarded('#manual', () => {
      const key = crypto.randomUUID();
      modal('Novo atendimento', `<div class="form-stack"><label>Nome de quem será atendido<input name="attendee" minlength="2" maxlength="120" required></label><label>Telefone com DDD<input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="15" placeholder="(11) 99999-9999" required></label><label>Serviço<select name="service_id">${services.map(s => `<option value="${s.id}">${h(s.name)}</option>`).join('')}</select></label><label>Dia e horário<input name="start" type="datetime-local" value="${day}T09:00" required></label><p class="field-note">Para luzes e platinado, informe também o valor e a duração combinados.</p><label>Valor sob consulta, em reais<input name="price" type="number" min="0" max="100000" step="0.01"></label><label>Duração sob consulta, em minutos<input name="duration" type="number" min="15" max="480"></label><button class="button" type="submit">Cadastrar atendimento</button></div>`, values => act('adminReserve', { attendee: values.get('attendee'), phone: values.get('phone'), service_id: Number(values.get('service_id')), start: `${values.get('start')}:00-03:00`, price_cents: cents(values.get('price')), duration: Number(values.get('duration')), request_key: key }));
      attachPhoneMask(document.querySelector('#dialog input[name="phone"]'));
    });
    guarded('#block', () => modal('Bloquear um período', `<div class="form-stack"><label>Início<input name="start" type="datetime-local" value="${day}T09:00" required></label><label>Fim<input name="end" type="datetime-local" value="${day}T10:00" required></label><label>Motivo<input name="reason" required minlength="2" maxlength="120"></label><button class="button" type="submit">Bloquear período</button></div>`, values => act('block', { start: `${values.get('start')}:00-03:00`, end: `${values.get('end')}:00-03:00`, reason: values.get('reason') })));
    guarded('[data-unblock]', el => act('unblock', { id: el.dataset.unblock }));
    guarded('[data-decide]', el => act('decide', { id: el.dataset.decide, approve: el.dataset.approve === 'true' }));
    const bindCustomers = () => guarded('[data-customer]', el => {
      const blocked = el.dataset.blocked === 'true';
      modal(blocked ? 'Bloquear novas reservas deste cliente?' : 'Liberar reservas deste cliente?', `<p>Os agendamentos já existentes serão mantidos.</p><button class="button ${blocked ? 'danger-fill' : ''}" type="submit">${blocked ? 'Bloquear novas reservas' : 'Liberar reservas'}</button>`, () => act('customerBlock', { id: el.dataset.customer, blocked }));
    });
    bindCustomers();
    const searchInput = root.querySelector('#customer-search');
    if (searchInput) searchInput.addEventListener('input', () => {
      const found = filterCustomers(data.customers, searchInput.value);
      root.querySelector('#customer-count').textContent = customerCount(found.length, data.customers.length);
      root.querySelector('#customer-list').innerHTML = found.length ? found.map(customerRow).join('') : '<p class="customer-empty">Nenhum cliente encontrado para essa busca.</p>';
      bindCustomers();
    });
    guarded('[data-service-edit]', el => {
      const s = services.find(s => s.id === Number(el.dataset.serviceEdit));
      modal('Editar serviço', `<div class="form-stack"><p>${h(s.name)}</p><label>Preço em reais<input name="price" type="number" step="0.01" min="0" max="100000" value="${s.price_cents / 100}" required></label><label>Tempo reservado (minutos)<input name="reserved" type="number" min="5" max="480" value="${s.reserved_minutes}" required></label><label>Duração estimada (minutos)<input name="expected" type="number" min="5" max="480" value="${s.expected_minutes}" required></label><button class="button" type="submit">Salvar serviço</button></div>`, async values => { await api('service', { id: s.id, price_cents: cents(values.get('price')), reserved_minutes: Number(values.get('reserved')), expected_minutes: Number(values.get('expected')) }); await refreshServices(); services = (await api('services')).services; await refresh(); toast('Serviço atualizado.'); });
    });
    guarded('#backup', async () => {
      const backup = await api('backup');
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a'); link.href = url; link.download = `san-fernandes-backup-${day}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Backup exportado. Guarde o arquivo em local protegido.');
    });
  } catch (e) {
    if (location.hash !== '#painel') return;
    root.innerHTML = `<div class="admin-heading"><div><p class="eyebrow">PAINEL DO BARBEIRO</p></div>${topActions}</div><div class="error-box" role="alert">${h(e.message)}</div><button class="button" id="admin-retry">Tentar novamente</button>`;
    bindTopActions();
    root.querySelector('#admin-retry').onclick = refresh;
  }
}
