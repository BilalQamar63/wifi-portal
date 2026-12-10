import type { Request, Response } from 'express';
import { connectToDatabase } from '../../server/db/connect';
import { createApiApp } from '../../server/createApiApp';
import { ensureEnvSuperAdmin } from '../../server/services/ensureEnvSuperAdmin';

export const config = {
  api: {
    bodyParser: false,
    externalResolver: true,
  },
};

const app = createApiApp();
let initialization: Promise<void> | null = null;

function initializeBackend(): Promise<void> {
  if (!initialization) {
    initialization = connectToDatabase()
      .then(ensureEnvSuperAdmin)
      .catch((err) => {
        initialization = null;
        throw err;
      });
  }
  return initialization;
}

export default async function handler(req: Request, res: Response) {
  try {
    await initializeBackend();
    app(req, res);
  } catch (err) {
    console.error('[API Initialization Error]', err);
    if (res.headersSent) {
      res.destroy();
      return;
    }
    return res.status(500).json({ error: 'Service temporarily unavailable' });
  }
}
