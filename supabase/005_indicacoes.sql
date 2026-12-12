-- Indicações do diretor de manutenções para as equipas: texto, fotografias e checklist.

create table if not exists public.mnt_indicacoes (
  id uuid primary key default gen_random_uuid(),
  jardim_id uuid not null references public.mnt_jardins(id) on delete cascade,
  titulo text not null,
  texto text,
  fotos text[] not null default '{}',          -- caminhos no bucket "indicacoes"
  a_partir_de date not null default current_date,
  estado text not null default 'aberta' check (estado in ('aberta','concluida','cancelada')),
  feita_em timestamptz,                          -- só para indicações sem checklist
  feita_registo_id uuid references public.mnt_registos(id) on delete set null,
  autor_id uuid default auth.uid(),
  autor_nome text,
  criado_em timestamptz not null default now(),
  concluida_em timestamptz
);
create index if not exists mnt_indicacoes_jardim on public.mnt_indicacoes (jardim_id, estado);

create table if not exists public.mnt_indicacao_tarefas (
  id uuid primary key default gen_random_uuid(),
  indicacao_id uuid not null references public.mnt_indicacoes(id) on delete cascade,
  ordem int not null default 0,
  texto text not null,
  feita_em timestamptz,
  registo_id uuid references public.mnt_registos(id) on delete set null,
  equipa_id uuid references public.mnt_equipas(id) on delete set null
);
create index if not exists mnt_indicacao_tarefas_ind on public.mnt_indicacao_tarefas (indicacao_id, ordem);

alter table public.mnt_indicacoes enable row level security;
alter table public.mnt_indicacao_tarefas enable row level security;
drop policy if exists mnt_indicacoes_internos on public.mnt_indicacoes;
create policy mnt_indicacoes_internos on public.mnt_indicacoes for all to authenticated
  using (public.mnt_papel() is not null) with check (public.mnt_papel() is not null);
drop policy if exists mnt_indicacao_tarefas_internos on public.mnt_indicacao_tarefas;
create policy mnt_indicacao_tarefas_internos on public.mnt_indicacao_tarefas for all to authenticated
  using (public.mnt_papel() is not null) with check (public.mnt_papel() is not null);

-- fotografias: bucket com leitura pelo endereço (nomes aleatórios), escrita só para quem tem perfil
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('indicacoes', 'indicacoes', true, 8388608, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 8388608, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
drop policy if exists mnt_fotos_inserir on storage.objects;
create policy mnt_fotos_inserir on storage.objects for insert to authenticated
  with check (bucket_id = 'indicacoes' and public.mnt_papel() is not null);
-- apagar no storage exige também poder ler o objeto
drop policy if exists mnt_fotos_ler on storage.objects;
create policy mnt_fotos_ler on storage.objects for select to authenticated
  using (bucket_id = 'indicacoes' and public.mnt_papel() is not null);
drop policy if exists mnt_fotos_apagar on storage.objects;
create policy mnt_fotos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'indicacoes' and public.mnt_papel() is not null);

-- fecha a indicação quando todas as tarefas estão feitas
create or replace function public.mnt_indicacao_fechar(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update mnt_indicacoes i set estado = 'concluida', concluida_em = now()
   where i.id = p_id and i.estado = 'aberta'
     and ((exists (select 1 from mnt_indicacao_tarefas t where t.indicacao_id = i.id)
           and not exists (select 1 from mnt_indicacao_tarefas t where t.indicacao_id = i.id and t.feita_em is null))
          or (not exists (select 1 from mnt_indicacao_tarefas t where t.indicacao_id = i.id) and i.feita_em is not null));
end $$;
revoke all on function public.mnt_indicacao_fechar(uuid) from public, anon;

-- link da equipa: passa a receber as indicações abertas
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
        'id', i.id, 'jardim_id', i.jardim_id, 'titulo', i.titulo, 'texto', i.texto, 'fotos', i.fotos, 'a_partir_de', i.a_partir_de,
        'autor_nome', i.autor_nome, 'criado_em', i.criado_em,
        'tarefas', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'texto', t.texto, 'feita_em', t.feita_em) order by t.ordem) from mnt_indicacao_tarefas t where t.indicacao_id = i.id), '[]'))
        order by i.criado_em)
      from mnt_indicacoes i where i.estado = 'aberta'), '[]')
  );
end $function$;

-- registo pelo link: marca também as tarefas feitas e as indicações cumpridas
create or replace function public.mnt_link_registar(p_token text, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $function$
declare v_eq mnt_equipas; v_id uuid; v_p jsonb; v_jardim uuid; v_ind uuid;
begin
  select * into v_eq from mnt_equipas where link_token = p_token and link_ativo and ativa;
  if not found then raise exception 'link_invalido' using errcode = 'P0001'; end if;
  v_jardim := (p->>'jardim_id')::uuid;
  if not exists (select 1 from mnt_jardins where id = v_jardim) then raise exception 'jardim_invalido' using errcode = 'P0001'; end if;
  if (p->>'data')::date > current_date + 1 or (p->>'data')::date < current_date - 14 then raise exception 'data_fora_do_prazo' using errcode = 'P0001'; end if;
  insert into mnt_registos (jardim_id, equipa_id, intervencao_id, data_prevista, data, hora_inicio, hora_fim, viatura_id, trabalhos, notas, origem)
  values (v_jardim, v_eq.id, nullif(p->>'intervencao_id','')::uuid, nullif(p->>'data_prevista','')::date, (p->>'data')::date,
          nullif(p->>'hora_inicio','')::time, nullif(p->>'hora_fim','')::time, nullif(p->>'viatura_id','')::uuid,
          coalesce(array(select jsonb_array_elements_text(p->'trabalhos')), '{}'), left(p->>'notas', 2000), 'link')
  returning id into v_id;
  for v_p in select * from jsonb_array_elements(coalesce(p->'pessoas','[]')) loop
    insert into mnt_registo_pessoas (registo_id, pessoa_id, nome_livre, horas)
    values (v_id, nullif(v_p->>'pessoa_id','')::uuid, nullif(left(v_p->>'nome_livre',80),''), least(greatest(coalesce((v_p->>'horas')::numeric,0),0),16));
  end loop;
  -- tarefas da checklist marcadas como feitas (só de indicações abertas deste jardim)
  update mnt_indicacao_tarefas t set feita_em = now(), registo_id = v_id, equipa_id = v_eq.id
   from mnt_indicacoes i
   where t.indicacao_id = i.id and i.jardim_id = v_jardim and i.estado = 'aberta' and t.feita_em is null
     and t.id in (select (x)::uuid from jsonb_array_elements_text(coalesce(p->'tarefas','[]')) x);
  -- indicações sem checklist dadas como cumpridas
  update mnt_indicacoes i set feita_em = now(), feita_registo_id = v_id
   where i.jardim_id = v_jardim and i.estado = 'aberta' and i.feita_em is null
     and i.id in (select (x)::uuid from jsonb_array_elements_text(coalesce(p->'indicacoes_feitas','[]')) x);
  for v_ind in select id from mnt_indicacoes where jardim_id = v_jardim and estado = 'aberta' loop
    perform mnt_indicacao_fechar(v_ind);
  end loop;
  return v_id;
end $function$;
