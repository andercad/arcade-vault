import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormField, form, submit, validate } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import { validateContact } from '@/lib/contact';
import { ContactService, type ContactMessage } from '@about/services';
import { focusFirstInvalid, rule, serverError } from '@shared/utils';

type Field = 'name' | 'email' | 'message';

/** Valores válidos de relleno para comprobar un campo aislado con `validateContact`. */
const VALID: Record<Field, string> = { name: 'x', email: 'a@b.co', message: 'x' };
/** Error de cada campo vacío (`validateContact` solo tiene un mensaje común). */
const REQUIRED: Record<Field, string> = {
  name: 'Introduce tu nombre.',
  email: 'Introduce tu correo electrónico.',
  message: 'Escribe tu mensaje.',
};
/** Duración del temblor del formulario cuando falta algún campo, en ms. */
const SHAKE_MS = 400;
const EMPTY: ContactMessage = { name: '', email: '', message: '', website: '' };

/** Regla de un solo campo: vacío → su mensaje; el resto, `validateContact`. */
const contactRule = (field: Field) =>
  rule((value) => {
    if (!value.trim()) return REQUIRED[field];
    const result = validateContact({ ...VALID, [field]: value });
    return result.ok ? null : result.error;
  });

/**
 * Formulario de contacto (Signal Forms): valida cada campo con `lib/contact.ts` y envía con
 * `ContactService`. El error de un campo aparece al salir de él o al intentar enviar; el del
 * servidor, en el bloque `role="alert"`. Éxito → terminal de confirmación. `website` es el
 * honeypot: oculto, una persona no lo rellena.
 * @example
 * <app-contact-form />
 */
@Component({
  selector: 'app-contact-form',
  imports: [FormField],
  templateUrl: './contact-form.html',
  styleUrl: './contact-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ContactFormComponent {
  // ========== Dependencies ==========
  private readonly contact = inject(ContactService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  // ========== State ==========
  private readonly model = signal<ContactMessage>({ ...EMPTY });
  protected readonly contactForm = form(
    this.model,
    (path) => {
      validate(path.name, contactRule('name'));
      validate(path.email, contactRule('email'));
      validate(path.message, contactRule('message'));
    },
    // `[formField]` pone el atributo `name`: `contact.website` sigue atrayendo a los bots.
    { name: 'contact' },
  );
  protected readonly error = signal<string | null>(null);
  protected readonly shake = signal(false);
  /** Nombre del remitente tras un envío correcto; `null` mientras se muestra el formulario. */
  protected readonly sent = signal<string | null>(null);

  // ========== Computed ==========
  protected readonly pending = computed(() => this.contactForm().submitting());

  // ========== Public methods ==========
  protected onSubmit(event: Event): void {
    event.preventDefault();
    void submit(this.contactForm, {
      action: () => this.send(),
      onInvalid: () => this.handleInvalid(),
    });
  }

  /** Vuelve al formulario vacío tras un envío correcto. */
  protected reset(): void {
    this.sent.set(null);
    this.error.set(null);
    this.contactForm().reset({ ...EMPTY });
  }

  // ========== Private methods ==========
  private async send(): Promise<void> {
    this.error.set(null);
    const message = this.model();
    try {
      await firstValueFrom(this.contact.send(message), { defaultValue: undefined });
      this.sent.set(message.name.trim());
    } catch (error) {
      this.error.set(serverError(error));
    }
  }

  private handleInvalid(): void {
    this.error.set(null);
    const { name, email, message } = this.model();
    if ([name, email, message].some((value) => !value.trim())) {
      this.shake.set(true);
      setTimeout(() => this.shake.set(false), SHAKE_MS);
    }
    afterNextRender(() => focusFirstInvalid(this.host.nativeElement), { injector: this.injector });
  }
}
