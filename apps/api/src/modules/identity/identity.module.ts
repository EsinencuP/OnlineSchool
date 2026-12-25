import { Module } from '@nestjs/common';
import { IdentityController } from './identity.controller.js';
import { IdentityService } from './identity.service.js';
import { RecoveryService } from './recovery.service.js';
import { InvitationsController } from './invitations.controller.js';
import { InvitationsService } from './invitations.service.js';
import { Passwords } from './passwords.js';
import { AuthRateLimitService } from './auth-rate-limit.service.js';
import { WebAuthnConfig } from './webauthn.config.js';
@Module({
  controllers: [IdentityController, InvitationsController],
  providers: [
    IdentityService,
    RecoveryService,
    InvitationsService,
    Passwords,
    AuthRateLimitService,
    WebAuthnConfig,
  ],
  exports: [Passwords, IdentityService, InvitationsService, AuthRateLimitService],
})
export class IdentityModule {}
