// Monta o usuário do domínio a partir do usuário do Supabase Auth.
// Contrato consumido por domain.js: id, email, full_name e
// role === 'admin'. O campo extra email_verified só alimenta a
// reconciliação de identidade (identity.js); ele nunca vem do navegador.
const truthy = value => value === true || value === 'true';

export function mapAuthUser(authUser, ownerId) {
  if (!authUser?.id) return null;
  const metadata = authUser.user_metadata || {};
  const identities = Array.isArray(authUser.identities) ? authUser.identities : [];
  const google = identities.find(identity => identity?.provider === 'google');
  const identityData = google?.identity_data || {};
  const emailVerified = Boolean(authUser.email_confirmed_at)
    || truthy(metadata.email_verified)
    || truthy(identityData.email_verified);
  return {
    id: authUser.id,
    email: authUser.email || identityData.email || '',
    full_name: metadata.full_name || metadata.name || identityData.full_name || identityData.name || '',
    // Admin é somente o proprietário configurado no ambiente. Nenhum
    // metadado do provedor ou do cliente concede papel administrativo.
    role: ownerId && authUser.id === ownerId ? 'admin' : 'user',
    email_verified: emailVerified,
  };
}
