import { generateMonthlyInvoices, refreshOverdueInvoices } from '../services/billingService';
import { generateMonthlyProviderSettlementInvoices } from '../services/settlementService';
import { getKarachiDateParts } from '../../lib/utils/timezone';
import { UserModel } from '../db/models';

let intervalHandle: NodeJS.Timeout | null = null;
let lastCheckedDate = '';

export function startMonthlyBillingScheduler(): void {
  if (intervalHandle) return;

  const runCheck = async () => {
    try {
      const hasAdmin = await UserModel.exists({ role: 'SUPER_ADMIN' });
      if (!hasAdmin) return;

      const { isoDate, period } = getKarachiDateParts();
      await generateMonthlyProviderSettlementInvoices({ billingPeriod: period });
      if (lastCheckedDate === isoDate) return;
      lastCheckedDate = isoDate;

      await refreshOverdueInvoices();
      await generateMonthlyInvoices({
        billingPeriod: period,
        actorUserId: null,
        actorRole: 'SYSTEM_SCHEDULER',
      });
    } catch (err) {
      console.error('[Scheduler] Monthly billing check error:', err);
    }
  };

  // Run shortly after startup and every hour thereafter
  setTimeout(() => {
    void runCheck();
  }, 5000);

  intervalHandle = setInterval(() => {
    void runCheck();
  }, 60 * 60 * 1000);
}

export function stopMonthlyBillingScheduler(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}
