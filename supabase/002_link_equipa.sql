-- Acesso dos chefes de equipa por link (sem conta). Só passa por estas funções.
create or replace function public.mnt_link_dados(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_eq mnt_equipas;
begin
  select * into v_eq from mnt_equipas where link_token = p_token and link_ativo and ativa;
  if not found then raise exception 'link_invalido' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'equipa', jsonb_build_object('id', v_eq.id, 'nome', v_eq.nome, 'cor', v_eq.cor, 'chefe', v_eq.chefe),
    'pessoas', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'equipa_id', p.equipa_id) order by (p.equipa_id = v_eq.id) desc, p.nome)
                from mnt_pessoas p where p.ativa), '[]'),
    'viaturas', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'nome', v.nome) order by v.nome) from mnt_viaturas v where v.ativa), '[]'),
    'jardins', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'nome', j.nome, 'morada', j.morada, 'plano_url', j.plano_url) order by j.nome) from mnt_jardins j where j.ativo), '[]'),
    'intervencoes', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'jardim_id', i.jardim_id, 'equipa_id', i.equipa_id, 'inicio', i.inicio, 'duracao_min', i.duracao_min,
                  'rrule', i.rrule, 'saltar_feriados', i.saltar_feriados, 'viatura_id', i.viatura_id, 'pessoas', i.pessoas, 'notas', i.notas, 'ativa', i.ativa))
                from mnt_intervencoes i
                where i.ativa and (i.equipa_id = v_eq.id
                   or exists (select 1 from mnt_excecoes e where e.intervencao_id = i.id and e.equipa_id = v_eq.id and e.data_original between current_date - 14 and current_date + 14))), '[]'),
    'excecoes', coalesce((select jsonb_agg(to_jsonb(e)) from mnt_excecoes e
                join mnt_intervencoes i on i.id = e.intervencao_id
                where e.data_original between current_date - 14 and current_date + 14
                  and (i.equipa_id = v_eq.id or e.equipa_id = v_eq.id)), '[]'),
    'feriados', coalesce((select jsonb_agg(f.data) from mnt_feriados f where f.data between current_date - 30 and current_date + 60), '[]'),
    'registos', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'jardim_id', r.jardim_id, 'intervencao_id', r.intervencao_id, 'data_prevista', r.data_prevista, 'data', r.data))
                from mnt_registos r where r.equipa_id = v_eq.id and r.data >= current_date - 14), '[]')
  );
end $$;

create or replace function public.mnt_link_registar(p_token text, p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_eq mnt_equipas; v_id uuid; v_p jsonb;
begin
  select * into v_eq from mnt_equipas where link_token = p_token and link_ativo and ativa;
  if not found then raise exception 'link_invalido' using errcode = 'P0001'; end if;
  if not exists (select 1 from mnt_jardins where id = (p->>'jardim_id')::uuid) then
    raise exception 'jardim_invalido' using errcode = 'P0001';
  end if;
  if (p->>'data')::date > current_date + 1 or (p->>'data')::date < current_date - 14 then
    raise exception 'data_fora_do_prazo' using errcode = 'P0001';
  end if;
  insert into mnt_registos (jardim_id, equipa_id, intervencao_id, data_prevista, data, hora_inicio, hora_fim, viatura_id, trabalhos, notas, origem)
  values ((p->>'jardim_id')::uuid, v_eq.id, nullif(p->>'intervencao_id','')::uuid, nullif(p->>'data_prevista','')::date, (p->>'data')::date,
          nullif(p->>'hora_inicio','')::time, nullif(p->>'hora_fim','')::time, nullif(p->>'viatura_id','')::uuid,
          coalesce(array(select jsonb_array_elements_text(p->'trabalhos')), '{}'), left(p->>'notas', 2000), 'link')
  returning id into v_id;
  for v_p in select * from jsonb_array_elements(coalesce(p->'pessoas','[]')) loop
    insert into mnt_registo_pessoas (registo_id, pessoa_id, nome_livre, horas)
    values (v_id, nullif(v_p->>'pessoa_id','')::uuid, nullif(left(v_p->>'nome_livre',80),''), least(greatest(coalesce((v_p->>'horas')::numeric,0),0),16));
  end loop;
  return v_id;
end $$;

revoke all on function public.mnt_link_dados(text) from public;
revoke all on function public.mnt_link_registar(text, jsonb) from public;
grant execute on function public.mnt_link_dados(text) to anon, authenticated;
grant execute on function public.mnt_link_registar(text, jsonb) to anon, authenticated;

create or replace function public.mnt_novo_link(p_equipa uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if public.mnt_papel() is null then raise exception 'sem_permissao'; end if;
  v := encode(extensions.gen_random_bytes(18),'hex');
  update mnt_equipas set link_token = v, link_ativo = true where id = p_equipa;
  return v;
end $$;
revoke all on function public.mnt_novo_link(uuid) from public, anon;
grant execute on function public.mnt_novo_link(uuid) to authenticated;
revoke all on function public.mnt_entrar() from public, anon;
grant execute on function public.mnt_entrar() to authenticated;

insert into public.mnt_feriados (data, nome) values
('2026-12-08','Imaculada Conceição'),('2026-12-25','Natal'),
('2027-01-01','Ano Novo'),('2027-03-26','Sexta-feira Santa'),('2027-03-28','Páscoa'),('2027-04-25','Dia da Liberdade'),
('2027-05-01','Dia do Trabalhador'),('2027-05-27','Corpo de Deus'),('2027-06-10','Dia de Portugal'),('2027-06-13','Santo António (Lisboa)'),
('2027-08-15','Assunção de Nossa Senhora'),('2027-10-05','Implantação da República'),('2027-11-01','Todos os Santos'),
('2027-12-01','Restauração da Independência'),('2027-12-08','Imaculada Conceição'),('2027-12-25','Natal')
on conflict do nothing;

-- Usada pelo GitHub Actions para o projeto gratuito não pausar
create or replace function public.mnt_ping() returns int
language sql stable security definer set search_path = public as $$ select count(*)::int from mnt_equipas $$;
revoke all on function public.mnt_ping() from public;
grant execute on function public.mnt_ping() to anon;
