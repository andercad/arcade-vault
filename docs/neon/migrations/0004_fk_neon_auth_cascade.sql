-- SPEC 36: borrar un usuario en Neon Auth (consola de Neon) borra su perfil y sus puntuaciones.
-- Restaura el cascade que quitó la 0003: profiles.id y scores.user_id -> neon_auth."user"(id) on delete cascade.
-- Aplicar en una sola transacción, con el rol propietario (no `arcade_app`).

begin;

-- 1. Huérfanos previos (usuarios ya borrados en Neon Auth): la FK no se podría crear con ellos.
delete from scores s
 where s.user_id is not null
   and not exists (select 1 from neon_auth."user" u where u.id = s.user_id);

delete from profiles p
 where not exists (select 1 from neon_auth."user" u where u.id = p.id);

-- 2. FK con cascade. Las scores antiguas (user_id NULL) no se ven afectadas.
alter table profiles
  add constraint profiles_id_fkey
  foreign key (id) references neon_auth."user"(id) on delete cascade;

alter table scores
  add constraint scores_user_id_fkey
  foreign key (user_id) references neon_auth."user"(id) on delete cascade;

commit;
