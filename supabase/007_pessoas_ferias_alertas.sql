-- Pessoas com mais do que uma equipa, férias e ausências, alertas tratados.

alter table public.mnt_pessoas add column if not exists equipas_extra uuid[] not null default '{}';
alter table public.mnt_pessoas add column if not exists telefone text;
alter table public.mnt_pessoas add column if not exists notas text;

create table if not exists public.mnt_ausencias (
  id uuid primary key default gen_random_uuid(),
  pessoa_id uuid not null references public.mnt_pessoas(id) on delete cascade,
  de date not null,
  ate date not null,
  tipo text not null default 'ferias' check (tipo in ('ferias','baixa','falta','formacao','outro')),
  notas text,
  criado_em timestamptz not null default now(),
  check (ate >= de)
);
create index if not exists mnt_ausencias_datas on public.mnt_ausencias (de, ate);
alter table public.mnt_ausencias enable row level security;
drop policy if exists mnt_ausencias_internos on public.mnt_ausencias;
create policy mnt_ausencias_internos on public.mnt_ausencias for all to authenticated
  using (public.mnt_papel() is not null) with check (public.mnt_papel() is not null);

-- alertas que o escritório já deu como tratados (a chave identifica o alerta)
create table if not exists public.mnt_alertas_tratados (
  chave text primary key,
  tratado_por text,
  tratado_em timestamptz not null default now()
);
alter table public.mnt_alertas_tratados enable row level security;
drop policy if exists mnt_alertas_tratados_internos on public.mnt_alertas_tratados;
create policy mnt_alertas_tratados_internos on public.mnt_alertas_tratados for all to authenticated
  using (public.mnt_papel() is not null) with check (public.mnt_papel() is not null);

-- link da equipa: pessoas com as equipas extra e ausências à volta de hoje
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
