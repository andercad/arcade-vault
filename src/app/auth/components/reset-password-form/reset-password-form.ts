import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  Signal,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { FormField, disabled, form, submit, validate } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { AuthService } from '@shared/services';
import { focusFirstInvalid, rule, serverError } from '@shared/utils';
import { firstValueFrom } from 'rxjs';
import {
  EMAIL_ERROR,
  OTP_ERROR,
  isValidEmail,
  isValidOtp,
  validatePassword,
} from '@/lib/auth-validation';
import { AuthCodeFieldComponent } from '../auth-code-field/auth-code-field';

interface ResetModel {
  email: string;
  code: string;
  pass: string;
  repeat: string;
}

/**
 * Formulario de `/auth/reset-password`: correo (relleno desde `?email`), código de 6 dígitos
 * recibido por correo (con «REENVIAR CÓDIGO» → `forgotPassword`), nueva contraseña y repetición
 * (Signal Forms). Valida todo antes de llamar a `AuthService.recover`; el éxito no abre sesión y navega a
 * `/login?reset=1`.
 * @example
 * ```html
 * <app-reset-password-form [email]="email()" />
 * ```
 */
@Component({
  selector: 'app-reset-password-form',
  imports: [AuthCodeFieldComponent, FormField],
  templateUrl: './reset-password-form.html',
  styleUrl: './reset-password-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResetPasswordFormComponent {
  // ========== Dependencies ==========
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  // ========== Inputs ==========
  /** Correo con el que rellenar el campo (`?email`); si llega, el foco va al código. */
  readonly email = input<string | null | undefined>(null);

  // ========== State ==========
  /** Si cambia `email`, se sustituye solo el correo; el resto de lo escrito se conserva. */
  private readonly model = linkedSignal<string, ResetModel>({
    source: () => this.email() ?? '',
    computation: (email, previous) => ({
      ...(previous?.value ?? { code: '', pass: '', repeat: '' }),
      email,
    }),
  });
  protected readonly resetForm = form(this.model, (path) => {
    disabled(path, () => this.pending());
    validate(
      path.email,
      rule((value) => (isValidEmail(value.trim()) ? null : EMAIL_ERROR)),
    );
    validate(
      path.code,
      rule((value) => (isValidOtp(value) ? null : OTP_ERROR)),
    );
    validate(path.pass, rule(validatePassword));
    validate(path.repeat, ({ value, valueOf }) =>
      value() === valueOf(path.pass)
        ? undefined
        : { kind: 'mismatch', message: 'Las contraseñas no coinciden.' },
    );
  });
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly resending = signal(false);
  private readonly changed = signal(false);

  // ========== Computed ==========
  /** Guardando, o ya cambiada y saliendo de la pantalla. */
  protected readonly pending: Signal<boolean> = computed(
    () => this.changed() || this.resetForm().submitting(),
  );

  // ========== Public methods ==========
  protected onSubmit(event: Event): void {
    event.preventDefault();
    if (this.changed()) return;
    void submit(this.resetForm, {
      action: () => this.recover(),
      onInvalid: () => this.handleInvalid(),
    });
  }

  /** Pide un código nuevo para el correo indicado; la respuesta es la misma exista o no la cuenta. */
  protected async resend(): Promise<void> {
    if (this.resending()) return;
    const email = this.model().email.trim();
    this.notice.set(null);
    this.error.set(null);
    // Pedir otro código solo exige el correo: el error del código no viene a cuento.
    this.resetForm.code().reset();
    if (!isValidEmail(email)) {
      this.resetForm.email().markAsTouched();
      this.focusInvalid();
      return;
    }
    this.resending.set(true);
    try {
      await firstValueFrom(this.auth.forgotPassword(email), { defaultValue: undefined });
      this.notice.set(`Si ${email} tiene una cuenta, recibirás un nuevo código.`);
    } catch (error) {
      this.error.set(serverError(error));
    } finally {
      this.resending.set(false);
    }
  }

  // ========== Private methods ==========
  private async recover(): Promise<void> {
    const { email, code, pass } = this.model();
    this.error.set(null);
    this.notice.set(null);
    try {
      await firstValueFrom(this.auth.recover(email.trim(), code, pass), {
        defaultValue: undefined,
      });
      await this.router.navigate(['/login'], { queryParams: { reset: '1' } });
      this.changed.set(true);
    } catch (error) {
      this.error.set(serverError(error));
    }
  }

  private handleInvalid(): void {
    this.error.set(null);
    this.notice.set(null);
    this.focusInvalid();
  }

  private focusInvalid(): void {
    afterNextRender(() => focusFirstInvalid(this.host.nativeElement), { injector: this.injector });
  }
}
