-- Melhorias de dezembro: concelho e coordenadas dos jardins, fotografias dos registos, custos extra,
-- histórico de alterações, avaliações do diretor de manutenções, plano anual e presenças pelo link.

-- ---------- jardins e feriados ----------
alter table public.mnt_jardins add column if not exists concelho text;
alter table public.mnt_jardins add column if not exists lat double precision;
alter table public.mnt_jardins add column if not exists lng double precision;
alter table public.mnt_feriados add column if not exists concelho text;  -- vazio = nacional
update public.mnt_feriados set concelho = 'Lisboa' where nome ilike '%(Lisboa)%';
update public.mnt_feriados set concelho = 'Mafra' where nome ilike '%(Mafra)%';
update public.mnt_feriados set concelho = 'Torres Vedras' where nome ilike '%(Torres Vedras)%';

-- ---------- fotografias dos registos (tiradas pelo chefe no link) ----------
alter table public.mnt_registos add column if not exists fotos text[] not null default '{}';

-- a pasta de cada equipa é o sha256 do token do link: o endereço da fotografia não revela o link
create or replace function public.mnt_pasta_equipa(p_pasta text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from mnt_equipas e where e.ativa and e.link_ativo
                 and encode(extensions.digest(e.link_token, 'sha256'), 'hex') = p_pasta);
$$;
grant execute on function public.mnt_pasta_equipa(text) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('registos', 'registos', true, 6291456, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 6291456, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
drop policy if exists mnt_registos_fotos_link on storage.objects;
create policy mnt_registos_fotos_link on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'registos' and public.mnt_pasta_equipa((storage.foldername(name))[1]));
drop policy if exists mnt_registos_fotos_ler on storage.objects;
create policy mnt_registos_fotos_ler on storage.objects for select to authenticated
  using (bucket_id = 'registos' and public.mnt_papel() is not null);
drop policy if exists mnt_registos_fotos_apagar on storage.objects;
create policy mnt_registos_fotos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'registos' and public.mnt_papel() is not null);
drop policy if exists mnt_registos_fotos_escritorio on storage.objects;
create policy mnt_registos_fotos_escritorio on storage.objects for insert to authenticated
  with check (bucket_id = 'registos' and public.mnt_papel() is not null);

-- ---------- custos extra: materiais, deslocações ----------
create table if not exists public.mnt_custos (
  id uuid primary key default gen_random_uuid(),
  jardim_id uuid not null references public.mnt_jardins(id) on delete cascade,
  registo_id uuid references public.mnt_registos(id) on delete set null,
  data date not null,
  tipo text not null default 'material' check (tipo in ('material','deslocacao','subempreitada','outro')),
  descricao text not null,
  quantidade numeric,
  valor numeric not null,             -- total, sem IVA
  criado_em timestamptz not null default now()
);
create index if not exists mnt_custos_jardim on public.mnt_custos (jardim_id, data);
alter table public.mnt_custos enable row level security;
drop policy if exists mnt_custos_valores on public.mnt_custos;
create policy mnt_custos_valores on public.mnt_custos for all to authenticated
  using (public.mnt_ve_valores()) with check (public.mnt_ve_valores());

