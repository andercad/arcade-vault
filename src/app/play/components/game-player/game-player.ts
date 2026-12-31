import {
  ChangeDetectionStrategy,
  Component,
  afterRenderEffect,
  computed,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { GuardsCheckEnd, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';
import type { GameOption, GameSnapshot } from '@/lib/game-engine';
import { getGameDefinition } from '@/lib/game-registry';
import type { Game } from '@/lib/games';
import { minScoreFor } from '@/lib/min-score';
import {
  InstallService,
  NetworkStatusService,
  ScoreQueueStore,
  ScoresService,
  SessionService,
} from '@shared/services';
import { isNetworkError, isPlayerUrl, uuidV4 } from '@shared/utils';
import { GameCanvasComponent, type GameControl } from '../game-canvas/game-canvas';
import {
  CoarsePointerService,
  FullscreenService,
  PlayNavigation,
  ZoomLock,
  type LockOrientation,
} from '@play/services';
import { ControlsHelpComponent } from '../controls-help/controls-help';
import { TouchSurfaceComponent } from '../touch-surface/touch-surface';

/**
 * Estado del guardado de la puntuación al terminar la partida. `queued`: en la cola a la espera de
 * red; `offline`: no se pudo guardar ni encolar (sin reintento).
 */
type SaveState = 'idle' | 'saving' | 'saved' | 'error' | 'queued' | 'offline';

/** Partida terminada, tal como se envía o se encola. */
type FinishedGame = Parameters<ScoreQueueStore['add']>[0];

/** Clave de `localStorage` que marca que la ayuda de controles ya se vio en ese juego. */
const controlsSeenKey = (gameId: string) => `av:controls-seen:${gameId}`;

const INITIAL_SNAPSHOT: GameSnapshot = { score: 0, status: 'playing', hud: [] };

/**
 * Reproductor de un juego (en táctil, a pantalla completa y sin botón para ello): HUD del adaptador
 * con un único botón PAUSA/REANUDAR y, en la pausa, un menú común a escritorio y táctil (REANUDAR,
 * opciones `live`, CONTROLES, FIN, SALIR; `P`/`Esc` los gestiona el motor), menú de fin y gestos
 * táctiles. Mientras vive no hay zoom; el atrás del navegador y, en táctil, perder la pantalla
 * completa abren la pausa (SPEC 40). Con sesión guarda la puntuación una vez por partida (SPEC 18/26: el servidor pone
 * el nombre); sin red, o como invitado, queda en la cola hasta que haya red y sesión (SPEC 32).
 * @example
 * ```html
 * <app-game-player [game]="game" />
 * ```
 */
@Component({
  selector: 'app-game-player',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    GameCanvasComponent,
    TouchSurfaceComponent,
    ControlsHelpComponent,
  ],
  templateUrl: './game-player.html',
  styleUrl: './game-player.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GamePlayerComponent {
  // ========== Inputs ==========
  /** Juego cargado; su id debe existir en `GAME_REGISTRY` (lo comprueba la página). */
  readonly game = input.required<Game>();

  // ========== State ==========
  private readonly session = inject(SessionService);
  private readonly scores = inject(ScoresService);
  private readonly scoreQueue = inject(ScoreQueueStore);
  private readonly network = inject(NetworkStatusService);
  private readonly installer = inject(InstallService);
  protected readonly coarsePointer = inject(CoarsePointerService);
  private readonly fullscreen = inject(FullscreenService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly playNavigation = inject(PlayNavigation);
  private readonly zoomLock = inject(ZoomLock);
  private readonly canvas = viewChild.required<GameControl>('canvas');
  private readonly controlsHelp = viewChild<ControlsHelpComponent>('help');
  private readonly resumeButton = viewChild<ElementRef<HTMLElement>>('resume');
  private readonly playerEl = viewChild.required<ElementRef<HTMLElement>>('player');
  /**
   * Última partida guardable. Su `clientId` es el mismo en el envío directo, el reintento y la
   * cola; `ownerId: null` es del invitado.
   */
  protected readonly finished = signal<FinishedGame | null>(null);
  /** La pausa la puso la ayuda (y solo entonces la reanuda al cerrarse). */
  private pausedByHelp = false;
  /** Se perdió la pantalla completa (o no se llegó a entrar): al reanudar hay que volver a ella. */
  private needsFullscreen = false;
  /** Arranque vigente: uno posterior, el atrás o la destrucción anulan los que esperan. */
  private startAttempt = 0;
  /**
   * Último snapshot del motor (solo cambia cuando lo emite). Estado limpio con cada juego nuevo,
   * porque el componente se reutiliza si solo cambia el id; al salir de la ruta Angular lo destruye.
   */
  protected readonly snap = linkedSignal<string, GameSnapshot>({
    source: () => this.game().id,
    computation: () => INITIAL_SNAPSHOT,
  });
  protected readonly over = linkedSignal<string, boolean>({
    source: () => this.game().id,
    computation: () => false,
  });
  /**
   * La partida espera un toque/clic antes de arrancar (en táctil, pantalla completa y giro
   * ocurren con ese toque, no con la partida en marcha). Vuelve a `true` al cambiar de juego.
   */
  protected readonly waiting = linkedSignal<string, boolean>({
    source: () => this.game().id,
    computation: () => true,
  });
  /** Puntuación con la que terminó la última partida (la que se guarda o reintenta). */
  protected readonly finalScore = linkedSignal<string, number>({
    source: () => this.game().id,
    computation: () => 0,
  });
  protected readonly saveState = linkedSignal<string, SaveState>({
    source: () => this.game().id,
    computation: () => 'idle',
  });
  /** Valores de las opciones (skin, nivel inicial…); vuelven a los de por defecto al cambiar de juego. */
  protected readonly optionValues = linkedSignal<Record<string, string>>(() =>
    Object.fromEntries(this.options().map((o) => [o.key, o.defaultValue])),
  );

  // ========== Computed ==========
  /** Nombre del HUD (recordado sin red): `—` mientras se resuelve la sesión, `INVITADO` sin ella. */
  protected readonly playerName = computed(() =>
    this.session.loading() ? '—' : (this.session.knownUser()?.name ?? 'INVITADO'),
  );
  /** Aviso de puntuación perdida: solo culpa a la conexión si no hay red. */
  protected readonly lostMessage = computed(() =>
    this.network.online() ? 'NO SE GUARDÓ' : 'SIN CONEXIÓN · NO SE GUARDÓ',
  );
  protected readonly definition = computed(() => getGameDefinition(this.game().id)!);
  /** Puntuación mínima para guardar en este juego. */
  protected readonly minScore = computed(() => minScoreFor(this.game().id));
  protected readonly options = computed(() => this.definition().options ?? []);
  /** Opciones `live` (skin…): van en el menú de pausa. */
  protected readonly liveOptions = computed(() =>
    this.options().filter((o) => o.appliesOn === 'live'),
  );
  /** Capa de gestos: solo con puntero táctil y si el motor no lee pointer events por su cuenta. */
  protected readonly showTouchSurface = computed(
    () => this.coarsePointer.coarse() && this.definition().touchGestures.scheme !== 'pointer',
  );
  protected readonly paused = computed(() => this.snap().status === 'paused');
  protected readonly portrait = computed(() => this.definition().height > this.definition().width);
  /** Orientación a bloquear: la preferida del juego (`orientation` del registro). */
  private readonly orientation = computed<LockOrientation>(() => this.definition().orientation);
  protected readonly aspectRatio = computed(
    () => this.definition().width / this.definition().height,
  );

  // ========== Lifecycle ==========
  constructor() {
    // Al salir se vuelve a vertical antes de quitar el DOM (cuando ya se ha soltado el bloqueo de
    // orientación). Solo si los guards dejan salir del reproductor: ni un atrás anulado ni la
    // navegación con la que el router restaura el historial deben girar la pantalla. `onDestroy` queda como respaldo (`exit` es idempotente).
    this.router.events
      .pipe(
        filter(
          (e) =>
            e instanceof GuardsCheckEnd && e.shouldActivate && !isPlayerUrl(e.urlAfterRedirects),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(() => void this.fullscreen.exit());
    this.destroyRef.onDestroy(() => {
      this.startAttempt++;
      void this.fullscreen.exit();
    });
    this.destroyRef.onDestroy(this.zoomLock.lock());
    // Táctil: si se sale de la pantalla completa (gesto del sistema), la partida no sigue.
    let wasActive = false;
    effect(() => {
      const active = this.fullscreen.active();
      const lost = wasActive && !active;
      wasActive = active;
      if (lost) untracked(() => this.onFullscreenLost());
    });
    // Táctil: siempre a pantalla completa (se reintenta en cada toque si se sale de ella).
    effect((onCleanup) => {
      if (!this.coarsePointer.coarse() || !this.fullscreen.supported()) return;
      const el = this.playerEl().nativeElement;
      const orientation = this.orientation();
      onCleanup(untracked(() => this.fullscreen.keepOn(el, orientation)));
    });
    // Táctil: el motor arranca solo; se pausa hasta el primer toque (`begin`).
    afterRenderEffect(() => {
      if (this.waiting() && this.snap().status === 'playing') this.canvas().pause();
    });
    // Al abrir la pausa el foco va a REANUDAR (escritorio y táctil).
    afterRenderEffect(() => {
      if (this.paused()) this.resumeButton()?.nativeElement.focus();
    });
    // Táctil: la primera visita a cada juego abre la ayuda sola.
    effect(() => {
      const help = this.controlsHelp();
      const id = this.game().id;
      if (!help || !this.coarsePointer.coarse()) return;
      untracked(() => {
        if (this.controlsSeen(id)) return;
        this.markControlsSeen(id);
        this.openControls();
      });
    });
  }

  // ========== Public methods ==========
  /** Atrás del navegador durante la partida: abre la pausa; con el modal de fin no hace nada. */
  handleBack(): void {
    if (this.over()) return;
    if (this.waiting()) {
      this.waiting.set(false);
      this.needsFullscreen = true;
    }
    this.hold();
  }

  protected formatScore(n: number): string {
    return n.toLocaleString('es-ES');
  }

  /** Primer toque: entra a pantalla completa/orientación y, una vez asentada, arranca la partida. */
  protected async begin(): Promise<void> {
    if (!this.waiting()) return;
    this.waiting.set(false);
    await this.start();
  }

  /** REANUDAR: inmediato, salvo que haya que recuperar la pantalla completa. */
  protected async resume(): Promise<void> {
    if (this.needsFullscreen) await this.start();
    else this.canvas().resume();
  }

  protected togglePause(): void {
    if (this.paused()) void this.resume();
    else this.canvas().pause();
  }

  /** El motor avisa del final vía `gameOver`. */
  protected finish(): void {
    this.canvas().end();
  }

  /**
   * Fin de partida: abre el menú. Con sesión guarda la puntuación (una vez); sin red o como
   * invitado la deja en la cola.
   */
  protected onGameOver(score: number): void {
    this.over.set(true);
    this.finalScore.set(score);
    this.saveState.set('idle');
    this.finished.set(null);
    this.installer.markPlayed(); // cuenta como partida aunque no llegue al mínimo (SPEC 39)
    if (score < this.minScore()) return; // por debajo del mínimo del juego no se guarda
    const { id: gameId, title: gameTitle } = this.game();
    const ownerId = this.session.knownUser()?.id ?? null;
    const finished = { clientId: uuidV4(), gameId, gameTitle, score, ownerId };
    this.finished.set(finished);
    if (this.session.user()) this.save();
    else void this.enqueue(finished);
  }

  /** Guarda (o reintenta guardar) la puntuación de la partida terminada; sin red, la encola. */
  protected save(): void {
    const finished = this.finished();
    const state = this.saveState();
    if (!finished || state === 'saving' || state === 'saved' || state === 'queued') return;
    this.saveState.set('saving');
    // Sin `takeUntilDestroyed`: aunque se salga del reproductor, un fallo de red debe encolar.
    this.scores.submitScore(finished.gameId, finished.score, finished.clientId).subscribe({
      next: () => this.settle(finished, 'saved'),
      error: (error: unknown) => {
        if (isNetworkError(error)) void this.enqueue(finished);
        else this.settle(finished, 'error');
      },
    });
  }

  /** Abre la ayuda de controles; pausa la partida si estaba en marcha. */
  protected openControls(): void {
    if (this.snap().status === 'playing' && !this.over()) {
      this.canvas().pause();
      this.pausedByHelp = true;
    }
    this.controlsHelp()?.show();
  }

  /** Cierre de la ayuda: reanuda solo si la pausó ella. */
  protected onControlsClosed(): void {
    if (!this.pausedByHelp) return;
    this.pausedByHelp = false;
    this.canvas().resume();
  }

  protected restart(): void {
    this.canvas().restart();
    this.over.set(false);
    this.saveState.set('idle');
  }

  protected changeOption(opt: GameOption, event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.optionValues.update((prev) => ({ ...prev, [opt.key]: select.value }));
    this.canvas().setOption?.(opt.key, select.value);
    select.blur(); // flechas y Espacio no deben cambiar el selector
  }

  /** Salir de la partida (botón SALIR de la pausa). */
  protected leave(): void {
    this.playNavigation.leave(this.game().id);
  }

  // ========== Private methods ==========
  /** En táctil entra a pantalla completa si falta y, ya asentada, pone la partida en marcha. */
  private async start(): Promise<void> {
    const attempt = ++this.startAttempt;
    this.needsFullscreen = false;
    if (this.coarsePointer.coarse() && this.fullscreen.supported() && !this.fullscreen.active()) {
      await this.fullscreen.enter(this.playerEl().nativeElement, this.orientation());
      await new Promise((r) => setTimeout(r, 700)); // deja terminar el giro de pantalla
    }
    if (attempt === this.startAttempt) this.canvas().resume();
  }

  /** Pausa que no deshace nadie más: anula arranques pendientes y la reanudación de la ayuda. */
  private hold(): void {
    this.startAttempt++;
    this.pausedByHelp = false;
    this.canvas().pause();
  }

  private onFullscreenLost(): void {
    if (!this.coarsePointer.coarse() || this.over() || this.waiting()) return;
    this.needsFullscreen = true;
    this.hold();
  }

  private async enqueue(finished: FinishedGame): Promise<void> {
    const stored = await this.scoreQueue.add(finished);
    this.settle(finished, stored ? 'queued' : 'offline');
  }

  /** Ignora respuestas de una partida que ya no es la que se muestra. */
  private settle(finished: FinishedGame, state: SaveState): void {
    if (this.finished() === finished) this.saveState.set(state);
  }

  private controlsSeen(gameId: string): boolean {
    try {
      return localStorage.getItem(controlsSeenKey(gameId)) === '1';
    } catch {
      return false; // sin almacenamiento: se trata como no visto
    }
  }

  private markControlsSeen(gameId: string): void {
    try {
      localStorage.setItem(controlsSeenKey(gameId), '1');
    } catch {
      // sin almacenamiento: se volverá a mostrar, sin romper nada
    }
  }
}
