-- Cardápio de Drinks: estrutura completa do banco.
-- Pode ser executado mais de uma vez sem apagar pedidos.
-- Onde rodar: Supabase > SQL Editor > New query > colar tudo > Run.

begin;

-- ---------------------------------------------------------------- tabelas

-- Quem é administrador. Ter login não basta: o usuário precisa estar aqui.
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

-- Modos de preparo. Só o administrador lê.
create table if not exists public.recipes (
  drink_id   text primary key,
  drink_name text not null,
  steps      jsonb not null
);

create table if not exists public.orders (
  id            bigint generated always as identity primary key,
  request_id    uuid not null unique,  -- impede pedido duplicado se a rede falhar no envio
  customer_name text not null check (char_length(customer_name) between 1 and 60),
  items         jsonb not null check (jsonb_typeof(items) = 'array'),
  status        text not null default 'novo'
                check (status in ('novo', 'recebido', 'preparando', 'concluido', 'cancelado')),
  created_at    timestamptz not null default now()
);

create index if not exists orders_created_at_idx on public.orders (created_at desc);

-- ------------------------------------------------------- quem é administrador

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ---------------------------------------------------------- RLS e permissões

alter table public.admins  enable row level security;
alter table public.recipes enable row level security;
alter table public.orders  enable row level security;

revoke all on public.admins, public.recipes, public.orders from anon, authenticated;
grant usage on schema public to anon, authenticated;
grant select on public.recipes to authenticated;
grant select on public.orders to authenticated;
grant update (status) on public.orders to authenticated;  -- só o status muda, nada mais

drop policy if exists "admin le receitas" on public.recipes;
create policy "admin le receitas" on public.recipes
  for select to authenticated using ((select public.is_admin()));

drop policy if exists "admin le pedidos" on public.orders;
create policy "admin le pedidos" on public.orders
  for select to authenticated using ((select public.is_admin()));

drop policy if exists "admin muda status" on public.orders;
create policy "admin muda status" on public.orders
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- ------------------------------------------------------------- criar pedido
-- Única porta de entrada para visitantes. Valida tudo no servidor e devolve só
-- o número do pedido, sem dar ao visitante acesso de leitura à tabela.

create or replace function public.create_order(
  p_request_id uuid, p_customer_name text, p_items jsonb
)
returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_name  text := btrim(regexp_replace(coalesce(p_customer_name, ''), '\s+', ' ', 'g'));
  v_items jsonb := '[]'::jsonb;
  v_seen  text[] := '{}';
  v_item  jsonb;
  v_drink text;
  v_label text;
  v_qty   text;
  v_notes text;
  v_id    bigint;
begin
  if p_request_id is null then
    raise exception 'Pedido sem identificador.' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 60 then
    raise exception 'Informe um nome de até 60 letras.' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Escolha pelo menos um drink.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Escolha pelo menos um drink.' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_drink := v_item ->> 'drink_id';
    v_qty   := coalesce(v_item ->> 'quantity', '');
    v_notes := btrim(coalesce(v_item ->> 'notes', ''));

    select drink_name into v_label from public.recipes where drink_id = v_drink;
    if v_label is null then
      raise exception 'Drink desconhecido.' using errcode = '22023';
    end if;
    if v_drink = any (v_seen) then
      raise exception 'Drink repetido no pedido.' using errcode = '22023';
    end if;
    if v_qty !~ '^([1-9]|10)$' then
      raise exception 'A quantidade deve ficar entre 1 e 10.' using errcode = '22023';
    end if;
    if char_length(v_notes) > 200 then
      raise exception 'A observação pode ter até 200 letras.' using errcode = '22023';
    end if;

    v_seen  := v_seen || v_drink;
    v_items := v_items || jsonb_build_object(
      'drink_id', v_drink, 'name', v_label, 'quantity', v_qty::int, 'notes', v_notes);
  end loop;

  insert into public.orders (request_id, customer_name, items)
  values (p_request_id, v_name, v_items)
  on conflict (request_id) do nothing
  returning id into v_id;

  if v_id is null then  -- reenvio do mesmo pedido: devolve o número que já existe
    select id into v_id from public.orders where request_id = p_request_id;
  end if;
  return v_id;
end;
$$;

revoke all on function public.create_order(uuid, text, jsonb) from public;
grant execute on function public.create_order(uuid, text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------- tempo real

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;
end $$;

-- ----------------------------------------------------------- modos de preparo

insert into public.recipes (drink_id, drink_name, steps) values
('marula-milkshake', 'Marula Milkshake', '[
  "Colocar o leite, o licor de marula e o sorvete no liquidificador.",
  "Bater até obter uma mistura cremosa.",
  "Decorar o copo com calda de chocolate.",
  "Servir imediatamente."]'),
('marula-chocolate', 'Marula com Chocolate Gelado', '[
  "Colocar gelo na coqueteleira.",
  "Adicionar o licor de marula.",
  "Acrescentar o achocolatado líquido.",
  "Agitar por aproximadamente 15 segundos.",
  "Servir em copo com gelo."]'),
('marula-tropical', 'Marula Tropical', '[
  "Colocar o licor de marula e a vodka na coqueteleira.",
  "Adicionar o leite de coco.",
  "Acrescentar gelo.",
  "Agitar bem.",
  "Servir em copo baixo."]'),
('pina-colada-vodka', 'Piña Colada com Vodka', '[
  "Colocar a vodka no liquidificador.",
  "Adicionar o suco de abacaxi e o leite de coco.",
  "Acrescentar gelo.",
  "Adicionar um pouco de leite condensado, se desejado.",
  "Bater até ficar homogêneo.",
  "Servir em copo alto."]'),
('caipiroska-limao', 'Caipiroska de Limão', '[
  "Cortar o limão em pedaços.",
  "Colocar no copo com o açúcar.",
  "Macerar suavemente para extrair o suco.",
  "Adicionar a vodka.",
  "Completar com gelo.",
  "Misturar e servir."]')
on conflict (drink_id) do update
  set drink_name = excluded.drink_name, steps = excluded.steps;

commit;