-- lucro: passa a devolver os custos extra do mês em separado
drop function if exists public.mnt_lucro(integer);
create function public.mnt_lucro(p_ano integer)
returns table(jardim_id uuid, mes integer, horas numeric, custo numeric, faturado numeric, tipo text, extra numeric)
language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not public.mnt_ve_valores() then raise exception 'sem_permissao'; end if;
  return query
  with meses as (
    select m, make_date(p_ano, m, 1) as ini, (make_date(p_ano, m, 1) + interval '1 month')::date as fim
    from generate_series(1, 12) m where make_date(p_ano, m, 1) <= (now() at time zone 'Europe/Lisbon')::date
  ), horas_mes as (
    select r.jardim_id, extract(month from r.data)::int as m, sum(rp.horas) as h,
           sum(rp.horas * coalesce((select ch.valor from mnt_custo_hora ch where ch.equipa_id = r.equipa_id and ch.desde <= r.data order by ch.desde desc limit 1), 0)) as c
    from mnt_registos r join mnt_registo_pessoas rp on rp.registo_id = r.id
    where r.data >= make_date(p_ano, 1, 1) and r.data < make_date(p_ano + 1, 1, 1) group by 1, 2
  ), extra_mes as (
    select x.jardim_id, extract(month from x.data)::int as m, sum(x.valor) as v
    from mnt_custos x where x.data >= make_date(p_ano, 1, 1) and x.data < make_date(p_ano + 1, 1, 1) group by 1, 2
  ), base as (
    select j.id as jid, j.tipo_custo, me.m, me.ini, me.fim from mnt_jardins j cross join meses me
    where exists (select 1 from mnt_avencas a where a.jardim_id = j.id and a.desde < me.fim and (a.ate is null or a.ate >= me.ini))
       or exists (select 1 from horas_mes hm where hm.jardim_id = j.id and hm.m = me.m)
       or exists (select 1 from mnt_contrato_mes cm where cm.jardim_id = j.id and cm.mes = me.ini)
       or exists (select 1 from extra_mes em where em.jardim_id = j.id and em.m = me.m)
  )
  select b.jid, b.m, coalesce(hm.h, 0)::numeric,
         (case when b.tipo_custo = 'contrato' then coalesce(cm.custo_pessoal, 0) else coalesce(hm.c, 0) end)::numeric,
         (case when b.tipo_custo = 'contrato' and cm.faturado is not null then cm.faturado
               else coalesce((select a.valor_mensal from mnt_avencas a where a.jardim_id = b.jid and a.desde < b.fim and (a.ate is null or a.ate >= b.ini) order by a.desde desc limit 1), 0) end)::numeric,
         b.tipo_custo, coalesce(em.v, 0)::numeric
  from base b
  left join horas_mes hm on hm.jardim_id = b.jid and hm.m = b.m
  left join mnt_contrato_mes cm on cm.jardim_id = b.jid and cm.mes = b.ini
  left join extra_mes em on em.jardim_id = b.jid and em.m = b.m;
end $function$;
grant execute on function public.mnt_lucro(integer) to authenticated;

-- ---------- histórico de alterações ----------
create table if not exists public.mnt_historico (
  id bigint generated always as identity primary key,
  tabela text not null,
  linha_id text,
  acao text not null,
  jardim_id uuid,
  antes jsonb,
  depois jsonb,
  por text,
  em timestamptz not null default now()
);
create index if not exists mnt_historico_jardim on public.mnt_historico (jardim_id, em desc);
create index if not exists mnt_historico_em on public.mnt_historico (em desc);
alter table public.mnt_historico enable row level security;
drop policy if exists mnt_historico_ler on public.mnt_historico;
create policy mnt_historico_ler on public.mnt_historico for select to authenticated
  using (public.mnt_papel() is not null and (public.mnt_ve_valores() or tabela not in ('mnt_avencas','mnt_custo_hora','mnt_custos','mnt_contrato_mes')));

create or replace function public.mnt_registar_historico() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_antes jsonb; v_depois jsonb; v_jardim uuid; v_por text; v_linha jsonb;
begin
  v_antes := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_depois := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  if tg_op = 'UPDATE' and (v_antes - 'atualizado_em') = (v_depois - 'atualizado_em') then return new; end if;
  v_linha := coalesce(v_depois, v_antes);
  v_jardim := nullif(v_linha->>'jardim_id', '')::uuid;
  if tg_table_name = 'mnt_jardins' then v_jardim := (v_linha->>'id')::uuid; end if;
  if v_jardim is null and tg_table_name = 'mnt_excecoes' then
    select jardim_id into v_jardim from mnt_intervencoes where id = (v_linha->>'intervencao_id')::uuid;
  end if;
  v_por := nullif(coalesce(auth.jwt()->>'email', ''), '');
  if v_por is null then
    v_por := case when v_linha->>'origem' = 'link' or tg_table_name = 'mnt_registos'
                  then 'Link da equipa ' || coalesce((select nome from mnt_equipas where id = (v_linha->>'equipa_id')::uuid), '')
                  else 'sistema' end;
  end if;
  insert into mnt_historico (tabela, linha_id, acao, jardim_id, antes, depois, por)
  values (tg_table_name, v_linha->>'id', lower(tg_op), v_jardim, v_antes, v_depois, v_por);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['mnt_intervencoes','mnt_excecoes','mnt_avencas','mnt_registos','mnt_jardins','mnt_custo_hora','mnt_custos'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_historico', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.mnt_registar_historico()', t || '_historico', t);
  end loop;
