'use strict';
import { h, money } from './ui.js';
import { presetRange, renderDashboard } from './dashboard.js';
import { createBookingFlow } from './booking.js';
const $ = (selector) => document.querySelector(selector);
const when = (iso) => new Date(iso).toLocaleString('pt-BR', {timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
const clock = (iso) => new Date(iso).toLocaleTimeString('pt-BR', {timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'});
const statusLabel = {confirmed:'Confirmado',pending:'Aguardando barbeiro',completed:'Concluído',cancelled:'Cancelado',no_show:'Não compareceu'};
const state = {session:null, services:[], items:[], agenda:null};
let bookingFlow;
const isAdmin = document.body.dataset.page === 'admin';
let modalOrigin = null;

async function api(path, body) {
  const options = {headers:{'Accept':'application/json'}};
  if (body !== undefined) {
    options.method = 'POST';
    options.headers['Content-Type'] = 'application/json';
    options.headers['X-CSRF-Token'] = state.session?.csrf || '';
    options.body = JSON.stringify(body);
  }
  let response;
  try { response = await fetch(path, options); }
  catch { throw new Error('Sem conexão. Confira sua internet e tente novamente.'); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) { const failure = new Error(result.error || 'Não foi possível concluir. Atualize a página e tente novamente.'); failure.status = response.status; throw failure; }
  return result;
}
function notice(message, error=false) {
  const node = $('#notice');
  node.textContent = message;
  node.className = error ? 'notice error' : 'notice';
  node.hidden = false;
  node.scrollIntoView({block:'nearest'});
}
function modal(title, content) {
  modalOrigin = document.activeElement;
  $('#modal-title').textContent = title;
  $('#modal-content').innerHTML = content;
  $('#modal-error').hidden = true;
  if (!$('#modal').open) $('#modal').showModal();
}
function closeModal() {
  $('#modal').close();
  modalOrigin?.focus();
}
$('#modal-close').addEventListener('click', closeModal);
$('#modal').addEventListener('close', () => modalOrigin?.focus());
$('#modal').addEventListener('keydown', event => {
  if (event.key !== 'Tab') return;
  const controls = [...$('#modal').querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]')].filter(node => node.getClientRects().length);
  const first = controls[0];
  const last = controls.at(-1);
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
});
function handleForm(id, callback) {
  $(id).addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = event.submitter;
    if (button?.disabled) return;
    const originalLabel = button?.textContent;
    if (button) { button.disabled = true; button.setAttribute('aria-busy','true'); button.textContent = 'Processando…'; }
    try { await callback(Object.fromEntries(new FormData(event.target))); }
    catch (error) {
      if ($('#modal').open) { $('#modal-error').textContent = error.message; $('#modal-error').hidden = false; }
      else notice(error.message, true);
    } finally {
      if (button?.isConnected) { button.disabled = false; button.setAttribute('aria-busy','false'); button.textContent = originalLabel; }
    }
  });
}
async function refreshSession() { state.session = await api('/api/session'); }
function status(item) { return `<span class="status ${h(item.status)}">${h(statusLabel[item.status])}</span>`; }
function serviceOptions() { return state.services.map(s => `<option value="${s.id}">${h(s.name)}</option>`).join(''); }

function authModal() {
  modal('Entre com seu e-mail', `<p class="muted">Vamos confirmar seu acesso com um código. Seu telefone será usado como contato.</p><form id="auth-request-form"><label for="auth-email">E-mail</label><input id="auth-email" name="email" type="email" autocomplete="email" required maxlength="254"><button type="submit" class="primary full">Receber código</button></form>`);
  handleForm('#auth-request-form', async ({email}) => {
    const result = await api('/api/auth/request', {email});
    modal('Confira seu código', `<p class="muted">${h(result.message)}</p>${result.development_code ? `<div class="warning">Código de desenvolvimento: <strong>${h(result.development_code)}</strong>. Nenhum e-mail foi enviado.</div>`:''}<form id="auth-verify-form"><label for="auth-code">Código de confirmação</label><input id="auth-code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,10}" required maxlength="10"><label for="auth-name">Seu nome completo</label><input id="auth-name" name="name" autocomplete="name" required minlength="2" maxlength="120"><label for="auth-phone">Telefone com DDD</label><input id="auth-phone" name="phone" type="tel" autocomplete="tel" required maxlength="30" placeholder="(11) 99999-9999"><p class="muted fine">Se já tem conta, seu cadastro será mantido.</p><button class="primary full" type="submit">Confirmar acesso</button></form>`);
    handleForm('#auth-verify-form', async (values) => {
      await api('/api/auth/verify', {...values,email});
      await refreshSession();
      closeModal(); await showHistory();
    });
  });
}
async function loadMyAppointments() {
  if (!state.session.customer) { $('#my-section').hidden = true; return; }
  $('#account-button').textContent = 'Meus agendamentos';
  const result = await api('/api/me/appointments');
  state.items = result.appointments;
  $('#my-appointments').innerHTML = result.appointments.length ? [...result.appointments].reverse().map(item => `<article class="appointment-card">${status(item)}<h3>${h(item.service_name)}</h3><p>${h(when(item.start))}</p><p class="muted">${h(item.attendee)} — ${money(item.price_cents)}</p>${item.change_pending ? '<p class="warning">Pedido de alteração aguardando o barbeiro.</p>':''}${item.status !== 'cancelled' && !item.change_pending ? `<div class="actions"><button data-client-action="reschedule" data-id="${item.id}">Remarcar</button><button data-client-action="cancel" data-id="${item.id}">Cancelar reserva</button></div>`:''}</article>`).join('') : '<p class="empty"><strong>Nenhum agendamento por aqui.</strong>Escolha seu serviço e reserve o primeiro horário.</p>';
  $('#my-notifications').innerHTML = result.notifications.slice(0,5).map(n => `<p class="notification">${h(n.message)}</p>`).join('');
}
async function clientChange(ident, action) {
  const item = state.items.find(i => i.id === ident);
  const protectedItem = ['completed','no_show'].includes(item.status) || item.paid_cents !== 0;
  if (action === 'cancel') {
    modal('Cancelar agendamento', `<p>${h(item.service_name)} em ${h(when(item.start))}.</p><p>${protectedItem ? 'A alteração será enviada para aprovação do barbeiro. Pagamentos não serão devolvidos automaticamente.':'O horário será liberado e o barbeiro receberá o aviso no painel.'}</p><form id="cancel-form"><button class="primary full">${protectedItem ? 'Solicitar cancelamento':'Confirmar cancelamento'}</button></form>`);
    handleForm('#cancel-form', async () => { const result = await api(`/api/appointments/${ident}`,{action:'cancel'}); closeModal(); notice(result.message); await Promise.all([loadMyAppointments(),bookingFlow.refreshAvailability()]); });
    return;
  }
  await rescheduleModal(item, false);
}
async function rescheduleModal(item, admin) {
  modal('Remarcar atendimento', `<p class="muted">${h(item.service_name)} — ${h(item.attendee)}. O preço original será mantido.</p><form id="reschedule-form"><label for="new-date">Novo dia</label><input id="new-date" name="date" type="date" value="${h(state.session.today)}" required><label for="new-time">Novo horário</label><select id="new-time" name="time">${Array.from({length:20},(_,i) => { const t=`${String(9+Math.floor(i/2)).padStart(2,'0')}:${i%2 ? '30':'00'}`; return `<option>${t}</option>`; }).join('')}</select><div class="warning" id="reschedule-warning">A disponibilidade será conferida ao salvar. Pode haver atraso conforme os atendimentos anteriores.</div><button type="submit" class="primary full">${admin ? 'Salvar remarcação':'Enviar remarcação'}</button></form>`);
  handleForm('#reschedule-form', async values => {
    const result = await api(`${admin ? '/api/admin':'/api'}/appointments/${item.id}`,{action:'reschedule',start:`${values.date}T${values.time}:00-03:00`});
    closeModal(); notice(result.message || 'Atendimento remarcado.');
    await (admin ? loadAgenda() : Promise.all([loadMyAppointments(),bookingFlow.refreshAvailability()]));
  });
}
async function loadDashboard(proposedRange) {
  const {start,end} = proposedRange || state.financeRange || {start:$('#period-from').value,end:$('#period-to').value};
  const requestId = state.dashboardRequest = (state.dashboardRequest || 0)+1;
  $('#revenue-chart').setAttribute('aria-busy','true');
  try {
    const result = await api(`/api/admin/dashboard?from=${encodeURIComponent(start)}&to=${encodeURIComponent(end)}`);
    if (requestId === state.dashboardRequest) {
      state.financeRange = {start,end};
      state.pendingAppointments = result.pending_appointments;
      state.pendingCount = result.pending_count;
      renderDashboard(result);
      renderAttention();
      $('#chart-status').hidden = true;
    }
  } catch (error) {
    if (requestId === state.dashboardRequest) { $('#chart-status').textContent = error.message; $('#chart-status').hidden = false; }
    throw error;
  } finally {
    if (requestId === state.dashboardRequest) $('#revenue-chart').setAttribute('aria-busy','false');
  }
}
function setPeriod(preset) {
  document.querySelectorAll('[data-period]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.period === preset)));
  if (preset === 'custom') { $('#period-from').focus(); return; }
  const range = presetRange(preset,state.session.today);
  $('#period-from').value = range.start;
  $('#period-to').value = range.end;
}
async function loadAgenda() {
  const day = $('#agenda-date').value;
  const requestId = state.agendaRequest = (state.agendaRequest || 0)+1;
  const [agenda, requests] = await Promise.all([
    api(`/api/admin/agenda?date=${day}`),
    api('/api/admin/requests'),
    loadDashboard().catch(() => null),
  ]);
  if (requestId !== state.agendaRequest || $('#agenda-date').value !== day) return;
  state.agenda = agenda;
  state.changeRequests = requests.requests;
  renderAttention();
  const signature = JSON.stringify({agenda,requests});
  if (signature === state.agendaSignature) return;
  state.agendaSignature = signature;
  $('#lunch-button').textContent = agenda.lunch_unlocked ? 'Bloquear 11h30' : 'Liberar 11h30';
  $('#agenda').innerHTML = agenda.appointments.length ? agenda.appointments.map(item => `<article class="agenda-row"><div class="agenda-time">${clock(item.start)}</div><div>${status(item)}<h3>${h(item.attendee)}</h3><p>${h(item.service_name)} — ${h(item.phone)}</p><p>Combinado: ${money(item.price_cents)} · Recebido: ${money(item.paid_cents)}</p>${item.delay_minutes ? `<p class="warning">Atraso informado: ${item.delay_minutes} min.</p>`:''}<div class="actions">${item.status === 'pending' ? `<button data-admin-action="approve" data-id="${item.id}">Aprovar</button><button data-admin-action="refuse" data-id="${item.id}">Recusar</button>`:''}${['confirmed','pending'].includes(item.status) ? `<button data-admin-action="complete" data-id="${item.id}">Concluir</button><button data-admin-action="no_show" data-id="${item.id}">Registrar falta</button><button data-admin-action="delay" data-id="${item.id}">Informar atraso</button>`:''}<button data-admin-action="payment" data-id="${item.id}">Registrar pagamento</button><button data-admin-action="price" data-id="${item.id}">Ajustar valor</button>${item.status !== 'cancelled' ? `<button data-admin-action="reschedule" data-id="${item.id}">Remarcar</button><button data-admin-action="cancel" data-id="${item.id}">Cancelar</button>`:''}</div></div></article>`).join('') : '<div class="empty"><strong>Agenda livre nesse dia.</strong>As reservas online aparecerão aqui. Você também pode adicionar um atendimento presencial.</div>';
  $('#blocks').innerHTML = agenda.blocks.map(b => `<div class="warning">Bloqueado: ${h(when(b.start))} até ${h(when(b.end))}. ${h(b.reason)} <button data-remove-block="${b.id}">Liberar período</button></div>`).join('');
  $('#notifications').innerHTML = agenda.notifications.length ? agenda.notifications.slice(0,12).map(n => `<div class="notification">${h(n.message)}</div>`).join('') : '<p class="muted">As movimentações aparecerão aqui.</p>';
}
function renderAttention() {
  const pending = state.pendingAppointments || [];
  const changes = state.changeRequests || [];
  const pendingHtml = pending.length ? `<p class="muted">${state.pendingCount} ${state.pendingCount===1 ? 'reserva aguarda':'reservas aguardam'} aprovação</p>`+pending.map(item => `<div class="request-item"><strong>${h(item.attendee)}</strong><p>${h(item.service_name)} — ${h(when(item.start))}</p><button class="quiet" data-agenda-day="${h(item.start.slice(0,10))}">Abrir reserva na agenda</button></div>`).join('') : '';
  const changesHtml = changes.map(r => `<div class="request-item"><strong>${h(r.appointment.attendee)}</strong><p>${r.action === 'cancel' ? 'Solicitou cancelamento':'Solicitou remarcação'}</p><p>${h(r.appointment.service_name)} — ${h(when(r.appointment.start))}</p>${r.new_start ? `<p>Novo horário: ${h(when(r.new_start))}</p>`:''}<div class="actions"><button data-request="${r.id}" data-approve="true">Aprovar pedido</button><button data-request="${r.id}" data-approve="false">Recusar pedido</button></div></div>`).join('');
  const html = pendingHtml+changesHtml || '<p class="muted">Tudo em dia. Nenhum pedido aguardando sua decisão.</p>';
  if (state.attentionHtml !== html) { $('#requests').innerHTML = html; state.attentionHtml = html; }
}
function paymentModal(item) {
  const requestKey = crypto.randomUUID();
  modal('Registrar pagamento ou devolução', `<p>${h(item.attendee)} — ${h(item.service_name)}</p><p class="muted">Combinado: ${money(item.price_cents)}. Recebido: ${money(item.paid_cents)}. Para dividir, registre cada parte separadamente.</p><form id="payment-form"><label for="payment-type">Movimento</label><select id="payment-type" name="type"><option value="1">Recebimento</option><option value="-1">Devolução</option></select><label for="payment-value">Valor em reais</label><input id="payment-value" type="number" name="amount" min="0.01" step="0.01" required><label for="payment-method">Forma de pagamento</label><select id="payment-method" name="method"><option value="cash">Dinheiro</option><option value="card">Cartão</option><option value="pix">Pix</option></select><label for="payment-reason">Observação ou motivo da devolução</label><input id="payment-reason" name="reason" maxlength="200"><button class="primary full">Registrar movimento</button></form>`);
  handleForm('#payment-form', async values => {
    await api(`/api/admin/appointments/${item.id}/payments`,{request_key:requestKey,amount:Math.round(Number(values.amount)*100)*Number(values.type),method:values.method,reason:values.reason});
    closeModal(); notice('Movimento registrado.'); await loadAgenda();
  });
}
function manualModal() {
  modal('Adicionar atendimento', `<form id="manual-form"><label for="manual-name">Nome de quem será atendido</label><input id="manual-name" name="attendee" required minlength="2" maxlength="120"><label for="manual-phone">Telefone com DDD</label><input id="manual-phone" name="phone" type="tel" required maxlength="30"><label for="manual-service">Serviço</label><select id="manual-service" name="service_id">${serviceOptions()}</select><div class="split-fields"><div><label for="manual-date">Dia</label><input id="manual-date" type="date" name="date" value="${h($('#agenda-date').value)}" required></div><div><label for="manual-time">Horário</label><input id="manual-time" type="time" step="1800" name="time" value="09:00" required></div></div><div id="consult-fields" hidden><label for="manual-duration">Duração combinada em minutos</label><input id="manual-duration" type="number" name="duration" min="15" max="480"><label for="manual-price">Valor combinado em reais</label><input id="manual-price" type="number" name="price" min="0" step="0.01"></div><p class="muted fine">Reservas manuais podem ultrapassar o limite de dois agendamentos e dois meses. Não são vinculadas automaticamente a uma conta pelo telefone.</p><button class="primary full">Salvar atendimento</button></form>`);
  $('#manual-service').addEventListener('change', () => {
    const consult = state.services.find(s => s.id === Number($('#manual-service').value)).consultation;
    $('#consult-fields').hidden = !consult;
    $('#manual-duration').required = consult; $('#manual-price').required = consult;
  });
  handleForm('#manual-form', async values => {
    await api('/api/admin/appointments',{attendee:values.attendee,name:values.attendee,phone:values.phone,service_id:Number(values.service_id),start:`${values.date}T${values.time}:00-03:00`,duration:Number(values.duration),price_cents:Math.round(Number(values.price)*100)});
    closeModal(); notice('Atendimento adicionado.'); await loadAgenda();
  });
}
function blockModal() {
  modal('Bloquear um período', `<p class="muted">Se houver reservas, resolva os atendimentos antes de bloquear.</p><form id="block-form"><label for="block-start">Início</label><input id="block-start" name="start" type="datetime-local" value="${h($('#agenda-date').value)}T09:00" required><label for="block-end">Fim</label><input id="block-end" name="end" type="datetime-local" value="${h($('#agenda-date').value)}T19:00" required><label for="block-reason">Motivo</label><input id="block-reason" name="reason" minlength="2" maxlength="120" required><button class="primary full">Bloquear período</button></form>`);
  handleForm('#block-form', async values => { await api('/api/admin/blocks',{start:values.start+':00-03:00',end:values.end+':00-03:00',reason:values.reason});closeModal();await loadAgenda(); });
}
function settingsModal() {
  modal('Serviços e preços', `<p class="muted">Novos valores valem para novas reservas. Quem aceita avisos de preços verá a atualização no painel; WhatsApp ainda não está conectado.</p>${state.services.filter(s => !s.consultation).map(s => `<form id="service-form-${s.id}" class="service-setting"><h3>${h(s.name)}</h3><label for="service-price-${s.id}">Preço em reais</label><input id="service-price-${s.id}" name="price" type="number" min="0" step="0.01" value="${s.price_cents/100}" required><div class="split-fields"><div><label for="reserved-${s.id}">Tempo reservado (min)</label><input id="reserved-${s.id}" name="reserved" type="number" min="5" max="480" value="${s.reserved_minutes}" required></div><div><label for="expected-${s.id}">Tempo estimado (min)</label><input id="expected-${s.id}" name="expected" type="number" min="5" max="480" value="${s.expected_minutes}" required></div></div><button class="primary">Salvar ${h(s.name.toLowerCase())}</button></form>`).join('')}`);
  for (const service of state.services.filter(s => !s.consultation)) handleForm(`#service-form-${service.id}`,async values => {
    await api(`/api/admin/services/${service.id}`,{price_cents:Math.round(Number(values.price)*100),reserved_minutes:Number(values.reserved),expected_minutes:Number(values.expected)});
    state.services = (await api('/api/services')).services; closeModal(); notice('Serviço atualizado.'); await loadAgenda();
  });
}
async function customersModal() {
  const result = await api('/api/admin/customers');
  modal('Clientes', result.customers.length ? result.customers.map(c => `<div class="customer-row"><h3>${h(c.name)}</h3><p class="muted">${h(c.email)}<br>${h(c.phone)}</p><div class="actions"><button data-customer-block="${c.id}" data-blocked="${!c.blocked}">${c.blocked ? 'Desbloquear cliente':'Bloquear novas reservas'}</button><button data-phone-change="${c.id}">Alterar telefone</button></div></div>`).join('') : '<p class="empty">Os clientes aparecerão depois de confirmar o cadastro.</p>');
}
function phoneModal(ident) {
  modal('Alterar telefone do cliente', '<p class="muted">Converse com o cliente antes da alteração. O código será enviado ao e-mail confirmado dele. Esse processo não verifica a posse do novo telefone.</p><form id="phone-request-form"><label for="new-phone">Novo telefone com DDD</label><input type="tel" id="new-phone" name="phone" required maxlength="30"><button class="primary full">Enviar código ao e-mail</button></form>');
  handleForm('#phone-request-form', async ({phone}) => {
    const result = await api(`/api/admin/customers/${ident}/phone/request`,{phone});
    modal('Confirmar troca de telefone', `<p>${h(result.message)}</p>${result.development_code ? `<div class="warning">Código de teste: ${h(result.development_code)}</div>`:''}<form id="phone-verify-form"><label for="phone-code">Código informado pelo cliente</label><input id="phone-code" name="code" inputmode="numeric" autocomplete="one-time-code" required><button class="primary full">Confirmar novo telefone</button></form>`);
    handleForm('#phone-verify-form', async ({code}) => { await api(`/api/admin/customers/${ident}/phone/verify`,{phone,code});closeModal();notice('Telefone atualizado.');await loadAgenda(); });
  });
}
document.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  try {
    if (button.dataset.consult) {
      const service = state.services.find(s => s.id===Number(button.dataset.consult));
      const number = state.session.barber_phone.replace(/\D/g,'');
      modal(`Consultar ${service.name.toLowerCase()}`, `<p>Combine disponibilidade, duração e valor com o barbeiro.</p>${number ? `<a href="https://wa.me/${h(number)}?text=${encodeURIComponent('Olá! Gostaria de consultar disponibilidade para '+service.name+'.')}" target="_blank" rel="noopener">Conversar pelo WhatsApp</a>`:'<p class="warning">O contato da barbearia ainda está em configuração.</p>'}`);
    } else if (button.dataset.clientAction) await clientChange(Number(button.dataset.id),button.dataset.clientAction);
    else if (button.dataset.adminAction) {
      const item = state.agenda.appointments.find(a => a.id === Number(button.dataset.id));
      const action = button.dataset.adminAction;
      if (action === 'payment') return paymentModal(item);
      if (action === 'reschedule') return rescheduleModal(item,true);
      if (['delay','price'].includes(action)) {
        const delay = action === 'delay';
        modal(delay ? 'Informar possível atraso':'Ajustar valor do atendimento', `<p>${h(item.attendee)} — ${h(item.service_name)}</p><form id="adjust-form"><label for="adjust-value">${delay ? 'Atraso adicional em minutos (zero remove)':'Valor combinado em reais'}</label><input id="adjust-value" type="number" name="value" min="0" max="${delay ? 240:100000}" step="${delay ? 1:0.01}" value="${delay ? (item.delay_minutes || 10):item.price_cents/100}" required><button class="primary full">Salvar alteração</button></form>`);
        handleForm('#adjust-form',async values => { await api(`/api/admin/appointments/${item.id}`,{action,...(delay ? {minutes:Number(values.value)}:{price_cents:Math.round(Number(values.value)*100)})});closeModal();await loadAgenda(); });
        return;
      }
      const labels = {approve:'Aprovar reserva',refuse:'Recusar reserva',complete:'Concluir atendimento',no_show:'Registrar falta',cancel:'Cancelar atendimento'};
      modal(labels[action], `<p>${h(item.attendee)} — ${h(item.service_name)} em ${h(when(item.start))}.</p><p class="muted">Os pagamentos registrados serão preservados. Eventual devolução deve ser registrada separadamente.</p><form id="admin-action-form"><button class="primary full">${h(labels[action])}</button></form>`);
      handleForm('#admin-action-form',async () => { await api(`/api/admin/appointments/${item.id}`,{action});closeModal();await loadAgenda(); });
    } else if (button.dataset.request) {
      await api(`/api/admin/requests/${button.dataset.request}`,{approve:button.dataset.approve==='true'});await loadAgenda();
    } else if (button.dataset.removeBlock) {
      await api(`/api/admin/blocks/${button.dataset.removeBlock}/remove`,{});await loadAgenda();
    } else if (button.dataset.customerBlock) {
      await api(`/api/admin/customers/${button.dataset.customerBlock}`,{blocked:button.dataset.blocked==='true'});await customersModal();
    } else if (button.dataset.phoneChange) phoneModal(Number(button.dataset.phoneChange));
    else if (button.dataset.period) {
      setPeriod(button.dataset.period);
      if (button.dataset.period !== 'custom') await loadDashboard({start:$('#period-from').value,end:$('#period-to').value});
    } else if (button.dataset.agendaDay) {
      $('#agenda-date').value = button.dataset.agendaDay;
      await loadAgenda();
      $('#daily-agenda').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto':'smooth'});
    }
  } catch (error) { notice(error.message,true); }
});
async function showHistory() {
  if (!state.session.customer) return authModal();
  await loadMyAppointments();
  bookingFlow.showHistory();
}
function accountModal() {
  modal('Sua conta', `<p>${h(state.session.customer?.name || 'Barbeiro')}</p><form id="logout-form"><button class="primary full">Sair da conta</button></form>`);
  handleForm('#logout-form',async () => { await api('/api/logout',{});location.reload(); });
}
async function initialize() {
  await refreshSession();
  state.services = (await api('/api/services')).services;
  $('#account-button').addEventListener('click',() => {
    if (!isAdmin) showHistory().catch(error => notice(error.message,true));
    else accountModal();
  });
  if (isAdmin) {
    $('#admin-login').hidden = state.session.admin;
    $('#admin-workspace').hidden = !state.session.admin;
    handleForm('#admin-login-form',async values => { await api('/api/admin/login',values);await refreshSession();$('#admin-login').hidden=true;$('#admin-workspace').hidden=false;await loadAgenda(); });
    $('#agenda-date').value = state.session.today;
    $('#dashboard-date').textContent = new Date(`${state.session.today}T12:00:00Z`).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo',weekday:'long',day:'numeric',month:'long',year:'numeric'});
    setPeriod('month');
    handleForm('#period-form',async values => { setPeriod('custom'); await loadDashboard({start:values.from,end:values.to}); });
    $('#agenda-date').addEventListener('change',() => loadAgenda().catch(e => notice(e.message,true)));
    $('#manual-button').addEventListener('click',manualModal);
    $('#block-button').addEventListener('click',blockModal);
    $('#settings-button').addEventListener('click',settingsModal);
    $('#customers-button').addEventListener('click',() => customersModal().catch(e => notice(e.message,true)));
    $('#lunch-button').addEventListener('click',async () => { try { await api('/api/admin/lunch',{date:$('#agenda-date').value,unlocked:!state.agenda.lunch_unlocked});await loadAgenda(); } catch(e) { notice(e.message,true); } });
    if (state.session.admin) await loadAgenda();
  } else {
    bookingFlow = createBookingFlow({api,services:state.services,getSession:() => state.session,refreshSession,onBooked:loadMyAppointments,onHistory:showHistory});
    $('#client-logout-button').addEventListener('click',accountModal);
    $('#hours-button').addEventListener('click',() => modal('Horários da barbearia','<p><strong>Segunda a sábado, das 9h às 19h.</strong></p><p>Almoço das 11h30 às 13h. O último atendimento pode começar às 18h30 e terminar depois das 19h.</p><p class="muted">Os horários livres aparecem conforme o serviço e a disponibilidade da agenda.</p>'));
    $('#preferences-button').addEventListener('click',() => {
      modal('Preferências de avisos', `<form id="preferences-form"><label class="check-label" for="price-notices"><input id="price-notices" type="checkbox" name="price_notices" ${state.session.customer.price_notices ? 'checked':''}>Receber avisos gerais de mudança de preços</label><p class="muted">Essa preferência não altera os avisos dos seus agendamentos.</p><button class="primary full">Salvar preferência</button></form>`);
      handleForm('#preferences-form',async values => { await api('/api/me/preferences',{price_notices:values.price_notices==='on'});await refreshSession();closeModal();notice('Preferência salva.'); });
    });
    await loadMyAppointments();
  }
}
function refreshVisibleData() {
  if (document.hidden || !state.session || $('#modal').open) return;
  const update = isAdmin && state.session.admin ? loadAgenda() : (!isAdmin && state.session.customer ? loadMyAppointments() : null);
  update?.catch(error => notice(error.message,true));
}
setInterval(refreshVisibleData, 30000);
document.addEventListener('visibilitychange', refreshVisibleData);
initialize().catch(error => notice(error.message,true));
