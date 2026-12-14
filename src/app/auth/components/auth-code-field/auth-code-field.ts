import {
  ChangeDetectionStrategy,
  Component,
  afterNextRender,
  input,
  model,
  output,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { OTP_LENGTH } from '@/lib/auth-validation';

/**
 * Campo de código de un solo uso (OTP) de 6 dígitos: solo admite dígitos, sugiere el código del
 * SMS/correo (`one-time-code`) y puede ofrecer «REENVIAR CÓDIGO». No valida ni envía: el host
 * decide cuándo es válido y enlaza su error con `invalid`/`describedBy`.
 * @example
 * ```html
 * <app-auth-code-field
 *   inputId="verify-code"
 *   [(value)]="code"
 *   [invalid]="codeInvalid()"
 *   describedBy="verify-error"
 *   [autofocus]="true"
 *   [resendable]="true"
 *   [resending]="resending()"
 *   (resend)="resendCode()"
 * />
 * ```
 */
@Component({
  selector: 'app-auth-code-field',
  templateUrl: './auth-code-field.html',
  styleUrl: './auth-code-field.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthCodeFieldComponent {
  // ========== Inputs ==========
  /** Código introducido (solo dígitos, máximo `OTP_LENGTH`); enlazable con `[(value)]`. */
  readonly value = model('');
  /** `id` del `<input>` (único en la página; lo usa el `label`). */
  readonly inputId = input('auth-code');
  /** Enfoca el campo al mostrarse. */
  readonly autofocus = input(false);
  /** Marca el campo como inválido (`aria-invalid`). */
  readonly invalid = input(false);
  /** `id` del elemento con el error del host (`aria-describedby`). */
  readonly describedBy = input<string | null>(null);
  /** Deshabilita el campo (p. ej. envío en curso). */
  readonly disabled = input(false);
  /** Muestra el botón «REENVIAR CÓDIGO». */
  readonly resendable = input(false);
  /** Reenvío en curso: deshabilita el botón y cambia su rótulo. */
  readonly resending = input(false);

  // ========== Outputs ==========
  /** El usuario pidió reenviar el código. */
  readonly resend = output<void>();

  // ========== State ==========
  protected readonly length = OTP_LENGTH;
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  constructor() {
    afterNextRender(() => {
      if (this.autofocus()) this.field().nativeElement.focus();
    });
  }

  // ========== Event handlers ==========
  protected onInput(event: Event): void {
    const element = event.target as HTMLInputElement;
    const digits = element.value.replace(/\D/g, '').slice(0, OTP_LENGTH);
    element.value = digits;
    this.value.set(digits);
  }
}