end $$;

-- ---------- avaliações do jardim (diretor de manutenções) ----------
create table if not exists public.mnt_avaliacoes (
  id uuid primary key default gen_random_uuid(),
  jardim_id uuid not null references public.mnt_jardins(id) on delete cascade,
  data date not null default current_date,
  autor_id uuid default auth.uid(),
  autor_nome text,
  limpeza smallint check (limpeza between 1 and 5),
  relvado smallint check (relvado between 1 and 5),
  plantas smallint check (plantas between 1 and 5),
  flores smallint check (flores between 1 and 5),
  arvores smallint check (arvores between 1 and 5),
  sem_rega boolean not null default false,
  rega_tubagens boolean,
  rega_aspersores boolean,
  rega_cobertura boolean,
  rega_programacao boolean,
  observacoes text,
  acoes text,
  contactou_cliente boolean,
  feedback_cliente text,
  fotos text[] not null default '{}',
  indicacao_id uuid references public.mnt_indicacoes(id) on delete set null,
  criado_em timestamptz not null default now()
);
create index if not exists mnt_avaliacoes_jardim on public.mnt_avaliacoes (jardim_id, data desc);
alter table public.mnt_avaliacoes enable row level security;
drop policy if exists mnt_avaliacoes_internos on public.mnt_avaliacoes;
create policy mnt_avaliacoes_internos on public.mnt_avaliacoes for all to authenticated
  using (public.mnt_papel() is not null) with check (public.mnt_papel() is not null);

