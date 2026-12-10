-- Fase 2: avenças, custos e lucro. Só direção e escritório têm acesso.

create or replace function public.mnt_ve_valores() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.mnt_papel() in ('direcao','escritorio'), false)
$$;

alter table public.mnt_jardins add column if not exists tipo_custo text not null default 'horas'
  check (tipo_custo in ('horas','contrato'));

-- avença mensal sem IVA, com histórico (uma linha por período)
create table public.mnt_avencas (
  id uuid primary key default gen_random_uuid(),
  jardim_id uuid not null references public.mnt_jardins(id) on delete cascade,
  valor_mensal numeric(10,2) not null check (valor_mensal >= 0),
  horas_ideais numeric(6,1),
  desde date not null,
  ate date,
  notas text,
  criado_em timestamptz not null default now(),
  check (ate is null or ate >= desde)
);
create index on public.mnt_avencas (jardim_id, desde);

-- custo de uma hora de trabalho por equipa, com histórico
create table public.mnt_custo_hora (
  id uuid primary key default gen_random_uuid(),
  equipa_id uuid not null references public.mnt_equipas(id) on delete cascade,
  valor numeric(8,2) not null check (valor >= 0),
  desde date not null,
  unique (equipa_id, desde)
);

-- contratos com custo de pessoal mensal (Templo, OGC, Monview)
create table public.mnt_contrato_mes (
  jardim_id uuid not null references public.mnt_jardins(id) on delete cascade,
  mes date not null check (extract(day from mes) = 1),
  faturado numeric(10,2),
  custo_pessoal numeric(10,2),
  notas text,
  primary key (jardim_id, mes)
);

alter table public.mnt_avencas enable row level security;
alter table public.mnt_custo_hora enable row level security;
alter table public.mnt_contrato_mes enable row level security;
create policy mnt_avencas_valores on public.mnt_avencas for all to authenticated using (public.mnt_ve_valores()) with check (public.mnt_ve_valores());
create policy mnt_custo_hora_valores on public.mnt_custo_hora for all to authenticated using (public.mnt_ve_valores()) with check (public.mnt_ve_valores());
create policy mnt_contrato_mes_valores on public.mnt_contrato_mes for all to authenticated using (public.mnt_ve_valores()) with check (public.mnt_ve_valores());

-- lucro por jardim e mês, como na Comparação: avença - horas x custo/hora da equipa
-- (contratos: faturado e custo de pessoal do mês). Meses futuros não entram.
create or replace function public.mnt_lucro(p_ano int)
returns table (jardim_id uuid, mes int, horas numeric, custo numeric, faturado numeric, tipo text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.mnt_ve_valores() then raise exception 'sem_permissao'; end if;
  return query
  with meses as (
    select m, make_date(p_ano, m, 1) as ini, (make_date(p_ano, m, 1) + interval '1 month')::date as fim
    from generate_series(1, 12) m
    where make_date(p_ano, m, 1) <= (now() at time zone 'Europe/Lisbon')::date
  ),
  horas_mes as (
    select r.jardim_id, extract(month from r.data)::int as m,
           sum(rp.horas) as h,
           sum(rp.horas * coalesce((select ch.valor from mnt_custo_hora ch
                                    where ch.equipa_id = r.equipa_id and ch.desde <= r.data
                                    order by ch.desde desc limit 1), 0)) as c
    from mnt_registos r join mnt_registo_pessoas rp on rp.registo_id = r.id
    where r.data >= make_date(p_ano, 1, 1) and r.data < make_date(p_ano + 1, 1, 1)
    group by 1, 2
  ),
  base as (
    select j.id as jid, j.tipo_custo, me.m, me.ini, me.fim
    from mnt_jardins j cross join meses me
    where exists (select 1 from mnt_avencas a where a.jardim_id = j.id and a.desde < me.fim and (a.ate is null or a.ate >= me.ini))
       or exists (select 1 from horas_mes hm where hm.jardim_id = j.id and hm.m = me.m)
       or exists (select 1 from mnt_contrato_mes cm where cm.jardim_id = j.id and cm.mes = me.ini)
  )
  select b.jid, b.m,
         coalesce(hm.h, 0)::numeric,
         (case when b.tipo_custo = 'contrato' then coalesce(cm.custo_pessoal, 0) else coalesce(hm.c, 0) end)::numeric,
         (case when b.tipo_custo = 'contrato' and cm.faturado is not null then cm.faturado
               else coalesce((select a.valor_mensal from mnt_avencas a
                              where a.jardim_id = b.jid and a.desde < b.fim and (a.ate is null or a.ate >= b.ini)
                              order by a.desde desc limit 1), 0) end)::numeric,
         b.tipo_custo
  from base b
  left join horas_mes hm on hm.jardim_id = b.jid and hm.m = b.m
  left join mnt_contrato_mes cm on cm.jardim_id = b.jid and cm.mes = b.ini;
end $$;
revoke all on function public.mnt_lucro(int) from public, anon;
grant execute on function public.mnt_lucro(int) to authenticated;
