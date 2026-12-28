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
import type { FormValueControl } from '@angular/forms/signals';
import { OTP_LENGTH } from '@/lib/auth-validation';

/**
 * Campo de código de un solo uso (OTP) de 6 dígitos: solo admite dígitos, sugiere el código del
 * SMS/correo (`one-time-code`) y puede ofrecer «REENVIAR CÓDIGO». Es un control de Signal Forms
 * (`[formField]`) y no valida ni envía: el host proyecta su mensaje de error (sale bajo el campo)
 * y lo enlaza con `describedBy`.
 * @example
 * ```html
 * <app-auth-code-field
 *   inputId="verify-code"
 *   [formField]="verifyForm.code"
 *   describedBy="verify-code-error"
 *   [autofocus]="true"
 *   [resendable]="true"
 *   [resending]="resending()"
 *   (resend)="resendCode()"
 * >
 *   <p class="field-error" id="verify-code-error">…</p>
 * </app-auth-code-field>
 * ```
 */
@Component({
  selector: 'app-auth-code-field',
  templateUrl: './auth-code-field.html',
  styleUrl: './auth-code-field.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthCodeFieldComponent implements FormValueControl<string> {
  // ========== Inputs ==========
  /** Código introducido (solo dígitos, máximo `OTP_LENGTH`); enlazable con `[(value)]`. */
  readonly value = model('');
  /** `id` del `<input>` (único en la página; lo usa el `label`). */
  readonly inputId = input('auth-code');
  /** Enfoca el campo al mostrarse. */
  readonly autofocus = input(false);
  /** El valor no cumple las reglas; `aria-invalid` solo si además está `touched`. */
  readonly invalid = input(false);
  /** El campo ya se ha visitado o se ha intentado enviar. */
  readonly touched = input(false);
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
  /** El foco salió del campo. */
  readonly touch = output<void>();

  // ========== State ==========
  protected readonly length = OTP_LENGTH;
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  constructor() {
    afterNextRender(() => {
      if (this.autofocus()) this.focus();
    });
  }

  // ========== Public methods ==========
  /** Enfoca el `<input>`. */
  focus(options?: FocusOptions): void {
    this.field().nativeElement.focus(options);
  }

  // ========== Event handlers ==========
  protected onInput(event: Event): void {
    const element = event.target as HTMLInputElement;
    const digits = element.value.replace(/\D/g, '').slice(0, OTP_LENGTH);
    element.value = digits;
    this.value.set(digits);
  }
}
