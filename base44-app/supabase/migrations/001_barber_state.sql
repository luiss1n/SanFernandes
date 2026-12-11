-- SAN FERNANDES: snapshot operacional único (migração Base44 -> Supabase).
--
-- A tabela guarda exatamente o mesmo payload JSON de hoje, com uma
-- revisão para o CAS (compare-and-swap) do store.js:
--
--   update public.barber_state
--      set revision = revision + 1,
--          payload = $novo_payload,
--          updated_at = now()
--    where id = $id
--      and revision = $revisao_esperada;
--
-- A gravação só é aceita quando exatamente 1 linha é afetada. Zero
-- linhas significa que outra requisição gravou antes; a Edge Function
-- relê o estado e tenta de novo (até 5 vezes), como no Base44.
--
-- Acesso: ninguém pelo navegador. RLS habilitada e nenhuma policy
-- permissiva para anon/authenticated; somente a Edge Function, com a
-- chave service role (que ignora RLS), lê e grava. A chave anon pública
-- do frontend não alcança esta tabela.

create table if not exists public.barber_state (
  id text primary key,
  revision bigint not null default 0 check (revision >= 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz not null default now()
);

comment on table public.barber_state is
  'Snapshot operacional único da barbearia. Acesso somente via Edge Function com service role.';
comment on column public.barber_state.revision is
  'Revisão do CAS: toda gravação condiciona o UPDATE à revisão lida e incrementa em 1.';
comment on column public.barber_state.payload is
  'Mesmo formato JSON do backup atual (services, customers, appointments, ...).';

create or replace function public.set_barber_state_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists barber_state_updated_at on public.barber_state;
create trigger barber_state_updated_at
  before update on public.barber_state
  for each row
  execute function public.set_barber_state_updated_at();

alter table public.barber_state enable row level security;

-- Sem policies permissivas de propósito: anon e authenticated não leem
-- nem gravam nada, nem com a chave anon pública do frontend.
revoke all on table public.barber_state from public;
revoke all on table public.barber_state from anon;
revoke all on table public.barber_state from authenticated;

-- A Edge Function usa service role. Sem DELETE: o estado nunca é
-- apagado pela aplicação; restore substitui o payload via UPDATE CAS.
grant select, insert, update on table public.barber_state to service_role;

-- Nenhuma linha é semeada aqui. A ação `setup` da Edge Function (só
-- admin) cria a linha canônica com seed() na Fase 2, ou o ensaio de
-- dados importa o backup real pela ação `restore` na Fase 3.
