import { Inject, Module, type OnModuleInit } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { IdentityModule } from '../identity/identity.module';
import { PolicyModule } from '../policy/policy.module';
import { ApprovalsService } from './approvals.service';
import { PlatformSessionRevocationService } from './platform-session-revocation';

@Module({
  imports: [AuditModule, IdentityModule, PolicyModule],
  providers: [ApprovalsService, PlatformSessionRevocationService],
  exports: [ApprovalsService, PlatformSessionRevocationService],
})
export class ApprovalsModule implements OnModuleInit {
  constructor(
    @Inject(PlatformSessionRevocationService)
    private readonly revocation: PlatformSessionRevocationService,
  ) {}

  /** M12.md section 4.9: platform-wide session revocation is a platform two-person action. */
  onModuleInit(): void {
    this.revocation.registerApprovals();
  }
}
