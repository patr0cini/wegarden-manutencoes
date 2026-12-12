-- Indicações: pontuais (só num dia), até estarem feitas, ou recorrentes (em todas as visitas).

alter table public.mnt_indicacoes add column if not exists tipo text not null default 'ate_feita';
alter table public.mnt_indicacoes drop constraint if exists mnt_indicacoes_tipo_check;
alter table public.mnt_indicacoes add constraint mnt_indicacoes_tipo_check check (tipo in ('pontual','ate_feita','recorrente'));
alter table public.mnt_indicacoes add column if not exists ate date;  -- fim das recorrentes (opcional)

-- marcações das indicações recorrentes: uma linha por tarefa (ou pela indicação, sem checklist) em cada visita
create table if not exists public.mnt_indicacao_marcas (
  id uuid primary key default gen_random_uuid(),
  indicacao_id uuid not null references public.mnt_indicacoes(id) on delete cascade,
  tarefa_id uuid references public.mnt_indicacao_tarefas(id) on delete cascade,
  registo_id uuid references public.mnt_registos(id) on delete cascade,
  equipa_id uuid references public.mnt_equipas(id) on delete set null,
  data date not null default current_date,
  feita_em timestamptz not null default now()
);
create index if not exists mnt_indicacao_marcas_ind on public.mnt_indicacao_marcas (indicacao_id, data desc);
alter table public.mnt_indicacao_marcas enable row level security;
drop policy if exists mnt_indicacao_marcas_internos on public.mnt_indicacao_marcas;
create policy mnt_indicacao_marcas_internos on public.mnt_indicacao_marcas for all to authenticated
  using (public.mnt_papel() is not null) with check (public.mnt_papel() is not null);

-- as recorrentes nunca fecham sozinhas
create or replace function public.mnt_indicacao_fechar(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update mnt_indicacoes i set estado = 'concluida', concluida_em = now()
   where i.id = p_id and i.estado = 'aberta' and i.tipo <> 'recorrente'
     and ((exists (select 1 from mnt_indicacao_tarefas t where t.indicacao_id = i.id)
           and not exists (select 1 from mnt_indicacao_tarefas t where t.indicacao_id = i.id and t.feita_em is null))
          or (not exists (select 1 from mnt_indicacao_tarefas t where t.indicacao_id = i.id) and i.feita_em is not null));
end $$;
revoke all on function public.mnt_indicacao_fechar(uuid) from public, anon;

-- link da equipa: tipo, fim e só as indicações que ainda podem aparecer
create or replace function public.mnt_link_dados(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $function$
declare v_eq mnt_equipas;
begin
  select * into v_eq from mnt_equipas where link_token = p_token and link_ativo and ativa;
  if not found then raise exception 'link_invalido' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'equipa', jsonb_build_object('id', v_eq.id, 'nome', v_eq.nome, 'cor', v_eq.cor, 'chefe', v_eq.chefe, 'chefe_id', v_eq.chefe_id),
    'pessoas', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'equipa_id', p.equipa_id) order by (p.equipa_id = v_eq.id) desc, p.nome) from mnt_pessoas p where p.ativa), '[]'),
    'viaturas', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'nome', v.nome) order by v.nome) from mnt_viaturas v where v.ativa), '[]'),
    'jardins', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'nome', j.nome, 'morada', j.morada, 'plano_url', j.plano_url) order by j.nome) from mnt_jardins j where j.ativo), '[]'),
    'intervencoes', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'jardim_id', i.jardim_id, 'equipa_id', i.equipa_id, 'inicio', i.inicio, 'duracao_min', i.duracao_min, 'rrule', i.rrule, 'saltar_feriados', i.saltar_feriados, 'viatura_id', i.viatura_id, 'pessoas', i.pessoas, 'notas', i.notas, 'ativa', i.ativa)) from mnt_intervencoes i where i.ativa and (i.equipa_id = v_eq.id or exists (select 1 from mnt_excecoes e where e.intervencao_id = i.id and e.equipa_id = v_eq.id and e.data_original between current_date - 14 and current_date + 14))), '[]'),
    'excecoes', coalesce((select jsonb_agg(to_jsonb(e)) from mnt_excecoes e join mnt_intervencoes i on i.id = e.intervencao_id where e.data_original between current_date - 14 and current_date + 14 and (i.equipa_id = v_eq.id or e.equipa_id = v_eq.id)), '[]'),
    'feriados', coalesce((select jsonb_agg(f.data) from mnt_feriados f where f.data between current_date - 30 and current_date + 60), '[]'),
    'registos', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'jardim_id', r.jardim_id, 'intervencao_id', r.intervencao_id, 'data_prevista', r.data_prevista, 'data', r.data)) from mnt_registos r where r.equipa_id = v_eq.id and r.data >= current_date - 14), '[]'),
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

-- registo pelo link: recorrentes ficam marcadas nesta visita; as outras como antes
create or replace function public.mnt_link_registar(p_token text, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $function$
declare v_eq mnt_equipas; v_id uuid; v_p jsonb; v_jardim uuid; v_ind uuid; v_data date;
begin
  select * into v_eq from mnt_equipas where link_token = p_token and link_ativo and ativa;
  if not found then raise exception 'link_invalido' using errcode = 'P0001'; end if;
  v_jardim := (p->>'jardim_id')::uuid;
  v_data := (p->>'data')::date;
  if not exists (select 1 from mnt_jardins where id = v_jardim) then raise exception 'jardim_invalido' using errcode = 'P0001'; end if;
  if v_data > current_date + 1 or v_data < current_date - 14 then raise exception 'data_fora_do_prazo' using errcode = 'P0001'; end if;
  insert into mnt_registos (jardim_id, equipa_id, intervencao_id, data_prevista, data, hora_inicio, hora_fim, viatura_id, trabalhos, notas, origem)
  values (v_jardim, v_eq.id, nullif(p->>'intervencao_id','')::uuid, nullif(p->>'data_prevista','')::date, v_data,
          nullif(p->>'hora_inicio','')::time, nullif(p->>'hora_fim','')::time, nullif(p->>'viatura_id','')::uuid,
          coalesce(array(select jsonb_array_elements_text(p->'trabalhos')), '{}'), left(p->>'notas', 2000), 'link')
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
