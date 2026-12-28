import { HttpErrorResponse } from '@angular/common/http';
import { GENERIC_ERROR } from '@/lib/auth-errors';
import { focusFirstInvalid, rule, serverError } from './signal-forms';

describe('signal-forms', () => {
  describe('rule', () => {
    const validator = rule((v) => (v ? null : 'Obligatorio.'));

    it('devuelve el error con el mensaje de la regla', () => {
      expect(validator({ value: () => '' })).toEqual({ kind: 'rule', message: 'Obligatorio.' });
    });

    it('sin mensaje no hay error', () => {
      expect(validator({ value: () => 'x' })).toBeUndefined();
    });
  });

  describe('focusFirstInvalid', () => {
    let host: HTMLElement;

    beforeEach(() => {
      host = document.createElement('form');
      document.body.appendChild(host);
    });

    afterEach(() => host.remove());

    it('enfoca el primer control inválido', () => {
      host.innerHTML =
        '<input id="a" aria-invalid="false"><input id="b" aria-invalid="true"><input id="c" aria-invalid="true">';
      focusFirstInvalid(host);
      expect(document.activeElement?.id).toBe('b');
    });

    it('sin inválidos no mueve el foco ni falla', () => {
      host.innerHTML = '<input id="a">';
      expect(() => focusFirstInvalid(host)).not.toThrow();
      expect(document.activeElement).toBe(document.body);
    });
  });

  describe('serverError', () => {
    it('usa el mensaje del BFF', () => {
      const error = new HttpErrorResponse({ status: 409, error: { error: 'Ya existe.' } });
      expect(serverError(error)).toBe('Ya existe.');
    });

    it('sin cuerpo usa el genérico', () => {
      expect(serverError(new Error('red'))).toBe(GENERIC_ERROR);
    });
  });
});
