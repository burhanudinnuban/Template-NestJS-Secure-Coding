import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';

export const FileErrors = {
  /** Also used when the file exists but belongs to someone else (do not reveal existence). */
  notFound: () =>
    new AppException({
      code: 'FILE_NOT_FOUND',
      status: HttpStatus.NOT_FOUND,
      messageKey: 'files.errors.notFound',
    }),
  required: () =>
    new AppException({
      code: 'FILE_REQUIRED',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'files.errors.required',
    }),
  tooLarge: (maxSizeMb: number) =>
    new AppException({
      code: 'FILE_TOO_LARGE',
      status: HttpStatus.PAYLOAD_TOO_LARGE,
      messageKey: 'files.errors.tooLarge',
      args: { maxSizeMb },
    }),
  typeNotAllowed: (allowed: readonly string[]) =>
    new AppException({
      code: 'FILE_TYPE_NOT_ALLOWED',
      status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      messageKey: 'files.errors.typeNotAllowed',
      details: { allowedMimeTypes: allowed },
    }),
  contentMismatch: () =>
    new AppException({
      code: 'FILE_CONTENT_MISMATCH',
      status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      messageKey: 'files.errors.contentMismatch',
    }),
  /** The antivirus scan found malware (the file is not stored). */
  malwareDetected: () =>
    new AppException({
      code: 'FILE_MALWARE_DETECTED',
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      messageKey: 'files.errors.malwareDetected',
    }),
  /** Fail closed: without a verdict from the scanner, nothing is stored. */
  scanUnavailable: () =>
    new AppException({
      code: 'FILE_SCAN_UNAVAILABLE',
      status: HttpStatus.SERVICE_UNAVAILABLE,
      messageKey: 'files.errors.scanUnavailable',
    }),
};
