import type { TouchDirection } from '@/lib/game-engine';

/** Distancia mínima (px) para reconocer un swipe. */
export const SWIPE_MIN_PX = 24;
/** Movimiento máximo (px) de un tap. */
export const TAP_MAX_PX = 10;
/** Duración máxima (ms) de un tap. */
export const TAP_MAX_MS = 250;
/** Paso de arrastre (px) en `drag-steps` (Tetris). */
export const DRAG_STEP_PX = 28;
/** Velocidad mínima (px/ms) de un swipe rápido (caída). */
export const FLICK_MIN_VELOCITY = 0.8;
/** Zona muerta (px) del joystick. */
export const JOY_DEADZONE_PX = 16;
/** Radio visual (px) del joystick. */
export const JOY_RADIUS_PX = 48;

/**
 * Clasifica un desplazamiento como swipe por su eje dominante.
 * En empate exacto gana el eje horizontal.
 * @returns la dirección, o `null` si no alcanza `SWIPE_MIN_PX`.
 */
export function classifySwipe(dx: number, dy: number): TouchDirection | null {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < SWIPE_MIN_PX) return null;
  if (ax >= ay) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : 'down';
}

/** Un tap es un toque corto y casi sin movimiento. */
export function isTap(dx: number, dy: number, durationMs: number): boolean {
  return Math.hypot(dx, dy) <= TAP_MAX_PX && durationMs <= TAP_MAX_MS;
}

/** Un flick es un swipe hacia abajo (dy > 0) con distancia y velocidad suficientes. */
export function isFlick(dy: number, durationMs: number): boolean {
  if (dy < SWIPE_MIN_PX || durationMs <= 0) return false;
  return dy / durationMs >= FLICK_MIN_VELOCITY;
}

/**
 * Convierte un desplazamiento acumulado en pasos enteros de `DRAG_STEP_PX`.
 * @returns `steps` con signo (hacia 0) y el `remainder` que queda por acumular.
 */
export function dragSteps(delta: number): { steps: number; remainder: number } {
  const steps = Math.trunc(delta / DRAG_STEP_PX);
  return { steps, remainder: delta - steps * DRAG_STEP_PX };
}

/**
 * Ángulo objetivo (rad; 0 = derecha, π/2 = abajo, como el canvas) del joystick de apuntado para un
 * desplazamiento desde su centro.
 * @returns el ángulo, o `null` dentro de la zona muerta.
 */
export function joystickAim(dx: number, dy: number): number | null {
  if (Math.hypot(dx, dy) <= JOY_DEADZONE_PX) return null;
  return Math.atan2(dy, dx);
}
