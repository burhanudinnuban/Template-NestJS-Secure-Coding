import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';

export const CaptchaErrors = {
  /** The X-Captcha header is missing: fetch `GET /captcha`, solve it and retry. */
  required: () =>
    new AppException({
      code: 'CAPTCHA_REQUIRED',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'captcha.errors.required',
    }),
  /** Wrong, expired or already used solution (each one works once): solve a new challenge. */
  invalid: () =>
    new AppException({
      code: 'CAPTCHA_INVALID',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'captcha.errors.invalid',
    }),
};
