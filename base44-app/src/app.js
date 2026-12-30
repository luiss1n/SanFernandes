import './style.css';
import { api, login, logout } from './api.js';
import { attachGlassNav } from './glass-nav.js';
import { h, money, dayLabel, timeLabel, icon, serviceIcon, statusLabel, toast, modal } from './ui.js';
import { renderAdmin } from './admin.js';
import { shouldRedirectToPanel, showClientNav, clientWriteBlocked } from './landing.js';
import { attachPhoneMask, formatPhone } from './phone.js';
import { versionAssets, hasNewVersion, updateCheckUrl, freshPageUrl, shouldDeferReload } from './update-check.js';
import { BETA_POPUP_KEY, detectPlatform, shouldShowBetaPopup, installSteps } from './beta-popup.js';
import { pickHighlightService, highlightDays, highlightDateLabel, pickHighlight } from './today-highlight.js';
import { transitionDirection } from './page-transition.js';
import { appointmentShareLink } from './whatsapp.js';
import { HOUSE } from '../supabase/functions/barber/shared/house-config.js';
import { openStatus, mergeSlots, serviceDetail, parseLastBooking, countdownLabel } from './youth-booking.js';

// Capturado antes de qualquer chamada à API: o SDK consome o ?code= do
// retorno do Google e limpa a URL, então depois não dá para distinguir
// retorno de login de abertura comum.
const loginReturn = new URLSearchParams(location.search).has('code');

// Modo de prévia "Ver como cliente": temporário, por aba (sessionStorage).
// Só vale para admin; a faixa de prévia sempre mostra o caminho de volta
// ao painel, então recarregar nunca prende o barbeiro fora dele.
const PREVIEW_KEY = 'sf-client-preview';
let clientPreview = false;
try { clientPreview = sessionStorage.getItem(PREVIEW_KEY) === '1'; } catch { /* sem armazenamento, sem prévia */ }
const setClientPreview = value => {
  clientPreview = value;
  try { value ? sessionStorage.setItem(PREVIEW_KEY, '1') : sessionStorage.removeItem(PREVIEW_KEY); } catch {}
};
const isAdmin = () => Boolean(session?.user?.admin);
const staffProfessional = () => session?.user?.professional || null;
const isStaff = () => Boolean(staffProfessional());
const previewActive = () => isAdmin() && clientPreview;
const writeBlocked = () => clientWriteBlocked({ admin: isAdmin(), preview: clientPreview });
const PREVIEW_WRITE_MESSAGE = 'Você está vendo como cliente. Para agendar para alguém, volte ao painel e use Novo atendimento.';
function enterClientPreview() {
  setClientPreview(true);
  if (route() === 'agendar') render(true); else location.hash = 'agendar';
}
function exitClientPreview() {
  setClientPreview(false);
  if (route() === 'painel') render(true); else location.hash = 'painel';
}
// Regra exclusiva do barbeiro (ver landing.js): fora da prévia, qualquer
// rota que não seja o painel volta para o painel, inclusive link direto
// e troca manual de hash. Na prévia, chegar ao #painel encerra a prévia.
function applyRouteRule() {
  if (!session) return;
  if (isStaff()) {
    if (clientPreview) setClientPreview(false);
    if (location.hash !== '#painel' && location.hash !== '#privacidade') {
      window.history.replaceState({}, document.title, `${location.pathname}${location.search}#painel`);
    }
    return;
  }
  if (!isAdmin()) { if (clientPreview) setClientPreview(false); return; }
  if (clientPreview && location.hash === '#painel') setClientPreview(false);
  if (shouldRedirectToPanel({ admin: true, hash: location.hash, preview: clientPreview, loginReturn })) {
    window.history.replaceState({}, document.title, `${location.pathname}${location.search}#painel`);
  }
}

