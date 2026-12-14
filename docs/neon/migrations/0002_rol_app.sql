-- SPEC 22: rol de BD con permisos mínimos que usa el BFF (DATABASE_URL apunta a este rol).
-- Sin RLS, esta es la defensa de BD si falla el código. NO poner la contraseña aquí:
-- asignarla aparte (Neon console o `alter role arcade_app password '...'` fuera del repo).

create role arcade_app login;

grant usage on schema public to arcade_app;

grant select on games, game_stats to arcade_app;
grant select, insert, delete on scores to arcade_app;
grant update (player_name) on scores to arcade_app;      -- cambiar username
grant select, insert, delete on profiles to arcade_app;
grant update (username) on profiles to arcade_app;
