import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';
import { filter } from 'rxjs';
import { NavigationService } from './navigation.service';

/**
 * Avisa de que hay una versión nueva descargada por el service worker (`VERSION_READY`) y la
 * activa bajo demanda. Nunca recarga sola, salvo si el SW queda en estado irrecuperable. Con el
 * SW desactivado (dev, SSR) no hace nada.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  // ========== Dependencies ==========
  private readonly swUpdate = inject(SwUpdate);
  private readonly navigation = inject(NavigationService);

  // ========== State ==========
  private readonly readyState = signal(false);

  // ========== Computed ==========
  /** `true` cuando hay una versión nueva lista para activar. */
  readonly updateReady = this.readyState.asReadonly();

  // ========== Lifecycle ==========
  constructor() {
    if (!this.swUpdate.isEnabled) return;
    this.swUpdate.versionUpdates
      .pipe(
        filter((event) => event.type === 'VERSION_READY'),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.readyState.set(true));
    this.swUpdate.unrecoverable
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.navigation.reload());
  }

  // ========== Public methods ==========
  /** Activa la versión nueva y recarga la página para usarla. */
  async reload(): Promise<void> {
    try {
      await this.swUpdate.activateUpdate();
    } catch {
      // Si no se pudo activar, la recarga igualmente toma la versión que sirva el SW.
    }
    this.navigation.reload();
  }
}
