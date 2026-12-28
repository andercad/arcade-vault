import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  Signal,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { FormField, disabled, form, submit, validate } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { AuthService } from '@shared/services';
import { focusFirstInvalid, rule, serverError } from '@shared/utils';
import { firstValueFrom } from 'rxjs';
import { EMAIL_ERROR, isValidEmail } from '@/lib/auth-validation';

/**
 * Recuperar contraseña (Signal Forms): valida el correo y pide el código a `AuthService`. La respuesta es la
 * misma exista o no la cuenta, para no enumerar correos; tras el éxito navega a
 * `/auth/reset-password?email=…` donde se introduce el código y la nueva contraseña.
 * @example
 * ```html
 * <app-forgot-password (back)="forgot.set(false)" />
 * ```
 */
@Component({
  selector: 'app-forgot-password',
  imports: [FormField],
  templateUrl: './forgot-password.html',
  styleUrl: './forgot-password.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ForgotPasswordComponent {
  // ========== Dependencies ==========
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  // ========== Outputs ==========
  /** El usuario pide volver a «Iniciar sesión». */
  readonly back = output<void>();

  // ========== State ==========
  private readonly model = signal({ email: '' });
  protected readonly forgotForm = form(this.model, (path) => {
    disabled(path, () => this.pending());
    validate(
      path.email,
      rule((value) => (isValidEmail(value.trim()) ? null : EMAIL_ERROR)),
    );
  });
  protected readonly error = signal<string | null>(null);
  private readonly sent = signal(false);

  // ========== Computed ==========
  /** Pidiendo el código, o ya pedido y saliendo de la pantalla. */
  protected readonly pending: Signal<boolean> = computed(
    () => this.sent() || this.forgotForm().submitting(),
  );

  // ========== Public methods ==========
  protected onSubmit(event: Event): void {
    event.preventDefault();
    if (this.sent()) return;
    void submit(this.forgotForm, {
      action: () => this.send(),
      onInvalid: () => this.handleInvalid(),
    });
  }

  // ========== Private methods ==========
  private async send(): Promise<void> {
    const email = this.model().email.trim();
    this.error.set(null);
    try {
      await firstValueFrom(this.auth.forgotPassword(email), { defaultValue: undefined });
      await this.router.navigate(['/auth/reset-password'], { queryParams: { email } });
      this.sent.set(true);
    } catch (error) {
      this.error.set(serverError(error));
    }
  }

  private handleInvalid(): void {
    this.error.set(null);
    afterNextRender(() => focusFirstInvalid(this.host.nativeElement), { injector: this.injector });
  }
}
