import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  output,
} from '@angular/core';
import type { TouchGestures } from '@/lib/game-engine';
import {
  classifySwipe,
  dragSteps,
  isFlick,
  isTap,
  joystickAim,
  HeldKeys,
  emitAim,
} from '@play/utils';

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

/**
 * Capa táctil a pantalla completa: traduce gestos (`swipe`, `drag-steps`, `joystick`) a
 * `KeyboardEvent` sintéticos en `window`, que es lo que leen los motores. Se coloca dentro de
 * `.crt-screen`; el HUD y los overlays van por encima. Es solo de puntero (`aria-hidden`): el teclado sigue siendo la alternativa completa.
 * Con `disabled` (pausa / fin) no emite nada, suelta lo mantenido y deja pasar los clics al overlay.
 * En el esquema `pointer` el motor lee los pointer events del canvas, tapado por la capa: esta
 * emite `canvasPointer` para que se le reenvíen.
 * @example
 * ```html
 * <app-touch-surface [gestures]="definition().touchGestures" [disabled]="paused() || over()"
 *   (canvasPointer)="canvas.forwardPointer($event)" />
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

  // ========== Outputs ==========
  /** `pointerdown`/`pointermove` a reenviar al canvas (solo esquema `pointer`). */
  readonly canvasPointer = output<PointerEvent>();

  // ========== State ==========
  /** `true` mientras se emite un ángulo de apuntado (para soltarlo una sola vez). */
  private aiming = false;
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
    this.releaseJoystick();
  }

  /** Inicio de un gesto. */
  protected onDown(e: PointerEvent): void {
    if (this.disabled()) return;
    const g = this.gestures();
    if (g.scheme === 'pointer') {
      this.canvasPointer.emit(e);
      return;
    }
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
    if (this.disabled()) return;
    const g = this.gestures();
    if (g.scheme === 'pointer') {
      this.canvasPointer.emit(e);
      return;
    }
    const track = this.tracks.get(e.pointerId);
    if (!track) return;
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
        // Toque corto del primer dedo = un disparo, sin necesidad de moverse ni mantener.
        const firing = [...this.tracks.values()].some((t) => t.role === 'fire');
        if (commit && !firing && isTap(dx, dy, dt)) this.keys.tap(g.fire);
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

  /** Apunta (y avanza) hacia el dedo respecto a su origen; sin joystick visual. */
  private moveJoystick(t: Track, e: PointerEvent) {
    const aim = joystickAim(e.clientX - t.originX, e.clientY - t.originY);
    this.aiming = aim !== null;
    emitAim(aim);
  }

  private releaseJoystick() {
    if (this.aiming) emitAim(null);
    this.aiming = false;
  }
}
