import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { trim } from '../../../common/validation/transformers.js';
import { msg } from '../../../common/validation/validation-message.js';
import { PASSWORD_MAX_LENGTH } from '../../users/users.constants.js';

/** 6-digit TOTP code or a recovery code (`ABCDE-FGHIJ`); spaces are allowed. */
const MFA_CODE_PATTERN = /^[0-9A-Za-z -]{6,20}$/;

// ---------- Requests ----------

/** Second sign-in step. The challenge itself travels in an HttpOnly cookie. */
export class VerifyMfaLoginDto {
  @ApiProperty({
    example: '123456',
    description: 'Code from the authenticator app, or a recovery code',
  })
  @Transform(trim)
  @IsString(msg('isString'))
  @Matches(MFA_CODE_PATTERN, msg('matches'))
  code: string;
}

/** Enable / disable / new recovery codes: the password AND a code are required. */
export class ConfirmMfaDto extends VerifyMfaLoginDto {
  @ApiProperty({ format: 'password' })
  @IsString(msg('isString'))
  @IsNotEmpty(msg('isNotEmpty'))
  @MaxLength(PASSWORD_MAX_LENGTH, msg('maxLength'))
  currentPassword: string;
}

// ---------- Responses ----------

/** Login answer (HTTP 202) when the account uses two-factor authentication. */
export class MfaChallengeDto {
  @ApiProperty({ enum: [true] }) mfaRequired: true;
  @ApiProperty({ description: 'Seconds left to enter the code' }) expiresIn: number;

  static from(expiresInSeconds: number): MfaChallengeDto {
    return { mfaRequired: true, expiresIn: expiresInSeconds };
  }
}

export class MfaSetupDto {
  @ApiProperty({ description: 'Base32 secret, for manual entry in the authenticator app' })
  secret: string;
  @ApiProperty({ description: 'otpauth:// URI to show as a QR code' })
  otpauthUri: string;
}

export class RecoveryCodesDto {
  @ApiProperty({
    type: [String],
    example: ['ABCDE-FGHIJ'],
    description: 'Shown only once. Each code works one time.',
  })
  recoveryCodes: string[];
}

export class MfaStatusDto {
  @ApiProperty() enabled: boolean;
  @ApiProperty({ description: 'A role of the user requires two-factor authentication' })
  required: boolean;
  @ApiProperty({ description: 'Unused recovery codes' }) recoveryCodesRemaining: number;
}
