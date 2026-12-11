-- VitallCam: raio-x de segurança do Supabase (SÓ LEITURA, não muda nada).
-- Rode no SQL Editor do Supabase. Volta uma tabela só, com o que está aberto.

select * from (
select 'tabela' as tipo, c.relname as nome,
       concat_ws(', ',
         case when c.relkind in ('r', 'p') and not c.relrowsecurity then 'RLS desligada' end,
         case when has_table_privilege('anon', c.oid, 'select') then 'visitante tem permissão de ler' end,
         case when has_table_privilege('anon', c.oid, 'insert') then 'visitante tem permissão de gravar' end
       ) as situacao
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')

union all
select 'regra', schemaname || '.' || tablename || ': ' || policyname,
       'vale para ' || array_to_string(roles, ',') || ' em ' || cmd || ' quando ' || coalesce(qual, with_check, 'sempre')
from pg_policies
where schemaname in ('public', 'storage') and roles && array['anon', 'public']::name[]

union all
select 'funcao', p.proname, case when p.prosecdef then 'visitante chama, roda como dono' else 'visitante chama' end
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and has_function_privilege('anon', p.oid, 'execute')
  and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')

union all
select 'bucket', id, case when public then 'público: abre por endereço direto, sem login' else 'privado' end
from storage.buckets
) achados
where situacao <> ''
order by 1, 2;
