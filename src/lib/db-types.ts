// Tipos de fila de la BD de Neon (SPEC 22), escritos a mano: 3 tablas y una vista.

/** Fila de `games`. */
export interface GameRow {
  id: string;
  title: string;
  short: string;
  long: string;
  cat: string;
  cover: string;
  color: string;
  sort_order: number;
}

/** Fila de la vista `game_stats`. */
export interface StatsRow {
  game_id: string;
  best: number;
  plays: number;
}

/** Fila de `scores`. `created_at` llega como `Date` desde el driver (o ISO si se castea). */
export interface ScoreDbRow {
  id: string;
  game_id: string;
  user_id: string;
  player_name: string;
  score: number;
  created_at: Date | string;
}

/** Fila de `profiles` (`id` = id del usuario de Supabase Auth). */
export interface ProfileRow {
  id: string;
  username: string;
  created_at: Date | string;
}
