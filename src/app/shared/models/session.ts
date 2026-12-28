/** Jugador con sesión, tal y como lo resuelve el BFF (`/api/auth/me` y `REQUEST_CONTEXT`). */
export interface SessionUser {
  id: string;
  /** `profiles.username`; `PLAYER` si falta. */
  name: string;
  /** Foto de la red social (solo `https`); `null` → iniciales. */
  avatarUrl: string | null;
  /** La cuenta tiene identidad de email y contraseña (`credential`). */
  hasPassword: boolean;
}

/** Último usuario verificado, recordado para la sesión offline (`av_last_user`). */
export interface LastUser {
  v: 1;
  id: string;
  name: string;
}
