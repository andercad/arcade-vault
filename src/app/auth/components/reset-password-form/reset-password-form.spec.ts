import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthService } from '@shared/services';
import { Observable, of, throwError } from 'rxjs';
import { EMAIL_ERROR, OTP_ERROR, PASSWORD_ERROR } from '@/lib/auth-validation';
import { ResetPasswordFormComponent } from './reset-password-form';

describe('ResetPasswordFormComponent', () => {
  let fixture: ComponentFixture<ResetPasswordFormComponent>;
  let el: HTMLElement;
  let navigate: ReturnType<typeof vi.spyOn>;
  const recover = vi.fn();
  const forgotPassword = vi.fn();

  async function setup(email: string | null = null): Promise<void> {
    recover.mockReset().mockReturnValue(of(undefined));
    forgotPassword.mockReset().mockReturnValue(of(undefined));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { recover, forgotPassword } },
      ],
    });
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(ResetPasswordFormComponent);
    fixture.componentRef.setInput('email', email);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const byId = (id: string) => el.querySelector(`#${id}`) as HTMLInputElement;
  const alert = () => el.querySelector('[role="alert"]')?.textContent?.trim();
  const status = () => el.querySelector('[role="status"]')?.textContent?.trim();

  function type(id: string, value: string): void {
    byId(id).value = value;
    byId(id).dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function fillValid(): void {
    type('reset-email', 'kai@vault.gg');
    type('reset-code', '123456');
    type('reset-pass', 'Aa1!aaaa');
    type('reset-repeat', 'Aa1!aaaa');
  }

  function blur(id: string): void {
    byId(id).dispatchEvent(new Event('blur'));
    fixture.detectChanges();
  }
  const fieldError = (id: string) => el.querySelector(`#${id}-error`)?.textContent?.trim();

  async function submit(): Promise<void> {
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    fixture.detectChanges();
  }

  describe('estructura', () => {
    beforeEach(() => setup());

    it('pinta los cuatro campos con label y sin avisos ni llamadas', () => {
      for (const id of ['reset-email', 'reset-code', 'reset-pass', 'reset-repeat']) {
        expect(el.querySelector(`label[for="${id}"]`)).toBeTruthy();
      }
      expect(el.querySelector('label[for="reset-code"]')?.textContent).toBe('Código de 6 dígitos');
      expect(alert()).toBeUndefined();
      expect(el.textContent).not.toContain('enlace');
      expect(recover).not.toHaveBeenCalled();
    });

    it('sin email previo no enfoca el código', () => {
      expect(document.activeElement).not.toBe(byId('reset-code'));
    });
  });

  describe('con email por query', () => {
    it('rellena el correo y enfoca el código', async () => {
      await setup('kai@vault.gg');
      expect(byId('reset-email').value).toBe('kai@vault.gg');
      expect(document.activeElement).toBe(byId('reset-code'));
    });
  });

  describe('validación', () => {
    beforeEach(() => setup());

    const expectOnly = (id: string, message: string) => {
      expect(fieldError(id)).toBe(message);
      expect(byId(id).getAttribute('aria-invalid')).toBe('true');
      expect(byId(id).getAttribute('aria-describedby')).toBe(`${id}-error`);
      expect(el.querySelectorAll('.field-error').length).toBe(1);
      expect(alert()).toBeUndefined();
      expect(recover).not.toHaveBeenCalled();
    };

    it('correo inválido → error en el correo, con foco', async () => {
      document.body.append(el);
      fillValid();
      type('reset-email', 'no-es-correo');
      await submit();
      expectOnly('reset-email', EMAIL_ERROR);
      expect(document.activeElement).toBe(byId('reset-email'));
      el.remove();
    });

    it('código incompleto → error en el código', async () => {
      fillValid();
      type('reset-code', '123');
      await submit();
      expectOnly('reset-code', OTP_ERROR);
    });

    it('contraseña débil → error en la contraseña', async () => {
      fillValid();
      type('reset-pass', 'x');
      type('reset-repeat', 'x');
      await submit();
      expectOnly('reset-pass', PASSWORD_ERROR);
    });

    it('no coinciden → error en la repetición', async () => {
      fillValid();
      type('reset-repeat', 'Aa1!aaab');
      await submit();
      expectOnly('reset-repeat', 'Las contraseñas no coinciden.');
    });

    it('cada campo muestra su error al salir de él, no antes', () => {
      expect(el.querySelector('.field-error')).toBeNull();
      blur('reset-code');
      expect(fieldError('reset-code')).toBe(OTP_ERROR);
      expect(el.querySelectorAll('.field-error').length).toBe(1);
    });

    it('un cambio de ?email sustituye el correo y conserva lo escrito', () => {
      fillValid();
      fixture.componentRef.setInput('email', 'otro@vault.gg');
      fixture.detectChanges();
      expect(byId('reset-email').value).toBe('otro@vault.gg');
      expect(byId('reset-code').value).toBe('123456');
    });
  });

  describe('envío', () => {
    beforeEach(() => setup());

    it('válido → recover(email, código, contraseña) y navega a /login?reset=1', async () => {
      fillValid();
      type('reset-email', '  kai@vault.gg ');
      await submit();
      expect(recover).toHaveBeenCalledWith('kai@vault.gg', '123456', 'Aa1!aaaa');
      expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { reset: '1' } });
      expect(alert()).toBeUndefined();
    });

    it('error del servidor → muestra su mensaje y rehabilita el formulario', async () => {
      recover.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 400, error: { error: 'Código incorrecto.' } }),
        ),
      );
      fillValid();
      await submit();
      expect(alert()).toBe('Código incorrecto.');
      expect(navigate).not.toHaveBeenCalled();
      expect((el.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(false);
    });

    it('error sin cuerpo → mensaje genérico', async () => {
      recover.mockReturnValue(throwError(() => new Error('red')));
      fillValid();
      await submit();
      expect(alert()).toContain('No se pudo completar');
    });

    it('mientras envía, deshabilita el botón y no reenvía', () => {
      recover.mockReturnValue(new Observable(() => undefined));
      fillValid();
      const form = el.querySelector('form') as HTMLFormElement;
      form.dispatchEvent(new Event('submit'));
      fixture.detectChanges();
      const button = el.querySelector('button[type="submit"]') as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      expect(button.textContent).toContain('GUARDANDO');
      form.dispatchEvent(new Event('submit'));
      expect(recover).toHaveBeenCalledTimes(1);
    });
  });

  describe('tras cambiarla', () => {
    beforeEach(() => setup());

    it('sigue deshabilitado y no repite la petición', async () => {
      fillValid();
      await submit();
      await submit();
      expect(recover).toHaveBeenCalledOnce();
      expect(byId('reset-pass').disabled).toBe(true);
    });
  });

  describe('reenviar código', () => {
    beforeEach(() => setup());

    const resendButton = () =>
      Array.from(el.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('REENVIAR CÓDIGO'),
      ) as HTMLButtonElement;

    it('llama a forgotPassword con el correo y avisa en role=status', async () => {
      type('reset-email', 'kai@vault.gg');
      resendButton().click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(forgotPassword).toHaveBeenCalledWith('kai@vault.gg');
      expect(status()).toContain('kai@vault.gg');
    });

    it('con correo inválido: EMAIL_ERROR bajo CORREO, nada en el código y sin petición', async () => {
      document.body.append(el);
      type('reset-email', 'x');
      blur('reset-code');
      resendButton().click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(fieldError('reset-email')).toBe(EMAIL_ERROR);
      expect(fieldError('reset-code')).toBeUndefined();
      expect(document.activeElement).toBe(byId('reset-email'));
      expect(forgotPassword).not.toHaveBeenCalled();
      el.remove();
    });

    it('error del servidor al reenviar → alerta', async () => {
      forgotPassword.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 429, error: { error: 'Demasiados intentos.' } }),
        ),
      );
      type('reset-email', 'kai@vault.gg');
      resendButton().click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(alert()).toBe('Demasiados intentos.');
    });
  });
});
