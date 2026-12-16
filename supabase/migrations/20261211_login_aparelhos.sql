-- Login da clínica com aparelhos autorizados.
-- Rodar ANTES do deploy do login (o login usa estas tabelas e funções).
-- Pode rodar mais de uma vez: tudo usa "if not exists" / "or replace".

create extension if not exists pgcrypto;

-- Aparelhos autorizados (tablet, TV Box, computadores). Até 6 ao mesmo tempo (era 5).
create table if not exists public.vc_aparelhos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(nome) between 1 and 40),
  token_hash text not null,            -- SHA-256 do segredo do cookie; o segredo em si nunca fica no banco
  criado_em timestamptz not null default now(),
  ultimo_acesso timestamptz not null default now(),
  ultimo_ip text,
  ultima_cidade text,
  user_agent text,
  criado_ip text
);

-- Cada internet (IP) de onde cada aparelho entrou, para decidir depois sobre trava por IP da clínica.
create table if not exists public.vc_acessos (
  aparelho_id uuid not null references public.vc_aparelhos(id) on delete cascade,
  ip text not null,
  cidade text,
  primeiro timestamptz not null default now(),
  ultimo timestamptz not null default now(),
  vezes integer not null default 1,
  primary key (aparelho_id, ip)
);

-- Tentativas de senha, para o limite de tentativas.
create table if not exists public.vc_tentativas_login (
  id bigserial primary key,
  ip text not null,
  quando timestamptz not null default now(),
  ok boolean not null
);
create index if not exists vc_tentativas_login_quando on public.vc_tentativas_login (quando);
create index if not exists vc_tentativas_login_ip_quando on public.vc_tentativas_login (ip, quando);

-- Só o servidor (service_role) mexe nessas tabelas. RLS ligado sem nenhuma
-- política = navegador (anon ou authenticated) não lê nem escreve nada.
alter table public.vc_aparelhos enable row level security;
alter table public.vc_acessos enable row level security;
alter table public.vc_tentativas_login enable row level security;
revoke all on public.vc_aparelhos, public.vc_acessos, public.vc_tentativas_login from anon, authenticated;
revoke all on sequence public.vc_tentativas_login_id_seq from anon, authenticated;

-- Segundos que este IP ainda precisa esperar (0 = pode tentar).
create or replace function public.vc_bloqueio_login(p_ip text, p_por_ip integer, p_global integer, p_janela_min integer)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_janela interval := make_interval(mins => p_janela_min);
  v_erros_ip integer;
  v_erros_total integer;
  v_liberado_em timestamptz;
begin
  select count(*) into v_erros_ip
    from vc_tentativas_login where ip = p_ip and not ok and quando > now() - v_janela;
  if v_erros_ip >= p_por_ip then
    -- libera quando o erro mais antigo que conta sair da janela
    select quando + v_janela into v_liberado_em
      from vc_tentativas_login where ip = p_ip and not ok and quando > now() - v_janela
      order by quando desc offset (p_por_ip - 1) limit 1;
    return greatest(1, ceil(extract(epoch from (v_liberado_em - now())))::integer);
  end if;

  select count(*) into v_erros_total
    from vc_tentativas_login where not ok and quando > now() - v_janela;
  if v_erros_total >= p_global then
    select quando + v_janela into v_liberado_em
      from vc_tentativas_login where not ok and quando > now() - v_janela
      order by quando desc offset (p_global - 1) limit 1;
    return greatest(1, ceil(extract(epoch from (v_liberado_em - now())))::integer);
  end if;

  return 0;
end;
$$;

create or replace function public.vc_registrar_tentativa(p_ip text, p_ok boolean)
returns void
language sql
set search_path = public
as $$
  insert into vc_tentativas_login (ip, ok) values (p_ip, p_ok);
  delete from vc_tentativas_login where quando < now() - interval '90 days';
$$;

