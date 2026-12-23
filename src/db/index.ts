import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

type DatabaseInstance = NeonHttpDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  __lexiconDb?: DatabaseInstance;
};

export function getDb(): DatabaseInstance {
  if (globalForDb.__lexiconDb) {
    return globalForDb.__lexiconDb;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL is not configured. Please add your Neon PostgreSQL connection string to the environment."
    );
  }

  const client = neon(databaseUrl);
  const instance = drizzle(client, { schema });
  globalForDb.__lexiconDb = instance;
  return instance;
}
