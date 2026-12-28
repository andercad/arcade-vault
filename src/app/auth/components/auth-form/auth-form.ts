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
import { HttpErrorResponse } from '@angular/common/http';
import { FormField, applyWhen, form, maxLength, submit, validate } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { AuthService, NavigationService, ScoreQueueStore } from '@shared/services';
import { focusFirstInvalid, formatScore, rule, serverError } from '@shared/utils';
import { firstValueFrom } from 'rxjs';
import {
  EMAIL_ERROR,
  USERNAME_ERROR,
  USERNAME_RE,
  isValidEmail,
  validatePassword,
  validateSignIn,
} from '@/lib/auth-validation';
import { ForgotPasswordComponent } from '../forgot-password/forgot-password';
import { VerifyEmailComponent } from '../verify-email/verify-email';

type Tab = 'in' | 'up';

/** Correo sin verificar indicado por el BFF (403 con `needsVerification`), o `null`. */
function unverifiedEmail(error: unknown): string | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  const body = error.error as { needsVerification?: unknown; email?: unknown } | null;
  return body?.needsVerification === true && typeof body.email === 'string' ? body.email : null;
}

/**
 * Formulario de acceso: pestañas iniciar sesión (usuario o correo) / crear cuenta (Signal Forms),
 * validación por campo con `lib/auth-validation.ts` antes de enviar a `AuthService`, botones Google/GitHub,
 * «¿Olvidaste tu contraseña?» y «Jugar como invitado». Tras entrar hace una navegación completa
 * a `/` para releer la sesión; un registro que exige confirmar el correo (o un acceso con
 * correo sin verificar) muestra «Confirma tu correo» con el código de 6 dígitos. Google/GitHub navegan a `/auth/oauth/:provider` (ruta Express).
 */
