import {
  CURRENT_PASSWORD_ERROR,
  EMAIL_NOT_VERIFIED,
  INVALID_CREDENTIALS,
  INVALID_OTP,
  RATE_LIMIT_ERROR,
  SAME_PASSWORD_ERROR,
  otpError,
  signInError,
  signUpError,
  updatePasswordError,
  verifyPasswordError,
} from '@/lib/auth-errors';
import { PASSWORD_ERROR } from '@/lib/auth-validation';

describe('lib/auth-errors', () => {
  describe('signUpError', () => {
    it.each([
      ['USER_ALREADY_EXISTS', 'Ese correo ya está registrado.'],
      ['USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL', 'Ese correo ya está registrado.'],
      ['PASSWORD_TOO_SHORT', PASSWORD_ERROR],
      ['PASSWORD_TOO_LONG', PASSWORD_ERROR],
    ])('%s', (code, message) => expect(signUpError(code)).toBe(message));

    it('código desconocido o ausente → null', () => {
      expect(signUpError('x')).toBeNull();
      expect(signUpError(undefined)).toBeNull();
    });
  });

  describe('signInError', () => {
    it.each([
      ['INVALID_EMAIL_OR_PASSWORD', INVALID_CREDENTIALS],
      ['INVALID_PASSWORD', INVALID_CREDENTIALS],
      ['INVALID_EMAIL', INVALID_CREDENTIALS],
      ['EMAIL_NOT_VERIFIED', EMAIL_NOT_VERIFIED],
    ])('%s', (code, message) => expect(signInError(code)).toBe(message));

    it('código desconocido → null', () => expect(signInError('x')).toBeNull());
  });

  describe('otpError', () => {
    it.each([
      ['INVALID_OTP', INVALID_OTP],
      ['OTP_EXPIRED', INVALID_OTP],
      ['TOO_MANY_ATTEMPTS', 'Demasiados intentos con este código. Pide uno nuevo.'],
      ['PASSWORD_TOO_SHORT', PASSWORD_ERROR],
      ['PASSWORD_TOO_LONG', PASSWORD_ERROR],
    ])('%s', (code, message) => expect(otpError(code)).toBe(message));

    it('código desconocido → null', () => expect(otpError('x')).toBeNull());
  });

  describe('verifyPasswordError', () => {
    it.each([
      ['over_request_rate_limit', RATE_LIMIT_ERROR],
      ['invalid_credentials', CURRENT_PASSWORD_ERROR],
    ])('%s', (code, message) => expect(verifyPasswordError(code)).toBe(message));

    it('código desconocido → null', () => expect(verifyPasswordError('x')).toBeNull());
  });

  describe('updatePasswordError', () => {
    it.each([
      ['same_password', SAME_PASSWORD_ERROR],
      ['weak_password', PASSWORD_ERROR],
      ['over_request_rate_limit', RATE_LIMIT_ERROR],
    ])('%s', (code, message) => expect(updatePasswordError(code)).toBe(message));

    it('código desconocido → null', () => expect(updatePasswordError('x')).toBeNull());
  });
});
