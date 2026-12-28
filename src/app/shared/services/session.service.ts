import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  Injectable,
  PLATFORM_ID,
  REQUEST_CONTEXT,
  TransferState,
  computed,
  effect,
  inject,
  makeStateKey,
  signal,
  untracked,
} from '@angular/core';
import { isPlatformServer } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import type { LastUser, SessionUser } from '@shared/models';
import { LastUserStore } from './last-user.store';
import { NetworkStatusService } from './network-status.service';

const SESSION_KEY = makeStateKey<SessionUser | null>('session-user');
/** El servidor resolvió la sesión de una petición real (no en el prerender). */
const RESOLVED_KEY = makeStateKey<boolean>('session-resolved');

/**
 * Estados que significan "sin red": 0 (fallo de `fetch`) y 504, que es lo que devuelve el service
 * worker (ngsw) cuando su propio `fetch` falla.
 */
const NETWORK_ERROR_STATUSES: readonly number[] = [0, 504];

/**
 * Única fuente del jugador actual. En el servidor lo lee de `REQUEST_CONTEXT` (lo fija
 * `server.ts`) y lo vuelca en `TransferState`; en el navegador lo recupera de ahí o, en
 * rutas `Client` sin SSR, llama a `GET /api/auth/me`. No hace mutaciones ni usa SDK de auth.
 * Sin red no verifica a nadie: `user` queda `null` y `offlineUser` expone el último recordado.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  // ========== Dependencies ==========
  private readonly http = inject(HttpClient);
  private readonly transfer = inject(TransferState);
  private readonly lastUser = inject(LastUserStore);
  private readonly network = inject(NetworkStatusService);

  // ========== State ==========
  private readonly userState = signal<SessionUser | null>(null);
  private readonly loadingState = signal(true);
  private readonly offlineUserState = signal<LastUser | null>(null);
  private networkFailed = false;
  private pending: Promise<void> | null = null;

  // ========== Computed ==========
  /** Jugador con sesión, o `null` (invitado). */
  readonly user = this.userState.asReadonly();
  /** `true` hasta conocer si hay sesión. */
  readonly loading = this.loadingState.asReadonly();
  /** Último usuario verificado, solo si la sesión no se pudo leer por falta de red. */
  readonly offlineUser = this.offlineUserState.asReadonly();
  /**
   * `user` o, sin red, `offlineUser`. Solo para mostrar el nombre o asignar dueño a datos locales:
   * nunca para autorizar (guards y perfil usan `user`).
   */
  readonly knownUser = computed<Pick<SessionUser, 'id' | 'name'> | null>(
    () => this.user() ?? this.offlineUser(),
  );

  // ========== Lifecycle ==========
  constructor() {
    if (isPlatformServer(inject(PLATFORM_ID))) {
      const context = inject(REQUEST_CONTEXT, { optional: true }) as {
        user?: SessionUser | null;
      } | null;
      this.set(context?.user ?? null);
      this.transfer.set(SESSION_KEY, this.userState());
      this.transfer.set(RESOLVED_KEY, context !== null);
      return;
    }
    if (this.transfer.hasKey(SESSION_KEY)) {
      const user = this.transfer.get(SESSION_KEY, null);
      this.set(user);
      // Tras login o borrado de cuenta la página llega por SSR, sin pasar por `/api/auth/me`.
      // El `null` de una página prerenderizada no dice nada sobre la sesión.
      if (user || this.transfer.get(RESOLVED_KEY, false)) this.remember(user);
    } else {
      void this.refresh();
    }
    // Solo al recuperar la red: la primera ejecución no debe repetir una petición recién fallida.
    let wasOnline = true;
    effect(() => {
      const online = this.network.online();
      const reconnected = online && !wasOnline;
      wasOnline = online;
      if (reconnected && this.networkFailed) void untracked(() => this.refresh());
    });
  }

  // ========== Public methods ==========

  /** Vuelve a leer la sesión del servidor (tras login, logout o borrado de cuenta). */
  refresh(): Promise<void> {
    this.loadingState.set(true);
    this.pending = firstValueFrom(this.http.get<{ user: SessionUser | null }>('/api/auth/me'))
      .then((res) => {
        this.remember(res.user);
        this.settle(res.user, false);
      })
      .catch((error: unknown) =>
        this.settle(
          null,
          error instanceof HttpErrorResponse && NETWORK_ERROR_STATUSES.includes(error.status),
        ),
      );
    return this.pending;
  }

  /** Resuelve cuando se conoce la sesión (los guards esperan a esto). */
  whenLoaded(): Promise<void> {
    return this.pending ?? Promise.resolve();
  }

  // ========== Private methods ==========

  private settle(user: SessionUser | null, networkFailed: boolean): void {
    this.networkFailed = networkFailed;
    this.offlineUserState.set(networkFailed ? this.lastUser.read() : null);
    this.set(user);
  }

  private remember(user: SessionUser | null): void {
    if (user) this.lastUser.write(user);
    else this.lastUser.clear();
  }

  private set(user: SessionUser | null): void {
    this.userState.set(user);
    this.loadingState.set(false);
  }
}
