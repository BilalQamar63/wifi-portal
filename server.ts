import 'dotenv/config';
import next from 'next';
import { connectToDatabase, disconnectDatabase } from './src/server/db/connect';
import { createApiApp } from './src/server/createApiApp';
import { startMonthlyBillingScheduler } from './src/server/jobs/monthlyBillingJob';
import { ensureEnvSuperAdmin } from './src/server/services/ensureEnvSuperAdmin';

const PORT = Number(process.env.PORT || 3000);

async function bootstrap() {
  await connectToDatabase();
  await ensureEnvSuperAdmin();
  startMonthlyBillingScheduler();

  const app = createApiApp();

  const isProd = process.env.NODE_ENV === 'production';
  const nextApp = next({ dev: !isProd, hostname: '0.0.0.0', port: PORT });
  await nextApp.prepare();
  const handleNextRequest = nextApp.getRequestHandler();
  app.all('*', (req, res) => handleNextRequest(req, res));

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Listening on http://0.0.0.0:${PORT} (Next.js + Express API)`);
  });

  const shutdown = async () => {
    server.close();
    await nextApp.close();
    await disconnectDatabase().catch(() => undefined);
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[Bootstrap Error]', err);
  process.exit(1);
});
