import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ResetPasswordFormComponent } from '../../components/reset-password-form/reset-password-form';

/**
 * Ruta `/auth/reset-password` (renderizada en cliente). Lee el `?email` opcional (lo añade
 * «Recuperar contraseña» tras pedir el código) y se lo pasa al formulario para rellenarlo.
 */
@Component({
  selector: 'app-reset-password-page',
  imports: [ResetPasswordFormComponent],
  templateUrl: './reset-password-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class ResetPasswordPageComponent {
  // ========== Inputs ==========
  /** Query param `?email=` (binding de la ruta). */
  readonly email = input<string>();
}
