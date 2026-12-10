// Utilitário para o ensaio de restore (S6): mostra o ID e o papel da conta
// autenticada no CLI, para configurar OWNER_USER_ID na instalação de ensaio.
// Executar com: npx base44 exec < scripts/whoami.ts
// O CLI fornece o cliente autenticado `base44`; nenhuma credencial pertence a este arquivo.
const user = await base44.auth.me();
console.log(JSON.stringify({ id: user.id, email: user.email, role: user.role }, null, 2));
