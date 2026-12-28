import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import {
  AppUpdateService,
  InstallService,
  NetworkStatusService,
  ScoreSyncService,
} from '@shared/services';
import { installInstructions, isPlayerUrl } from '@shared/utils';

/**
 * Aviso no modal para instalar la app (SPEC 39): «INSTALAR» y «AHORA NO», o las instrucciones en
 * iOS y Firefox. No roba el foco, se oculta en el reproductor y espera mientras haya otro aviso (sin conexión,
 * versión nueva o puntuaciones). El host es una región `role="status"` siempre presente.
 * @example
 * ```html
 * <app-install-notice />
 * ```
 */
@Component({
  selector: 'app-install-notice',
  templateUrl: './install-notice.html',
  styleUrl: './install-notice.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'status' },
})
export class InstallNotice {
  // ========== Dependencies ==========
  private readonly installer = inject(InstallService);
  private readonly network = inject(NetworkStatusService);
  private readonly update = inject(AppUpdateService);
  private readonly sync = inject(ScoreSyncService);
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
  /** Toca ofrecer la instalación, no se está jugando y no hay otro aviso. */
  protected readonly visible = computed(
    () =>
      this.installer.shouldOffer() &&
      !isPlayerUrl(this.url()) &&
      this.network.online() &&
      !this.update.updateReady() &&
      !this.sync.result(),
  );
  protected readonly mode = this.installer.mode;
  protected readonly instructions = computed(() => installInstructions(this.mode()));

  // ========== Public methods ==========
  /** Abre el diálogo nativo; cancelarlo cuenta como rechazo. */
  protected async install(): Promise<void> {
    if ((await this.installer.install()) === 'dismissed') this.installer.dismiss();
  }

  /** «AHORA NO». */
  protected dismiss(): void {
    this.installer.dismiss();
  }
}
