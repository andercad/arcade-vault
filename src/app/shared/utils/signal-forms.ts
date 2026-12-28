import { apiErrorMessage } from './api-error';

/**
 * Adapta una regla de `src/lib/` (devuelve el mensaje de error o `null`) a un validador de
 * `validate()` de Signal Forms.
 */
export function rule(fn: (value: string) => string | null) {
  return ({ value }: { value: () => string }): { kind: 'rule'; message: string } | undefined => {
    const message = fn(value());
    return message ? { kind: 'rule', message } : undefined;
  };
}

/**
 * Enfoca el primer control con `aria-invalid="true"` dentro de `host`. Tras `submit()` hay que
 * llamarla en `afterNextRender`: antes de repintar el atributo aún no está.
 */
export function focusFirstInvalid(host: HTMLElement): void {
  host.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}

/** Mensaje de un error del servidor para el bloque `role="alert"` del formulario. */
export function serverError(error: unknown): string {
  return apiErrorMessage(error);
}
