import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { UserAccessChangedListener } from './listeners/user-access-changed.listener.js';
import { AuthCookieService } from './services/auth-cookie.service.js';
import { LoginAttemptService } from './services/login-attempt.service.js';
import { SessionService } from './services/session.service.js';
import { TokenService } from './services/token.service.js';

@Module({
  // Secrets are passed per call in TokenService (separate access/refresh secrets).
  imports: [JwtModule.register({}), UsersModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokenService,
    SessionService,
    LoginAttemptService,
    AuthCookieService,
    JwtAuthGuard,
    UserAccessChangedListener,
  ],
  // Exported for the global JwtAuthGuard registered in AppModule.
  exports: [TokenService, SessionService, JwtAuthGuard],
})
export class AuthModule {}