-- Login certo: reaproveita o aparelho (mesmo tablet não ocupa vaga nova) ou cria um, respeitando o limite.
-- Devolve o id do aparelho, ou null quando já há p_limite aparelhos.
create or replace function public.vc_entrar_aparelho(
  p_aparelho_id uuid, p_nome text, p_token_hash text, p_ip text, p_cidade text, p_user_agent text, p_limite integer
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_id uuid;
begin
  -- Um login por vez, para dois aparelhos novos não passarem juntos do limite.
  perform pg_advisory_xact_lock(hashtext('vc_entrar_aparelho'));

  if p_aparelho_id is not null then
    update vc_aparelhos
       set token_hash = p_token_hash,
           nome = coalesce(nullif(btrim(p_nome), ''), nome),
           ultimo_acesso = now(), ultimo_ip = p_ip, ultima_cidade = p_cidade, user_agent = p_user_agent
     where id = p_aparelho_id
     returning id into v_id;
  end if;

  if v_id is null then
    if (select count(*) from vc_aparelhos) >= p_limite then
      return null;
    end if;
    insert into vc_aparelhos (nome, token_hash, ultimo_ip, ultima_cidade, user_agent, criado_ip)
    values (left(btrim(p_nome), 40), p_token_hash, p_ip, p_cidade, p_user_agent, p_ip)
    returning id into v_id;
  end if;

  insert into vc_acessos (aparelho_id, ip, cidade) values (v_id, p_ip, p_cidade)
  on conflict (aparelho_id, ip) do update
    set ultimo = now(), vezes = vc_acessos.vezes + 1, cidade = coalesce(excluded.cidade, vc_acessos.cidade);

  return v_id;
end;
$$;

-- Conferência periódica: 'ok', 'invalido' (apagado ou segredo trocado) ou 'expirado' (sem uso por p_validade_dias).
create or replace function public.vc_validar_aparelho(
  p_id uuid, p_token_hash text, p_ip text, p_cidade text, p_user_agent text, p_validade_dias integer
)
returns text
language plpgsql
set search_path = public
as $$
declare
  v vc_aparelhos%rowtype;
begin
  select * into v from vc_aparelhos where id = p_id;
  if not found or v.token_hash <> p_token_hash then
    return 'invalido';
  end if;
  if v.ultimo_acesso < now() - make_interval(days => p_validade_dias) then
    return 'expirado';
  end if;

  update vc_aparelhos
     set ultimo_acesso = now(), ultimo_ip = p_ip, ultima_cidade = coalesce(p_cidade, ultima_cidade),
         user_agent = coalesce(p_user_agent, user_agent)
   where id = p_id;

  insert into vc_acessos (aparelho_id, ip, cidade) values (p_id, p_ip, p_cidade)
  on conflict (aparelho_id, ip) do update
    set ultimo = now(), vezes = vc_acessos.vezes + 1, cidade = coalesce(excluded.cidade, vc_acessos.cidade);

  return 'ok';
end;
$$;

-- Funções só para o servidor.
revoke all on function public.vc_bloqueio_login(text, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.vc_registrar_tentativa(text, boolean) from public, anon, authenticated;
revoke all on function public.vc_entrar_aparelho(uuid, text, text, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.vc_validar_aparelho(uuid, text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.vc_bloqueio_login(text, integer, integer, integer) to service_role;
grant execute on function public.vc_registrar_tentativa(text, boolean) to service_role;
grant execute on function public.vc_entrar_aparelho(uuid, text, text, text, text, text, integer) to service_role;
grant execute on function public.vc_validar_aparelho(uuid, text, text, text, text, integer) to service_role;
grant all on public.vc_aparelhos, public.vc_acessos, public.vc_tentativas_login to service_role;
grant usage, select on sequence public.vc_tentativas_login_id_seq to service_role;

-- Garante que o aparelho com login enxergue tudo desde o primeiro dia, mesmo
-- em tabelas antigas cuja regra só valia para visitante (anon). Só ACRESCENTA
-- regras: nada do que funciona hoje deixa de funcionar.
--
-- A regra não confia só no papel "authenticated": qualquer usuário do Supabase
-- Auth também teria esse papel. Ela exige o emissor "vitallcam", que só o
-- servidor da VitallCam assina (com o segredo JWT que fica na Vercel).
do $$
declare
  t record;
begin
  for t in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and c.relname not like 'vc\_%'
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
  loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t.relname);
    execute format('drop policy if exists vitallcam_aparelho_autorizado on public.%I', t.relname);
    execute format(
      'create policy vitallcam_aparelho_autorizado on public.%I for all to authenticated '
      || 'using ((select auth.jwt() ->> ''iss'') = ''vitallcam'') with check ((select auth.jwt() ->> ''iss'') = ''vitallcam'')',
      t.relname
    );
  end loop;
end $$;

grant usage, select on all sequences in schema public to authenticated;

drop policy if exists vitallcam_arquivos_aparelho_autorizado on storage.objects;
create policy vitallcam_arquivos_aparelho_autorizado on storage.objects
  for all to authenticated
  using ((select auth.jwt() ->> 'iss') = 'vitallcam')
  with check ((select auth.jwt() ->> 'iss') = 'vitallcam');

-- Avisa o PostgREST das funções novas.
notify pgrst, 'reload schema';
