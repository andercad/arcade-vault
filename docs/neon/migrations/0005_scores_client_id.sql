-- SPEC 32: identificador de partida generado por el cliente, para que reenviar una puntuación de la
-- cola offline no la duplique. Las filas antiguas quedan con client_id NULL y el índice es parcial.
-- Sin grants nuevos: la 0002 ya da a `arcade_app` select e insert sobre toda la tabla `scores`.
-- Aplicar en una sola transacción, con el rol propietario (no `arcade_app`).

begin;

alter table scores add column client_id uuid;

create unique index scores_client_id_key on scores (client_id) where client_id is not null;

commit;
