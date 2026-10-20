import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Remove payment audit records left orphaned by the irreversible deposit cleanup. */
export class CleanRemovedDepositAuditHistory1792537201000 implements MigrationInterface {
  name = 'CleanRemovedDepositAuditHistory1792537201000';

  async up(runner: QueryRunner): Promise<void> {
    // Ordinary rental payment and refund audit entries still point to a valid payment.
    await runner.query(`DELETE FROM public.audit_logs AS audit
      WHERE audit."entityType" = 'payment'
        AND (audit.metadata->>'kind' = 'DEPOSIT'
          OR (audit."entityId" IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.payments AS payment WHERE payment.id::text = audit."entityId"
          )))`);
  }

  down(): Promise<void> {
    return Promise.reject(
      new Error('Deleted historical deposit audit records cannot be restored without a backup.'),
    );
  }
}
