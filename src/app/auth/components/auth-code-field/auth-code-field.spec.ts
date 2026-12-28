import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthCodeFieldComponent } from './auth-code-field';

describe('AuthCodeFieldComponent', () => {
  let fixture: ComponentFixture<AuthCodeFieldComponent>;
  let component: AuthCodeFieldComponent;
  let el: HTMLElement;

  function setup(inputs: Record<string, unknown> = {}): void {
    fixture = TestBed.createComponent(AuthCodeFieldComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('inputId', 'c');
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  }

  beforeEach(() => setup());

  const input = () => el.querySelector('#c') as HTMLInputElement;
  const resendBtn = () => el.querySelector('button') as HTMLButtonElement | null;

  function type(value: string): void {
    input().value = value;
    input().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  it('tiene label asociado y atributos de código de un solo uso', () => {
    expect(el.querySelector('label[for="c"]')?.textContent).toBe('Código de 6 dígitos');
    expect(input().getAttribute('inputmode')).toBe('numeric');
    expect(input().getAttribute('autocomplete')).toBe('one-time-code');
    expect(input().getAttribute('maxlength')).toBe('6');
  });

  it('filtra no dígitos y limita a 6, actualizando el modelo', () => {
    type('12a3-45678');
    expect(input().value).toBe('123456');
    expect(component.value()).toBe('123456');
  });

  it('solo letras deja el valor vacío', () => {
    type('abc');
    expect(input().value).toBe('');
    expect(component.value()).toBe('');
  });

  it('refleja el valor recibido', async () => {
    fixture.componentRef.setInput('value', '987');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(input().value).toBe('987');
  });

  it('expone aria-invalid y aria-describedby hacia el error del host', () => {
    expect(input().getAttribute('aria-invalid')).toBe('false');
    expect(input().hasAttribute('aria-describedby')).toBe(false);
    fixture.componentRef.setInput('invalid', true);
    fixture.componentRef.setInput('touched', true);
    fixture.componentRef.setInput('describedBy', 'err');
    fixture.detectChanges();
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(input().getAttribute('aria-describedby')).toBe('err');
  });

  it('inválido pero sin visitar no marca aria-invalid', () => {
    fixture.componentRef.setInput('invalid', true);
    fixture.detectChanges();
    expect(input().getAttribute('aria-invalid')).toBe('false');
  });

  it('emite touch al salir del campo y no antes', () => {
    const touch = vi.fn();
    component.touch.subscribe(touch);
    type('12');
    expect(touch).not.toHaveBeenCalled();
    input().dispatchEvent(new Event('blur'));
    expect(touch).toHaveBeenCalledOnce();
  });

  it('focus() enfoca el input', () => {
    component.focus();
    expect(document.activeElement).toBe(input());
  });

  it('pulsar REENVIAR con el ratón no quita el foco del campo', () => {
    fixture.componentRef.setInput('resendable', true);
    fixture.detectChanges();
    const event = new MouseEvent('mousedown', { cancelable: true });
    resendBtn()?.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('enfoca el campo al abrir solo con autofocus', async () => {
    expect(document.activeElement).not.toBe(input());
    setup({ autofocus: true });
    await fixture.whenStable();
    expect(document.activeElement).toBe(input());
  });

  it('deshabilita el campo con disabled', () => {
    fixture.componentRef.setInput('disabled', true);
    fixture.detectChanges();
    expect(input().disabled).toBe(true);
  });

  it('sin resendable no hay botón de reenvío', () => {
    expect(resendBtn()).toBeNull();
  });

  it('con resendable emite resend y se deshabilita mientras reenvía', () => {
    const resend = vi.fn();
    component.resend.subscribe(resend);
    fixture.componentRef.setInput('resendable', true);
    fixture.detectChanges();
    expect(resendBtn()?.textContent).toContain('REENVIAR CÓDIGO');
    resendBtn()?.click();
    expect(resend).toHaveBeenCalledTimes(1);
    fixture.componentRef.setInput('resending', true);
    fixture.detectChanges();
    expect(resendBtn()?.disabled).toBe(true);
    expect(resendBtn()?.textContent).toContain('REENVIANDO');
  });
});
