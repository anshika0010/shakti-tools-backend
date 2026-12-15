import { PrismaClient } from "../generated/prisma/client.ts";
import { PrismaPg } from "@prisma/adapter-pg";
import dotenv from "dotenv";

dotenv.config();

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is missing");
}

// Pool settings — Supabase pooler idle connections ko chupchaap band kar deta hai,
// jisse agli query "Invalid prisma.user.findUnique() invocation" ke saath fail hoti thi.
// Idle connections jaldi chhod do, keepAlive rakho, aur connect ke liye kaafi time do.
const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 20000,
  keepAlive: true,
});

const prisma = new PrismaClient({ adapter });

export default prisma;
