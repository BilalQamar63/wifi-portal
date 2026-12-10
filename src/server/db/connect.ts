import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet, MongoMemoryServer } from 'mongodb-memory-server';

let connectionPromise: Promise<typeof mongoose> | null = null;
let memoryReplSet: MongoMemoryReplSet | null = null;

async function startLocalReplSet(dbDir: string): Promise<MongoMemoryReplSet> {
  const fixedPort = Number(process.env.LOCAL_MONGO_PORT || 27018);
  const createReplSet = () =>
    MongoMemoryReplSet.create({
      replSet: {
        count: 1,
        name: 'netbillrs',
        ip: '127.0.0.1',
        storageEngine: 'wiredTiger',
      },
      instanceOpts: [
        {
          port: fixedPort,
          dbPath: dbDir,
          storageEngine: 'wiredTiger',
        },
      ],
    });

  try {
    return await createReplSet();
  } catch (err: any) {
    // If dbDir was previously initialized on a different ephemeral port, reset local.system.replset
    // while preserving all application collections in netbill_pro.
    if (err?.code === 74 || err?.codeName === 'NodeNotFound') {
      console.warn('[DB] Repairing local replica set metadata after port change...');
      const repairServer = await MongoMemoryServer.create({
        instance: {
          dbPath: dbDir,
          storageEngine: 'wiredTiger',
        },
      });
      try {
        const client = new mongoose.mongo.MongoClient(repairServer.getUri());
        await client.connect();
        await client.db('local').dropDatabase();
        await client.close();
      } finally {
        await repairServer.stop();
      }
      return await createReplSet();
    }
    throw err;
  }
}

export async function connectToDatabase(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }
  if (connectionPromise) {
    return connectionPromise;
  }

  connectionPromise = (async () => {
    let uri = process.env.MONGODB_URI?.trim();

    if (!uri) {
      if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
        throw new Error('MONGODB_URI must be configured in production');
      }

      const dbDir = path.resolve(process.cwd(), '.data', 'mongodb');
      fs.mkdirSync(dbDir, { recursive: true });
      // Remove stale lock file if container restarted mid-run
      const lockFile = path.join(dbDir, 'mongod.lock');
      if (fs.existsSync(lockFile)) {
        try {
          fs.unlinkSync(lockFile);
        } catch {
          // ignore if locked by active process
        }
      }

      memoryReplSet = await startLocalReplSet(dbDir);
      uri = memoryReplSet.getUri('netbill_pro');
      console.log('[DB] Started local MongoDB replica set at .data/mongodb');
    }

    mongoose.set('strictQuery', true);
    await mongoose.connect(uri, {
      maxPoolSize: 20,
      serverSelectionTimeoutMS: 15000,
    });
    console.log('[DB] Connected to MongoDB');
    return mongoose;
  })();

  try {
    return await connectionPromise;
  } catch (err) {
    connectionPromise = null;
    throw err;
  }
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
  if (memoryReplSet) {
    await memoryReplSet.stop();
    memoryReplSet = null;
  }
  connectionPromise = null;
}

export async function runInTransaction<T>(
  work: (session: mongoose.ClientSession) => Promise<T>
): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
