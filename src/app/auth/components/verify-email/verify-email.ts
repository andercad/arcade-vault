import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { AuthService } from '@shared/services/auth.service';
import { NavigationService } from '@shared/services/navigation.service';
import { apiErrorMessage } from '@shared/utils/api-error';
import { firstValueFrom } from 'rxjs';
import { OTP_ERROR, isValidOtp } from '@/lib/auth-validation';
import { AuthCodeFieldComponent } from '../auth-code-field/auth-code-field';

/**
 * Pantalla «CONFIRMA TU CORREO»: pide el código de 6 dígitos enviado por correo, lo verifica con
 * `AuthService.verifyEmail` (el BFF abre la sesión; después navegación completa a `/`) y permite
 * reenviarlo. Los errores se anuncian en `role="alert"` y el reenvío en `role="status"`.
 * @example
 * ```html
 * <app-verify-email [email]="address" [resendOnOpen]="true" (back)="verifying.set(null)" />
 * ```
 */
@Component({
  selector: 'app-verify-email',
  imports: [AuthCodeFieldComponent],
  templateUrl: './verify-email.html',
  styleUrl: './verify-email.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VerifyEmailComponent implements OnInit {
  // ========== Dependencies ==========
  private readonly auth = inject(AuthService);
  private readonly navigation = inject(NavigationService);

  // ========== Inputs ==========
  /** Correo que debe confirmarse. */
  readonly email = input.required<string>();
  /** Reenvía un código nuevo al abrir (p. ej. al intentar entrar con un correo sin verificar). */
  readonly resendOnOpen = input(false);

  // ========== Outputs ==========
  /** El usuario pide volver a «Iniciar sesión». */
  readonly back = output<void>();

  // ========== State ==========
  protected readonly code = signal('');
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly invalid = signal(false);
  protected readonly pending = signal(false);
  protected readonly resending = signal(false);

  // ========== Lifecycle ==========
  /**
   *
   */
  ngOnInit(): void {
    if (this.resendOnOpen()) void this.resend();
  }

  // ========== Event handlers ==========
  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.pending()) return;
    const otp = this.code();
    this.notice.set(null);
    if (!isValidOtp(otp)) {
      this.error.set(OTP_ERROR);
      this.invalid.set(true);
      return;
    }
    this.error.set(null);
    this.invalid.set(false);
    this.pending.set(true);
    try {
      await firstValueFrom(this.auth.verifyEmail(this.email(), otp));
      this.navigation.assign('/');
    } catch (error) {
      this.error.set(apiErrorMessage(error));
      this.invalid.set(true);
      this.pending.set(false);
    }
  }

  /** Pide un código nuevo; anuncia el resultado. */
  protected async resend(): Promise<void> {
    if (this.resending()) return;
    this.resending.set(true);
    this.error.set(null);
    this.invalid.set(false);
    try {
      await firstValueFrom(this.auth.resendCode(this.email()));
      this.notice.set(`Te hemos enviado un nuevo código a ${this.email()}.`);
    } catch (error) {
      this.notice.set(null);
      this.error.set(apiErrorMessage(error));
    } finally {
      this.resending.set(false);
    }
  }
}
