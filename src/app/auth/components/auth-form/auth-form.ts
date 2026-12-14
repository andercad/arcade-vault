import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { AuthService } from '@shared/services/auth.service';
import { NavigationService } from '@shared/services/navigation.service';
import { PendingScoreStore } from '@shared/services/pending-score.store';
import { apiErrorMessage } from '@shared/utils/api-error';
import { formatScore } from '@shared/utils/format';
import { firstValueFrom } from 'rxjs';
import { validatePassword, validateSignIn, validateSignUp } from '@/lib/auth-validation';
import { ForgotPasswordComponent } from '../forgot-password/forgot-password';
import { VerifyEmailComponent } from '../verify-email/verify-email';

type Tab = 'in' | 'up';
type Field = 'user' | 'email' | 'pass';

/** Valores válidos de relleno para comprobar un campo aislado con las reglas de `lib/`. */
const OK_EMAIL = 'a@b.co';
const OK_USERNAME = 'abc';
const OK_PASSWORD = 'Aa1!aaaa';

/** Correo sin verificar indicado por el BFF (403 con `needsVerification`), o `null`. */
function unverifiedEmail(error: unknown): string | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const body = error.error as { needsVerification?: unknown; email?: unknown } | null;
  return body?.needsVerification === true && typeof body.email === 'string' ? body.email : null;
}

/**
 * Formulario de acceso: pestañas iniciar sesión (usuario o correo) / crear cuenta, validación
 * con `lib/auth-validation.ts` antes de enviar a `AuthService`, botones Google/GitHub,
 * «¿Olvidaste tu contraseña?» y «Jugar como invitado». Tras entrar hace una navegación completa
 * a `/` para releer la sesión; un registro que exige confirmar el correo (o un acceso con
 * correo sin verificar) muestra «Confirma tu correo» con el código de 6 dígitos. Google/GitHub navegan a `/auth/oauth/:provider` (ruta Express).
 */
@Component({
  selector: 'app-auth-form',
  imports: [ForgotPasswordComponent, VerifyEmailComponent],
  templateUrl: './auth-form.html',
  styleUrl: './auth-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthFormComponent {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly navigation = inject(NavigationService);
  private readonly pendingScoreStore = inject(PendingScoreStore);

  // ========== Inputs ==========
  /** Error inicial (p. ej. fallo del callback OAuth). */
  readonly initialError = input<string | null>(null);
  /** Aviso inicial (p. ej. «Email confirmado»). */
  readonly initialNotice = input<string | null>(null);

  // ========== State ==========
  protected readonly tab = signal<Tab>('in');
  protected readonly user = signal('');
  protected readonly email = signal('');
  protected readonly pass = signal('');
  protected readonly forgot = signal(false);
  protected readonly error = linkedSignal<string | null>(() => this.initialError());
  protected readonly notice = linkedSignal<string | null>(() => this.initialNotice());
  protected readonly invalid = signal<readonly Field[]>([]);
  /** Envío en curso: bloquea reenvíos y deshabilita el botón. */
  protected readonly pending = signal(false);
  /** Correo por confirmar (muestra «Confirma tu correo»); `resend` reenvía el código al abrir. */
  protected readonly verifying = signal<{ email: string; resend: boolean } | null>(null);

  /** Aviso de la puntuación del invitado que se guardará al entrar (SPEC 35), o `null`. */
  protected readonly pendingScoreNotice = signal<string | null>(this.pendingScoreText());

  // ========== Event handlers ==========
  protected switchTab(next: Tab): void {
    this.tab.set(next);
    this.error.set(null);
    this.notice.set(null);
    this.invalid.set([]);
  }

  protected update(field: Field, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    (field === 'user' ? this.user : field === 'email' ? this.email : this.pass).set(value);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.pending()) return;
    const user = this.user().trim();
    const email = this.email().trim();
    const pass = this.pass();
    const signIn = this.tab() === 'in';
    const message = signIn
      ? validateSignIn({ identifier: user, password: pass })
      : validateSignUp({ username: user, email, password: pass });

    this.notice.set(null);
    this.error.set(message);
    this.invalid.set(message ? this.failingFields(signIn, user, email, pass) : []);
    if (message) return;

    this.pending.set(true);
    try {
      if (signIn) {
        await firstValueFrom(this.auth.signIn({ identifier: user, password: pass }));
        this.navigation.assign('/');
      } else {
        const result = await firstValueFrom(
          this.auth.signUp({ username: user, email, password: pass }),
        );
        if (result.needsConfirmation) {
          this.verifying.set({ email: result.email, resend: false });
          this.pass.set('');
        } else {
          this.navigation.assign('/');
        }
      }
    } catch (error) {
      const unverified = unverifiedEmail(error);
      if (unverified) {
        this.verifying.set({ email: unverified, resend: true });
        this.pass.set('');
      } else {
        this.error.set(apiErrorMessage(error));
      }
    } finally {
      this.pending.set(false);
    }
  }

  /** Vuelve al acceso desde «Confirma tu correo». */
  protected backToSignIn(): void {
    this.verifying.set(null);
    this.tab.set('in');
  }

  /** Inicia OAuth con una navegación completa: el servidor guarda el verificador PKCE. */
  protected oauth(provider: 'google' | 'github'): void {
    this.navigation.assign(`/auth/oauth/${provider}`);
  }

  protected guest(): void {
    void this.router.navigateByUrl('/');
  }

  protected openForgot(): void {
    this.error.set(null);
    this.notice.set(null);
    this.forgot.set(true);
  }

  protected isInvalid(field: Field): boolean {
    return this.invalid().includes(field);
  }

  // ========== Private ==========
  /** Campos que incumplen las reglas, comprobados de uno en uno con relleno válido. */
  private pendingScoreText(): string | null {
    const pending = this.pendingScoreStore.read();
    if (!pending) return null;
    const game = pending.gameTitle.toUpperCase();
    return `TIENES ${formatScore(pending.score)} PTS EN ${game} PENDIENTES · SE GUARDARÁN AL ENTRAR`;
  }

  private failingFields(signIn: boolean, user: string, email: string, pass: string): Field[] {
    const failing: Field[] = [];
    if (signIn) {
      if (validateSignIn({ identifier: user, password: 'x' })) failing.push('user');
      if (!pass) failing.push('pass');
      return failing;
    }
    if (validateSignUp({ username: user, email: OK_EMAIL, password: OK_PASSWORD })) {
      failing.push('user');
    }
    if (validateSignUp({ username: OK_USERNAME, email, password: OK_PASSWORD })) {
      failing.push('email');
    }
    if (validatePassword(pass)) failing.push('pass');
    return failing;
  }
}
