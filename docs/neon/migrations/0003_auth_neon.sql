-- SPEC 23: autenticación a Neon Auth. Los usuarios de Supabase no se portan (se re-registran);
-- las puntuaciones antiguas se conservan por `player_name`, sin dueño (user_id NULL).
-- profiles.id y scores.user_id ya son uuid, igual que neon_auth."user".id: sin cambio de tipo.
-- Sin FK a neon_auth (esquema gestionado por Neon). Aplicar en una sola transacción.

begin;

-- 1. Quitar la FK ANTES de vaciar profiles: con `on delete cascade`, vaciarla borraría scores.
alter table scores drop constraint scores_user_id_fkey;
alter table scores alter column user_id drop not null;

-- 2. Los ids antiguos eran de Supabase Auth: ya no apuntan a nadie.
update scores set user_id = null;

-- 3. Los usuarios se re-registran.
truncate profiles;

-- 4. Permisos mínimos de lectura sobre neon_auth (usuario → email, hasPassword, avatar).
grant usage on schema neon_auth to arcade_app;
grant select (id, email, image) on neon_auth."user" to arcade_app;
grant select ("userId", "providerId") on neon_auth.account to arcade_app;

commit;
