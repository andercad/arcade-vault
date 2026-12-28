import { HttpErrorResponse } from '@angular/common/http';
import { isNetworkError } from './network-error';

describe('isNetworkError', () => {
  it('status 0 y 504 (ngsw) son falta de red', () => {
    for (const status of [0, 504]) {
      expect(isNetworkError(new HttpErrorResponse({ status })), `${status}`).toBe(true);
    }
  });

  it('otros estados y errores ajenos a HTTP no lo son', () => {
    for (const status of [400, 401, 500, 503]) {
      expect(isNetworkError(new HttpErrorResponse({ status })), `${status}`).toBe(false);
    }
    expect(isNetworkError(new Error('x'))).toBe(false);
    expect(isNetworkError(null)).toBe(false);
  });
});
