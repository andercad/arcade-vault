import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CONTACT_LIMITS } from '@/lib/contact';
import { ContactFormComponent } from './contact-form';

describe('ContactFormComponent', () => {
  let fixture: ComponentFixture<ContactFormComponent>;
  let el: HTMLElement;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ContactFormComponent);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  const field = (id: string) => el.querySelector(`#contact-${id}`) as HTMLInputElement;

  function fill(values: { name?: string; email?: string; message?: string }): void {
    for (const [k, v] of Object.entries(values)) {
      field(k).value = v;
      field(k).dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
  }

  function submit(): void {
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }

  /** Deja resolver la acción asíncrona de `submit()` y repinta. */
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  async function flushOk(): Promise<void> {
    http.expectOne('/api/contact').flush(null, { status: 204, statusText: 'No Content' });
    await settle();
  }

  const VALID = { name: 'Kai', email: 'kai@vault.gg', message: 'Hola' };
  const FIELDS = ['name', 'email', 'message'];

  const errorText = (id: string) => el.querySelector(`#contact-${id}-error`)?.textContent?.trim();
  const button = () => el.querySelector('button[type="submit"]') as HTMLButtonElement;
  const shaking = () => el.querySelector('form')?.classList.contains('shake');

  it('cada campo tiene su label asociada', () => {
    for (const id of FIELDS) {
      expect(el.querySelector(`label[for="contact-${id}"]`)).toBeTruthy();
    }
  });

  it('el honeypot está oculto a lectores, fuera de tabulación y con nombre reconocible', () => {
    expect(el.querySelector('.hp-field')?.getAttribute('aria-hidden')).toBe('true');
    expect(field('website').getAttribute('tabindex')).toBe('-1');
    expect(field('website').name).toBe('contact.website');
  });

  it('sin tocar no hay errores', () => {
    for (const id of FIELDS) {
      expect(field(id).getAttribute('aria-invalid')).toBe('false');
      expect(field(id).hasAttribute('aria-describedby')).toBe(false);
    }
    expect(el.querySelector('.field-error')).toBeNull();
  });

  it('salir de un campo vacío muestra solo su error', () => {
    field('email').dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(errorText('email')).toBe('Introduce tu correo electrónico.');
    expect(field('email').getAttribute('aria-invalid')).toBe('true');
    expect(field('email').getAttribute('aria-describedby')).toBe('contact-email-error');
    expect(el.querySelectorAll('.field-error').length).toBe(1);
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('envío vacío → error en los tres, temblor, foco en NOMBRE y sin petición', async () => {
    vi.useFakeTimers();
    document.body.appendChild(el);
    submit();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    for (const id of FIELDS) {
      expect(field(id).getAttribute('aria-invalid')).toBe('true');
      expect(field(id).getAttribute('aria-describedby')).toBe(`contact-${id}-error`);
    }
    expect(FIELDS.map(errorText)).toEqual([
      'Introduce tu nombre.',
      'Introduce tu correo electrónico.',
      'Escribe tu mensaje.',
    ]);
    expect(document.activeElement).toBe(field('name'));
    expect(shaking()).toBe(true);
    await vi.advanceTimersByTimeAsync(400);
    fixture.detectChanges();
    expect(shaking()).toBe(false);
    http.expectNone('/api/contact');
    el.remove();
  });

  it('solo marca los campos que fallan y enfoca el primero inválido', async () => {
    document.body.appendChild(el);
    fill({ ...VALID, email: '' });
    submit();
    await settle();
    expect(field('name').getAttribute('aria-invalid')).toBe('false');
    expect(field('email').getAttribute('aria-invalid')).toBe('true');
    expect(field('name').hasAttribute('aria-describedby')).toBe(false);
    expect(document.activeElement).toBe(field('email'));
    el.remove();
  });

  it('correo mal formado → error de correo, sin temblor', () => {
    fill({ ...VALID, email: 'no-es-un-correo' });
    submit();
    expect(errorText('email')).toBe('El correo electrónico no es válido.');
    expect(shaking()).toBe(false);
    http.expectNone('/api/contact');
  });

  it('nombre y mensaje demasiado largos → error bajo cada campo', () => {
    fill({ ...VALID, name: 'a'.repeat(CONTACT_LIMITS.name + 1) });
    submit();
    expect(errorText('name')).toContain('El nombre no puede superar');
    fill({ name: 'Kai', message: 'm'.repeat(CONTACT_LIMITS.message + 1) });
    submit();
    expect(errorText('message')).toContain('El mensaje no puede superar');
    expect(field('name').getAttribute('aria-invalid')).toBe('false');
  });

  it('envío válido → POST con honeypot vacío y «enviado» con el nombre', async () => {
    fill(VALID);
    submit();
    const req = http.expectOne('/api/contact');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ ...VALID, website: '' });
    expect(button().textContent).toContain('ENVIANDO');
    expect(button().disabled).toBe(true);
    req.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    expect(el.querySelector('[role="status"]')?.textContent).toContain('GRACIAS, KAI');
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector('#contact-name')).toBeNull();
  });

  it('un segundo envío mientras se envía no repite la petición', async () => {
    fill(VALID);
    submit();
    submit();
    await flushOk();
  });

  it('el honeypot rellenado viaja en el cuerpo', async () => {
    fill(VALID);
    const hp = field('website');
    hp.value = 'http://spam.test';
    hp.dispatchEvent(new Event('input'));
    submit();
    const req = http.expectOne('/api/contact');
    expect(req.request.body.website).toBe('http://spam.test');
    req.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
  });

  it('«enviar otro mensaje» devuelve el formulario vacío y sin errores', async () => {
    fill(VALID);
    submit();
    await flushOk();
    (el.querySelector('button.ghost') as HTMLButtonElement).click();
    fixture.detectChanges();
    for (const id of FIELDS) expect(field(id).value).toBe('');
    expect(el.querySelector('.field-error')).toBeNull();
    expect(el.querySelector('[role="status"]')).toBeNull();
  });

  it('error del servidor → role=alert, conserva los datos y reactiva el botón', async () => {
    fill(VALID);
    submit();
    http
      .expectOne('/api/contact')
      .flush(
        { error: 'No se pudo enviar el mensaje. Inténtalo de nuevo más tarde.' },
        { status: 500, statusText: 'Error' },
      );
    await settle();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'No se pudo enviar el mensaje',
    );
    expect(field('name').value).toBe('Kai');
    expect(button().disabled).toBe(false);
    submit();
    await flushOk();
  });

  it('error sin cuerpo (red) → mensaje genérico', async () => {
    fill(VALID);
    submit();
    http.expectOne('/api/contact').error(new ProgressEvent('error'));
    await settle();
    expect(el.querySelector('[role="alert"]')).toBeTruthy();
  });

  it('un envío inválido tras un error del servidor limpia el bloque general', async () => {
    fill(VALID);
    submit();
    http.expectOne('/api/contact').error(new ProgressEvent('error'));
    await settle();
    fill({ email: 'mal' });
    submit();
    await settle();
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });
});
