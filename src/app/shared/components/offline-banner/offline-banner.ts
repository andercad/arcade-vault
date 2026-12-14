import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NetworkStatusService } from '@shared/services/network-status.service';

/**
 * Banda «SIN CONEXIÓN» mientras el navegador esté offline. El host es una región `role="status"`
 * siempre presente (para que el cambio se anuncie) y no ocupa espacio cuando hay red.
 * @example
 * ```html
 * <app-offline-banner />
 * ```
 */
@Component({
  selector: 'app-offline-banner',
  templateUrl: './offline-banner.html',
  styleUrl: './offline-banner.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'status' },
})
export class OfflineBanner {
  // ========== Dependencies ==========
  protected readonly network = inject(NetworkStatusService);
}
