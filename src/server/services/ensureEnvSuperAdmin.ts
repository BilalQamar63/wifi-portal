import { UserModel } from '../db/models';
import { hashPassword } from '../security/crypto';
import { normalizePhone, isValidNormalizedPhone } from '../../lib/utils/phone';

export async function ensureEnvSuperAdmin(): Promise<void> {
  const envPhone = process.env.SUPER_ADMIN_PHONE?.trim();
  const envPass = process.env.SUPER_ADMIN_PASSWORD?.trim();
  if (!envPhone || !envPass) return;

  const normalized = normalizePhone(envPhone);
  if (!isValidNormalizedPhone(normalized)) return;

  const existing = await UserModel.findOne({ role: 'SUPER_ADMIN' });
  const passwordHash = await hashPassword(envPass);
  if (!existing) {
    await UserModel.create({
      name: 'Platform Super Admin',
      phone: normalized,
      passwordHash,
      role: 'SUPER_ADMIN',
      isActive: true,
    });
  } else {
    existing.phone = normalized;
    existing.passwordHash = passwordHash;
    existing.isActive = true;
    await existing.save();
  }
}
