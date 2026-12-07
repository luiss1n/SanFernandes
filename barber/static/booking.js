import { h, money } from './ui.js';

export function createBookingFlow({api, services, getSession, refreshSession, onBooked, onHistory}) {
  const $ = selector => document.querySelector(selector);
  const root = $('#booking-flow');
  const state = {step:1,service:null,slot:null,slots:[],request:0,loadedKey:null,busy:false,codeVisible:false,challenge:null,success:false};
  let resendTimer;
  const dateOf = value => new Date(`${value}T12:00:00Z`);
  const shortDate = value => dateOf(value).toLocaleDateString('pt-BR',{timeZone:'UTC',day:'2-digit',month:'2-digit'});
  const fullDate = value => dateOf(value).toLocaleDateString('pt-BR',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'});
  const clock = start => start.slice(11,16);

  function error(message='') {
    $('#flow-error').textContent = message;
    $('#flow-error').hidden = !message;
  }
  function renderFooter() {
    const customer = getSession().customer;
    const date = $('#booking-date').value;
    $('#summary-service').textContent = state.service?.name || 'Selecione um serviço';
    $('#summary-price').textContent = state.service ? money(state.service.price_cents) : '—';
    $('#summary-secondary').textContent = state.slot ? `${shortDate(date)} às ${clock(state.slot.start)}` : state.service ? `${state.service.expected_minutes} min estimados` : 'Seu horário começa por aqui.';
    $('#summary-details').innerHTML = state.service ? `<dl><div><dt>Duração estimada</dt><dd>${state.service.expected_minutes} minutos</dd></div><div><dt>Dia do atendimento</dt><dd>${state.slot ? h(fullDate(date)):'A escolher'}</dd></div><div><dt>Horário</dt><dd>${state.slot ? h(clock(state.slot.start)):'A escolher'}</dd></div></dl>${state.slot?.warning ? '<p class="warning">Pode haver atraso no atendimento anterior.</p>':''}` : '<p class="summary-empty">Escolha um serviço para ver os detalhes da sua reserva.</p>';
    $('#flow-next').textContent = state.busy ? 'Processando…' : state.step===1 ? 'Escolher horário' : state.step===2 ? 'Continuar' : customer || state.codeVisible ? 'Confirmar agendamento' : 'Receber código por e-mail';
    $('#flow-next').disabled = state.busy || !state.service || (state.step>=2 && !state.slot);
    $('#flow-next').setAttribute('aria-busy',String(state.busy));
    document.querySelectorAll('[data-step]').forEach(button => {
      const step = Number(button.dataset.step);
      button.disabled = state.busy || step>state.step;
      if (step===state.step) button.setAttribute('aria-current','step');
      else button.removeAttribute('aria-current');
    });
    if (state.step===3) {
      const attendee = $('#for-other').checked ? $('#attendee').value : customer?.name || $('#signup-name').value;
      $('#final-review').innerHTML = `<h2>Confira sua reserva</h2><p><strong>${h(state.service.name)}</strong></p><p>${h(fullDate(date))} às ${h(clock(state.slot.start))}</p><p>${state.service.expected_minutes} min estimados. Valor combinado: ${money(state.service.price_cents)}.</p>${attendee ? `<p class="muted">Quem será atendido: ${h(attendee)}</p>`:''}${state.slot.warning ? '<p class="warning">Este horário pode ter atraso.</p>':''}`;
    }
  }
  function setStep(step, focus=true) {
    state.step = step;
    [1,2,3].forEach(n => { $(`#booking-step-${n}`).hidden = n!==step; });
    $('#step-back').hidden = step===1;
    $('#flow-identity').hidden = state.codeVisible;
    $('#flow-code-panel').hidden = !state.codeVisible;
    const titles = ['Escolha seu serviço','Escolha o dia e horário',state.codeVisible ? 'Confira seu e-mail':'Falta só confirmar'];
    const descriptions = ['Preços e duração antes de reservar.','Encontre um horário que combine com você.','Revise os detalhes do seu atendimento.'];
    $('#flow-title').textContent = titles[step-1];
    $('#flow-description').textContent = descriptions[step-1];
    refreshAccount();
    renderFooter();
    if (focus) { $('#flow-title').focus({preventScroll:true}); $('#flow-title').scrollIntoView({block:'start'}); }
  }
  function refreshAccount() {
    const customer = getSession().customer;
    $('#signup-fields').hidden = !!customer;
    $('#signup-fields').querySelectorAll('input').forEach(input => { input.disabled = !!customer; });
    $('#signed-in-account').hidden = !customer;
    $('#signed-in-account').innerHTML = customer ? `<span class="status completed">Acesso confirmado</span><p><strong>${h(customer.name)}</strong></p><p>${h(customer.email)}</p><small>Você já está conectado. Confira e confirme seu horário.</small>` : '';
    $('#attendee-field').hidden = !$('#for-other').checked;
    $('#attendee').required = $('#for-other').checked;
  }
  function renderDays() {
    const selected = $('#booking-date').value;
    const dates = [];
    const today = dateOf(getSession().today);
    for (let i=0; dates.length<6; i++) {
      const date = new Date(today); date.setUTCDate(date.getUTCDate()+i);
      if (date.getUTCDay()!==0) dates.push(date.toISOString().slice(0,10));
    }
    $('#quick-days').innerHTML = dates.map(day => `<button type="button" data-day="${day}" aria-pressed="${day===selected}" aria-label="${h(fullDate(day))}"><span>${h(dateOf(day).toLocaleDateString('pt-BR',{timeZone:'UTC',weekday:'short'}).replace('.',''))}</span><strong>${day.slice(8,10)}</strong></button>`).join('');
    $('#selected-month').textContent = dateOf(selected).toLocaleDateString('pt-BR',{timeZone:'UTC',month:'long',year:'numeric'});
    $('#selected-day-label').textContent = fullDate(selected);
  }
  function renderSlots() {
    const groups = [['Manhã',state.slots.filter(s => s.time<'12:00')],['Tarde',state.slots.filter(s => s.time>='12:00')]];
    $('#slots').innerHTML = state.slots.length ? groups.filter(([,slots]) => slots.length).map(([label,slots]) => `<section class="slot-group"><h3>${label}</h3><div class="slots">${slots.map(slot => `<button type="button" data-slot="${h(slot.start)}" data-query="${state.request}" aria-pressed="${state.slot?.start===slot.start}" class="${slot.warning ? 'has-warning':''}" aria-label="${h(slot.time)}${slot.warning ? ', possível atraso':''}">${h(slot.time)}</button>`).join('')}</div></section>`).join('') : '<div class="empty"><strong>Esse dia está sem horários livres.</strong>Escolha outra data para continuar.</div>';
    $('#delay-warning').hidden = !state.slot?.warning;
    renderFooter();
  }
  async function loadSlots(force=false) {
    if (!state.service) return;
    const day = $('#booking-date').value;
    const key = `${state.service.id}:${day}`;
    renderDays();
    if (!force && state.loadedKey===key) { renderSlots(); return; }
    const requestId = ++state.request;
    state.slot = null;
    $('#delay-warning').hidden = true;
    $('#slots').setAttribute('aria-busy','true');
    $('#availability-status').textContent = 'Consultando horários…';
    $('#slots').querySelectorAll('button').forEach(button => { button.disabled = true; });
    renderFooter();
    try {
      const result = await api(`/api/availability?date=${encodeURIComponent(day)}&service_id=${state.service.id}`);
      if (requestId!==state.request) return;
      state.slots = result.slots;
      state.loadedKey = key;
      renderSlots();
    } finally {
      if (requestId===state.request) { $('#slots').setAttribute('aria-busy','false'); $('#availability-status').textContent = ''; }
    }
  }
  function setBusy(value) { state.busy = value; $('#step-back').disabled = value; renderFooter(); }
  function showCode() {
    state.codeVisible = true;
    $('#code-recipient').textContent = state.challenge.email;
    $('#development-code').hidden = !state.challenge.development_code;
    $('#development-code').textContent = state.challenge.development_code ? `Código de desenvolvimento: ${state.challenge.development_code}. Nenhum e-mail foi enviado.` : '';
    setStep(3);
    $('#flow-code').focus();
    clearInterval(resendTimer);
    const updateResend = () => {
      const left = Math.max(0,Math.ceil((state.challenge.sentAt+60000-Date.now())/1000));
      $('#resend-code').disabled = left>0 || state.busy;
      $('#resend-code').textContent = left>0 ? `Reenviar em ${left}s` : 'Reenviar código';
      if (left===0) clearInterval(resendTimer);
    };
    updateResend();
    resendTimer = setInterval(updateResend,1000);
  }
  async function requestCode() {
    if (!$('#identity-form').reportValidity() || ($('#for-other').checked && !$('#attendee').reportValidity())) return;
    const email = $('#signup-email').value.trim().toLowerCase();
    if (state.challenge?.email===email && Date.now()-state.challenge.sentAt<300000) {
      state.challenge.name = $('#signup-name').value;
      state.challenge.phone = $('#signup-phone').value;
      showCode(); return;
    }
    const result = await api('/api/auth/request',{email});
    state.challenge = {...result,email,sentAt:Date.now(),name:$('#signup-name').value,phone:$('#signup-phone').value};
    showCode();
  }
  async function reserve() {
    const customer = getSession().customer;
    const attendee = $('#for-other').checked ? $('#attendee').value.trim() : customer.name;
    if ($('#for-other').checked && !$('#attendee').reportValidity()) return;
    let result;
    try {
      result = await api('/api/appointments',{service_id:state.service.id,start:state.slot.start,attendee});
    } catch (failure) {
      if (failure.status===409) {
        state.codeVisible = false;
        setStep(2);
        try { await loadSlots(true); } catch (refreshFailure) { throw new Error(`${failure.message} ${refreshFailure.message}`); }
      }
      throw failure;
    }
    state.success = true;
    $('.booking-layout').hidden = true;
    $('.flow-progress').hidden = true;
    $('.flow-heading').hidden = true;
    $('#booking-success').hidden = false;
    document.body.classList.remove('booking-active');
    const item = result.appointment;
    const pending = item.status==='pending';
    $('#success-status').textContent = pending ? 'Aguardando barbeiro':'Confirmado';
    $('#success-status').className = `status ${pending ? 'pending':'completed'}`;
    $('#success-title').textContent = pending ? 'Horário reservado, aguardando aprovação.':'Seu horário está reservado.';
    $('#success-details').innerHTML = `<p><strong>${h(item.service_name)}</strong></p><p>${h(fullDate(item.start.slice(0,10)))} às ${h(clock(item.start))}</p><p>Para ${h(item.attendee)}. Valor combinado: ${money(item.price_cents)}.</p>${pending ? '<p class="warning">Seu segundo agendamento aguarda o barbeiro. Se não houver recusa, será confirmado automaticamente no horário de início.</p>':'<p class="muted">Você pode consultar ou alterar sua reserva em Meus agendamentos.</p>'}`;
    $('#success-title').focus();
    try { await onBooked(); } catch { error('Sua reserva foi registrada. O histórico não pôde ser atualizado agora; tente abri-lo novamente.'); }
  }
  async function advance() {
    if (state.busy) return;
    error();
    if (!state.service) return error('Escolha um serviço para continuar.');
    if (state.step===1) { setStep(2); try { await loadSlots(); } catch (failure) { error(failure.message); } return; }
    if (!state.slot) return error('Escolha um horário disponível.');
    if (state.step===2) { setStep(3); return; }
    setBusy(true);
    try {
      if (getSession().customer) await reserve();
      else if (state.codeVisible) {
        if (!$('#code-form').reportValidity()) return;
        await api('/api/auth/verify',{email:state.challenge.email,code:$('#flow-code').value,name:state.challenge.name,phone:state.challenge.phone});
        await refreshSession();
        clearInterval(resendTimer);
        await reserve();
      } else await requestCode();
    } catch (failure) { error(failure.message); }
    finally { setBusy(false); }
  }
  function reset() {
    state.success = false;
    state.codeVisible = false;
    state.slot = null;
    state.service = null;
    state.loadedKey = null;
    $('#for-me').checked = true;
    document.querySelectorAll('[data-service]').forEach(button => button.setAttribute('aria-pressed','false'));
    root.hidden = false;
    $('#my-section').hidden = true;
    $('#booking-success').hidden = true;
    $('.booking-layout').hidden = false;
    $('.flow-progress').hidden = false;
    $('.flow-heading').hidden = false;
    document.body.classList.add('booking-active');
    error(); setStep(1);
  }

  $('#services').innerHTML = services.filter(service => !service.consultation).map(service => `<button type="button" class="service-card" data-service="${service.id}" aria-pressed="false"><span><strong>${h(service.name)}</strong><small>${service.expected_minutes} min${service.id===2 ? ' estimados':''}</small></span><span class="price">${money(service.price_cents)}</span></button>`).join('');
  $('#consult-services').innerHTML = services.filter(service => service.consultation).map(service => `<button type="button" class="quiet" data-consult="${service.id}">Consultar ${h(service.name.toLowerCase())}</button>`).join('');
  $('#booking-date').value = getSession().today;
  $('#booking-date').min = getSession().today;
  const limit = dateOf(getSession().today);
  const originalDay = limit.getUTCDate();
  limit.setUTCDate(1); limit.setUTCMonth(limit.getUTCMonth()+2);
  const lastDay = new Date(Date.UTC(limit.getUTCFullYear(),limit.getUTCMonth()+1,0)).getUTCDate();
  limit.setUTCDate(Math.min(originalDay,lastDay));
  $('#booking-date').max = limit.toISOString().slice(0,10);
  $('#flow-next').addEventListener('click',advance);
  $('#identity-form').addEventListener('submit',event => { event.preventDefault(); advance(); });
  $('#code-form').addEventListener('submit',event => { event.preventDefault(); advance(); });
  $('#for-me').addEventListener('change',() => { refreshAccount(); renderFooter(); });
  $('#for-other').addEventListener('change',() => { refreshAccount(); renderFooter(); });
  ['#attendee','#signup-name'].forEach(selector => $(selector).addEventListener('input',renderFooter));
  $('#booking-date').addEventListener('change',() => { error(); loadSlots(true).catch(failure => error(failure.message)); });
  $('#step-back').addEventListener('click',() => {
    if (state.busy) return;
    error();
    if (state.codeVisible) { state.codeVisible = false; setStep(3); }
    else setStep(Math.max(1,state.step-1));
  });
  $('#edit-email').addEventListener('click',() => { if (!state.busy) { state.codeVisible = false; error(); setStep(3); $('#signup-email').focus(); } });
  $('#resend-code').addEventListener('click',async () => {
    if (state.busy) return;
    setBusy(true); error();
    try {
      const result = await api('/api/auth/request',{email:state.challenge.email});
      state.challenge = {...state.challenge,...result,sentAt:Date.now()}; showCode();
    } catch (failure) { error(failure.message); }
    finally { setBusy(false); }
  });
  root.addEventListener('click',async event => {
    const button = event.target.closest('button');
    if (!button || button.disabled || state.busy) return;
    if (button.dataset.service) {
      state.service = services.find(service => service.id===Number(button.dataset.service));
      state.slot = null; state.loadedKey = null; ++state.request;
      document.querySelectorAll('[data-service]').forEach(node => node.setAttribute('aria-pressed',String(node===button)));
      error(); renderFooter();
    } else if (button.dataset.day) {
      $('#booking-date').value = button.dataset.day;
      error(); try { await loadSlots(true); } catch (failure) { error(failure.message); }
    } else if (button.dataset.slot && button.dataset.query===String(state.request)) {
      state.slot = state.slots.find(slot => slot.start===button.dataset.slot);
      error(); renderSlots();
    } else if (button.dataset.step && Number(button.dataset.step)<=state.step) {
      state.codeVisible = false; error(); setStep(Number(button.dataset.step));
    } else if (button.hasAttribute('data-new-booking')) reset();
    else if (button.hasAttribute('data-view-history')) {
      try { await onHistory(); } catch (failure) { error(failure.message); }
    }
  });
  $('#start-booking-button').addEventListener('click',reset);
  document.body.classList.add('booking-active');
  setStep(1,false);
  return {
    showHistory() { root.hidden = true; $('#my-section').hidden = false; document.body.classList.remove('booking-active'); $('#history-title').focus(); },
    refreshAvailability() { state.loadedKey = null; return state.step===2 && !state.success ? loadSlots(true) : Promise.resolve(); },
  };
}
