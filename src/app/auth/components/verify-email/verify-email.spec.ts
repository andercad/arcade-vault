import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AuthService } from '@shared/services/auth.service';
import { NavigationService } from '@shared/services/navigation.service';
import { Observable, of, throwError } from 'rxjs';
import { OTP_ERROR } from '@/lib/auth-validation';
import { VerifyEmailComponent } from './verify-email';

describe('VerifyEmailComponent', () => {
  let fixture: ComponentFixture<VerifyEmailComponent>;
  let el: HTMLElement;
  const verifyEmail = vi.fn();
  const resendCode = vi.fn();
  const assign = vi.fn();

  async function setup(resendOnOpen = false): Promise<void> {
    verifyEmail.mockReset().mockReturnValue(of(undefined));
    resendCode.mockReset().mockReturnValue(of(undefined));
    assign.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { verifyEmail, resendCode } },
        { provide: NavigationService, useValue: { assign } },
      ],
    });
    fixture = TestBed.createComponent(VerifyEmailComponent);
    fixture.componentRef.setInput('email', 'kai@vault.gg');
    fixture.componentRef.setInput('resendOnOpen', resendOnOpen);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const code = () => el.querySelector('#verify-code') as HTMLInputElement;
  const alert = () => el.querySelector('[role="alert"]')?.textContent?.trim();
  const status = () => el.querySelector('[role="status"]')?.textContent?.trim();
  const button = (text: string) =>
    Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes(text),
    ) as HTMLButtonElement;

  function type(value: string): void {
    code().value = value;
    code().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  async function submit(): Promise<void> {
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
  }

  describe('al abrir', () => {
    beforeEach(() => setup());

    it('muestra título, correo, campo con foco y botones', () => {
      expect(el.querySelector('h2')?.textContent).toBe('CONFIRMA TU CORREO');
      expect(el.querySelector('p strong')?.textContent).toBe('kai@vault.gg');
      expect(el.querySelector('label[for="verify-code"]')).toBeTruthy();
      expect(document.activeElement).toBe(code());
      expect(button('CONFIRMAR')).toBeTruthy();
      expect(button('REENVIAR CÓDIGO')).toBeTruthy();
    });

    it('no reenvía el código si no se pide', () => {
      expect(resendCode).not.toHaveBeenCalled();
    });

    it('código incompleto → error enlazado y sin petición', async () => {
      type('123');
      await submit();
      expect(alert()).toBe(OTP_ERROR);
      expect(code().getAttribute('aria-invalid')).toBe('true');
      expect(code().getAttribute('aria-describedby')).toBe('verify-error');
      expect(verifyEmail).not.toHaveBeenCalled();
    });

    it('código válido → verifica y navega a /', async () => {
      type('123456');
      await submit();
      expect(verifyEmail).toHaveBeenCalledWith('kai@vault.gg', '123456');
      expect(assign).toHaveBeenCalledWith('/');
      expect(alert()).toBeUndefined();
    });

    it('error del servidor → muestra su mensaje y rehabilita el botón', async () => {
      verifyEmail.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 400, error: { error: 'Código incorrecto.' } }),
        ),
      );
      type('123456');
      await submit();
      expect(alert()).toBe('Código incorrecto.');
      expect(assign).not.toHaveBeenCalled();
      expect(button('CONFIRMAR').disabled).toBe(false);
    });

    it('error sin cuerpo → mensaje genérico', async () => {
      verifyEmail.mockReturnValue(throwError(() => new Error('red')));
      type('123456');
      await submit();
      expect(alert()).toContain('No se pudo completar');
    });

    it('mientras verifica deshabilita el botón y no reenvía', () => {
      verifyEmail.mockReturnValue(new Observable(() => undefined));
      type('123456');
      const form = el.querySelector('form') as HTMLFormElement;
      form.dispatchEvent(new Event('submit'));
      fixture.detectChanges();
      expect(button('CONFIRMANDO').disabled).toBe(true);
      form.dispatchEvent(new Event('submit'));
      expect(verifyEmail).toHaveBeenCalledTimes(1);
    });

    it('REENVIAR CÓDIGO llama a resendCode y avisa en role=status', async () => {
      button('REENVIAR CÓDIGO').click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(resendCode).toHaveBeenCalledWith('kai@vault.gg');
      expect(status()).toContain('nuevo código');
    });

    it('fallo al reenviar → alerta', async () => {
      resendCode.mockReturnValue(
        throwError(
          () => new HttpErrorResponse({ status: 429, error: { error: 'Demasiados intentos.' } }),
        ),
      );
      button('REENVIAR CÓDIGO').click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(alert()).toBe('Demasiados intentos.');
      expect(status()).toBe('');
    });

    it('VOLVER A INICIAR SESIÓN emite back', () => {
      const back = vi.fn();
      fixture.componentInstance.back.subscribe(back);
      button('VOLVER A INICIAR SESIÓN').click();
      expect(back).toHaveBeenCalledTimes(1);
    });
  });

  describe('con resendOnOpen', () => {
    it('reenvía el código al abrir y lo anuncia', async () => {
      await setup(true);
      expect(resendCode).toHaveBeenCalledWith('kai@vault.gg');
      expect(status()).toContain('nuevo código');
    });
  });
});
