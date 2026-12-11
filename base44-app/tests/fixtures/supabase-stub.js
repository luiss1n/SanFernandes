// Falso mínimo do @supabase/supabase-js para testar src/api.js sem rede.
// O teste configura globalThis.__supabaseStub antes de importar o cliente.
export function createClient(url, anonKey, options) {
  const stub = globalThis.__supabaseStub;
  stub.created.push({ url, anonKey, options });
  return {
    auth: {
      async getSession() {
        stub.calls.push(['getSession']);
        return { data: { session: stub.session || null }, error: null };
      },
      async signInWithOAuth(args) {
        stub.calls.push(['signInWithOAuth', args]);
        return stub.oauthResult || { data: {}, error: null };
      },
      async signOut() {
        stub.calls.push(['signOut']);
        return { error: null };
      },
    },
    functions: {
      async invoke(name, args) {
        stub.calls.push(['invoke', name, args]);
        return stub.invokeResult;
      },
    },
  };
}
