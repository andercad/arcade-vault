import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
  Signal,
} from '@angular/core';
import { FormField, disabled, form, submit, validate } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import { validatePassword } from '@/lib/auth-validation';
import { ProfileService, type ChangePasswordInput } from '@profile/services';
import { focusFirstInvalid, rule, serverError } from '@shared/utils';

const EMPTY: ChangePasswordInput = { current: '', password: '', repeat: '' };

/**
 * Sección desplegable «Cambiar contraseña» de `/perfil` (solo para cuentas con identidad email;
 * lo decide la página). Pide la actual, la nueva y su repetición (Signal Forms); el servidor
 * vuelve a validar y verifica la actual. Al terminar se cierra con el aviso «Contraseña actualizada.».
 * @example
 * ```html
 * <app-password-section />
 * ```
 */
@Component({
  selector: 'app-password-section',
  imports: [FormField],
  templateUrl: './password-section.html',
  styleUrl: './password-section.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PasswordSectionComponent {
  // ========== Dependencies ==========
  private readonly profile = inject(ProfileService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  // ========== State ==========
  protected readonly open = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly done = signal(false);
  private readonly model = signal<ChangePasswordInput>({ ...EMPTY });
  protected readonly passwordForm = form(this.model, (path) => {
    disabled(path, () => this.pending());
    validate(
      path.current,
      rule((value) => (value ? null : 'Introduce tu contraseña actual.')),
    );
    validate(path.password, rule(validatePassword));
    validate(path.repeat, ({ value, valueOf }) =>
      value() === valueOf(path.password)
        ? undefined
        : { kind: 'mismatch', message: 'Las contraseñas no coinciden.' },
    );
  });

  // ========== Computed ==========
  protected readonly pending: Signal<boolean> = computed(() => this.passwordForm().submitting());

  // ========== Public methods ==========
  protected show(): void {
    this.done.set(false);
    // Quitar del DOM el campo enfocado dispara su `blur` y lo deja `touched` tras `cancel`.
    this.passwordForm().reset();
    this.open.set(true);
  }

  protected cancel(): void {
    this.open.set(false);
    this.error.set(null);
    this.passwordForm().reset({ ...EMPTY });
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    void submit(this.passwordForm, {
      action: () => this.save(),
      onInvalid: () => this.handleInvalid(),
    });
  }

  // ========== Private methods ==========
  private async save(): Promise<void> {
    this.error.set(null);
    this.done.set(false);
    try {
      await firstValueFrom(this.profile.changePassword({ ...this.model() }), {
        defaultValue: undefined,
      });
      this.passwordForm().reset({ ...EMPTY });
      this.open.set(false);
      this.done.set(true);
    } catch (error) {
      this.error.set(serverError(error));
    }
  }

  private handleInvalid(): void {
    this.error.set(null);
    afterNextRender(() => focusFirstInvalid(this.host.nativeElement), { injector: this.injector });
  }
}
