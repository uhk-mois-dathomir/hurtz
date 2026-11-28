import dataSource from '../data-source';
import { assertSafeE2eDatabase } from '../tests/test-database.guard';
import { seedDemoFleet } from '../seeds/seed-demo-fleet';
import { User, UserRole } from '../../modules/auth/entities/user.entity';
import { hashPassword } from '../../modules/auth/security/password-hash';

async function prepare(): Promise<void> {
  assertSafeE2eDatabase();
  await dataSource.initialize();
  try {
    await dataSource.runMigrations();
    await seedDemoFleet(dataSource);
    const users = dataSource.getRepository(User);
    const email = 'ui-admin@example.test';
    // This account exists only in the guarded, isolated test database.
    const passwordHash = await hashPassword('Hurtz-ui-tests-2026!');
    const existing = await users.findOneBy({ email });
    await users.save(
      users.create({
        ...(existing ?? {}),
        fullName: 'UI Test Administrator',
        email,
        passwordHash,
        role: UserRole.ADMIN,
        isActive: true,
      }),
    );
  } finally {
    await dataSource.destroy();
  }
}
void prepare().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
