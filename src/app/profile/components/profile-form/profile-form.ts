import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  model,
  signal,
  Signal,
  afterNextRender,
} from '@angular/core';
import { FormField, disabled, form, maxLength, submit, validate } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import { USERNAME_ERROR, USERNAME_RE } from '@/lib/auth-validation';
import type { SessionUser } from '@shared/models';
import { ProfileService } from '@profile/services';
import { focusFirstInvalid, rule, serverError } from '@shared/utils';

/**
 * Formulario de cambio de usuario de `/perfil` (Signal Forms). Valida (`A-Z0-9_`, 3-10) y envía a
 * `ProfileService`; el servidor lo guarda en mayúsculas y la sesión se refresca sola. Avisa a
 * la página de si hay cambios sin guardar con `dirty` (para rotular «Salir sin guardar»).
 * @example
 * ```html
 * <app-profile-form [user]="user" [(dirty)]="dirty" />
 * ```
 */
@Component({
  selector: 'app-profile-form',
  imports: [FormField],
  templateUrl: './profile-form.html',
  styleUrl: './profile-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileFormComponent {
  // ========== Dependencies ==========
  private readonly profile = inject(ProfileService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  // ========== Inputs ==========
  readonly user = input.required<SessionUser>();

  // ========== Outputs ==========
  /** Hay cambios sin guardar en el campo de usuario. */
  readonly dirty = model(false);

  // ========== State ==========
  private readonly currentName = computed(() => this.user().name);
  /** Vuelve al usuario actual cuando este cambia (no con cada refresco de la sesión). */
  private readonly model = linkedSignal(() => ({ username: this.currentName() }));
  protected readonly profileForm = form(this.model, (path) => {
    disabled(path, () => this.pending());
    // `[formField]` no admite el atributo `maxlength` en la plantilla: lo pone esta regla.
    maxLength(path.username, 10, { message: USERNAME_ERROR });
    validate(
      path.username,
      rule((value) => (USERNAME_RE.test(value.trim()) ? null : USERNAME_ERROR)),
    );
  });
  protected readonly error = signal<string | null>(null);
  protected readonly saved = signal(false);

  // ========== Computed ==========
  protected readonly pending: Signal<boolean> = computed(() => this.profileForm().submitting());
  protected readonly changed = computed(
    () => this.model().username.trim().toUpperCase() !== this.currentName(),
  );

  constructor() {
    effect(() => this.dirty.set(this.changed()));
  }

  // ========== Public methods ==========
  protected onSubmit(event: Event): void {
    event.preventDefault();
    void submit(this.profileForm, {
      action: () => this.save(),
      onInvalid: () => this.handleInvalid(),
    });
  }

  // ========== Private methods ==========
  private async save(): Promise<void> {
    this.error.set(null);
    this.saved.set(false);
    try {
      await firstValueFrom(this.profile.updateUsername(this.model().username.trim()));
      this.profileForm().reset();
      this.saved.set(true);
    } catch (error) {
      this.error.set(serverError(error));
    }
  }

  private handleInvalid(): void {
    this.error.set(null);
    this.saved.set(false);
    afterNextRender(() => focusFirstInvalid(this.host.nativeElement), { injector: this.injector });
  }
}
