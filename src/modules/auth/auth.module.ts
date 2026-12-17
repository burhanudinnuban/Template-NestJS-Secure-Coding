import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AccessControlModule } from '#modules/access-control/access-control.module.js';
import { UsersModule } from '#modules/users/users.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { UserAccessChangedListener } from './listeners/user-access-changed.listener.js';
import { AuthCookieService } from './services/auth-cookie.service.js';
import { LoginAttemptService } from './services/login-attempt.service.js';
import { PasswordResetService } from './services/password-reset.service.js';
import { SessionService } from './services/session.service.js';
import { TokenService } from './services/token.service.js';
import { MfaChallengeService } from './mfa/mfa-challenge.service.js';
import { MfaCryptoService } from './mfa/mfa-crypto.service.js';
import { MfaController } from './mfa/mfa.controller.js';
import { MfaService } from './mfa/mfa.service.js';

@Module({
  // Secrets are passed per call in TokenService (separate access/refresh secrets).
  imports: [JwtModule.register({}), UsersModule, AccessControlModule],
  controllers: [AuthController, MfaController],
  providers: [
    AuthService,
    TokenService,
    SessionService,
    LoginAttemptService,
    PasswordResetService,
    AuthCookieService,
    JwtAuthGuard,
    UserAccessChangedListener,
    MfaCryptoService,
    MfaChallengeService,
    MfaService,
  ],
  // Exported for the global JwtAuthGuard registered in AppModule.
  exports: [TokenService, SessionService, JwtAuthGuard],
})
export class AuthModule {}
