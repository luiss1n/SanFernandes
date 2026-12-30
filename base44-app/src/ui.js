export const h = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const money = value => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((value || 0) / 100);
export const dayLabel = value => new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' }).format(new Date(`${value}T12:00:00Z`));
export const timeLabel = value => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(new Date(value));
export const statusLabel = { confirmed: 'Confirmado', pending: 'Aguardando aprovação', cancelled: 'Cancelado', completed: 'Concluído', no_show: 'Falta registrada' };
export const icons = {
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8 8 12 12M8 16 20 4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  razor: '<path d="M3 17 14 6l4 3-8 8H5Z"/><path d="M10 17l8 3 3-3"/><circle cx="7" cy="16" r="1"/>',
  pole: '<rect x="8" y="4" width="8" height="16" rx="4"/><path d="m8 9 8-3M8 14l8-3M8 19l8-3"/>',
  whatsapp: '<path d="M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.4 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 224.1-99.6 224.1-222 0-59.3-25.2-115-67.1-157zm-157 341.6c-33.2 0-65.7-8.9-94-25.7l-6.7-4-69.8 18.3L72 359.2l-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.8 34.9 56.2 81.2 56.1 130.5 0 101.8-84.9 184.6-186.6 184.6zm101.2-138.2c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 5.2-12 2.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 7.4-5.1 6-19.4 22-19.4 53.6s19.9 62.2 22.6 66.1c2.8 3.7 39.1 59.7 94.8 83.8 35.2 15.2 49 16.5 66.6 14.1 10.7-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.5-5-3.9-10.5-6.6z"/>',
  share: '<path d="M12 15V4m0 0L8.5 7.5M12 4l3.5 3.5"/><path d="M6 12H5a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5a2 2 0 0 0-2-2h-1"/>',
  dots: '<circle cx="12" cy="5" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.4" fill="currentColor" stroke="none"/>',
  download: '<path d="M12 4v11m0 0 4-4m-4 4-4-4"/><path d="M4 19h16"/>',
  afternoon: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" stroke="none"/>',
  instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none"/>',
  pin: '<path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z"/><circle cx="12" cy="10" r="2.6"/>',
  bolt: '<path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5Z"/>',
  repeat: '<path d="m17 2 3 3-3 3"/><path d="M20 5H8a4 4 0 0 0-4 4v2"/><path d="m7 22-3-3 3-3"/><path d="M4 19h12a4 4 0 0 0 4-4v-2"/>',
};
// WhatsApp usa o glifo original da marca (preenchido, viewBox próprio);
// os demais ícones são de traço no grid 24.
export const icon = name => name === 'whatsapp'
  ? `<svg viewBox="0 0 448 512" aria-hidden="true" fill="currentColor" stroke="none">${icons.whatsapp}</svg>`
  : `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.scissors}</svg>`;
let timer;
export function toast(message) { const el = document.querySelector('#toast'); el.textContent = message; el.classList.add('visible'); clearTimeout(timer); timer = setTimeout(() => el.classList.remove('visible'), 5000); }
export function modal(title, body, onSubmit) {
  const dialog = document.querySelector('#dialog'), opener = document.activeElement;
  dialog.innerHTML = `<form><div class="dialog-heading"><h2 id="dialog-title">${h(title)}</h2><button type="button" data-close aria-label="Fechar">×</button></div>${body}<p class="error" role="alert" id="dialog-error"></p></form>`;
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.onclose = () => { if (opener?.isConnected) opener.focus(); };
  dialog.querySelector('form').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target?.tagName === 'SELECT') e.preventDefault(); });
  dialog.querySelector('form').onsubmit = async e => {
    e.preventDefault(); const button = e.submitter; if (!button || button.disabled) return;
    button.disabled = true; button.setAttribute('aria-busy', 'true');
    try { await onSubmit(new FormData(e.target)); dialog.close(); }
    catch (error) { dialog.querySelector('#dialog-error').textContent = error.message; }
    finally { if (button.isConnected) { button.disabled = false; button.setAttribute('aria-busy', 'false'); } }
  };
  dialog.showModal();
}

// Ícone do cartão de serviço inferido pelo nome; fallback tesoura.
export function serviceIcon(name) {
  const n = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (n.includes('pezinho') || n.includes('acabamento')) return 'pole';
  if (n.includes('barba') && !n.includes('corte')) return 'razor';
  return 'scissors';
}