-- ---------- plano anual: tarefas sazonais que viram indicações ----------
create table if not exists public.mnt_plano_anual (
  id uuid primary key default gen_random_uuid(),
  jardim_id uuid not null references public.mnt_jardins(id) on delete cascade,
  mes smallint not null check (mes between 1 and 12),
  dia smallint not null default 1 check (dia between 1 and 28),
  titulo text not null,
  texto text,
  tarefas text[] not null default '{}',
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
create table if not exists public.mnt_plano_gerado (
  plano_id uuid not null references public.mnt_plano_anual(id) on delete cascade,
  ano int not null,
  indicacao_id uuid references public.mnt_indicacoes(id) on delete set null,
  primary key (plano_id, ano)
);
alter table public.mnt_plano_anual enable row level security;
alter table public.mnt_plano_gerado enable row level security;
drop policy if exists mnt_plano_anual_internos on public.mnt_plano_anual;
create policy mnt_plano_anual_internos on public.mnt_plano_anual for all to authenticated
  using (public.mnt_papel() is not null) with check (public.mnt_papel() is not null);
drop policy if exists mnt_plano_gerado_internos on public.mnt_plano_gerado;
create policy mnt_plano_gerado_internos on public.mnt_plano_gerado for select to authenticated using (public.mnt_papel() is not null);

-- cria, uma vez por ano, a indicação de cada tarefa do plano quando chega a sua data (corre todos os dias)
create or replace function public.mnt_gerar_plano_anual() returns integer
language plpgsql security definer set search_path = public as $$
declare v_hoje date := (now() at time zone 'Europe/Lisbon')::date; r record; v_ind uuid; n int := 0; v_data date;
begin
  for r in select * from mnt_plano_anual p where p.ativo loop
    v_data := make_date(extract(year from v_hoje)::int, r.mes, r.dia);
    if v_data > v_hoje + 7 or v_data < v_hoje - 45 then continue; end if;   -- mostra uma semana antes
    if exists (select 1 from mnt_plano_gerado g where g.plano_id = r.id and g.ano = extract(year from v_data)::int) then continue; end if;
    insert into mnt_indicacoes (jardim_id, tipo, titulo, texto, a_partir_de, autor_nome)
    values (r.jardim_id, 'ate_feita', r.titulo, r.texto, v_data, 'Plano anual') returning id into v_ind;
    insert into mnt_indicacao_tarefas (indicacao_id, ordem, texto)
    select v_ind, ord, t from unnest(r.tarefas) with ordinality as x(t, ord) where trim(t) <> '';
    insert into mnt_plano_gerado (plano_id, ano, indicacao_id) values (r.id, extract(year from v_data)::int, v_ind);
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function public.mnt_gerar_plano_anual() to anon, authenticated;

-- ---------- presenças pelo link: "Cheguei" e "Saí" ----------
create table if not exists public.mnt_presencas (
  id uuid primary key default gen_random_uuid(),
  equipa_id uuid not null references public.mnt_equipas(id) on delete cascade,
  jardim_id uuid not null references public.mnt_jardins(id) on delete cascade,
  data date not null,
  tipo text not null check (tipo in ('chegada','saida')),
  em timestamptz not null default now(),
  lat double precision,
  lng double precision,
  precisao_m numeric,
  distancia_m numeric
);
create index if not exists mnt_presencas_dia on public.mnt_presencas (data, equipa_id);
alter table public.mnt_presencas enable row level security;
drop policy if exists mnt_presencas_internos on public.mnt_presencas;
create policy mnt_presencas_internos on public.mnt_presencas for select to authenticated using (public.mnt_papel() is not null);

create or replace function public.mnt_link_presenca(p_token text, p_jardim uuid, p_tipo text, p_lat double precision, p_lng double precision, p_precisao numeric, p_em timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_eq mnt_equipas; v_j mnt_jardins; v_dist numeric; v_em timestamptz;
begin
  select * into v_eq from mnt_equipas where link_token = p_token and link_ativo and ativa;
  if not found then raise exception 'link_invalido' using errcode = 'P0001'; end if;
  select * into v_j from mnt_jardins where id = p_jardim;
  if not found then raise exception 'jardim_invalido' using errcode = 'P0001'; end if;
  if p_tipo not in ('chegada','saida') then raise exception 'tipo_invalido' using errcode = 'P0001'; end if;
  -- a hora é a do servidor; se veio da fila sem rede, aceita a do telemóvel até 12 h para trás
  v_em := case when p_em is not null and p_em between now() - interval '12 hours' and now() then p_em else now() end;
  if v_j.lat is not null and p_lat is not null then
    v_dist := round((6371000 * 2 * asin(sqrt(power(sin(radians(p_lat - v_j.lat) / 2), 2)
              + cos(radians(v_j.lat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - v_j.lng) / 2), 2))))::numeric);
  end if;
  insert into mnt_presencas (equipa_id, jardim_id, data, tipo, em, lat, lng, precisao_m, distancia_m)
  values (v_eq.id, p_jardim, (v_em at time zone 'Europe/Lisbon')::date, p_tipo, v_em, p_lat, p_lng, p_precisao, v_dist);
  return jsonb_build_object('em', v_em, 'distancia_m', v_dist);
end $$;
grant execute on function public.mnt_link_presenca(text, uuid, text, double precision, double precision, numeric, timestamptz) to anon, authenticated;

-- ---------- link da equipa: presenças do dia e fotografias no registo ----------
create or replace function public.mnt_link_dados(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $function$
declare v_eq mnt_equipas;
begin
  select * into v_eq from mnt_equipas where link_token = p_token and link_ativo and ativa;
  if not found then raise exception 'link_invalido' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'equipa', jsonb_build_object('id', v_eq.id, 'nome', v_eq.nome, 'cor', v_eq.cor, 'chefe', v_eq.chefe, 'chefe_id', v_eq.chefe_id),
    'pessoas', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'equipa_id', p.equipa_id, 'equipas_extra', p.equipas_extra)
                         order by (p.equipa_id = v_eq.id or v_eq.id = any(p.equipas_extra)) desc, p.nome) from mnt_pessoas p where p.ativa), '[]'),
    'viaturas', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'nome', v.nome) order by v.nome) from mnt_viaturas v where v.ativa), '[]'),
    'jardins', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'nome', j.nome, 'morada', j.morada, 'plano_url', j.plano_url) order by j.nome) from mnt_jardins j where j.ativo), '[]'),
    'intervencoes', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'jardim_id', i.jardim_id, 'equipa_id', i.equipa_id, 'inicio', i.inicio, 'duracao_min', i.duracao_min, 'rrule', i.rrule, 'saltar_feriados', i.saltar_feriados, 'viatura_id', i.viatura_id, 'pessoas', i.pessoas, 'notas', i.notas, 'ativa', i.ativa)) from mnt_intervencoes i where i.ativa and (i.equipa_id = v_eq.id or exists (select 1 from mnt_excecoes e where e.intervencao_id = i.id and e.equipa_id = v_eq.id and e.data_original between current_date - 14 and current_date + 14))), '[]'),
    'excecoes', coalesce((select jsonb_agg(to_jsonb(e)) from mnt_excecoes e join mnt_intervencoes i on i.id = e.intervencao_id where e.data_original between current_date - 14 and current_date + 14 and (i.equipa_id = v_eq.id or e.equipa_id = v_eq.id)), '[]'),
    'feriados', coalesce((select jsonb_agg(f.data) from mnt_feriados f where f.data between current_date - 30 and current_date + 60), '[]'),
    'registos', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'jardim_id', r.jardim_id, 'intervencao_id', r.intervencao_id, 'data_prevista', r.data_prevista, 'data', r.data)) from mnt_registos r where r.equipa_id = v_eq.id and r.data >= current_date - 14), '[]'),
    'presencas', coalesce((select jsonb_agg(jsonb_build_object('jardim_id', x.jardim_id, 'data', x.data, 'tipo', x.tipo, 'em', x.em, 'distancia_m', x.distancia_m) order by x.em)
                           from mnt_presencas x where x.equipa_id = v_eq.id and x.data >= current_date - 1), '[]'),
    'ausencias', coalesce((select jsonb_agg(jsonb_build_object('pessoa_id', a.pessoa_id, 'de', a.de, 'ate', a.ate))
                           from mnt_ausencias a where a.ate >= current_date - 14 and a.de <= current_date + 14), '[]'),
    'indicacoes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'jardim_id', i.jardim_id, 'tipo', i.tipo, 'titulo', i.titulo, 'texto', i.texto, 'fotos', i.fotos,
        'a_partir_de', i.a_partir_de, 'ate', i.ate, 'autor_nome', i.autor_nome, 'criado_em', i.criado_em,
        'tarefas', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'texto', t.texto,
                     'feita_em', case when i.tipo = 'recorrente' then null else t.feita_em end) order by t.ordem)
                   from mnt_indicacao_tarefas t where t.indicacao_id = i.id), '[]'))
        order by i.criado_em)
      from mnt_indicacoes i
      where i.estado = 'aberta'
        and (i.tipo <> 'pontual' or i.a_partir_de >= current_date - 14)
        and (i.tipo <> 'recorrente' or i.ate is null or i.ate >= current_date - 14)), '[]')
  );
