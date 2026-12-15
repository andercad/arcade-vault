import { AIM_EVENT } from '@/lib/game-engine';

/**
 * Emite un `KeyboardEvent` sintético en `window`, el mismo canal que leen los motores.
 * @param type `keydown` o `keyup`.
 * @param code `KeyboardEvent.code` ("ArrowLeft", "Space"...).
 */
export function emitKey(type: 'keydown' | 'keyup', code: string): void {
  const key = code === 'Space' ? ' ' : code;
  window.dispatchEvent(new KeyboardEvent(type, { code, key, bubbles: true, cancelable: true }));
}

/**
 * Emite `AIM_EVENT` en `window` con el ángulo objetivo del joystick de apuntado.
 * @param angle radianes (0 = derecha, π/2 = abajo) o `null` para soltar.
 */
export function emitAim(angle: number | null): void {
  window.dispatchEvent(new CustomEvent<number | null>(AIM_EVENT, { detail: angle }));
}

/** Teclas virtuales mantenidas: evita repetir `keydown` y permite soltarlas todas. */
export class HeldKeys {
  private readonly held = new Set<string>();

  /** Pulsa la tecla; no emite nada si ya estaba mantenida. */
  press(code: string): void {
    if (this.held.has(code)) return;
    this.held.add(code);
    emitKey('keydown', code);
  }

  /** Suelta la tecla; no emite nada si no estaba mantenida. */
  release(code: string): void {
    if (!this.held.delete(code)) return;
    emitKey('keyup', code);
  }

  /** Suelta todas las teclas mantenidas (un `keyup` por tecla). */
  releaseAll(): void {
    for (const code of [...this.held]) this.release(code);
  }

  /** Pulsa y suelta la tecla de inmediato (pulsación discreta). */
  tap(code: string): void {
    this.release(code);
    emitKey('keydown', code);
    emitKey('keyup', code);
  }
}
