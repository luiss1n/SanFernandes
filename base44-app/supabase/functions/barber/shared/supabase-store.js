// Adaptador do snapshot sobre a tabela barber_state (PostgreSQL).
// `client` é o cliente Supabase com service role criado na Edge Function;
// nos testes, um falso com a mesma superfície de query builder.
//
// CAS atômico num único UPDATE condicionado à revisão lida:
//   update barber_state
//      set revision = revision + 1, payload = $novo, updated_at = now()
//    where id = $id and revision = $esperada
// Sucesso somente quando exatamente 1 linha é afetada. Zero linhas =
// outra requisição gravou antes; o laço de executeWithIdentity relê e
// tenta de novo (até 5 vezes, como hoje).
export function createSupabaseStore(client, stateId) {
  return {
    async read() {
      const { data, error } = await client
        .from('barber_state')
        .select('revision,payload')
        .eq('id', stateId)
        .maybeSingle();
      if (error) throw error;
      return data || null;
    },
    async compare(revision, payload) {
      const { data, error } = await client
        .from('barber_state')
        .update({ revision: revision + 1, payload, updated_at: new Date().toISOString() })
        .eq('id', stateId)
        .eq('revision', revision)
        .select('id');
      if (error) throw error;
      return Array.isArray(data) && data.length === 1;
    },
  };
}
