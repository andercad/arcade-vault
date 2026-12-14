// SPEC 23/26: mapeo de códigos de error de Neon Auth (Better Auth, `error.code`, nunca el
// texto) a mensajes en español. Funciones puras del BFF de Angular. Devuelven `null` para un
// código desconocido: quien llama registra el error y usa `GENERIC_ERROR`.
import { PASSWORD_ERROR } from '@/lib/auth-validation';

export const GENERIC_ERROR = 'No se pudo completar la operación. Inténtalo de nuevo.';
export const INVALID_CREDENTIALS = 'Usuario o contraseña incorrectos.';
export const RATE_LIMIT_ERROR = 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
export const CURRENT_PASSWORD_ERROR = 'La contraseña actual no es correcta.';
export const EMAIL_NOT_VERIFIED = 'Confirma tu email antes de entrar.';
export const INVALID_OTP = 'El código no es válido o ha caducado. Pide uno nuevo.';
export const SAME_PASSWORD_ERROR = 'La nueva contraseña debe ser distinta de la anterior.';

/** `POST /sign-up/email`: códigos de Better Auth (Neon Auth). */
export function signUpError(code: string | undefined): string | null {
  switch (code) {
    case 'USER_ALREADY_EXISTS':
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
      return 'Ese correo ya está registrado.';
    case 'PASSWORD_TOO_SHORT':
    case 'PASSWORD_TOO_LONG':
      return PASSWORD_ERROR;
    default:
      return null;
  }
}

/** `POST /sign-in/email`: credenciales (usuario o contraseña) y email sin verificar. */
export function signInError(code: string | undefined): string | null {
  switch (code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
    case 'INVALID_PASSWORD':
    case 'INVALID_EMAIL':
      return INVALID_CREDENTIALS;
    case 'EMAIL_NOT_VERIFIED':
      return EMAIL_NOT_VERIFIED;
    default:
      return null;
  }
}

/** Código (OTP) incorrecto, caducado o ya usado: verificación de email y recuperación. */
export function otpError(code: string | undefined): string | null {
  switch (code) {
    case 'INVALID_OTP':
    case 'OTP_EXPIRED':
      return INVALID_OTP;
    case 'TOO_MANY_ATTEMPTS':
      return 'Demasiados intentos con este código. Pide uno nuevo.';
    case 'PASSWORD_TOO_SHORT':
    case 'PASSWORD_TOO_LONG':
      return PASSWORD_ERROR;
    default:
      return null;
  }
}

/** `POST /change-password`: contraseña actual incorrecta o nueva no admitida. */
export function changePasswordError(code: string | undefined): string | null {
  switch (code) {
    case 'INVALID_PASSWORD':
      return CURRENT_PASSWORD_ERROR;
    case 'PASSWORD_TOO_SHORT':
    case 'PASSWORD_TOO_LONG':
      return PASSWORD_ERROR;
    default:
      return null;
  }
}
