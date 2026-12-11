-- VitallCam: fecha o Supabase para quem não fez login.
--
-- Rode SÓ DEPOIS que o login novo estiver no ar e funcionando (o site pede a
-- senha e, depois de entrar, mostra pacientes e fotos). Antes disso, o app
-- ainda usa a chave pública sozinha e pararia de ver os dados.
--
-- O que faz:
--  1. Toda tabela do schema public fica com RLS ligada e UMA regra: só o token
--     de 10 minutos que o servidor da VitallCam entrega a aparelho autorizado
--     (papel "authenticated" e emissor "vitallcam") lê e grava. A chave pública
--     sozinha não lê nada, e uma conta criada no Supabase Auth também não.
--     As tabelas vc_* (login) ficam só para o servidor.
--  2. Funções (RPC) deixam de abrir para visitante.
--  3. Pastas de arquivos (buckets) ficam privadas; fotos abrem só com link
--     assinado, que o app já usa. Pasta com arquivo guardado por endereço
--     público fica como está, com aviso.
--  4. Tabelas e funções criadas no futuro já nascem fechadas para visitante.
--     Atenção: tabela nova precisa de uma regra para "authenticated", senão o
--     app não enxerga (ver o fim deste arquivo).
--
-- Tudo roda numa transação: se der erro no meio, nada muda.

begin;

-- 1) Tabelas, views e sequências
do $$
declare
  t record;
  p record;
begin
  for t in
    select c.relname, c.relkind
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
  loop
    execute format('revoke all on public.%I from anon, public', t.relname);
    execute format('grant all on public.%I to service_role', t.relname);
    continue when t.relname like 'vc\_%';

    -- View passa a respeitar as regras das tabelas de baixo (senão roda como dono e pula a RLS).
    if t.relkind = 'v' then
      execute format('alter view public.%I set (security_invoker = true)', t.relname);
    end if;

    if t.relkind = 'm' then
      execute format('grant select on public.%I to authenticated', t.relname);
    else
      execute format('grant select, insert, update, delete on public.%I to authenticated', t.relname);
    end if;

    if t.relkind in ('r', 'p') then
      execute format('alter table public.%I enable row level security', t.relname);
      for p in select policyname from pg_policies where schemaname = 'public' and tablename = t.relname loop
        execute format('drop policy %I on public.%I', p.policyname, t.relname);
      end loop;
      execute format(
        'create policy vitallcam_aparelho_autorizado on public.%I for all to authenticated '
        || 'using ((select auth.jwt() ->> ''iss'') = ''vitallcam'') with check ((select auth.jwt() ->> ''iss'') = ''vitallcam'')',
        t.relname
      );
    end if;
  end loop;
end $$;

revoke all on all sequences in schema public from anon, public;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- 2) Funções (RPC)
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as assinatura, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind in ('f', 'p')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on function %s from public, anon', f.assinatura);
    execute format('grant execute on function %s to service_role', f.assinatura);
    if f.proname not like 'vc\_%' then
      execute format('grant execute on function %s to authenticated', f.assinatura);
    end if;
  end loop;
end $$;

-- 3) Arquivos (Storage)
do $$
declare
  b record;
  p record;
  publicos integer;
begin
  for b in select id from storage.buckets where public loop
    publicos := 0;
    if b.id = 'patient-photos' and to_regclass('public.photos') is not null then
      execute $q$select count(*) from public.photos where image_data like '%/storage/v1/object/public/patient-photos/%'$q$ into publicos;
    elsif b.id = 'patient-videos' and to_regclass('public.videos') is not null then
      execute $q$select count(*) from public.videos where video_url like '%/storage/v1/object/public/patient-videos/%'$q$ into publicos;
    end if;

    if publicos > 0 then
      raise notice 'Bucket % continua público: % arquivo(s) guardado(s) por endereço público. Me avise para migrar.', b.id, publicos;
    else
      update storage.buckets set public = false where id = b.id;
      raise notice 'Bucket % agora é privado.', b.id;
    end if;
  end loop;

  for p in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and roles && array['anon', 'public']::name[]
  loop
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;
end $$;

drop policy if exists vitallcam_arquivos_aparelho_autorizado on storage.objects;
create policy vitallcam_arquivos_aparelho_autorizado on storage.objects
  for all to authenticated
  using ((select auth.jwt() ->> 'iss') = 'vitallcam')
  with check ((select auth.jwt() ->> 'iss') = 'vitallcam');

-- 4) O que for criado depois já nasce fechado para visitante
alter default privileges in schema public revoke all on tables from anon, public;
alter default privileges in schema public revoke all on sequences from anon, public;
alter default privileges in schema public revoke all on functions from anon, public;

notify pgrst, 'reload schema';

commit;

-- Conferência (uma tabela só): o que ainda ficou aberto e como ficaram os buckets.
select 'tabela aberta para visitante' as item, c.relname as nome
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
  and has_table_privilege('anon', c.oid, 'select')
union all
select case when public then 'bucket ainda público (tem arquivo por endereço público)' else 'bucket privado' end, id
from storage.buckets
order by 1, 2;

-- Tabela nova no futuro: depois de criar, rode
--   alter table public.NOME enable row level security;
--   create policy vitallcam_aparelho_autorizado on public.NOME for all to authenticated
--     using ((select auth.jwt() ->> 'iss') = 'vitallcam') with check ((select auth.jwt() ->> 'iss') = 'vitallcam');
