-- VitallCam: reforço de segurança do Supabase (depois do login e do fechamento).
--
-- Pode rodar a qualquer hora, antes ou depois do deploy, e mais de uma vez.
-- Tudo roda numa transação: se der erro no meio, nada muda.
--
-- O que faz:
--  1. Limite de tentativas de login sem brecha: a tentativa é contada ANTES de
--     conferir a senha, numa operação só. Antes, quem mandasse muitos pedidos
--     ao mesmo tempo passava todos antes do primeiro erro ser contado.
--  2. Regras de arquivos (Storage) que valiam para qualquer conta logada do
--     Supabase Auth saem. Fica só a regra da VitallCam (emissor "vitallcam").
--  3. Funções que rodam com poder de dono (SECURITY DEFINER) e que o app não
--     usa deixam de poder ser chamadas por conta logada.
--  4. Views materializadas e tabelas externas (sem regra de acesso própria)
--     deixam de abrir para conta logada.
--  5. Tabela criada no futuro já nasce com RLS e com a regra da VitallCam, sem
--     precisar lembrar de rodar nada (se o Supabase deixar criar o gatilho).
--  6. No fim, uma conferência do que ainda ficou aberto para conta logada que
--     não seja a da VitallCam.

begin;

-- 1) Limite de tentativas atômico ------------------------------------------

-- Conta esta tentativa como erro já na entrada. Devolve a espera (0 = pode
-- tentar) e o id da tentativa, que vira "certa" em vc_tentativa_certa.
create or replace function public.vc_tentar_login(p_ip text, p_por_ip integer, p_global integer, p_janela_min integer)
returns json
language plpgsql
set search_path = public
as $$
declare
  v_espera integer;
  v_id bigint;
begin
  -- Uma conferência por vez: pedidos simultâneos entram em fila.
  perform pg_advisory_xact_lock(hashtext('vc_tentar_login'));

  v_espera := vc_bloqueio_login(p_ip, p_por_ip, p_global, p_janela_min);
  if v_espera > 0 then
    return json_build_object('espera', v_espera, 'id', null);
  end if;

  insert into vc_tentativas_login (ip, ok) values (p_ip, false) returning id into v_id;
  delete from vc_tentativas_login where quando < now() - interval '90 days';
  return json_build_object('espera', 0, 'id', v_id);
end;
$$;

create or replace function public.vc_tentativa_certa(p_id bigint)
returns void
language sql
set search_path = public
as $$
  update vc_tentativas_login set ok = true where id = p_id;
$$;

revoke all on function public.vc_tentar_login(text, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.vc_tentativa_certa(bigint) from public, anon, authenticated;
grant execute on function public.vc_tentar_login(text, integer, integer, integer) to service_role;
grant execute on function public.vc_tentativa_certa(bigint) to service_role;

-- 2) Storage: só a regra da VitallCam --------------------------------------

do $$
declare
  p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname <> 'vitallcam_arquivos_aparelho_autorizado'
  loop
    execute format('drop policy %I on storage.objects', p.policyname);
    raise notice 'Regra de arquivos removida: %', p.policyname;
  end loop;
end $$;

drop policy if exists vitallcam_arquivos_aparelho_autorizado on storage.objects;
create policy vitallcam_arquivos_aparelho_autorizado on storage.objects
  for all to authenticated
  using ((select auth.jwt() ->> 'iss') = 'vitallcam')
  with check ((select auth.jwt() ->> 'iss') = 'vitallcam');

-- 3) Funções com poder de dono que o app não chama -------------------------

do $$
declare
  f record;
  -- Funções que o app chama pelo navegador (procurado no código em 11/12/2026).
  usadas text[] := array[
    'abrir_ciclo_esterilizacao', 'garantir_pacotes_do_ciclo', 'limpar_diagnostico_impressao',
    'registrar_monitoramento_ciclo', 'usar_pacote_esterilizacao'
  ];
begin
  for f in
    select p.oid::regprocedure as assinatura, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.proname not like 'vc\_%'
      and not (p.proname = any (usadas))
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.assinatura);
    execute format('grant execute on function %s to service_role', f.assinatura);
    raise notice 'Função com poder de dono fechada para o navegador: %', f.assinatura;
  end loop;

  for f in
    select p.oid::regprocedure as assinatura
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.proname = any (usadas)
  loop
    raise notice 'Função com poder de dono que o app usa (continua aberta para aparelho logado): %', f.assinatura;
  end loop;
end $$;

-- 4) Views materializadas e tabelas externas -------------------------------

do $$
declare
  t record;
begin
  for t in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('m', 'f')
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
  loop
    execute format('revoke all on public.%I from anon, authenticated, public', t.relname);
    execute format('grant all on public.%I to service_role', t.relname);
    raise notice 'Fechada para o navegador (não aceita regra de acesso): %', t.relname;
  end loop;
end $$;

-- 5) Tabela nova já nasce protegida ----------------------------------------

create or replace function public.vc_proteger_tabela_nova()
returns event_trigger
language plpgsql
set search_path = public
as $$
declare
  obj record;
begin
  for obj in
    select * from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and schema_name = 'public'
      and object_type = 'table'
  loop
    begin
      execute format('alter table %s enable row level security', obj.object_identity);
      execute format('revoke all on %s from anon', obj.object_identity);
      execute format('grant all on %s to service_role', obj.object_identity);
      -- Nome próprio, para não brigar com quem criar a regra
      -- vitallcam_aparelho_autorizado na mão depois.
      if obj.object_identity not like 'public.vc\_%' then
        execute format('grant select, insert, update, delete on %s to authenticated', obj.object_identity);
        execute format(
          'create policy vitallcam_auto on %s for all to authenticated '
          || 'using ((select auth.jwt() ->> ''iss'') = ''vitallcam'') with check ((select auth.jwt() ->> ''iss'') = ''vitallcam'')',
          obj.object_identity
        );
      end if;
    exception when others then
      -- Nunca impede a criação da tabela; só avisa.
      raise warning 'vc_proteger_tabela_nova: não protegi %: %', obj.object_identity, sqlerrm;
    end;
  end loop;
end;
$$;

revoke all on function public.vc_proteger_tabela_nova() from public, anon, authenticated;

do $$
begin
  drop event trigger if exists vc_proteger_tabela_nova;
  create event trigger vc_proteger_tabela_nova on ddl_command_end
    when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
    execute function public.vc_proteger_tabela_nova();
  raise notice 'Tabela nova agora já nasce com RLS e com a regra da VitallCam.';
exception when insufficient_privilege then
  raise notice 'O Supabase não deixou criar o gatilho de tabela nova. Tudo bem: siga o modelo no fim de 2-fechar-supabase.sql ao criar tabela.';
end $$;

notify pgrst, 'reload schema';

commit;

-- 6) Conferência: o que ainda abriria para uma conta do Supabase Auth -------
-- Lista vazia é o esperado.
select 'regra de tabela sem a trava da VitallCam' as item, schemaname || '.' || tablename || ' / ' || policyname as nome
from pg_policies
where schemaname in ('public', 'storage')
  and (roles && array['authenticated', 'public']::name[])
  and coalesce(qual, '') not like '%vitallcam%'
union all
select 'tabela sem RLS que conta logada lê', c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
  and has_table_privilege('authenticated', c.oid, 'select')
  and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
union all
select 'tabela aberta para visitante', c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
  and has_table_privilege('anon', c.oid, 'select')
union all
select 'bucket público', id from storage.buckets where public
order by 1, 2;
