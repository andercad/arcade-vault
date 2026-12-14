import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { AuthFormComponent } from '../../components/auth-form/auth-form';

const OAUTH_ERROR =
  'No se pudo completar el acceso. Inténtalo de nuevo o entra con tu usuario y contraseña.';
const RESET_NOTICE = 'Contraseña cambiada. Inicia sesión con la nueva.';
const CONFIRMED_NOTICE = 'Email confirmado. Ya puedes iniciar sesión con tu cuenta.';

/**
 * Ruta `/login` (renderizada en cliente, solo UI hasta la SPEC 26). `?error=oauth` y
 * `?confirmed=1` y `?reset=1` (tras cambiar la contraseña con el código) muestran sus avisos.
 */
@Component({
  selector: 'app-login-page',
  imports: [AuthFormComponent],
  templateUrl: './login-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class LoginPageComponent {
  // ========== Inputs ==========
  /** Query param `?error=` (binding de la ruta). */
  readonly error = input<string>();
  /** Query param `?confirmed=` (binding de la ruta). */
  readonly confirmed = input<string>();
  /** Query param `?reset=` (binding de la ruta). */
  readonly reset = input<string>();

  // ========== Computed ==========
  protected readonly initialError = computed(() => (this.error() === 'oauth' ? OAUTH_ERROR : null));
  protected readonly initialNotice = computed(() => {
    if (this.confirmed() === '1') return CONFIRMED_NOTICE;
    return this.reset() === '1' ? RESET_NOTICE : null;
  });
}