@Component({
  selector: 'app-auth-form',
  imports: [ForgotPasswordComponent, VerifyEmailComponent, FormField],
  templateUrl: './auth-form.html',
  styleUrl: './auth-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthFormComponent {
  // ========== Dependencies ==========
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly navigation = inject(NavigationService);
  private readonly scoreQueue = inject(ScoreQueueStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  // ========== Inputs ==========
  /** Error inicial (p. ej. fallo del callback OAuth). */
  readonly initialError = input<string | null>(null);
  /** Aviso inicial (p. ej. «Email confirmado»). */
  readonly initialNotice = input<string | null>(null);

  // ========== State ==========
  protected readonly tab = signal<Tab>('in');
  private readonly model = signal({ user: '', email: '', pass: '' });
  protected readonly authForm = form(this.model, (path) => {
    applyWhen(
      path,
      () => this.tab() === 'in',
      (signIn) => {
        maxLength(signIn.user, 254, { message: EMAIL_ERROR });
        // Con la propia entrada como contraseña, `validateSignIn` solo juzga el identificador.
        validate(
          signIn.user,
          rule((value) => validateSignIn({ identifier: value.trim(), password: value.trim() })),
        );
        // Con un identificador válido cualquiera, solo juzga la contraseña.
        validate(
          signIn.pass,
          rule((password) => validateSignIn({ identifier: 'abc', password })),
        );
      },
    );
    applyWhen(
      path,
      () => this.tab() === 'up',
      (signUp) => {
        maxLength(signUp.user, 10, { message: USERNAME_ERROR });
        validate(
          signUp.user,
          rule((value) => (USERNAME_RE.test(value.trim()) ? null : USERNAME_ERROR)),
        );
        validate(
          signUp.email,
          rule((value) => (isValidEmail(value.trim()) ? null : EMAIL_ERROR)),
        );
        validate(signUp.pass, rule(validatePassword));
      },
    );
  });
  protected readonly forgot = signal(false);
  protected readonly error = linkedSignal<string | null>(() => this.initialError());
  protected readonly notice = linkedSignal<string | null>(() => this.initialNotice());
  /** Ya dentro, a la espera de que el navegador cambie de página. */
  private readonly entered = signal(false);
  /** Correo por confirmar (muestra «Confirma tu correo»); `resend` reenvía el código al abrir. */
  protected readonly verifying = signal<{ email: string; resend: boolean } | null>(null);

  /** Aviso de la puntuación del invitado que se guardará al entrar (SPEC 35), o `null`. */
  protected readonly pendingScoreNotice = signal<string | null>(null);

  // ========== Computed ==========
  /** Envío en curso: bloquea reenvíos y deshabilita el botón. */
  protected readonly pending: Signal<boolean> = computed(
    () => this.entered() || this.authForm().submitting(),
  );

  // ========== Lifecycle ==========
  constructor() {
    void this.loadPendingScoreNotice();
  }

  // ========== Public methods ==========
  protected switchTab(next: Tab): void {
    this.tab.set(next);
    this.clearMessages();
  }

  protected onSubmit(event: Event): void {
    event.preventDefault();
    if (this.entered()) return;
    void submit(this.authForm, {
      action: () => this.send(),
      onInvalid: () => this.handleInvalid(),
    });
  }

  /** Vuelve al acceso desde «Confirma tu correo». */
  protected backToSignIn(): void {
    this.verifying.set(null);
    this.tab.set('in');
    this.authForm().reset();
  }

  /**
   * Vuelve al acceso desde la recuperación. Se limpia al volver: quitar del DOM el campo
   * enfocado dispara su `blur` y lo deja `touched` después de `openForgot`.
   */
  protected closeForgot(): void {
    this.forgot.set(false);
    this.authForm().reset();
  }

  /** Inicia OAuth con una navegación completa: el servidor guarda el verificador PKCE. */
  protected oauth(provider: 'google' | 'github'): void {
    this.navigation.assign(`/auth/oauth/${provider}`);
  }

  protected guest(): void {
    void this.router.navigateByUrl('/');
  }

  protected openForgot(): void {
    this.clearMessages();
    this.forgot.set(true);
  }

  // ========== Private methods ==========
  /** Quita el aviso general y los errores de campo, sin borrar lo escrito. */
  private clearMessages(): void {
    this.error.set(null);
    this.notice.set(null);
    this.authForm().reset();
  }

  private async send(): Promise<void> {
    const signIn = this.tab() === 'in';
    const { user, email, pass } = this.model();
    this.error.set(null);
    this.notice.set(null);
    try {
      if (signIn) {
        await firstValueFrom(this.auth.signIn({ identifier: user.trim(), password: pass }), {
          defaultValue: undefined,
        });
      } else {
        const result = await firstValueFrom(
          this.auth.signUp({ username: user.trim(), email: email.trim(), password: pass }),
        );
        if (result.needsConfirmation) return this.confirmEmail(result.email, false);
      }
      this.entered.set(true);
      this.navigation.assign('/');
    } catch (error) {
      const unverified = unverifiedEmail(error);
      if (unverified) this.confirmEmail(unverified, true);
      else this.error.set(serverError(error));
    }
  }

  private confirmEmail(email: string, resend: boolean): void {
    this.verifying.set({ email, resend });
    this.authForm().reset({ ...this.model(), pass: '' });
  }

  private handleInvalid(): void {
    this.error.set(null);
    this.notice.set(null);
    afterNextRender(() => focusFirstInvalid(this.host.nativeElement), { injector: this.injector });
  }

  private async loadPendingScoreNotice(): Promise<void> {
    const pending = (await this.scoreQueue.list()).find((e) => e.ownerId === null);
    if (!pending) return;
    const game = pending.gameTitle.toUpperCase();
    this.pendingScoreNotice.set(
      `TIENES ${formatScore(pending.score)} PTS EN ${game} PENDIENTES · SE GUARDARÁN AL ENTRAR`,
    );
  }
}
