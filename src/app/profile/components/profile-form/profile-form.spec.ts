import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { of, Subject, throwError } from 'rxjs';
import { USERNAME_ERROR } from '@/lib/auth-validation';
import type { SessionUser } from '@shared/models';
import { ProfileService } from '@profile/services';
import { ProfileFormComponent } from './profile-form';

const USER: SessionUser = { id: 'u1', name: 'ANDER', avatarUrl: null, hasPassword: true };

describe('ProfileFormComponent', () => {
  const updateUsername = vi.fn();
  let fixture: ComponentFixture<ProfileFormComponent>;
  let el: HTMLElement;

  function render(user = USER): void {
    updateUsername.mockReset().mockReturnValue(of('NUEVO'));
    TestBed.configureTestingModule({
      providers: [{ provide: ProfileService, useValue: { updateUsername } }],
    });
    fixture = TestBed.createComponent(ProfileFormComponent);
    fixture.componentRef.setInput('user', user);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  }

  const input = () => el.querySelector<HTMLInputElement>('input')!;
  const button = () => el.querySelector<HTMLButtonElement>('button')!;
  const type = (value: string) => {
    input().value = value;
    input().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const submit = async () => {
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const blur = (id: string) => {
    el.querySelector(`#${id}`)!.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
  };
  const errorText = (id: string) => el.querySelector(`#${id}-error`)?.textContent?.trim();

  it('muestra el usuario actual con maxlength 10 y el botón deshabilitado sin cambios', () => {
    render();
    expect(input().value).toBe('ANDER');
    expect(input().maxLength).toBe(10);
    expect(button().disabled).toBe(true);
    expect(el.querySelector('label')?.getAttribute('for')).toBe(input().id);
  });

  it('al escribir otro usuario habilita el botón y avisa con dirty', () => {
    render();
    expect(fixture.componentInstance.dirty()).toBe(false);
    type('nuevo');
    expect(button().disabled).toBe(false);
    expect(fixture.componentInstance.dirty()).toBe(true);
    type('ander');
    expect(fixture.componentInstance.dirty()).toBe(false);
  });

  it('usuario inválido: sin error hasta salir del campo', () => {
    render();
    type('a b');
    expect(el.querySelector('.field-error')).toBeNull();
    expect(input().getAttribute('aria-invalid')).toBe('false');
    blur('profile-username');
    expect(errorText('profile-username')).toBe(USERNAME_ERROR);
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(input().getAttribute('aria-describedby')).toBe('profile-username-error');
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('enviar inválido: error bajo el campo, foco en él y sin petición', async () => {
    render();
    document.body.append(el);
    type('a b');
    await submit();
    expect(errorText('profile-username')).toBe(USERNAME_ERROR);
    expect(document.activeElement).toBe(input());
    expect(updateUsername).not.toHaveBeenCalled();
    el.remove();
  });

  it('mientras guarda deshabilita y no repite la petición', async () => {
    render();
    const response = new Subject<string>();
    updateUsername.mockReturnValue(response);
    type('otro');
    await submit();
    await submit();
    expect(updateUsername).toHaveBeenCalledOnce();
    expect(input().disabled).toBe(true);
    expect(button().disabled).toBe(true);
    response.next('OTRO');
    await submit();
  });

  it('el aviso de guardado se oculta al editar', async () => {
    render();
    type('nuevo');
    await submit();
    type('nuevo2');
    expect(el.querySelector('[role="status"]')).toBeNull();
  });

  it('un refresco de la sesión con el mismo nombre conserva el borrador', () => {
    render();
    type('borrador');
    fixture.componentRef.setInput('user', { ...USER });
    fixture.detectChanges();
    expect(input().value).toBe('borrador');
  });

  it('envía el usuario recortado y confirma con role=status', async () => {
    render();
    type(' nuevo ');
    await submit();
    expect(updateUsername).toHaveBeenCalledWith('nuevo');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Usuario actualizado');
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('muestra el error del servidor', async () => {
    render();
    updateUsername.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 409, error: { error: 'Ese usuario ya existe.' } }),
      ),
    );
    type('otro');
    await submit();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Ese usuario ya existe.');
    expect(button().disabled).toBe(false);
  });

  it('si el usuario de la sesión cambia, el campo vuelve a él', () => {
    render();
    type('borrador');
    fixture.componentRef.setInput('user', { ...USER, name: 'NUEVO' });
    fixture.detectChanges();
    expect(input().value).toBe('NUEVO');
  });
});
