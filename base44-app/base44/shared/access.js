import { RuleError } from './domain.js';

export function enforceAccess(user, mode, ownerId) {
  if (mode === 'public') return;
  if ((mode && mode !== 'owner_only') || !ownerId) {
    throw new RuleError('O acesso desta versão ainda está sendo configurado.', 503);
  }
  if (!user?.id) throw new RuleError('Entre na conta autorizada para acessar esta versão de testes.', 401);
  if (user.id !== ownerId) throw new RuleError('Esta versão de testes está restrita à conta do proprietário.', 403);
}
