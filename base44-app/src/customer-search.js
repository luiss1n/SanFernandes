// Busca de cliente no painel: nome sem acento/caixa, telefone só dígitos
// e e-mail. Filtro no cliente, sem tocar no servidor nem no estado.
const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export function filterCustomers(customers, query) {
  const q = normalize(query);
  if (!q) return [...(customers || [])];
  const digits = q.replace(/\D/g, '');
  return (customers || []).filter(c =>
    normalize(c.name).includes(q) ||
    normalize(c.email).includes(q) ||
    (digits.length >= 3 && String(c.phone || '').replace(/\D/g, '').includes(digits))
  );
}
