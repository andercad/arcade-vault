-- SPEC 22: baseline Neon (consolida supabase 0003-0010/0013 y el seed de los 5 juegos).
-- profiles.id / scores.user_id = uuid de Supabase Auth, sin FK a auth.users. Sin RLS ni triggers.

create table games (
  id text primary key,                       -- slug de la URL: "asteroids"
  title text not null,
  short text not null,
  long text not null,
  cat text not null check (cat in ('ARCADE','PUZZLE','SHOOTER','VERSUS','RACING','FIGHTING','PLATFORMER','MAZE','RHYTHM','SPORTS','STRATEGY')),
  cover text not null,                       -- clase CSS: "cover-asteroids"
  color text not null check (color in ('green','cyan','magenta','yellow','orange','violet','red','blue','lime','pink','silver')),
  sort_order int not null unique,
  constraint games_cat_color_check
    check ((cat, color) in (('ARCADE','green'),('PUZZLE','cyan'),('SHOOTER','magenta'),('VERSUS','yellow'),
      ('RACING','orange'),('PLATFORMER','violet'),('FIGHTING','red'),('MAZE','blue'),
      ('SPORTS','lime'),('RHYTHM','pink'),('STRATEGY','silver')))
);

create table profiles (
  id uuid primary key,                       -- id de Supabase Auth
  username text not null check (username ~ '^[A-Z0-9_]{3,10}$'),
  created_at timestamptz not null default now()
);
create unique index profiles_username_key on profiles (username);

create table scores (
  id uuid primary key default gen_random_uuid(),
  game_id text not null references games(id),
  user_id uuid not null references profiles(id) on delete cascade,
  player_name text not null check (char_length(player_name) between 1 and 10),
  score int not null check (score between 0 and 1000000),
  created_at timestamptz not null default now()
);
create index scores_game_score_idx on scores (game_id, score desc, created_at);
create index scores_created_idx on scores (created_at desc);
create index scores_user_idx on scores (user_id);

create view game_stats as
select g.id as game_id,
       coalesce(max(s.score), 0)::int as best,
       count(s.id)::int as plays
from games g left join scores s on s.game_id = g.id
group by g.id;

insert into games (id, title, short, long, cat, cover, color, sort_order) values
(
  'asteroids', 'ASTEROIDS', 'Sobrevive al campo de asteroides.',
  'Pilota tu nave en un espacio sin bordes. Rota, propulsa y dispara para partir asteroides en fragmentos cada vez más pequeños. Recoge el disparo triple y aguanta oleadas cada vez mayores.',
  'SHOOTER', 'cover-asteroids', 'magenta', 1
),
(
  'tetris', 'TETRIS', 'Encaja las piezas y limpia líneas.',
  'Apila piezas en un tablero de 10×20 y completa filas para borrarlas mientras la caída se acelera. Incluye la pieza tuerca, con un hueco central difícil de rellenar. Elige skin y nivel inicial.',
  'PUZZLE', 'cover-tetris', 'cyan', 2
),
(
  'arkanoid', 'ARKANOID', 'Rompe todos los bloques con la bola.',
  'Mueve la pala para que la bola no caiga y rompe los bloques de colores. Cinco niveles con patrones distintos y una bola más rápida en cada uno. Tienes tres vidas.',
  'ARCADE', 'cover-arkanoid', 'green', 3
),
(
  'snake', 'SNAKE', 'Come frutas y crece sin chocarte.',
  'Guía a la serpiente por el tablero, come frutas para crecer y evita las paredes y tu propio cuerpo. Cada cinco frutas subes de nivel y la serpiente se mueve más rápido.',
  'ARCADE', 'cover-snake', 'green', 4
),
(
  'frogger', 'FROGGER', 'Cruza la carretera y el río sin caer.',
  'Salta entre coches y camiones, súbete a troncos y tortugas y llega a las cinco casas antes de que se acabe el tiempo. Cada nivel el tráfico y la corriente van más rápido.',
  'ARCADE', 'cover-frogger', 'green', 5
);
