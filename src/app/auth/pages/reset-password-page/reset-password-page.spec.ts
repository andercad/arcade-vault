import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '@shared/services/auth.service';
import ResetPasswordPageComponent from './reset-password-page';

describe('ResetPasswordPageComponent', () => {
  const recover = vi.fn();
  const forgotPassword = vi.fn();

  function render(inputs: Record<string, string> = {}): HTMLElement {
    recover.mockReset();
    forgotPassword.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { recover, forgotPassword } },
      ],
    });
    const fixture = TestBed.createComponent(ResetPasswordPageComponent);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('sin ?email muestra el formulario vacío, sin errores ni llamadas', () => {
    const el = render();
    expect(el.querySelector('form')).toBeTruthy();
    expect((el.querySelector('#reset-email') as HTMLInputElement).value).toBe('');
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(recover).not.toHaveBeenCalled();
  });

  it('con ?email rellena el correo', () => {
    const el = render({ email: 'kai@vault.gg' });
    expect((el.querySelector('#reset-email') as HTMLInputElement).value).toBe('kai@vault.gg');
  });
});