end $function$;

create or replace function public.mnt_link_registar(p_token text, p jsonb) returns uuid
language plpgsql security definer set search_path = public, extensions as $function$
declare v_eq mnt_equipas; v_id uuid; v_p jsonb; v_jardim uuid; v_ind uuid; v_data date;
begin
  select * into v_eq from mnt_equipas where link_token = p_token and link_ativo and ativa;
  if not found then raise exception 'link_invalido' using errcode = 'P0001'; end if;
  v_jardim := (p->>'jardim_id')::uuid;
  v_data := (p->>'data')::date;
  if not exists (select 1 from mnt_jardins where id = v_jardim) then raise exception 'jardim_invalido' using errcode = 'P0001'; end if;
  if v_data > current_date + 1 or v_data < current_date - 14 then raise exception 'data_fora_do_prazo' using errcode = 'P0001'; end if;
  insert into mnt_registos (jardim_id, equipa_id, intervencao_id, data_prevista, data, hora_inicio, hora_fim, viatura_id, trabalhos, notas, origem, fotos)
  values (v_jardim, v_eq.id, nullif(p->>'intervencao_id','')::uuid, nullif(p->>'data_prevista','')::date, v_data,
          nullif(p->>'hora_inicio','')::time, nullif(p->>'hora_fim','')::time, nullif(p->>'viatura_id','')::uuid,
          coalesce(array(select jsonb_array_elements_text(p->'trabalhos')), '{}'), left(p->>'notas', 2000), 'link',
          coalesce(array(select f from jsonb_array_elements_text(coalesce(p->'fotos','[]')) f
                         where f like encode(extensions.digest(p_token, 'sha256'), 'hex') || '/%' limit 12), '{}'))
  returning id into v_id;
  for v_p in select * from jsonb_array_elements(coalesce(p->'pessoas','[]')) loop
    insert into mnt_registo_pessoas (registo_id, pessoa_id, nome_livre, horas)
    values (v_id, nullif(v_p->>'pessoa_id','')::uuid, nullif(left(v_p->>'nome_livre',80),''), least(greatest(coalesce((v_p->>'horas')::numeric,0),0),16));
  end loop;
  -- recorrentes: uma marcação por tarefa feita nesta visita
  insert into mnt_indicacao_marcas (indicacao_id, tarefa_id, registo_id, equipa_id, data)
  select t.indicacao_id, t.id, v_id, v_eq.id, v_data
    from mnt_indicacao_tarefas t join mnt_indicacoes i on i.id = t.indicacao_id
   where i.jardim_id = v_jardim and i.estado = 'aberta' and i.tipo = 'recorrente'
     and t.id in (select (x)::uuid from jsonb_array_elements_text(coalesce(p->'tarefas','[]')) x);
  insert into mnt_indicacao_marcas (indicacao_id, tarefa_id, registo_id, equipa_id, data)
  select i.id, null, v_id, v_eq.id, v_data from mnt_indicacoes i
   where i.jardim_id = v_jardim and i.estado = 'aberta' and i.tipo = 'recorrente'
     and i.id in (select (x)::uuid from jsonb_array_elements_text(coalesce(p->'indicacoes_feitas','[]')) x);
  -- pontuais e até estarem feitas
  update mnt_indicacao_tarefas t set feita_em = now(), registo_id = v_id, equipa_id = v_eq.id
   from mnt_indicacoes i
   where t.indicacao_id = i.id and i.jardim_id = v_jardim and i.estado = 'aberta' and i.tipo <> 'recorrente' and t.feita_em is null
     and t.id in (select (x)::uuid from jsonb_array_elements_text(coalesce(p->'tarefas','[]')) x);
  update mnt_indicacoes i set feita_em = now(), feita_registo_id = v_id
   where i.jardim_id = v_jardim and i.estado = 'aberta' and i.tipo <> 'recorrente' and i.feita_em is null
     and i.id in (select (x)::uuid from jsonb_array_elements_text(coalesce(p->'indicacoes_feitas','[]')) x);
  for v_ind in select id from mnt_indicacoes where jardim_id = v_jardim and estado = 'aberta' and tipo <> 'recorrente' loop
    perform mnt_indicacao_fechar(v_ind);
  end loop;
  return v_id;
end $function$;
