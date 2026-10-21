import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Remove payment audit records left orphaned by the irreversible deposit cleanup. */
export class CleanRemovedDepositAuditHistory1792537201000 implements MigrationInterface {
  name = 'CleanRemovedDepositAuditHistory1792537201000';

  async up(runner: QueryRunner): Promise<void> {
    // Only delete records explicitly identified as deposit audits.
    // Other orphaned payment audits may be legitimate financial history.
    await runner.query(`DELETE FROM public.audit_logs
      WHERE "entityType" = 'payment' AND metadata->>'kind' = 'DEPOSIT'`);
  }

  down(): Promise<void> {
    return Promise.reject(
      new Error('Deleted historical deposit audit records cannot be restored without a backup.'),
    );
  }
}
