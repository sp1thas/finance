import { homedir } from "node:os";
import { join } from "node:path";
import type { Config } from "drizzle-kit";

const home = process.env.TXN_HOME ?? join(homedir(), "finance-data");

export default {
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: join(home, "db.sqlite"),
  },
} satisfies Config;
