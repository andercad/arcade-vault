import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '@shared/services/auth.service';
import { apiErrorMessage } from '@shared/utils/api-error';
import { firstValueFrom } from 'rxjs';
import {
  EMAIL_ERROR,
  OTP_ERROR,
  isValidEmail,
  isValidOtp,
  validatePassword,
} from '@/lib/auth-validation';
import { AuthCodeFieldComponent } from '../auth-code-field/auth-code-field';

type Field = 'email' | 'code' | 'pass' | 'repeat';

/**
 * Formulario de `/auth/reset-password`: correo (relleno desde `?email`), código de 6 dígitos
 * recibido por correo (con «REENVIAR CÓDIGO» → `forgotPassword`), nueva contraseña y repetición.
 * Valida todo antes de llamar a `AuthService.recover`; el éxito no abre sesión y navega a
 * `/login?reset=1`.
 * @example
 * ```html
 * <app-reset-password-form [email]="email()" />
 * ```
 */
@Component({
  selector: 'app-reset-password-form',
  imports: [AuthCodeFieldComponent],
  templateUrl: './reset-password-form.html',
  styleUrl: './reset-password-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResetPasswordFormComponent {
  // ========== Dependencies ==========
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  // ========== Inputs ==========
  /** Correo con el que rellenar el campo (`?email`); si llega, el foco va al código. */
  readonly email = input<string | null | undefined>(null);

  // ========== State ==========
  protected readonly emailValue = linkedSignal(() => this.email() ?? '');
  protected readonly code = signal('');
  protected readonly pass = signal('');
  protected readonly repeat = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly invalid = signal<readonly Field[]>([]);
  protected readonly pending = signal(false);
  protected readonly resending = signal(false);

  // ========== Event handlers ==========
  protected update(field: 'email' | 'pass' | 'repeat', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    (field === 'email' ? this.emailValue : field === 'pass' ? this.pass : this.repeat).set(value);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.pending()) return;
    const email = this.emailValue().trim();
    const pass = this.pass();

    this.notice.set(null);
    const [field, message] = this.firstProblem(email, pass);
    this.error.set(message);
    this.invalid.set(field ? [field] : []);
    if (message) return;

    this.pending.set(true);
    try {
      await firstValueFrom(this.auth.recover(email, this.code(), pass));
      await this.router.navigate(['/login'], { queryParams: { reset: '1' } });
    } catch (error) {
      this.error.set(apiErrorMessage(error));
    } finally {
      this.pending.set(false);
    }
  }

  /** Pide un código nuevo para el correo indicado; la respuesta es la misma exista o no la cuenta. */
  protected async resend(): Promise<void> {
    if (this.resending()) return;
    const email = this.emailValue().trim();
    this.notice.set(null);
    if (!isValidEmail(email)) {
      this.error.set(EMAIL_ERROR);
      this.invalid.set(['email']);
      return;
    }
    this.error.set(null);
    this.invalid.set([]);
    this.resending.set(true);
    try {
      await firstValueFrom(this.auth.forgotPassword(email));
      this.notice.set(`Si ${email} tiene una cuenta, recibirás un nuevo código.`);
    } catch (error) {
      this.error.set(apiErrorMessage(error));
    } finally {
      this.resending.set(false);
    }
  }

  protected isInvalid(field: Field): boolean {
    return this.invalid().includes(field);
  }

  // ========== Private methods ==========
  /** Primer campo que incumple las reglas y su mensaje, en el orden del formulario. */
  private firstProblem(email: string, pass: string): [Field | null, string | null] {
    if (!isValidEmail(email)) return ['email', EMAIL_ERROR];
    if (!isValidOtp(this.code())) return ['code', OTP_ERROR];
    const weak = validatePassword(pass);
    if (weak) return ['pass', weak];
    if (pass !== this.repeat()) return ['repeat', 'Las contraseñas no coinciden.'];
    return [null, null];
  }
}
