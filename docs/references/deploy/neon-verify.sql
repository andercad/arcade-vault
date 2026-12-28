-- SPEC 22: verificación de la BD de Neon (SOLO LECTURA). Ejecutar en el SQL Editor
-- de Neon sobre la rama de PROD y comparar con la línea base de abajo.
-- Para las comprobaciones de permisos (bloque 2) conectar como `arcade_app`
-- (la misma cadena que usa DATABASE_URL); fallan a propósito.

-- 1. Esquema, datos y permisos
select k, v from (
  select 'table' k, c.relname || ' rls=' || c.relrowsecurity::text || ' kind=' || c.relkind::text v
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'v')
  union all
  select 'game', id || ' ' || cat || ' ' || color from public.games
  union all
  select 'count', 'games=' || (select count(*) from public.games)
      || ' profiles=' || (select count(*) from public.profiles)
      || ' scores=' || (select count(*) from public.scores)
  union all
  select 'grant', table_name || ' ' || privilege_type
    from information_schema.role_table_grants
    where grantee = 'arcade_app' and table_schema = 'public'
  union all
  select 'grant-col', table_name || '.' || column_name || ' ' || privilege_type
    from information_schema.column_privileges
    where grantee = 'arcade_app' and table_schema = 'public' and privilege_type = 'UPDATE'
  union all
  select 'role', rolname || ' super=' || rolsuper::text || ' createdb=' || rolcreatedb::text
      || ' createrole=' || rolcreaterole::text || ' bypassrls=' || rolbypassrls::text
    from pg_roles where rolname = 'arcade_app'
) t order by k, v;

-- 2. Con `arcade_app` (cada sentencia debe fallar con "permission denied" o FK):
--   delete from public.games;                                         -- permission denied
--   update public.scores set score = 1;                               -- permission denied
--   insert into public.scores (game_id, user_id, player_name, score)
--     values ('nope', gen_random_uuid(), 'X', 1);                     -- FK / permission
--   select count(*) from public.game_stats;                           -- OK
--   SPEC 23 (neon_auth, solo lectura de columnas concretas):
--   select id, email, image from neon_auth."user";                    -- OK
--   select "userId", "providerId" from neon_auth.account;             -- OK
--   select password from neon_auth.account;                           -- permission denied
--   delete from neon_auth."user";                                     -- permission denied
--   update neon_auth."user" set email = 'x';                          -- permission denied

-- Línea base (dev, SPEC 22):
-- count      games=5 profiles=<n> scores=<n>        (coincide con el volcado de Supabase prod)
-- game       arkanoid ARCADE green | asteroids SHOOTER magenta | frogger ARCADE green
--            snake ARCADE green | tetris PUZZLE cyan
-- grant      games SELECT | game_stats SELECT | profiles DELETE, INSERT, SELECT
--            scores DELETE, INSERT, SELECT
-- grant-col  profiles.username UPDATE | scores.player_name UPDATE
-- role       arcade_app super=false createdb=false createrole=false bypassrls=false
-- table      game_stats rls=false kind=v | games, profiles, scores rls=false kind=r   (sin RLS)
--
-- Tras la SPEC 23 (migración 0003):
-- select is_nullable from information_schema.columns
--   where table_name = 'scores' and column_name = 'user_id';                          -- YES
-- select count(*) from pg_constraint where conname = 'scores_user_id_fkey';           -- 0
-- select count(*) from scores where user_id is null;                                  -- = scores heredadas
-- select grantee, table_name, column_name, privilege_type
--   from information_schema.column_privileges
--   where grantee = 'arcade_app' and table_schema = 'neon_auth';                      -- SELECT de id, email, image, userId, providerId
--
-- Tras la SPEC 36 (migración 0004): la 0003 quitó scores_user_id_fkey y la 0004 la recrea (cascade)
-- select conname, pg_get_constraintdef(oid) from pg_constraint
--   where conname in ('profiles_id_fkey', 'scores_user_id_fkey');                       -- 2 filas, REFERENCES neon_auth."user"(id) ON DELETE CASCADE
--
-- Tras la SPEC 32 (migración 0005):
-- select data_type, is_nullable from information_schema.columns
--   where table_name = 'scores' and column_name = 'client_id';                          -- uuid YES
-- select indexdef from pg_indexes where indexname = 'scores_client_id_key';             -- UNIQUE (client_id) WHERE (client_id IS NOT NULL)
-- select has_column_privilege('arcade_app', 'public.scores', 'client_id', 'select');    -- true (lo exige on conflict)
