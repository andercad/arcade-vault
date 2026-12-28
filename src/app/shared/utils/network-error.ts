import { HttpErrorResponse } from '@angular/common/http';

/**
 * Estados que significan "sin red": 0 (fallo de `fetch`) y 504, que es lo que devuelve el service
 * worker (ngsw) cuando su propio `fetch` falla.
 */
const NETWORK_ERROR_STATUSES: readonly number[] = [0, 504];

/** `true` si la petición HTTP falló por falta de red. */
export function isNetworkError(error: unknown): boolean {
  return error instanceof HttpErrorResponse && NETWORK_ERROR_STATUSES.includes(error.status);
}
