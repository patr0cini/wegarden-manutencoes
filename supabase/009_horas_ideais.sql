-- Horas ideais das avenças sem valores, para os alertas do diretor de manutenções
create or replace function public.mnt_horas_ideais()
returns table (jardim_id uuid, horas_ideais numeric, desde date, ate date)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.mnt_papel() is null then raise exception 'sem_permissao'; end if;
  return query select a.jardim_id, a.horas_ideais, a.desde, a.ate from public.mnt_avencas a;
end $$;
revoke all on function public.mnt_horas_ideais() from public, anon;
grant execute on function public.mnt_horas_ideais() to authenticated;
