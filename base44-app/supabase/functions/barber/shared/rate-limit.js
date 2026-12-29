// Limite de taxa em memória (best-effort): cada isolado da função tem seu
// próprio contador; não é um limite global distribuído. Janela deslizante
// de 60 s por chave. 429 genérico, sem vazar contadores.
const WINDOW_MS = 60_000;
const MAX_ENTRIES = 5000;
const buckets = new Map(); // chave -> timestamps em ms
function prune(now) {
  for (const [key, stamps] of buckets) {
    while (stamps.length && stamps[0] <= now - WINDOW_MS) stamps.shift();
    if (!stamps.length) buckets.delete(key);
  }
  if (buckets.size > MAX_ENTRIES) {
    const oldest = [...buckets.keys()].slice(0, buckets.size - MAX_ENTRIES);
    for (const key of oldest) buckets.delete(key);
  }
}
export function checkRateLimit(key, limit, now = Date.now()) {
  prune(now);
  const stamps = buckets.get(key) || [];
  if (stamps.length >= limit) return false;
  stamps.push(now);
  buckets.set(key, stamps);
  return true;
}
export function resetRateLimits() { buckets.clear(); }

// Toda ação que grava entra no limite apertado de escrita (30/min).
// Prefixo admin cobre as ações novas do painel sem precisar lembrar de
// listar cada uma; adminAgenda/adminCommission são leitura do painel.
const WRITE_ACTIONS = new Set([
  'reserve', 'adminReserve', 'change', 'adminChange', 'payment', 'profile',
  'service', 'block', 'unblock', 'decide', 'customerBlock', 'customerDelete',
  'backup', 'restore', 'setup',
]);
const READ_ADMIN_ACTIONS = new Set(['adminAgenda', 'adminCommission']);
export function isWriteAction(action) {
  if (typeof action !== 'string') return false;
  if (READ_ADMIN_ACTIONS.has(action)) return false;
  return WRITE_ACTIONS.has(action) || action.startsWith('admin');
}
