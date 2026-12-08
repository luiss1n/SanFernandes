// Executar com: npx base44 exec < scripts/setup.ts
// O CLI fornece o cliente autenticado `base44`; nenhuma credencial pertence a este arquivo.
const user = await base44.auth.me();
if (user.role !== 'admin') {
  throw new Error('Defina a conta do barbeiro como admin no aplicativo antes de inicializar o banco.');
}
const response = await base44.functions.invoke('barber', { action: 'setup' });
console.log(JSON.stringify(response.data, null, 2));
