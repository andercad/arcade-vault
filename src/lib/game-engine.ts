// Contrato común de motores de juego (lo implementan los adaptadores del registro).
/** Orientación del dispositivo en la que el juego se ve más grande. */
export type Orientation = 'landscape' | 'portrait';
export type GameStatus = 'playing' | 'paused' | 'gameover' | 'dead';

export interface HudItem {
  key: string; // "lives" | "level" | "lines"; se usa como clase CSS `hud-stat <key>`
  label: string; // "Vidas", "Nivel", "Líneas"
  value: string; // ya formateado: "♥ ♥ ♥", "03"
}

export interface GameSnapshot {
  score: number;
  status: GameStatus;
  hud: HudItem[]; // campos propios del juego, además de Jugador y Puntuación
}

export interface GameCallbacks {
  onState(s: GameSnapshot): void; // solo cuando cambia un campo
  onGameOver(finalScore: number): void; // una vez por partida
}

export interface GameEngine {
  start(): void;
  pause(): void;
  resume(): void;
  restart(): void;
  end(): void;
  destroy(): void;
  setOption?(key: string, value: string): void;
}

export interface GameOption {
  key: string; // "skin" | "startLevel"
  label: string;
  choices: { value: string; label: string }[];
  defaultValue: string;
  appliesOn: 'live' | 'restart'; // skin: live; startLevel: restart
}

export type TouchDirection = 'up' | 'down' | 'left' | 'right';

/**
 * Evento de `window` del joystick de apuntado (Asteroids). `detail` = ángulo objetivo en radianes
 * (0 = derecha, π/2 = abajo, como el canvas) o `null` al soltar el dedo.
 */
export const AIM_EVENT = 'arcade:aim';

/** Esquema táctil del juego; la capa `touch-surface` lo traduce a teclas virtuales. */
export type TouchGestures =
  | { scheme: 'swipe'; swipe: Partial<Record<TouchDirection, string>>; tap?: string } // Snake, Frogger
  | {
      scheme: 'drag-steps';
      left: string;
      right: string;
      softDrop: string;
      hardDrop: string;
      tap: string;
    } // Tetris
  | { scheme: 'joystick'; fire: string } // Asteroids: el joystick emite AIM_EVENT (ángulo objetivo)
  | { scheme: 'pointer' }; // Arkanoid: el motor lee pointer events del canvas

/** Una línea de la ayuda de controles. */
export interface ControlHint {
  input: string; // "← →", "Swipe", "Mitad derecha"
  action: string; // "Girar", "Disparar"
}

/** Ayuda de controles de un juego, mostrada en el diálogo CONTROLES. */
export interface ControlsHelp {
  keyboard: ControlHint[];
  touch: ControlHint[];
}
