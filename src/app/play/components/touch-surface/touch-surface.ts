import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import type { TouchGestures } from '@/lib/game-engine';
import {
  JOY_RADIUS_PX,
  classifySwipe,
  dragSteps,
  isFlick,
  isTap,
  joystickAim,
} from '../../utils/gestures';
import { HeldKeys, emitAim } from '../../utils/virtual-keys';

/** Gesto en curso de un puntero (dedo). */
interface Track {
  role: 'swipe' | 'drag' | 'joystick' | 'fire';
  startX: number;
  startY: number;
  startT: number;
  /** Origen móvil: swipe (se reinicia tras cada giro) y centro del joystick. */
  originX: number;
  originY: number;
  /** Última posición y acumulado de arrastre (`drag-steps`). */
  lastX: number;
  lastY: number;
  accX: number;
  accY: number;
}

/** Posición del joystick visual, relativa a la capa. */
interface JoystickView {
  cx: number;
  cy: number;
  kx: number;
  ky: number;
}

/**
 * Capa táctil sobre el canvas: traduce gestos (`swipe`, `drag-steps`, `joystick`) a
 * `KeyboardEvent` sintéticos en `window`, que es lo que leen los motores. Se coloca dentro de
 * `.crt-screen`. Es solo de puntero (`aria-hidden`): el teclado sigue siendo la alternativa completa.
 * Con `disabled` (pausa / fin) no emite nada, suelta lo mantenido y deja pasar los clics al overlay.
 * El esquema `pointer` no usa esta capa (el motor lee los pointer events del canvas).
 * @example
 * ```html
 * <app-touch-surface [gestures]="definition().touchGestures" [disabled]="paused() || over()" />
 * ```
 */
@Component({
  selector: 'app-touch-surface',
  templateUrl: './touch-surface.html',
  styleUrl: './touch-surface.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    '[class.is-disabled]': 'disabled()',
    '(pointerdown)': 'onDown($event)',
    '(pointermove)': 'onMove($event)',
    '(pointerup)': 'onEnd($event, true)',
    '(pointercancel)': 'onEnd($event, false)',
    '(lostpointercapture)': 'onEnd($event, false)',
    '(contextmenu)': '$event.preventDefault()',
    '(window:blur)': 'cancelAll()',
    '(document:visibilitychange)': 'cancelAll()',
  },
})
export class TouchSurfaceComponent {
  // ========== Dependencies ==========
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  // ========== Inputs ==========
  /** Esquema táctil del juego, desde el registro. */
  readonly gestures = input.required<TouchGestures>();
  /** Capa inactiva (pausa / fin de partida). */
  readonly disabled = input(false);

  // ========== State ==========
  /** Joystick visual; `null` si no hay dedo en él. */
  protected readonly joystick = signal<JoystickView | null>(null);
  protected readonly radius = JOY_RADIUS_PX;
  private readonly keys = new HeldKeys();
  private readonly tracks = new Map<number, Track>();

  // ========== Lifecycle ==========
  constructor() {
    effect(() => {
      if (this.disabled()) this.cancelAll();
    });
    inject(DestroyRef).onDestroy(() => this.cancelAll());
  }

  // ========== Public methods ==========
  /** Suelta todas las teclas mantenidas y olvida los gestos en curso. */
  cancelAll(): void {
    this.tracks.clear();
    this.keys.releaseAll();
    if (this.joystick()) emitAim(null);
    this.joystick.set(null);
  }

  /** Inicio de un gesto. */
  protected onDown(e: PointerEvent): void {
    if (this.disabled()) return;
    const g = this.gestures();
    const role = this.roleFor(g);
    if (!role) return;
    const el = this.host.nativeElement;
    if (typeof el.setPointerCapture === 'function') el.setPointerCapture(e.pointerId);
    this.tracks.set(e.pointerId, {
      role,
      startX: e.clientX,
      startY: e.clientY,
      startT: e.timeStamp,
      originX: e.clientX,
      originY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      accX: 0,
      accY: 0,
    });
    if (g.scheme !== 'joystick') return;
    if (role === 'fire') this.keys.press(g.fire);
    else this.moveJoystick(this.tracks.get(e.pointerId)!, e);
  }

