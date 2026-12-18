import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from "@/drizzle/schema";

// Self-hosted: plain PostgreSQL through node-postgres (was Neon HTTP).
const db = drizzle(
  (process.env.DATABASE_URL || process.env.NEONDB_URL) as string,
  { logger: process.env.NODE_ENV !== "production", schema }
);


export default db;
