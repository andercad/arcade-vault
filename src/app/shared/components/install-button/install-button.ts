import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { InstallService } from '@shared/services';

let nextId = 0;

/**
 * Opción fija «Instalar app» (SPEC 39): abre el diálogo nativo o, en iOS, despliega y pliega las
 * instrucciones. No pinta nada si no se puede instalar. Cancelar el diálogo no cuenta como rechazo.
 * @example
 * ```html
 * <app-install-button />
 * ```
 */
@Component({
  selector: 'app-install-button',
  templateUrl: './install-button.html',
  styleUrl: './install-button.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstallButton {
  // ========== Dependencies ==========
  private readonly installer = inject(InstallService);

  // ========== State ==========
  /** Instrucciones de iOS desplegadas. */
  protected readonly expanded = signal(false);
  protected readonly helpId = `install-help-${nextId++}`;

  // ========== Computed ==========
  protected readonly mode = this.installer.mode;

  // ========== Public methods ==========
  protected activate(): void {
    if (this.mode() === 'ios') this.expanded.update((open) => !open);
    else void this.installer.install();
  }
}
