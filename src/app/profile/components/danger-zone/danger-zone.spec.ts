import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ProfileService } from '@profile/services';
import { DangerZoneComponent } from './danger-zone';

describe('DangerZoneComponent', () => {
  const deleteAccount = vi.fn();
  const deleted = vi.fn();
  let fixture: ComponentFixture<DangerZoneComponent>;
  let el: HTMLElement;

  beforeEach(() => {
    deleteAccount.mockReset().mockReturnValue(of(undefined));
    deleted.mockReset();
    TestBed.configureTestingModule({
      providers: [{ provide: ProfileService, useValue: { deleteAccount } }],
    });
    fixture = TestBed.createComponent(DangerZoneComponent);
    fixture.componentRef.setInput('username', 'ANA');
    fixture.componentInstance.deleted.subscribe(deleted);
    el = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  });

  const trigger = () => el.querySelector<HTMLButtonElement>('button.btn.red')!;
  const dialog = () => el.querySelector<HTMLElement>('[role="dialog"]');
  const input = () => el.querySelector<HTMLInputElement>('#delete-confirm')!;
  const open = async () => {
    trigger().focus();
    trigger().click();
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const type = (value: string) => {
    input().value = value;
    input().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const submit = async () => {
    dialog()!.dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const blur = (id: string) => {
    el.querySelector(`#${id}`)!.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
  };
  const errorText = (id: string) => el.querySelector(`#${id}-error`)?.textContent?.trim();
  const key = (k: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', {
      key: k,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    (document.activeElement ?? document.body).dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };

  it('muestra ZONA PELIGROSA y el botón; el modal empieza cerrado', () => {
    expect(el.textContent).toContain('ZONA PELIGROSA');
    expect(trigger().textContent).toContain('ELIMINAR CUENTA');
    expect(dialog()).toBeNull();
  });

  it('abre un diálogo modal con nombre accesible y foco en el campo', async () => {
    document.body.append(el);
    await open();
    const d = dialog()!;
    expect(d.getAttribute('aria-modal')).toBe('true');
    expect(d.querySelector(`#${d.getAttribute('aria-labelledby')}`)?.textContent).toContain(
      'ELIMINAR CUENTA',
    );
    expect(el.querySelector('label[for="delete-confirm"]')).toBeTruthy();
    expect(document.activeElement).toBe(input());
    el.remove();
  });

  it('Esc cierra y devuelve el foco al botón que lo abrió', async () => {
    document.body.append(el);
    await open();
    key('Escape');
    await fixture.whenStable();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger());
    el.remove();
  });

  it('CANCELAR y el fondo cierran', async () => {
    await open();
    [...el.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.includes('CANCELAR'))!
      .click();
    fixture.detectChanges();
    expect(dialog()).toBeNull();

    await open();
    el.querySelector('.modal-bd')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    fixture.detectChanges();
    expect(dialog()).toBeNull();
  });

  it('un mousedown dentro del modal no lo cierra', async () => {
    await open();
    dialog()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    fixture.detectChanges();
    expect(dialog()).toBeTruthy();
  });

  it('Tab desde el último elemento vuelve al primero y Shift+Tab desde el primero va al último', async () => {
    document.body.append(el);
    await open();
    const buttons = el.querySelectorAll<HTMLButtonElement>('[role="dialog"] button');
    const first = input();
    const last = buttons[buttons.length - 1];
    last.focus();
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
    expect(key('Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
    el.remove();
  });

  it('confirmación que no coincide: error bajo el campo, foco dentro del modal, sin petición', async () => {
    document.body.append(el);
    await open();
    type('otro');
    expect(el.querySelector('.field-error')).toBeNull();
    el.querySelector<HTMLButtonElement>('[type="submit"]')!.focus();
    await submit();
    expect(errorText('delete-confirm')).toBe('El usuario no coincide.');
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(input().getAttribute('aria-describedby')).toBe('delete-confirm-error');
    expect(document.activeElement).toBe(input());
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(deleted).not.toHaveBeenCalled();
    el.remove();
  });

  it('confirmación vacía también da error, también al salir del campo', async () => {
    await open();
    blur('delete-confirm');
    expect(errorText('delete-confirm')).toBe('El usuario no coincide.');
    await submit();
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it('reabrir el modal limpia texto y error', async () => {
    await open();
    type('otro');
    await submit();
    key('Escape');
    await open();
    expect(input().value).toBe('');
    expect(el.querySelector('.field-error')).toBeNull();
  });

  it('tras borrar sigue deshabilitado y no repite la petición', async () => {
    await open();
    type('ANA');
    await submit();
    await submit();
    expect(deleteAccount).toHaveBeenCalledOnce();
    expect(input().disabled).toBe(true);
  });

  it('con el usuario correcto (sin importar mayúsculas) borra y emite deleted', async () => {
    await open();
    type(' ana ');
    await submit();
    expect(deleteAccount).toHaveBeenCalledWith(' ana ');
    expect(deleted).toHaveBeenCalledOnce();
  });

  it('error del servidor: lo muestra y permite reintentar', async () => {
    deleteAccount.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 500, error: { error: 'Fallo.' } })),
    );
    await open();
    type('ANA');
    await submit();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Fallo.');
    expect(deleted).not.toHaveBeenCalled();
    const buttons = el.querySelectorAll<HTMLButtonElement>('[role="dialog"] button');
    expect([...buttons].every((b) => !b.disabled)).toBe(true);
  });
});
