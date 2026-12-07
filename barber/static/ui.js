export const h = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const money = (cents) => cents == null ? 'Sob consulta' : new Intl.NumberFormat('pt-BR', {style:'currency',currency:'BRL'}).format(cents / 100);