  /** Movimiento de un gesto en curso. */
  protected onMove(e: PointerEvent): void {
    const track = this.tracks.get(e.pointerId);
    if (!track || this.disabled()) return;
    const g = this.gestures();
    if (g.scheme === 'swipe') this.moveSwipe(g, track, e);
    else if (g.scheme === 'drag-steps') this.moveDrag(g, track, e);
    else if (g.scheme === 'joystick') {
      if (track.role === 'joystick') this.moveJoystick(track, e);
      else {
        track.lastX = e.clientX;
        track.lastY = e.clientY;
      }
    }
  }

  /** Fin (`commit`) o cancelación de un gesto. */
  protected onEnd(e: PointerEvent, commit: boolean): void {
    const track = this.tracks.get(e.pointerId);
    if (!track) return;
    this.tracks.delete(e.pointerId);
    const g = this.gestures();
    const dx = e.clientX - track.startX;
    const dy = e.clientY - track.startY;
    const dt = e.timeStamp - track.startT;
    if (g.scheme === 'joystick') {
      if (track.role === 'joystick') {
        this.releaseJoystick();
        this.promoteFireTrack();
      }
      this.releaseFireIfIdle(g.fire);
    } else if (commit && g.scheme === 'swipe') {
      if (g.tap && isTap(dx, dy, dt)) this.keys.tap(g.tap);
    } else if (commit && g.scheme === 'drag-steps') {
      if (isTap(dx, dy, dt)) this.keys.tap(g.tap);
      else if (classifySwipe(dx, dy) === 'down' && isFlick(dy, dt)) this.keys.tap(g.hardDrop);
    }
  }

  // ========== Private methods ==========
  private roleFor(g: TouchGestures): Track['role'] | null {
    switch (g.scheme) {
      case 'swipe':
        return 'swipe';
      case 'drag-steps':
        return 'drag';
      case 'joystick': {
        // Primer dedo en cualquier punto = joystick; los siguientes disparan.
        const hasJoystick = [...this.tracks.values()].some((t) => t.role === 'joystick');
        return hasJoystick ? 'fire' : 'joystick';
      }
      default:
        return null;
    }
  }

  /** Si se levanta el joystick, un dedo de disparo pasa a ser el joystick (origen: donde está ahora). */
  private promoteFireTrack() {
    const next = [...this.tracks.values()].find((t) => t.role === 'fire');
    if (!next) return;
    next.role = 'joystick';
    next.originX = next.lastX;
    next.originY = next.lastY;
  }

  private releaseFireIfIdle(code: string) {
    if (![...this.tracks.values()].some((t) => t.role === 'fire')) this.keys.release(code);
  }

  /** Cada swipe emite una pulsación y reinicia el origen, así se encadenan giros sin levantar el dedo. */
  private moveSwipe(g: Extract<TouchGestures, { scheme: 'swipe' }>, t: Track, e: PointerEvent) {
    const dir = classifySwipe(e.clientX - t.originX, e.clientY - t.originY);
    if (!dir) return;
    const code = g.swipe[dir];
    if (code) this.keys.tap(code);
    t.originX = e.clientX;
    t.originY = e.clientY;
  }

  /** Una celda lateral o un paso de bajada suave por cada `DRAG_STEP_PX` acumulados. */
  private moveDrag(g: Extract<TouchGestures, { scheme: 'drag-steps' }>, t: Track, e: PointerEvent) {
    t.accX += e.clientX - t.lastX;
    t.accY = Math.max(0, t.accY + e.clientY - t.lastY);
    t.lastX = e.clientX;
    t.lastY = e.clientY;
    const x = dragSteps(t.accX);
    t.accX = x.remainder;
    for (let i = 0; i < Math.abs(x.steps); i++) this.keys.tap(x.steps < 0 ? g.left : g.right);
    const y = dragSteps(t.accY);
    t.accY = y.remainder;
    for (let i = 0; i < y.steps; i++) this.keys.tap(g.softDrop);
  }

  private moveJoystick(t: Track, e: PointerEvent) {
    const dx = e.clientX - t.originX;
    const dy = e.clientY - t.originY;
    emitAim(joystickAim(dx, dy));
    const rect = this.host.nativeElement.getBoundingClientRect();
    const len = Math.hypot(dx, dy);
    const k = len > JOY_RADIUS_PX ? JOY_RADIUS_PX / len : 1;
    this.joystick.set({
      cx: t.originX - rect.left,
      cy: t.originY - rect.top,
      kx: dx * k,
      ky: dy * k,
    });
  }

  private releaseJoystick() {
    emitAim(null);
    this.joystick.set(null);
  }
}