const main = document.querySelector('main');
document.title = `${HOUSE.displayName} · Agendamento`;
document.querySelector('.brand-logo')?.setAttribute('src', HOUSE.logoSmall);
document.querySelector('.brand')?.setAttribute('aria-label', `${HOUSE.name}, início`);
const headerNote = document.querySelector('.header-note');
if (headerNote) { const status = openStatus(); headerNote.textContent = status.label; headerNote.classList.toggle('is-open', status.open); }
let session, services = [], professionals = HOUSE.professionals.map(p => ({ id: p.id, name: p.name })), busy = false, error = '', slots = [], loadingSlots = false, slotRequest = 0;
let step = 1, findingNext = false, success = null, highlight = { status: 'idle' }, highlightRequest = 0, history = null, historyError = '', historyLoading = false, historyRequest = 0, reschedule = null;
const booking = { professional: 'any', professional_id: '', service: null, date: '', start: '', other: false, attendee: '', name: '', phone: '', price_notices: true, request_key: crypto.randomUUID() };
try {
  const draft = JSON.parse(sessionStorage.getItem('sf-booking') || 'null');
  if (draft && Number.isInteger(draft.service) && typeof draft.date === 'string' && typeof draft.start === 'string') Object.assign(booking, { professional: draft.professional || 'any', professional_id: draft.professional_id || '', service: draft.service, date: draft.date, start: draft.start });
} catch { /* Armazenamento indisponível não impede agendamento. */ }
const saveDraft = () => { try { sessionStorage.setItem('sf-booking', JSON.stringify({ professional: booking.professional, professional_id: booking.professional_id, service: booking.service, date: booking.date, start: booking.start })); } catch {} };
const route = () => ['agendar', 'horarios', 'conta', 'painel', 'privacidade'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'agendar';
function navigate(next) {
  if (busy) return;
  if (route() === next) return;
  location.hash = next;
}
const syncNav = attachGlassNav(document.querySelector('.glass-nav'), navigate);
const professional = () => booking.professional === 'any' ? { id: 'any', name: 'Primeiro horário' } : professionals.find(p => p.id === booking.professional) || professionals[0];
const chosenProfessional = () => professionals.find(p => p.id === (booking.professional_id || booking.professional)) || (booking.professional === 'any' ? null : professional());
const LAST_BOOKING_KEY = 'diniz-last-booking';
const lastBooking = () => { try { return parseLastBooking(localStorage.getItem(LAST_BOOKING_KEY)); } catch { return null; } };
const service = () => reschedule ? { id: reschedule.service_id, name: reschedule.service_name, price_cents: reschedule.price_cents, expected_minutes: reschedule.expected_minutes } : services.find(s => s.id === booking.service);
function pageTitle(eyebrow, title, subtitle) {
  return `<div class="page-heading"><p class="eyebrow">${h(eyebrow)}</p><h1 tabindex="-1">${title}</h1><p class="subtitle">${h(subtitle)}</p></div>`;
}
function setFocus() { requestAnimationFrame(() => main.querySelector('h1, h2[tabindex]')?.focus({ preventScroll: true })); }
function errorBox(message) { return message ? `<div class="error-box" role="alert">${h(message)}</div>` : ''; }
function button(text, action, extra = '') { return `<button type="button" class="button secondary" data-action="${action}" ${extra}>${text}</button>`; }
function consultation() {
  const number = (import.meta.env.VITE_BARBER_WHATSAPP || HOUSE.whatsapp).replace(/\D/g, '');
  modal('Vamos conversar sobre seu visual', `<p>Luzes e platinado precisam de uma avaliação para combinar valor e duração.</p>${number ? `<a class="button" href="https://wa.me/${h(number)}?text=${encodeURIComponent('Olá! Gostaria de consultar sobre luzes ou platinado.')}" target="_blank" rel="noopener noreferrer">Conversar no WhatsApp</a>` : '<p>Combine o atendimento diretamente com o barbeiro antes de reservar.</p>'}`, async () => {});
}
function summary() {
  const s = service(), selected = Boolean(s && booking.start);
  return `<aside class="booking-summary" aria-label="Resumo da reserva"><div class="summary-content"><p class="eyebrow">SEU AGENDAMENTO</p><div class="summary-service"><span class="summary-icon">${icon('scissors')}</span><div><strong>${h(s?.name || 'Escolha seu serviço')}</strong><p>${s ? `${s.expected_minutes} min estimados` : 'Um tempo para cuidar de você.'}</p></div></div>${professional() ? `<p class="summary-professional">${chosenProfessional() && booking.start ? `Com <strong>${h(chosenProfessional().name)}</strong>` : booking.professional === 'any' ? 'Com quem tiver o <strong>primeiro horário</strong>' : `Com <strong>${h(professional().name)}</strong>`}</p>` : ''}${selected ? `<div class="summary-date">${icon('calendar')}<span>${h(dayLabel(booking.date))} <strong>às ${h(timeLabel(booking.start))}</strong></span></div>` : '<p class="summary-hint">Seu horário aparece aqui assim que você escolher.</p>'}<div class="summary-price"><span>Total do serviço</span><strong>${s ? money(s.price_cents) : '—'}</strong></div><p class="payment-note">Pagamento no atendimento.</p></div><div class="booking-cta"><div class="mobile-total"><span>${h(s?.name || 'Escolha um serviço')}</span><strong>${s ? money(s.price_cents) : '—'}</strong></div><button id="next" class="button primary" aria-busy="${busy}" ${busy || (step === 1 && !s) || (step === 2 && (loadingSlots || !booking.start)) ? 'disabled' : ''}>${busy ? 'Aguarde…' : step === 3 ? (writeBlocked() ? 'Visão de cliente' : session.user ? 'Confirmar agendamento' : 'Entrar e continuar') : step === 1 ? 'Ver horários' : 'Revisar e confirmar'}${icon('arrow')}</button></div></aside>`;
}
// Cartão "Ainda hoje": próximos horários livres do corte mais simples,
// direto no passo 1. A busca usa a mesma ação de disponibilidade da grade
// e nunca trava a página: enquanto carrega mostra o esqueleto do cartão
// no mesmo espaço, e qualquer falha só faz o cartão não aparecer.
async function loadHighlight() {
  const service = pickHighlightService(services);
  if (!service || !session) { highlight = { status: 'empty' }; return; }
  const request = ++highlightRequest;
  highlight = { status: 'loading', service };
  try {
    const days = [];
    for (const date of highlightDays(session.today, session.horizon)) {
      const targets = booking.professional === 'any' ? professionals : [professional()];
      const results = await Promise.all(targets.map(pro => api('availability', { date, service_id: service.id, professional_id: pro.id }).then(r => ({ professional_id: pro.id, professional_name: pro.name, slots: r.slots }))));
      if (request !== highlightRequest) return;
      days.push({ date, slots: mergeSlots(results) });
      if (pickHighlight({ today: session.today, days })) break;
    }
    const found = pickHighlight({ today: session.today, days });
    highlight = found ? { status: 'ready', service, ...found } : { status: 'empty' };
  } catch { if (request === highlightRequest) highlight = { status: 'empty' }; }
  if (request === highlightRequest && route() === 'agendar' && step === 1 && !success) render();
}
function highlightCard() {
  if (step !== 1 || reschedule || highlight.status === 'empty') return '';
  if (highlight.status !== 'ready') {
    return `<section class="today-card today-skeleton" aria-hidden="true"><span class="skl skl-title"></span><span class="skl skl-line"></span><div class="today-chips"><span class="skl skl-chip"></span><span class="skl skl-chip"></span><span class="skl skl-chip"></span></div></section>`;
  }
  const s = highlight.service;
  return `<section class="today-card" aria-label="Horários livres em destaque"><div class="today-head"><h2>${h(highlight.title)}</h2><p>${h(highlightDateLabel(highlight.date))}</p></div><div class="today-chips">${highlight.slots.map(slot => `<button type="button" class="today-chip" data-highlight-slot="${h(slot.start)}" aria-label="Reservar ${h(s.name)} com ${h(slot.professional_name || professional().name)} ${highlight.offset === 0 ? 'hoje' : h(highlightDateLabel(highlight.date))} às ${h(slot.time)}"><strong>${h(slot.time)}</strong><small>${h(slot.professional_name || '')}</small></button>`).join('')}</div><p class="today-note">${h(s.name)} · ${money(s.price_cents)} · paga na barbearia. Tocou, caiu na confirmação.</p></section>`;
}
function serviceStep() {
  const last = lastBooking();
  const lastService = last && services.find(s => s.id === last.service_id && !s.consultation);
  const repeat = lastService ? `<button type="button" class="repeat-card" data-action="repeat">${icon('repeat')}<span><strong>De novo o de sempre?</strong><small>${h(lastService.name)} · ${money(lastService.price_cents)} — toque e escolha o horário</small></span>${icon('arrow')}</button>` : '';
  const anyCard = `<button type="button" class="professional-card professional-any ${booking.professional === 'any' ? 'selected' : ''}" data-professional="any" aria-pressed="${booking.professional === 'any'}"><span class="professional-initial">${icon('bolt')}</span><span><strong>Primeiro horário</strong><small>Quem estiver livre primeiro</small></span>${booking.professional === 'any' ? icon('check') : ''}</button>`;
  return `<section class="step-panel" aria-labelledby="step-title"><div class="section-heading"><h2 id="step-title" tabindex="-1">1. Com quem?</h2><span>01 / 03</span></div>${repeat}<div class="professional-picker" role="group" aria-label="Escolher barbeiro">${anyCard}${professionals.map(p => `<button type="button" class="professional-card ${booking.professional === p.id ? 'selected' : ''}" data-professional="${h(p.id)}" aria-pressed="${booking.professional === p.id}"><span class="professional-initial">${h(p.name.slice(0, 1))}</span><span><strong>${h(p.name)}</strong><small>Barbeiro</small></span>${booking.professional === p.id ? icon('check') : ''}</button>`).join('')}</div><div class="section-heading service-heading"><h2>2. O que vai fazer?</h2><span>preço na tela</span></div><div class="service-list">${services.filter(s => !s.consultation).map(s => `<button class="service-card ${booking.service === s.id ? 'selected' : ''}" data-service="${s.id}" aria-pressed="${booking.service === s.id}" aria-label="${h(s.name)}, ${h(serviceDetail(s))}, ${s.price_from ? 'a partir de ' : ''}${money(s.price_cents)}"><span class="service-symbol">${icon(serviceIcon(s.name))}</span><span class="service-info"><strong>${h(s.name)}</strong><span>${h(serviceDetail(s))}</span></span><span class="service-value">${s.price_from ? '<small class="price-from">a partir de</small>' : ''}${money(s.price_cents)}<span class="selection-dot">${booking.service === s.id ? icon('check') : ''}</span></span></button>`).join('')}</div><div class="consultation"><div><strong>Dúvida no visual?</strong><p>Chama no WhatsApp que a gente combina. Café especial e cerveja gelada enquanto espera.</p></div><a class="button secondary" href="${barberWhatsapp('Olá! Quero tirar uma dúvida sobre um serviço.')}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')} WhatsApp</a></div></section>`;
}
function dateRail() {
  const start = new Date(`${booking.date || session.today}T12:00:00Z`);
  const selectedIndex = Math.floor((Date.parse(`${booking.date}T12:00:00Z`) - Date.parse(`${session.today}T12:00:00Z`)) / 86400000);
  start.setUTCDate(start.getUTCDate() - Math.min(Math.max(selectedIndex, 0), 2));
  return Array.from({ length: 9 }, (_, i) => {
    const d = new Date(start); d.setUTCDate(d.getUTCDate() + i);
    const day = d.toISOString().slice(0, 10), disabled = day < session.today || day > session.horizon || d.getUTCDay() === 0;
    return `<button type="button" class="day ${day === booking.date ? 'selected' : ''}" data-date="${day}" aria-label="${h(dayLabel(day))}" aria-pressed="${day === booking.date}" ${disabled ? 'disabled' : ''}><span>${new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'UTC' }).format(d).replace('.', '')}</span><strong>${d.getUTCDate()}</strong><span>${day === session.today ? 'Hoje' : new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' }).format(d).replace('.', '')}</span></button>`;
  }).join('');
}
function slotStep() {
  return `<section class="step-panel" aria-labelledby="step-title"><div class="section-heading"><h2 id="step-title" tabindex="-1">3. Que horas?</h2><span>02 / 03</span></div>${reschedule ? '<div class="info-box">Você está remarcando um atendimento. A reserva atual será mantida até a confirmação.</div>' : ''}<div class="date-heading"><strong>${h(dayLabel(booking.date))}</strong></div><label class="date-button"><span class="date-button-face">${icon('calendar')}<span>Escolher outra data</span><span class="date-button-chevron" aria-hidden="true">${icon('back')}</span></span><input type="date" id="date" aria-label="Escolher outra data" value="${h(booking.date)}" min="${session.today}" max="${session.horizon}"></label><div class="date-rail" aria-label="Escolher dia">${dateRail()}</div><div class="availability" aria-busy="${loadingSlots}">${loadingSlots ? slotsSkeleton() : slots.length ? ['Manhã', 'Tarde'].map((label, i) => {
    const group = slots.filter(s => i === 0 ? s.time < '12:00' : s.time >= '12:00');
    return group.length ? `<h3 class="period">${icon(i === 0 ? 'sun' : 'afternoon')}<span>${label}</span><small>${group.length} ${group.length === 1 ? 'horário livre' : 'horários livres'}</small></h3><div class="slots">${group.map(s => `<button class="slot ${s.start === booking.start ? 'selected' : ''}" data-slot="${h(s.start)}" aria-pressed="${s.start === booking.start}" aria-label="${s.time}${s.professional_name ? ` com ${h(s.professional_name)}` : ''}${s.warning ? ', possível atraso' : ''}"><strong>${s.time}</strong>${booking.professional === 'any' && s.professional_name ? `<small>${h(s.professional_name)}</small>` : ''}${s.warning ? '<span class="warning-dot" aria-hidden="true"></span>' : ''}</button>`).join('')}</div>` : '';
  }).join('') : `<div class="empty slot-empty"><span>${icon('calendar')}</span><h3>Esse dia lotou.</h3><p>A gente acha o próximo horário livre pra você, ou avisa a casa no WhatsApp.</p><div class="empty-actions"><button class="button" data-action="find-next" ${findingNext ? 'disabled aria-busy="true"' : ''}>${findingNext ? 'Procurando…' : 'Achar próximo horário'}</button><a class="button secondary" href="${barberWhatsapp(`Olá! Queria ${service()?.name || 'um horário'}${booking.professional !== 'any' ? ` com ${professional().name}` : ''} no dia ${dayLabel(booking.date)}, mas lotou. Se abrir um encaixe, me avisa?`)}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')} Pedir encaixe</a></div></div>`}</div>${slots.some(s => s.warning) ? '<p class="slot-note"><span class="warning-dot"></span> Horário com possível atraso no início.</p>' : ''}<button class="text-button" data-action="refresh-slots">Atualizar horários</button></section>`;
}
// Esqueleto da grade enquanto a disponibilidade carrega: mesmos blocos,
// mesmos tamanhos e mesmos títulos de período dos botões reais, para a
// tela não pular quando os horários chegam.
function slotsSkeleton() {
  const group = (label, iconName, count) => `<h3 class="period" aria-hidden="true">${icon(iconName)}<span>${label}</span></h3><div class="slots" aria-hidden="true">${'<span class="skl skl-slot"></span>'.repeat(count)}</div>`;
  return `<p class="sr-only" role="status">Buscando horários disponíveis…</p>${group('Manhã', 'sun', 6)}${group('Tarde', 'afternoon', 9)}`;
}
function profileFields() {
  return `<label>Seu nome<input name="name" autocomplete="name" value="${h(booking.name)}" required minlength="2" maxlength="120" placeholder="Como podemos chamar você?"></label><label>Celular com DDD<input name="phone" type="tel" inputmode="tel" autocomplete="tel" value="${h(formatPhone(booking.phone))}" required maxlength="15" placeholder="(11) 99999-9999" ${session.customer ? 'readonly' : ''}></label>${session.customer ? '<p class="field-note">Para alterar o telefone, fale com o barbeiro.</p>' : ''}<label class="checkbox" for="price-notices"><input id="price-notices" type="checkbox" name="price_notices" ${booking.price_notices ? 'checked' : ''}><span>Receber avisos de alterações nos preços pelo painel.</span></label>`;
}
function confirmStep() {
  const s = service();
  return `<section class="step-panel" aria-labelledby="step-title"><div class="section-heading"><h2 id="step-title" tabindex="-1">Confere e confirma.</h2><span>03 / 03</span></div><div class="review-card"><div>${icon('scissors')}<span><strong>${h(s?.name)}</strong><small>${s?.expected_minutes} min estimados · ${money(s?.price_cents)}</small></span><button class="text-button" data-action="edit-service">Alterar</button></div><div>${icon('user')}<span><strong>Com ${h(chosenProfessional()?.name || professional().name)}</strong><small>${booking.professional === 'any' ? 'Primeiro horário livre' : 'Barbeiro escolhido'}</small></span><button class="text-button" data-action="edit-service">Alterar</button></div><div>${icon('calendar')}<span><strong>${h(dayLabel(booking.date))}</strong><small>às ${h(timeLabel(booking.start))}</small></span><button class="text-button" data-action="edit-date">Alterar</button></div></div>${!session.user ? '<div class="login-note"><h3>Falta só entrar.</h3><p>Com sua conta Google, sem criar senha. Serviço e horário ficam salvos.</p></div>' : !session.customer ? `<form id="booking-profile" class="form-stack"><h3>Como podemos falar com você?</h3>${profileFields()}</form>` : `<div class="customer-note">${icon('user')}<div><strong>${h(session.customer.name)}</strong><p>${h(formatPhone(session.customer.phone))}</p></div></div>`}<label class="checkbox" for="other"><input id="other" type="checkbox" ${booking.other ? 'checked' : ''}><span>Estou agendando para outra pessoa</span></label>${booking.other ? `<label>Nome de quem será atendido<input name="attendee" id="attendee" required minlength="2" maxlength="120" autocomplete="off" value="${h(booking.attendee)}" placeholder="Nome da pessoa"></label>` : ''}<p class="fine-print">O horário será conferido novamente ao confirmar. Um segundo agendamento futuro depende da aprovação do barbeiro.</p></section>`;
}
function bookingPage() {
  if (success) return `<section class="success-card" aria-labelledby="success-title"><span class="success-mark">${icon('check')}</span><p class="eyebrow">HORÁRIO RESERVADO</p><h2 id="success-title" tabindex="-1">Seu horário está reservado.</h2><span class="badge ${success.status}">${statusLabel[success.status]}</span><p class="success-detail"><strong>${h(success.service_name)}</strong> com ${h(success.professional_name || HOUSE.professionals[0].name)}<br>${h(dayLabel(success.start.slice(0, 10)))} às ${h(timeLabel(success.start))}</p><strong class="success-price">${money(success.price_cents)}</strong><p class="success-pay">Pague na barbearia, Pix, dinheiro ou cartão.</p>${success.status === 'pending' ? '<p class="success-pending">O barbeiro pode recusar esta segunda reserva até o início do atendimento.</p>' : ''}<div class="success-actions"><button class="button" data-action="calendar">${icon('calendar')} Adicionar ao calendário</button><div class="success-row"><a class="button whatsapp-share" aria-label="Compartilhar no WhatsApp" href="${appointmentShareLink(success)}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')} WhatsApp</a><button class="button secondary" data-action="share-booking">${icon('share')} Compartilhar</button></div><div class="success-row"><a class="button secondary" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${HOUSE.name}, ${HOUSE.address}`)}" target="_blank" rel="noopener noreferrer">${icon('pin')} Como chegar</a><a class="button secondary" href="${barberWhatsapp('Olá! Acabei de agendar pelo site.')}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')} Falar com a casa</a></div><button class="button secondary" data-action="history">Ver meus horários</button><button class="text-button" data-action="new">Agendar outro horário</button></div></section>`;
  const status = openStatus();
  const hero = step === 1 ? `<div class="page-heading youth-hero"><p class="eyebrow">${h(HOUSE.tagline.toUpperCase())} · ${h(HOUSE.city.toUpperCase())}</p><h1 tabindex="-1">Corte marcado em<br><span>menos de 1 minuto.</span></h1><p class="subtitle">Sem ligar, sem esperar resposta. Escolhe o horário, confirma e chega.</p><div class="trust-chips"><span class="trust-chip ${status.open ? 'is-open' : ''}">${h(status.label)}</span><span class="trust-chip">Preço na tela · paga lá</span></div><div class="quick-contact"><a class="quick-action whatsapp" href="${barberWhatsapp('Olá! Quero agendar um horário.')}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')} WhatsApp</a><a class="quick-action" href="https://www.instagram.com/${h(HOUSE.instagram.replace('@', ''))}/" target="_blank" rel="noopener noreferrer">${icon('instagram')} ${h(HOUSE.instagram)}</a></div></div>` : '';
  return `${hero}${highlightCard()}<div class="flow-progress" aria-label="Etapas do agendamento">${['Serviço', 'Horário', 'Confirmar'].map((label, i) => `<button data-step="${i + 1}" ${i + 1 > step || busy ? 'disabled' : ''} ${i + 1 === step ? 'aria-current="step"' : ''}><span>${i + 1 < step ? icon('check') : `0${i + 1}`}</span>${label}</button>`).join('')}</div><div class="booking-layout"><div>${step > 1 ? `<button class="back text-button" data-action="back">${icon('back')}Voltar</button>` : ''}${errorBox(error)}${step === 1 ? serviceStep() : step === 2 ? slotStep() : confirmStep()}</div>${summary()}</div>`;
}
const barberWhatsapp = message => {
  const number = (import.meta.env.VITE_BARBER_WHATSAPP || HOUSE.whatsapp).replace(/\D/g, '');
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : '';
};
function privacyPage() {
  const address = (import.meta.env.VITE_BARBER_ADDRESS || HOUSE.address).trim();
  const wa = barberWhatsapp('Olá! Quero falar sobre meus dados pessoais no sistema de agendamento da barbearia.');
  const waDelete = barberWhatsapp('Olá! Quero pedir a exclusão dos meus dados do sistema de agendamento da barbearia.');
  return `${pageTitle('TRANSPARÊNCIA', 'Privacidade.', 'Como a barbearia usa os seus dados neste sistema de agendamento.')}
  <div class="privacy">
    <p class="privacy-updated">Atualizado em 16 de dezembro de 2026.</p>
    <h2>Quem cuida dos dados</h2>
    <p>A <strong>${h(HOUSE.name)}</strong>${address ? `, ${h(address)}` : ''}, é responsável pelos dados cadastrados neste sistema. Para falar sobre privacidade, use o WhatsApp da barbearia${wa ? ` — <a href="${wa}" target="_blank" rel="noopener noreferrer">chamar no WhatsApp</a>` : ''}.</p>
    <h2>Quais dados guardamos</h2>
    <ul>
      <li>Seu nome e o e-mail da conta Google usada para entrar;</li>
      <li>Seu celular com DDD, informado no cadastro;</li>
      <li>Seus agendamentos: serviço, dia, horário, valor combinado e situação (confirmado, concluído, cancelado ou falta);</li>
      <li>Pagamentos registrados pelo barbeiro no atendimento: valor, forma (Pix, dinheiro ou cartão) e data.</li>
    </ul>
    <p>Não pedimos senha: a entrada é feita pela sua conta Google. O sistema também guarda no seu aparelho o necessário para manter você conectado e não perder um agendamento em andamento.</p>
    <h2>Para que usamos</h2>
    <p>Somente para agendar e gerenciar seus atendimentos, lembrar você do horário, organizar a agenda do barbeiro e fechar o caixa da barbearia. Não usamos seus dados para propaganda e não vendemos dados para ninguém.</p>
    <h2>Onde os dados ficam</h2>
    <p>Os dados ficam em serviços de hospedagem e banco de dados contratados para operar o sistema, e o login é feito pelo Google. O WhatsApp só entra quando você toca em um botão de WhatsApp aqui no site ou quando o barbeiro te chama por lá — a conversa acontece no WhatsApp, fora deste sistema.</p>
    <h2>Por quanto tempo</h2>
    <p>Enquanto você for cliente da barbearia e tiver atendimentos no sistema. Se pedir a exclusão, seu cadastro é apagado e seus atendimentos antigos são anonimizados: o nome vira “Cliente removido”, telefone e e-mail somem, e restam apenas valores e datas sem identificar você, para o fechamento do caixa continuar correto. Cópias de segurança antigas podem conter os dados até serem substituídas na rotação normal dos backups.</p>
    <h2>Seus direitos</h2>
    <p>Pela Lei Geral de Proteção de Dados (LGPD), você pode pedir para ver os dados que temos sobre você, corrigir dados errados e excluir seus dados. Nome e preferência de avisos você mesmo altera em <a href="#conta">Minha conta</a>; para trocar o telefone ou pedir a exclusão, fale com a barbearia${waDelete ? ` pelo <a href="${waDelete}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}. Antes da exclusão, atendimentos futuros precisam ser cancelados.</p>
  </div>`;
}
function loginPanel(label) {
  return `<section class="empty account-empty"><span>${icon('user')}</span><h2>${h(label)}</h2><p>Entre na sua conta para acompanhar reservas e gerenciar seus dados.</p><button class="button" data-action="login">Entrar na minha conta</button><p class="privacy-link"><a href="#privacidade">Como usamos seus dados</a></p></section>`;
}
function historyPage() {
  return `${pageTitle('SEU TEMPO, ORGANIZADO', 'Meus horários.', 'Todos os seus atendimentos em um só lugar.')}${!session.user ? loginPanel('Seus agendamentos ficam aqui.') : historyLoading ? '<p class="loading" role="status">Buscando seus agendamentos…</p>' : historyError ? `${errorBox(historyError)}${button('Tentar novamente', 'history')}` : !history?.appointments.length ? '<div class="empty"><span>' + icon('calendar') + '</span><h2>Seu próximo visual começa com uma reserva.</h2><p>Escolha um serviço e encontre um horário para você.</p><button class="button" data-action="new">Agendar um atendimento</button></div>' : `<div class="history-list">${history.appointments.map(a => `<article class="appointment"><div class="appointment-date"><strong>${new Date(a.start).toLocaleDateString('pt-BR', { day: '2-digit', timeZone: 'America/Sao_Paulo' })}</strong><span>${new Date(a.start).toLocaleDateString('pt-BR', { month: 'short', timeZone: 'America/Sao_Paulo' }).replace('.', '')}</span></div><div class="appointment-info"><span class="badge ${h(a.status)}">${h(statusLabel[a.status])}</span><h2>${h(a.service_name)}</h2><p>${h(dayLabel(a.start.slice(0, 10)))} · ${h(timeLabel(a.start))} · ${money(a.price_cents)}</p><p>Para ${h(a.attendee)} · com ${h(a.professional_name || HOUSE.professionals[0].name)}</p>${['confirmed', 'pending'].includes(a.status) && Date.parse(a.start) > Date.now() ? `<p class="countdown">${icon('clock')} ${h(countdownLabel(a.start))}</p>` : ''}${a.delay_minutes ? `<p class="warning-text">Possível atraso de ${a.delay_minutes} min.</p>` : ''}${a.change_pending ? '<p class="warning-text">Pedido de alteração aguardando o barbeiro.</p>' : ''}${a.status !== 'cancelled' && !a.change_pending ? `<div class="actions"><button class="button secondary" data-reschedule="${h(a.id)}">Remarcar</button><button class="button secondary" data-calendar="${h(a.id)}">Calendário</button><button class="text-button danger" data-cancel="${h(a.id)}">Cancelar</button></div>` : ''}${['completed', 'cancelled', 'no_show'].includes(a.status) ? `<div class="actions"><button class="button secondary" data-repeat="${h(a.id)}">${icon('repeat')} Repetir esse corte</button></div>` : ''}</div></article>`).join('')}</div>${history.notifications.length ? `<section class="notices"><h2>Atualizações</h2>${history.notifications.slice(0, 5).map(n => `<p>${h(n.message)}</p>`).join('')}</section>` : ''}`}`;
}
function accountPage() {
  return `${pageTitle('DO SEU JEITO', 'Minha conta.', 'Seus dados para a gente cuidar do seu atendimento.')}${errorBox(error)}${!session.user ? loginPanel('Vamos nos conhecer?') : `<div class="account-layout"><form id="account-form" class="panel form-stack"><h2>Dados de contato</h2><p class="account-email">${h(session.user.email)}</p>${profileFields()}<button class="button" ${busy ? 'disabled' : ''} aria-busy="${busy}">${busy ? 'Salvando…' : 'Salvar meus dados'}</button><p class="fine-print">O telefone serve como contato. Entrar na conta não comprova a posse desse número.</p></form><aside class="panel account-options"><h2>Sua experiência</h2><p>Agendamentos, remarcações e avisos ficam disponíveis na sua conta.</p><p>Quer apagar seus dados do sistema? Peça pelo WhatsApp da barbearia${barberWhatsapp('Olá! Quero pedir a exclusão dos meus dados do sistema de agendamento da barbearia.') ? ` — <a href="${barberWhatsapp('Olá! Quero pedir a exclusão dos meus dados do sistema de agendamento da barbearia.')}" target="_blank" rel="noopener noreferrer">pedir exclusão no WhatsApp</a>` : ''}. Atendimentos futuros precisam ser cancelados antes. Entenda em <a href="#privacidade">Privacidade</a>.</p>${session.user.admin ? '<button class="button secondary" data-action="admin">Abrir painel do barbeiro</button>' : ''}<button class="text-button danger" data-action="logout">Sair da minha conta</button></aside></div>`}`;
}
function previewBanner() {
  return `<div class="preview-banner" role="status"><span>Você está vendo como cliente. Reservas ficam bloqueadas nesta visão.</span><button type="button" class="button secondary" data-action="exit-preview">Voltar ao painel</button></div>`;
}

// Rodapé simples da página do cliente. Número, endereço e horário vêm de
// variáveis de ambiente; sem dado configurado, a parte não aparece.
function siteFooter() {
  const number = (import.meta.env.VITE_BARBER_WHATSAPP || HOUSE.whatsapp).replace(/\D/g, '');
  const address = (import.meta.env.VITE_BARBER_ADDRESS || HOUSE.address).trim();
  const hours = (import.meta.env.VITE_BARBER_HOURS || HOUSE.hoursLabel).trim();
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${HOUSE.name}, ${address}`)}`;
  return `<img class="footer-logo" src="${HOUSE.logoSmall}" alt="${h(HOUSE.name)} — ${h(HOUSE.tagline.toLowerCase())}" width="256" height="256" loading="lazy">
  <p class="footer-contact"><a href="${maps}" target="_blank" rel="noopener noreferrer">${h(address)}</a><br>${h(hours)}</p>
  <div class="footer-actions">
    ${number ? `<a class="footer-whatsapp" href="https://wa.me/${number}?text=${encodeURIComponent('Olá! Quero agendar um horário.')}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')} WhatsApp</a>` : ''}
    <a class="footer-action" href="https://www.instagram.com/${h(HOUSE.instagram.replace('@', ''))}/" target="_blank" rel="noopener noreferrer">${icon('instagram')} Instagram</a>
    <button type="button" class="footer-action" data-footer-action="install">${icon('download')} Instalar app</button>
    <button type="button" class="footer-action" data-footer-action="share">${icon('share')} Compartilhar</button>
  </div>
  <p class="footer-privacy"><a href="#privacidade">Privacidade e seus dados</a></p>`;
}
function ensureFooter() {
  let footer = document.querySelector('.site-footer');
  if (!footer) {
    footer = document.createElement('footer');
    footer.className = 'site-footer';
    footer.innerHTML = siteFooter();
    main.after(footer);
    footer.querySelector('[data-footer-action="install"]')?.addEventListener('click', installApp);
    footer.querySelector('[data-footer-action="share"]')?.addEventListener('click', async () => {
      const data = { title: HOUSE.name, text: `Agenda teu horário na ${HOUSE.name}, em ${HOUSE.city}:`, url: `${location.origin}${location.pathname}#agendar` };
      try { if (navigator.share) await navigator.share(data); else { await navigator.clipboard.writeText(data.url); toast('Link copiado. Manda pra quem quiser.'); } } catch {}
    });
  }
  // Separado do footer: DOM restaurado do BFCache pode trazer footer de
  // versão antiga sem a faixa; ela entra mesmo assim.
  if (!document.querySelector('.bottom-shield')) {
    const shield = document.createElement('div');
    shield.className = 'bottom-shield';
    shield.setAttribute('aria-hidden', 'true');
    footer.after(shield);
  }
}

