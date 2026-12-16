import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CAPTCHA_ALGORITHM, type CaptchaChallenge } from './captcha.crypto.js';

/** A proof-of-work challenge. Every field except `enabled` is absent while it is turned off. */
export class CaptchaChallengeDto {
  @ApiProperty({ description: 'false: protected endpoints need no X-Captcha header' })
  enabled: boolean;

  @ApiPropertyOptional({ enum: [CAPTCHA_ALGORITHM] })
  algorithm?: typeof CAPTCHA_ALGORITHM;

  @ApiPropertyOptional({ description: 'Hex SHA-256 of salt + the secret number' })
  challenge?: string;

  @ApiPropertyOptional({ description: 'Prefix of every hashed candidate (hex)' })
  salt?: string;

  @ApiPropertyOptional({ description: 'The secret number is an integer in [0, maxNumber]' })
  maxNumber?: number;

  @ApiPropertyOptional({ description: 'Unix time (ms) after which the solution is refused' })
  expiresAt?: number;

  @ApiPropertyOptional({ description: 'Send back unchanged as part of the solution' })
  signature?: string;

  static from(challenge: CaptchaChallenge): CaptchaChallengeDto {
    return { enabled: true, ...challenge };
  }

  static disabled(): CaptchaChallengeDto {
    return { enabled: false };
  }
}
