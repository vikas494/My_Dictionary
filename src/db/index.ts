import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

type DatabaseInstance = NeonHttpDatabase<typeof schema>;

let cachedDb: DatabaseInstance | null = null;

export function getDb(): DatabaseInstance {
  if (cachedDb) {
    return cachedDb;
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL is not configured. Please add your Neon PostgreSQL connection string to the environment."
    );
  }

  const client = neon(databaseUrl);
  cachedDb = drizzle(client, { schema });
  return cachedDb;
}
