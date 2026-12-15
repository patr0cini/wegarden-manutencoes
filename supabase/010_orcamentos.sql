-- Orçamentos de manutenção (app do diretor de manutenções passada para a plataforma).
-- Só a direção e o diretor de manutenções veem e gravam propostas.
-- Ao ficar "Adjudicada", a plataforma cria o cliente, o jardim e a avença e avisa a direção e o escritório.

create or replace function public.mnt_ve_orcamentos() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.mnt_papel() in ('direcao','diretor_manutencoes'), false)
$$;

-- parâmetros do simulador (ficam fora do código, que é público)
create table if not exists public.mnt_orc_config (
  id int primary key default 1 check (id = 1),
  custo_hora numeric(8,2) not null,         -- custo fixo usado pelo diretor
  limiar numeric(10,2) not null,            -- a partir deste preço passa ao modelo mensal
  margem_mensal numeric(5,3) not null,
  intervalos jsonb not null                 -- [[até horas, margem ideal, margem mínima], …] (null = sem limite)
);
insert into public.mnt_orc_config (id, custo_hora, limiar, margem_mensal, intervalos)
values (1, 15, 1500, 0.98, '[[5,0.9,0.6],[10,0.8,0.4],[20,0.7,0.4],[30,0.7,0.4],[40,0.6,0.35],[50,0.6,0.45],[70,0.5,0.4],[null,0.45,0.3]]')
on conflict (id) do nothing;
alter table public.mnt_orc_config enable row level security;
drop policy if exists mnt_orc_config_ler on public.mnt_orc_config;
create policy mnt_orc_config_ler on public.mnt_orc_config for select to authenticated using (public.mnt_ve_orcamentos());
drop policy if exists mnt_orc_config_direcao on public.mnt_orc_config;
create policy mnt_orc_config_direcao on public.mnt_orc_config for update to authenticated
  using (public.mnt_papel() = 'direcao') with check (public.mnt_papel() = 'direcao');

create table if not exists public.mnt_propostas (
  id text primary key,
  dados jsonb not null,
  cliente text,
  estado text,
  jardim_id uuid references public.mnt_jardins(id) on delete set null,
  adjudicada_em timestamptz,
  criado_por text default (auth.jwt() ->> 'email'),
  atualizado_por text,
  criado_em timestamptz not null default now(),
  atualizado timestamptz not null default now()
);
alter table public.mnt_propostas enable row level security;
drop policy if exists mnt_propostas_acesso on public.mnt_propostas;
create policy mnt_propostas_acesso on public.mnt_propostas for all to authenticated
  using (public.mnt_ve_orcamentos()) with check (public.mnt_ve_orcamentos());

-- avisos para a direção e o escritório (só quem vê valores os lê)
create table if not exists public.mnt_avisos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null,
  titulo text not null,
  texto text,
  proposta_id text,
  jardim_id uuid references public.mnt_jardins(id) on delete set null,
  criado_por text,
  criado_em timestamptz not null default now()
);
alter table public.mnt_avisos enable row level security;
drop policy if exists mnt_avisos_ler on public.mnt_avisos;
create policy mnt_avisos_ler on public.mnt_avisos for select to authenticated using (public.mnt_ve_valores());

-- fotografias das propostas: endereço com nome aleatório (como as das indicações)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('propostas', 'propostas', true, 10485760, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
drop policy if exists mnt_propostas_fotos_inserir on storage.objects;
create policy mnt_propostas_fotos_inserir on storage.objects for insert to authenticated
  with check (bucket_id = 'propostas' and public.mnt_ve_orcamentos());
drop policy if exists mnt_propostas_fotos_ler on storage.objects;
create policy mnt_propostas_fotos_ler on storage.objects for select to authenticated
  using (bucket_id = 'propostas' and public.mnt_ve_orcamentos());
drop policy if exists mnt_propostas_fotos_apagar on storage.objects;
create policy mnt_propostas_fotos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'propostas' and public.mnt_ve_orcamentos());

create or replace function public.mnt_propostas_antes() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_nome text; v_m text[]; v_cli text; v_jar text;
  v_cli_id uuid; v_jar_id uuid; v_existia boolean := false;
  v_valor numeric; v_horas numeric; v_desde date; v_quem text; v_txt text;
  v_antes text := null;
