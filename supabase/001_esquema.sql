-- Plataforma de Manutenções We Garden (prefixo mnt_)

create table public.mnt_perfis (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  nome text,
  papel text not null check (papel in ('direcao','escritorio','diretor_manutencoes')),
  criado_em timestamptz not null default now()
);

-- emails autorizados antes do 1.º login (o perfil é criado no 1.º acesso)
create table public.mnt_convites (
  email text primary key,
  nome text,
  papel text not null check (papel in ('direcao','escritorio','diretor_manutencoes')),
  criado_em timestamptz not null default now()
);

create table public.mnt_equipas (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  cor text not null default '#91B03E',
  chefe text,
  ativa boolean not null default true,
  ordem int not null default 0,
  teamup_subcalendar_id bigint unique,
  link_token text not null unique default encode(extensions.gen_random_bytes(18),'hex'),
  link_ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table public.mnt_pessoas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  equipa_id uuid references public.mnt_equipas(id) on delete set null,
  ativa boolean not null default true,
  criado_em timestamptz not null default now()
);

create table public.mnt_viaturas (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  matricula text,
  ativa boolean not null default true
);

create table public.mnt_clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  nif text,
  contacto text,
  notas text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

create table public.mnt_jardins (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  cliente_id uuid references public.mnt_clientes(id) on delete set null,
  morada text,
  equipa_habitual_id uuid references public.mnt_equipas(id) on delete set null,
  plano_url text,
  notas text,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);

-- série de visitas (uma intervenção pontual é uma série sem rrule)
create table public.mnt_intervencoes (
  id uuid primary key default gen_random_uuid(),
  jardim_id uuid not null references public.mnt_jardins(id) on delete cascade,
  equipa_id uuid references public.mnt_equipas(id) on delete set null,
  inicio timestamp not null,          -- hora local de Lisboa da 1.ª visita
  duracao_min int not null default 60 check (duracao_min > 0),
  rrule text,                          -- RFC 5545, ex.: FREQ=WEEKLY;INTERVAL=2;BYDAY=TH
  saltar_feriados boolean not null default false,
  viatura_id uuid references public.mnt_viaturas(id) on delete set null,
  pessoas uuid[] not null default '{}',
  notas text,
  serie_origem_id uuid references public.mnt_intervencoes(id) on delete set null,
  teamup_series_id bigint unique,
  ativa boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index on public.mnt_intervencoes (equipa_id);
create index on public.mnt_intervencoes (jardim_id);

-- alterações a uma só visita de uma série
create table public.mnt_excecoes (
  id uuid primary key default gen_random_uuid(),
  intervencao_id uuid not null references public.mnt_intervencoes(id) on delete cascade,
  data_original date not null,
  cancelada boolean not null default false,
  novo_inicio timestamp,
  nova_duracao_min int,
  equipa_id uuid references public.mnt_equipas(id) on delete set null,
  viatura_id uuid references public.mnt_viaturas(id) on delete set null,
  pessoas uuid[],
  notas text,
  unique (intervencao_id, data_original)
);

create table public.mnt_feriados (
  data date primary key,
  nome text not null
);

-- registo de uma visita feita (substitui o Forms)
create table public.mnt_registos (
  id uuid primary key default gen_random_uuid(),
  jardim_id uuid not null references public.mnt_jardins(id),
  equipa_id uuid references public.mnt_equipas(id),
  intervencao_id uuid references public.mnt_intervencoes(id) on delete set null,
  data_prevista date,
  data date not null,
  hora_inicio time,
  hora_fim time,
  viatura_id uuid references public.mnt_viaturas(id),
  trabalhos text[] not null default '{}',
  notas text,
  origem text not null default 'link' check (origem in ('link','escritorio','importacao')),
  criado_em timestamptz not null default now()
);
create index on public.mnt_registos (data);
create index on public.mnt_registos (jardim_id, data);

create table public.mnt_registo_pessoas (
  id bigint generated always as identity primary key,
  registo_id uuid not null references public.mnt_registos(id) on delete cascade,
  pessoa_id uuid references public.mnt_pessoas(id),
  nome_livre text,
  horas numeric(5,2) not null check (horas >= 0),
  check (pessoa_id is not null or nome_livre is not null)
);
create index on public.mnt_registo_pessoas (registo_id);

-- ---------- papéis ----------
create or replace function public.mnt_papel() returns text
language sql stable security definer set search_path = public as $$
  select papel from public.mnt_perfis where user_id = auth.uid()
$$;

-- cria o perfil no 1.º acesso se o email estiver convidado
create or replace function public.mnt_entrar() returns text
language plpgsql security definer set search_path = public as $$
declare v_email text; v_conv record;
begin
  if auth.uid() is null then return null; end if;
  if exists (select 1 from mnt_perfis where user_id = auth.uid()) then
    return (select papel from mnt_perfis where user_id = auth.uid());
  end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  select * into v_conv from mnt_convites where lower(email) = v_email;
  if not found then return null; end if;
  insert into mnt_perfis (user_id, email, nome, papel) values (auth.uid(), v_email, v_conv.nome, v_conv.papel);
  return v_conv.papel;
end $$;

-- ---------- RLS ----------
do $$
declare t text;
begin
  foreach t in array array['mnt_perfis','mnt_convites','mnt_equipas','mnt_pessoas','mnt_viaturas','mnt_clientes','mnt_jardins','mnt_intervencoes','mnt_excecoes','mnt_feriados','mnt_registos','mnt_registo_pessoas'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- qualquer perfil interno lê e edita o planeamento e o histórico (fase 1 não tem valores financeiros)
do $$
declare t text;
begin
  foreach t in array array['mnt_equipas','mnt_pessoas','mnt_viaturas','mnt_clientes','mnt_jardins','mnt_intervencoes','mnt_excecoes','mnt_feriados','mnt_registos','mnt_registo_pessoas'] loop
    execute format('create policy %I on public.%I for all to authenticated using (public.mnt_papel() is not null) with check (public.mnt_papel() is not null)', t||'_internos', t);
  end loop;
end $$;

create policy mnt_perfis_ler on public.mnt_perfis for select to authenticated using (user_id = auth.uid() or public.mnt_papel() = 'direcao');
create policy mnt_perfis_direcao on public.mnt_perfis for all to authenticated using (public.mnt_papel() = 'direcao') with check (public.mnt_papel() = 'direcao');
create policy mnt_convites_direcao on public.mnt_convites for all to authenticated using (public.mnt_papel() = 'direcao') with check (public.mnt_papel() = 'direcao');

revoke execute on function public.mnt_entrar() from anon;
