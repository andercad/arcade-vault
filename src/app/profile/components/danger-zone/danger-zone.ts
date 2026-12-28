import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  Signal,
  viewChild,
} from '@angular/core';
import { FormField, disabled, form, submit, validate } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import { ProfileService } from '@profile/services';
import { focusFirstInvalid, rule, serverError } from '@shared/utils';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), a[href]';

/**
 * «Zona peligrosa» de `/perfil`: botón que abre el modal «Eliminar cuenta», donde hay que
 * escribir el usuario para confirmar (Signal Forms; si no coincide, el error sale bajo el campo
 * al salir de él o al pulsar ELIMINAR). El
 * modal es un `dialog` modal: foco atrapado, `Esc`/CANCELAR/fondo cierran y el foco vuelve al
 * botón que lo abrió. Con el borrado hecho emite `deleted`.
 * @example
 * ```html
 * <app-danger-zone [username]="user.name" (deleted)="onDeleted()" />
 * ```
 */
@Component({
  selector: 'app-danger-zone',
  imports: [FormField],
  templateUrl: './danger-zone.html',
  styleUrl: './danger-zone.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'close()' },
})
export class DangerZoneComponent {
  // ========== Dependencies ==========
  private readonly profile = inject(ProfileService);
  private readonly injector = inject(Injector);

  // ========== Inputs ==========
  /** Usuario actual: lo que hay que escribir para confirmar. */
  readonly username = input.required<string>();
  // ========== Outputs ==========
  /** La cuenta se eliminó en el servidor. */
  readonly deleted = output<void>();

  // ========== State ==========
  protected readonly open = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly removed = signal(false);
  private readonly model = signal({ confirm: '' });
  protected readonly confirmForm = form(this.model, (path) => {
    disabled(path, () => this.pending());
    validate(
      path.confirm,
      rule((value) =>
        value.trim() && value.trim().toUpperCase() === this.username()
          ? null
          : 'El usuario no coincide.',
      ),
    );
  });

  // ========== Computed ==========
  /** Borrando, o ya borrada y a la espera de que la página navegue. */
  protected readonly pending: Signal<boolean> = computed(
    () => this.removed() || this.confirmForm().submitting(),
  );

  // ========== Queries ==========
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

  // ========== Public methods ==========
  protected show(): void {
    this.confirmForm().reset({ confirm: '' });
    this.error.set(null);
    this.open.set(true);
    afterNextRender(() => this.field()?.nativeElement.focus(), { injector: this.injector });
  }

  /** Cierra el modal (no mientras borra) y devuelve el foco al botón que lo abrió. */
  protected close(): void {
    if (!this.open() || this.pending()) return;
    this.open.set(false);
    this.confirmForm().reset({ confirm: '' });
    this.error.set(null);
    afterNextRender(() => this.trigger().nativeElement.focus(), { injector: this.injector });
  }

  /** Un clic en el fondo (no dentro del modal) cierra. */
  protected onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }

  /** Mantiene `Tab` y `Shift+Tab` dentro del modal. */
  protected trapFocus(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    const items = Array.from(
      this.dialog()?.nativeElement.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [],
    );
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !items.includes(active as HTMLElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    if (this.removed()) return;
    void submit(this.confirmForm, {
      action: () => this.remove(),
      onInvalid: () => this.handleInvalid(),
    });
  }

  // ========== Private methods ==========
  private async remove(): Promise<void> {
    this.error.set(null);
    try {
      await firstValueFrom(this.profile.deleteAccount(this.model().confirm), {
        defaultValue: undefined,
      });
      this.removed.set(true);
      this.deleted.emit();
    } catch (error) {
      this.error.set(serverError(error));
    }
  }

  private handleInvalid(): void {
    this.error.set(null);
    afterNextRender(
      () => {
        const dialog = this.dialog()?.nativeElement;
        if (dialog) focusFirstInvalid(dialog);
      },
      { injector: this.injector },
    );
  }
}