begin
  if tg_op = 'UPDATE' then v_antes := old.estado; new.jardim_id := coalesce(new.jardim_id, old.jardim_id); end if;
  new.cliente := nullif(trim(new.dados ->> 'client'), '');
  new.estado := nullif(new.dados ->> 'estado', '');
  new.atualizado := coalesce(to_timestamp(nullif(new.dados ->> 'updated', '')::double precision / 1000), now());
  v_quem := coalesce(auth.jwt() ->> 'email', new.atualizado_por);
  new.atualizado_por := v_quem;

  -- passou a adjudicada: cria o que falta e avisa
  if new.estado = 'adj' and coalesce(v_antes, '') <> 'adj' then
    new.adjudicada_em := now();
    v_nome := coalesce(new.cliente, 'Proposta ' || new.id);
    v_m := regexp_match(v_nome, '^(.+?)\s+[–—-]\s+(.+)$');
    v_cli := coalesce(trim(v_m[1]), v_nome);
    v_jar := coalesce(trim(v_m[2]), v_nome);
    v_valor := nullif(new.dados ->> 'price', '')::numeric;
    v_horas := round(nullif(new.dados ->> 'horas', '')::numeric, 1);
    v_desde := (date_trunc('month', (now() at time zone 'Europe/Lisbon')) + interval '1 month')::date;

    if new.jardim_id is not null and exists (select 1 from mnt_jardins where id = new.jardim_id) then
      v_jar_id := new.jardim_id; v_existia := true;
    else
      select id into v_cli_id from mnt_clientes where lower(nome) = lower(v_cli) limit 1;
      if v_cli_id is null then
        insert into mnt_clientes (nome) values (v_cli) returning id into v_cli_id;
      end if;
      select id into v_jar_id from mnt_jardins where lower(nome) = lower(v_jar) and cliente_id is not distinct from v_cli_id limit 1;
      if v_jar_id is not null then
        v_existia := true;
      else
        if exists (select 1 from mnt_jardins where lower(nome) = lower(v_jar)) then v_jar := v_nome; end if;
        select id into v_jar_id from mnt_jardins where lower(nome) = lower(v_jar) limit 1;
        if v_jar_id is not null then
          v_existia := true;
        else
          insert into mnt_jardins (nome, cliente_id, notas)
          values (v_jar, v_cli_id, 'Criado a partir da proposta adjudicada em ' || to_char(now() at time zone 'Europe/Lisbon', 'DD/MM/YYYY') || '.')
          returning id into v_jar_id;
        end if;
      end if;
    end if;
    new.jardim_id := v_jar_id;

    if not v_existia and coalesce(v_valor, 0) > 0 then
      insert into mnt_avencas (jardim_id, valor_mensal, horas_ideais, desde, notas)
      values (v_jar_id, v_valor, v_horas, v_desde, 'Da proposta adjudicada em ' || to_char(now() at time zone 'Europe/Lisbon', 'DD/MM/YYYY') || '.');
      v_txt := format('Criados o cliente %s, o jardim %s e a avença de %s €/mês desde %s%s.',
        v_cli, v_jar, replace(to_char(v_valor, 'FM9999990.00'), '.', ','), to_char(v_desde, 'DD/MM/YYYY'),
        case when v_horas is null then ' (sem horas ideais: preencher na ficha)' else ', ' || replace(to_char(v_horas, 'FM9990.0'), '.', ',') || ' h ideais/mês' end);
    elsif v_existia then
      v_txt := format('O jardim %s já existia: não foi criada avença. Confirmar a avença de %s €/mês na ficha do jardim.', v_jar, coalesce(replace(to_char(v_valor, 'FM9999990.00'), '.', ','), '?'));
    else
      v_txt := format('Criados o cliente %s e o jardim %s. A proposta não tem valor mensal: criar a avença na ficha do jardim.', v_cli, v_jar);
    end if;
    v_txt := v_txt || ' Equipa habitual, morada e planeamento ficam por preencher.';
    insert into mnt_avisos (tipo, titulo, texto, proposta_id, jardim_id, criado_por)
    values ('adjudicada', 'Proposta adjudicada: ' || v_nome, v_txt, new.id, v_jar_id, v_quem);

  elsif coalesce(v_antes, '') = 'adj' and coalesce(new.estado, '') <> 'adj' then
    insert into mnt_avisos (tipo, titulo, texto, proposta_id, jardim_id, criado_por)
    values ('anulada', 'Proposta deixou de estar adjudicada: ' || coalesce(new.cliente, new.id),
      'O jardim e a avença criados não foram apagados: confirmar se devem ficar.', new.id, new.jardim_id, v_quem);
  end if;
  return new;
end $$;

drop trigger if exists mnt_propostas_antes on public.mnt_propostas;
create trigger mnt_propostas_antes before insert or update on public.mnt_propostas
  for each row execute function public.mnt_propostas_antes();