// Popup da versão de teste, uma única vez por aparelho. Qualquer falha aqui
// é silenciosa: o agendamento nunca depende dele.
let betaPopupChecked = false;
let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  deferredInstallPrompt = event;
});
async function installApp() {
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) { toast('O app já está instalado neste aparelho.'); return; }
  if (deferredInstallPrompt) {
    const promptEvent = deferredInstallPrompt; deferredInstallPrompt = null;
    try { await promptEvent.prompt(); await promptEvent.userChoice; return; } catch {}
  }
  const steps = installSteps(detectPlatform(navigator.userAgent, navigator.maxTouchPoints || 0));
  modal('Instalar o app da Diniz', steps.length
    ? `<p>Um toque e a agenda abre direto da tela inicial, sem procurar o site.</p><ol class="beta-steps">${steps.map(step => `<li>${h(step)}</li>`).join('')}</ol>`
    : '<p>No celular, abre este site e usa “Adicionar à tela inicial”. A agenda fica a um toque.</p>', async () => {});
}
function maybeShowBetaPopup() {
  if (betaPopupChecked) return;
  betaPopupChecked = true;
  try {
    let seen = false, visits = 2;
    try {
      seen = localStorage.getItem(BETA_POPUP_KEY) === '1';
      visits = Number(localStorage.getItem('diniz-visits') || 0) + 1;
      localStorage.setItem('diniz-visits', String(visits));
    } catch { seen = true; }
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
    if (!shouldShowBetaPopup({ seen, admin: isAdmin(), preview: previewActive(), route: route(), standalone, visits })) return;
    const platform = detectPlatform(navigator.userAgent, navigator.maxTouchPoints || 0);
    const steps = installSteps(platform);
    const overlay = document.createElement('div');
    overlay.className = 'beta-overlay';
    overlay.innerHTML = `<div class="beta-sheet" role="dialog" aria-modal="true" aria-labelledby="beta-title">
      <button type="button" class="beta-close" data-beta-close aria-label="Fechar aviso">×</button>
      <img class="beta-logo" src="${HOUSE.logoSmall}" alt="" width="256" height="256">
      <span class="beta-badge">AGENDA ONLINE</span>
      <h2 id="beta-title">Teu horário, a um toque</h2>
      <p>Instala o app da casa e agenda em menos de 1 minuto, direto da tela inicial. Sem ligar e sem esperar resposta.</p>
      <button type="button" class="button beta-main" data-beta-close>Ver horários de hoje</button>
      ${steps.length ? `<button type="button" class="button secondary beta-install" data-beta-install aria-expanded="false">${icon('download')} Instalar o app no celular</button>
      <ol class="beta-steps" hidden>${steps.map(step => `<li>${h(step)}</li>`).join('')}</ol>` : ''}
    </div>`;
    const opener = document.activeElement;
    const close = () => {
      try { localStorage.setItem(BETA_POPUP_KEY, '1'); } catch {}
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
    const onKey = event => {
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab') return;
      const focusables = [...overlay.querySelectorAll('button:not([disabled])')].filter(el => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    overlay.querySelectorAll('[data-beta-close]').forEach(button => button.addEventListener('click', close));
    overlay.querySelector('[data-beta-install]')?.addEventListener('click', async event => {
      if (deferredInstallPrompt) {
        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        try { await promptEvent.prompt(); await promptEvent.userChoice; close(); return; } catch {}
      }
      const list = overlay.querySelector('.beta-steps');
      list.hidden = !list.hidden;
      event.currentTarget.setAttribute('aria-expanded', String(!list.hidden));
    });
    document.addEventListener('keydown', onKey, true);
    document.body.append(overlay);
    overlay.querySelector('.beta-main').focus({ preventScroll: true });
  } catch { /* popup é enfeite: nunca quebra a página */ }
}
let lastRoute = null, transitionTimer = 0;
function render(focus = false) {
  if (!session) return;
  ensureFooter();
  applyRouteRule();
  const current = route(); syncNav(current);
  // Deslize curto na direção da aba tocada. Só troca de página do cliente
  // anima: passos do agendamento, painel e primeira abertura ficam como
  // estão, e quem desligou animação no aparelho não vê movimento.
  const direction = transitionDirection(lastRoute, current);
  lastRoute = current;
  if (direction && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    main.classList.remove('page-enter-forward', 'page-enter-back');
    void main.offsetWidth;
    main.classList.add(`page-enter-${direction}`);
    clearTimeout(transitionTimer);
    transitionTimer = setTimeout(() => main.classList.remove('page-enter-forward', 'page-enter-back'), 300);
  }
  if (current === 'agendar' && step === 1 && !success && !reschedule && highlight.status === 'idle') loadHighlight();
  document.body.classList.toggle('admin-exclusive', (isAdmin() && !clientPreview) || isStaff());
  document.body.classList.toggle('client-preview', previewActive());
  document.querySelectorAll('.desktop-nav a').forEach(a => { if (a.hash === `#${current === 'painel' ? 'conta' : current}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  document.body.classList.toggle('has-booking-cta', current === 'agendar' && !success && step === 3);
  if (current === 'painel') {
    if (session.user?.admin || isStaff()) { renderAdmin(main, { api, services, today: session.today, ownerName: isStaff() ? staffProfessional().name : /^(user|usuário|usuario)$/i.test(session.user.name?.trim() || '') ? '' : session.user.name?.trim().split(/\s+/)[0], staffProfessional: staffProfessional(), refreshServices, onClientPreview: isStaff() ? null : enterClientPreview, onLogout: () => { setClientPreview(false); return logout(); } }); return; }
    main.innerHTML = `${pageTitle(HOUSE.displayName, 'Painel do barbeiro.', 'Entre com a conta administrativa para acessar a agenda.')}${loginPanel('Acesso do barbeiro')}`;
  } else main.innerHTML = current === 'horarios' ? historyPage() : current === 'conta' ? accountPage() : current === 'privacidade' ? privacyPage() : bookingPage();
  if (previewActive()) main.insertAdjacentHTML('afterbegin', previewBanner());
  if (import.meta.env.MODE === 'qa') main.insertAdjacentHTML('afterbegin', '<p class="qa-banner">Ambiente de teste · dados fictícios</p>');
  bind(); if (focus) setFocus();
  maybeShowBetaPopup();
}
async function refreshServices() { const result = await api('services'); services = result.services; if (Array.isArray(result.professionals) && result.professionals.length) professionals = result.professionals; if (booking.professional !== 'any' && !professionals.some(p => p.id === booking.professional)) booking.professional = 'any'; }
async function refreshSession() {
  session = await api('session');
  if (session.customer) Object.assign(booking, { name: session.customer.name, phone: session.customer.phone, price_notices: session.customer.price_notices });
  else if (session.user && !booking.name) booking.name = session.user.name || '';
}
async function fetchSlots(date) {
  const targets = reschedule ? professionals.filter(p => p.id === reschedule.professional_id)
    : booking.professional === 'any' ? professionals : [professional()];
  const results = await Promise.all(targets.map(pro => api('availability', {
    date, service_id: booking.service, professional_id: pro.id,
    ...(reschedule ? { exclude: reschedule.id } : {}),
  }).then(r => ({ professional_id: pro.id, professional_name: pro.name, slots: r.slots }))));
  return mergeSlots(results);
}
async function loadSlots() {
  const request = ++slotRequest;
  loadingSlots = true; slots = []; render();
  try {
    const result = await fetchSlots(booking.date);
    if (request !== slotRequest) return;
    slots = result;
    const chosen = slots.find(s => s.start === booking.start && (!booking.professional_id || s.professional_id === booking.professional_id));
    if (!chosen) { booking.start = ''; booking.professional_id = ''; }
  } catch (e) { if (request === slotRequest) error = e.message; }
  finally { if (request === slotRequest) { loadingSlots = false; saveDraft(); if (route() === 'agendar') render(); } }
}
// Dia lotado não é beco sem saída: procura o próximo dia com vaga
// (até o horizonte) e já cai nele com os horários abertos.
async function findNextAvailable() {
  if (findingNext || loadingSlots) return;
  findingNext = true; error = ''; render();
  try {
    for (let offset = 1; offset <= 21; offset++) {
      const d = new Date(`${booking.date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + offset);
      const day = d.toISOString().slice(0, 10);
      if (day > session.horizon) break;
      if (d.getUTCDay() === 0) continue;
      const found = await fetchSlots(day);
      if (found.length) {
        booking.date = day; booking.start = ''; booking.professional_id = '';
        booking.request_key = crypto.randomUUID(); slots = found; saveDraft();
        toast(`Próximo horário livre: ${dayLabel(day)} às ${found[0].time}.`);
        return;
      }
    }
    toast('Não achei horário livre nos próximos dias. Chama a casa no WhatsApp.');
  } catch (e) { error = e.message; }
  finally { findingNext = false; if (route() === 'agendar') render(); }
}
async function loadHistory() {
  if (!session.user) return;
  const request = ++historyRequest;
  historyLoading = true; historyError = ''; if (route() === 'horarios') render();
  try { const result = await api('history'); if (request === historyRequest) history = result; }
  catch (e) { if (request === historyRequest) historyError = e.message; }
  finally { if (request === historyRequest) { historyLoading = false; if (route() === 'horarios') render(); } }
}
function capture(form) {
  if (!form) return;
  const values = new FormData(form);
  for (const key of ['name', 'phone']) booking[key] = String(values.get(key) || '');
  booking.price_notices = values.has('price_notices');
}
async function next() {
  if (busy) return;
  error = '';
  if (step === 1) { if (!service()) return; step = 2; render(true); await loadSlots(); return; }
  if (step === 2) { if (loadingSlots || !booking.start) return; step = 3; render(true); return; }
  if (writeBlocked()) { error = PREVIEW_WRITE_MESSAGE; render(true); return; }
  if (!session.user) { saveDraft(); await login(); return; }
  const form = main.querySelector('#booking-profile');
  if (form && !form.reportValidity()) return;
  const attendee = main.querySelector('#attendee');
  if (attendee && !attendee.reportValidity()) return;
  capture(form); booking.attendee = attendee?.value || booking.attendee;
  busy = true; render();
  try {
    if (!session.customer) { await api('profile', { name: booking.name, phone: booking.phone, price_notices: booking.price_notices }); await refreshSession(); }
    if (reschedule) {
      const result = await api('change', { id: reschedule.id, action: 'reschedule', start: booking.start });
      toast(result.message); reschedule = null; step = 1; booking.start = ''; booking.request_key = crypto.randomUUID(); saveDraft(); busy = false; location.hash = 'horarios'; await loadHistory(); return;
    }
    const result = await api('reserve', { service_id: booking.service, professional_id: booking.professional_id || booking.professional, start: booking.start, attendee: booking.other ? booking.attendee : session.customer.name, request_key: booking.request_key });
    success = result.appointment; history = null;
    try { localStorage.setItem(LAST_BOOKING_KEY, JSON.stringify({ service_id: success.service_id, professional_id: success.professional_id || booking.professional_id })); } catch {} highlight = { status: 'idle' }; highlightRequest++;
    try { sessionStorage.removeItem('sf-booking'); } catch {}
    setFocus();
  } catch (e) {
    error = e.message;
    if (e.status === 401) { await refreshSession(); }
    if (e.status === 409 && /ocupado|bloqueado|passou|agenda mudou/i.test(e.message)) { booking.start = ''; step = 2; await loadSlots(); }
  } finally { busy = false; render(true); }
}
function resetBooking() {
  success = null; reschedule = null; step = 1; error = ''; booking.start = ''; booking.professional_id = ''; booking.request_key = crypto.randomUUID(); highlight = { status: 'idle' }; highlightRequest++; saveDraft();
  if (route() !== 'agendar') location.hash = 'agendar'; else render(true);
}
function exportCalendar(appointment = success) {
  const a = appointment; if (!a) return;
  const stamp = v => new Date(v).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z/, 'Z');
  const escape = v => v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, '\\$&');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${HOUSE.displayName}//Agenda//PT-BR`, 'BEGIN:VEVENT', `UID:${a.id}@dinizbarbearia`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(a.start)}`, `DTEND:${stamp(a.end)}`, `SUMMARY:${escape(`${HOUSE.displayName} · ${a.service_name}`)}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = 'diniz-barbearia.ics'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function bind() {
  main.querySelectorAll('[data-professional]').forEach(el => el.onclick = () => {
    if (busy || reschedule) return;
    if (el.dataset.professional !== booking.professional) { booking.professional = el.dataset.professional; booking.professional_id = ''; booking.start = ''; booking.request_key = crypto.randomUUID(); highlight = { status: 'idle' }; }
    error = ''; saveDraft(); render(); main.querySelector(`[data-professional="${booking.professional}"]`)?.focus({ preventScroll: true });
  });
  main.querySelectorAll('[data-service]').forEach(el => el.onclick = () => {
    if (busy) return;
    if (reschedule) { toast('A remarcação mantém o serviço original. Escolha outro horário.'); step = 2; render(); loadSlots(); return; }
    const id = Number(el.dataset.service);
    if (id !== booking.service) { booking.start = ''; booking.professional_id = ''; booking.request_key = crypto.randomUUID(); }
    booking.service = id; error = ''; saveDraft();
    // Um toque no serviço já abre os horários: sem Continuar no meio.
    step = 2; render(true); loadSlots();
  });
  main.querySelectorAll('[data-highlight-slot]').forEach(el => el.onclick = () => {
    if (busy || highlight.status !== 'ready') return;
    const slot = highlight.slots.find(s => s.start === el.dataset.highlightSlot);
    if (!slot) return;
    booking.service = highlight.service.id; booking.date = highlight.date; booking.start = slot.start; booking.professional_id = slot.professional_id || '';
    booking.request_key = crypto.randomUUID(); error = ''; step = 3; saveDraft(); render(true);
  });
  main.querySelectorAll('[data-step]').forEach(el => el.onclick = () => { step = Number(el.dataset.step); error = ''; render(true); if (step === 2) loadSlots(); });
  main.querySelectorAll('[data-date]').forEach(el => el.onclick = () => chooseDate(el.dataset.date));
  const date = main.querySelector('#date');
  if (date) {
    date.onchange = () => chooseDate(date.value);
    date.onclick = event => {
      if (typeof date.showPicker !== 'function') return;
      event.preventDefault();
      try { date.showPicker(); } catch { date.focus(); }
    };
  }
  main.querySelectorAll('[data-slot]').forEach(el => el.onclick = () => {
    const slot = slots.find(x => x.start === el.dataset.slot);
    if (!slot || loadingSlots) return;
    if (slot.start !== booking.start || slot.professional_id !== booking.professional_id) booking.request_key = crypto.randomUUID();
    booking.start = slot.start; booking.professional_id = slot.professional_id || '';
    error = ''; saveDraft(); step = 3; render(true);
  });
  const nextButton = main.querySelector('#next'); if (nextButton) nextButton.onclick = next;
  const other = main.querySelector('#other'); if (other) other.onchange = () => { capture(main.querySelector('#booking-profile')); booking.other = other.checked; booking.request_key = crypto.randomUUID(); render(); if (booking.other) main.querySelector('#attendee')?.focus(); else main.querySelector('#other')?.focus(); };
  main.querySelectorAll('input[name]').forEach(input => {
    if (input.name === 'phone') attachPhoneMask(input, value => { booking.phone = value; });
    else input.addEventListener('input', () => {
      if (input.name === 'price_notices') booking.price_notices = input.checked; else booking[input.name] = input.value;
    });
  });
  const account = main.querySelector('#account-form'); if (account) account.onsubmit = async e => {
    e.preventDefault(); if (writeBlocked()) { error = PREVIEW_WRITE_MESSAGE; render(true); return; }
    if (busy || !account.reportValidity()) return; capture(account); busy = true; error = ''; render();
    try { await api('profile', { name: booking.name, phone: booking.phone, price_notices: booking.price_notices }); await refreshSession(); toast('Seus dados foram salvos.'); }
    catch (e) { error = e.message; } finally { busy = false; render(); }
  };
  main.querySelectorAll('[data-cancel]').forEach(el => el.onclick = () => {
    if (writeBlocked()) { toast(PREVIEW_WRITE_MESSAGE); return; }
    const a = history.appointments.find(a => a.id === el.dataset.cancel);
    modal('Cancelar este agendamento?', `<p>${h(a.service_name)}, ${h(dayLabel(a.start.slice(0, 10)))} às ${h(timeLabel(a.start))}.</p><p>Atendimentos concluídos ou com pagamentos precisam da aprovação do barbeiro.</p><button class="button danger-fill" type="submit">Cancelar agendamento</button>`, async () => { const result = await api('change', { id: a.id, action: 'cancel' }); toast(result.message); await loadHistory(); });
  });
  main.querySelectorAll('[data-reschedule]').forEach(el => el.onclick = () => {
    if (writeBlocked()) { toast(PREVIEW_WRITE_MESSAGE); return; }
    reschedule = history.appointments.find(a => a.id === el.dataset.reschedule); success = null; booking.professional = reschedule.professional_id || 'diniz'; booking.professional_id = reschedule.professional_id || ''; booking.service = reschedule.service_id; booking.date = session.today; booking.start = ''; step = 2; error = ''; location.hash = 'agendar'; loadSlots();
  });
  main.querySelectorAll('[data-calendar]').forEach(el => el.onclick = () => exportCalendar(history.appointments.find(a => a.id === el.dataset.calendar)));
  main.querySelectorAll('[data-repeat]').forEach(el => el.onclick = () => {
    const a = history.appointments.find(x => x.id === el.dataset.repeat);
    if (!a) return;
    booking.service = a.service_id;
    booking.professional = professionals.some(x => x.id === a.professional_id) ? a.professional_id : 'any';
    booking.professional_id = ''; booking.date = session.today; booking.start = '';
    booking.request_key = crypto.randomUUID(); success = null; reschedule = null; step = 2; error = '';
    saveDraft(); location.hash = 'agendar'; render(true); loadSlots();
  });
  const actions = {
    consult: consultation, login, logout: () => { setClientPreview(false); return logout(); }, 'exit-preview': exitClientPreview, new: resetBooking, calendar: exportCalendar,
    admin: () => { location.hash = 'painel'; }, history: () => { if (route() === 'horarios') loadHistory(); else location.hash = 'horarios'; },
    back: () => { step = Math.max(1, step - 1); error = ''; render(true); if (step === 2) loadSlots(); },
    'edit-service': () => { if (reschedule) { toast('A remarcação mantém o serviço original.'); return; } step = 1; render(true); },
    'edit-date': () => { step = 2; render(true); loadSlots(); },
    'refresh-slots': () => { error = ''; loadSlots(); },
    'find-next': findNextAvailable,
    repeat: () => {
      const last = lastBooking();
      if (!last || !services.some(x => x.id === last.service_id)) return;
      booking.service = last.service_id;
      booking.professional = professionals.some(x => x.id === last.professional_id) ? last.professional_id : 'any';
      booking.professional_id = ''; booking.date = session.today; booking.start = '';
      booking.request_key = crypto.randomUUID(); error = ''; step = 2; saveDraft(); render(true); loadSlots();
    },
    'repeat-appointment': () => {},
    share: async () => {
      const data = { title: HOUSE.name, text: `Agenda teu horário na ${HOUSE.name}, em ${HOUSE.city}:`, url: `${location.origin}${location.pathname}#agendar` };
      try { if (navigator.share) await navigator.share(data); else { await navigator.clipboard.writeText(data.url); toast('Link copiado. Manda pra quem quiser.'); } }
      catch { /* pessoa desistiu de compartilhar */ }
    },
    'share-booking': async () => {
      if (!success) return;
      const text = decodeURIComponent(new URL(appointmentShareLink(success)).searchParams.get('text') || '');
      try { if (navigator.share) await navigator.share({ title: HOUSE.name, text }); else { await navigator.clipboard.writeText(text); toast('Mensagem copiada.'); } }
      catch { /* desistiu */ }
    },
    install: installApp,
    'next-day': () => { const next = new Date(`${booking.date}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 1); if (next.getUTCDay() === 0) next.setUTCDate(next.getUTCDate() + 1); const day = next.toISOString().slice(0, 10); if (day <= session.horizon) chooseDate(day); else toast('Escolha uma data dentro dos próximos dois meses.'); },
  };
  main.querySelectorAll('[data-action]').forEach(el => el.onclick = async () => { try { await actions[el.dataset.action]?.(); } catch (e) { toast(e.message); } });
}
function chooseDate(day) { if (!day || day < session.today || day > session.horizon) return; const changed = day !== booking.date; booking.date = day; if (changed) { booking.start = ''; booking.professional_id = ''; booking.request_key = crypto.randomUUID(); } error = ''; saveDraft(); loadSlots(); }
window.addEventListener('hashchange', () => { error = ''; applyRouteRule(); render(!document.activeElement?.closest('nav')); if (route() === 'horarios') loadHistory(); window.scrollTo({ top: 0, behavior: 'instant' }); });
window.addEventListener('pageshow', e => { if (e.persisted) refreshSession().then(() => { applyRouteRule(); render(); }).catch(e => toast(e.message)); });
async function init() {
  try {
    await Promise.all([refreshSession(), refreshServices()]);
    if (!booking.date || booking.date < session.today || booking.date > session.horizon) { booking.date = session.today; booking.start = ''; }
    if (booking.service && !service()) { booking.service = null; booking.start = ''; }
    if (booking.service && booking.start) step = 3;
    document.body.classList.remove('access-locked');
    // Barbeiro só vê o painel (ver landing.js): raiz, retorno de login e
    // qualquer rota de cliente fora da prévia caem no painel.
    // window.history, não o history local da lista de horários.
    applyRouteRule();
    render(); if (route() === 'horarios') await loadHistory();
  } catch (e) {
    const restricted = [401, 403].includes(e.status);
    document.body.classList.toggle('access-locked', restricted);
    main.innerHTML = `<div class="startup-error">${pageTitle(HOUSE.displayName, restricted ? 'Acesso restrito.' : 'Vamos tentar de novo?', restricted ? 'Esta versão de testes está disponível apenas para a conta autorizada.' : 'Não conseguimos abrir a agenda agora.')}${errorBox(e.message)}<div class="actions"><button class="button" id="retry">Tentar novamente</button><button class="button secondary" id="startup-login">Entrar na conta</button></div></div>`;
    main.querySelector('#retry').onclick = init;
    main.querySelector('#startup-login').onclick = () => login().catch(e => toast(e.message));
  }
}
init();
// Atualização automática: ninguém fica preso em versão velha por cache,
// no navegador ou no app instalado (iOS/Android). O verificador roda
// independente do service worker — se o registro do SW falhar, a
// atualização continua funcionando.
if (import.meta.env.PROD) {
  // Limpa o parâmetro de cache-busting da URL sem recarregar.
  if (new URLSearchParams(location.search).has('sf-update')) {
    const params = new URLSearchParams(location.search);
    params.delete('sf-update');
    const query = params.toString();
    window.history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
  }
  const runningAssets = versionAssets(document.documentElement.outerHTML);
  let checking = false, pendingUpdate = false, lastCheck = 0, formDirty = false;
  document.addEventListener('input', () => { formDirty = true; }, true);
  window.addEventListener('hashchange', () => { formDirty = false; });
  const safeToReload = () => !shouldDeferReload({
    busy,
    dialogOpen: Boolean(document.querySelector('dialog[open]')),
    overlayOpen: Boolean(document.querySelector('.beta-overlay')),
    formDirty,
    bookingStep: route() === 'agendar' ? step : 1,
    rescheduling: Boolean(reschedule),
  });
  const applyUpdate = () => {
    if (!pendingUpdate) return;
    if (!safeToReload()) return; // adia: próximo gatilho tenta de novo
    saveDraft();
    location.replace(freshPageUrl(location.pathname, location.hash));
  };
  const checkForUpdate = async (force = false) => {
    if (checking || document.hidden) return;
    if (!force && Date.now() - lastCheck < 10000) { applyUpdate(); return; }
    checking = true; lastCheck = Date.now();
    try {
      // Query única fura o cache da borda (s-maxage), que pode servir
      // HTML velho mesmo com no-store no navegador.
      const response = await fetch(updateCheckUrl(), { cache: 'no-store' });
      if (response.ok && hasNewVersion(runningAssets, await response.text())) pendingUpdate = true;
    } catch { /* sem rede, tenta no próximo ciclo */ }
    checking = false;
    applyUpdate();
  };
  // A cada minuto com a página visível, ao voltar para a aba/app, ao
  // restaurar do BFCache e ao trocar de página.
  setInterval(() => checkForUpdate(), 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate(); });
  window.addEventListener('pageshow', () => checkForUpdate(true));
  window.addEventListener('hashchange', () => checkForUpdate());
  window.addEventListener('focus', () => checkForUpdate());
  setTimeout(() => checkForUpdate(true), 5000);
  // PWA: service worker mínimo (ver public/sw.js) só em produção, depois
  // do load para não competir com a abertura da agenda. Falha de registro
  // não quebra o app nem o verificador acima.
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(registration => {
        const updateSw = () => registration.update().catch(() => {});
        setInterval(updateSw, 60000);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) updateSw(); });
        window.addEventListener('pageshow', updateSw);
      }).catch(() => {});
    });
  }
}
