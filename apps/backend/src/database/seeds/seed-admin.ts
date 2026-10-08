import { environmentSchema } from '../../config/environment.schema';
import { User, UserRole } from '../../modules/auth/entities/user.entity';
import { hashPassword } from '../../modules/auth/security/password-hash';
import dataSource from '../data-source';

const environment = environmentSchema.parse(process.env);

async function seedAdmin(): Promise<void> {
  const email = environment.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = environment.SEED_ADMIN_PASSWORD;

  if (email === undefined && password === undefined) {
    return;
  }
  if (email === undefined || password === undefined) {
    throw new Error(
      'SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be configured together',
    );
  }

  const repository = dataSource.getRepository(User);
  const existing = await repository.findOne({ where: { email } });

  if (existing !== null) {
    if (existing.role !== UserRole.ADMIN) {
      throw new Error(
        'SEED_ADMIN_EMAIL belongs to an existing non-admin account',
      );
    }
    return;
  }

  const user = repository.create({
    fullName: environment.SEED_ADMIN_FULL_NAME.trim(),
    email,
    passwordHash: await hashPassword(password),
    role: UserRole.ADMIN,
    isActive: true,
  });
  await repository.save(user);
}


async function seedAdminAccount(): Promise<void> {
  if (environment.SEED_ADMIN_EMAIL === undefined || environment.SEED_ADMIN_PASSWORD === undefined) {
    throw new Error('Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in .env first.');
  }

  await dataSource.initialize();
  try {
    if (await dataSource.showMigrations()) {
      throw new Error('Pending database migrations. Run pnpm db:migrate before seeding.');
    }
    await seedAdmin();
    console.info('Administrator account initialized; existing admin credentials unchanged.');
  } finally {
    await dataSource.destroy();
  }
}

void seedAdminAccount().catch((error: unknown) => {
  console.error('Admin account seed failed:', error);
  process.exitCode = 1;
});
