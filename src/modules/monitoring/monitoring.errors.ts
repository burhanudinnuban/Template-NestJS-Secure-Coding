import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app.exception.js';

export const MonitoringErrors = {
  invalidRange: () =>
    new AppException({
      code: 'MONITORING_INVALID_RANGE',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'monitoring.errors.invalidRange',
    }),
  alertNotFound: () =>
    new AppException({
      code: 'SECURITY_ALERT_NOT_FOUND',
      status: HttpStatus.NOT_FOUND,
      messageKey: 'monitoring.errors.alertNotFound',
    }),
  alertStatusUnchanged: () =>
    new AppException({
      code: 'SECURITY_ALERT_STATUS_UNCHANGED',
      status: HttpStatus.CONFLICT,
      messageKey: 'monitoring.errors.alertStatusUnchanged',
    }),
};
