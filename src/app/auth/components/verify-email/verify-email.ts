import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  OnInit,
  Signal,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormField, disabled, form, submit, validate } from '@angular/forms/signals';
import { AuthService, NavigationService } from '@shared/services';
import { focusFirstInvalid, rule, serverError } from '@shared/utils';
import { firstValueFrom } from 'rxjs';
import { OTP_ERROR, isValidOtp } from '@/lib/auth-validation';
import { AuthCodeFieldComponent } from '../auth-code-field/auth-code-field';

/**
 * Pantalla «CONFIRMA TU CORREO»: pide el código de 6 dígitos enviado por correo, lo verifica con
 * `AuthService.verifyEmail` (el BFF abre la sesión; después navegación completa a `/`) y permite
 * reenviarlo (Signal Forms). El error del código sale bajo el campo; los del servidor, en
 * `role="alert"`, y el reenvío en `role="status"`.
 * @example
 * ```html
 * <app-verify-email [email]="address" [resendOnOpen]="true" (back)="verifying.set(null)" />
 * ```
 */
@Component({
  selector: 'app-verify-email',
  imports: [AuthCodeFieldComponent, FormField],
  templateUrl: './verify-email.html',
  styleUrl: './verify-email.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VerifyEmailComponent implements OnInit {
  // ========== Dependencies ==========
  private readonly auth = inject(AuthService);
  private readonly navigation = inject(NavigationService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  // ========== Inputs ==========
  /** Correo que debe confirmarse. */
  readonly email = input.required<string>();
  /** Reenvía un código nuevo al abrir (p. ej. al intentar entrar con un correo sin verificar). */
  readonly resendOnOpen = input(false);

  // ========== Outputs ==========
  /** El usuario pide volver a «Iniciar sesión». */
  readonly back = output<void>();

  // ========== State ==========
  private readonly model = signal({ code: '' });
  protected readonly verifyForm = form(this.model, (path) => {
    disabled(path, () => this.pending());
    validate(
      path.code,
      rule((value) => (isValidOtp(value) ? null : OTP_ERROR)),
    );
  });
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly resending = signal(false);
  private readonly verified = signal(false);

  // ========== Computed ==========
  /** Verificando, o ya verificado y a la espera de que el navegador cambie de página. */
  protected readonly pending: Signal<boolean> = computed(
    () => this.verified() || this.verifyForm().submitting(),
  );

  // ========== Lifecycle ==========
  /** Con `resendOnOpen`, pide un código nuevo al abrir. */
  ngOnInit(): void {
    if (this.resendOnOpen()) void this.resend();
  }

  // ========== Public methods ==========
  protected onSubmit(event: Event): void {
    event.preventDefault();
    if (this.verified()) return;
    void submit(this.verifyForm, {
      action: () => this.verify(),
      onInvalid: () => this.handleInvalid(),
    });
  }

  /** Pide un código nuevo; anuncia el resultado. */
  protected async resend(): Promise<void> {
    if (this.resending()) return;
    this.resending.set(true);
    this.error.set(null);
    // Pedir otro código no es un fallo del campo: oculta su error sin borrar lo escrito.
    this.verifyForm().reset();
    try {
      await firstValueFrom(this.auth.resendCode(this.email()), { defaultValue: undefined });
      this.notice.set(`Te hemos enviado un nuevo código a ${this.email()}.`);
    } catch (error) {
      this.notice.set(null);
      this.error.set(serverError(error));
    } finally {
      this.resending.set(false);
    }
  }

  // ========== Private methods ==========
  private async verify(): Promise<void> {
    this.notice.set(null);
    this.error.set(null);
    try {
      await firstValueFrom(this.auth.verifyEmail(this.email(), this.model().code), {
        defaultValue: undefined,
      });
      this.verified.set(true);
      this.navigation.assign('/');
    } catch (error) {
      this.error.set(serverError(error));
    }
  }

  private handleInvalid(): void {
    this.notice.set(null);
    this.error.set(null);
    afterNextRender(() => focusFirstInvalid(this.host.nativeElement), { injector: this.injector });
  }
}
