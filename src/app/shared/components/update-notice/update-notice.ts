import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { AppUpdateService } from '@shared/services/app-update.service';
import { filter, map, startWith } from 'rxjs';

/** `/juegos/:id/jugar`: allí un aviso interrumpiría la partida. */
const PLAYER_ROUTE = /^\/juegos\/[^/?#]+\/jugar(?:[/?#]|$)/;

/**
 * Aviso no modal «NUEVA VERSIÓN DISPONIBLE» con botón «RECARGAR». Nunca recarga solo y se oculta en
 * el reproductor (aparece al salir). El host es una región `role="status"` siempre presente.
 * @example
 * ```html
 * <app-update-notice />
 * ```
 */
@Component({
  selector: 'app-update-notice',
  templateUrl: './update-notice.html',
  styleUrl: './update-notice.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'status' },
})
export class UpdateNotice {
  // ========== Dependencies ==========
  private readonly update = inject(AppUpdateService);
  private readonly router = inject(Router);

  // ========== State ==========
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  // ========== Computed ==========
  /** Hay versión nueva y no se está jugando. */
  protected readonly visible = computed(
    () => this.update.updateReady() && !PLAYER_ROUTE.test(this.url()),
  );

  // ========== Public methods ==========
  /** Activa la versión nueva y recarga. */
  protected reload(): void {
    void this.update.reload();
  }
}
