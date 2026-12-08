import { common } from "./common";
import { nav } from "./nav";
import { auth } from "./auth";
import { overview } from "./overview";
import { analytics } from "./analytics";
import { reports } from "./reports";
import { importer } from "./importer";
import { accounts } from "./accounts";
import { review } from "./review";
import { transactions } from "./transactions";
import { transfers } from "./transfers";
import { rules } from "./rules";
import { parsers } from "./parsers";
import { categories } from "./categories";
import { context } from "./context";
import { espending } from "./espending";
import { exportPage } from "./exportPage";
import { settings } from "./settings";

/** English: the source of truth for every key. One flat dictionary per namespace (screen). */
export const en = {
  common,
  nav,
  auth,
  overview,
  analytics,
  reports,
  importer,
  accounts,
  review,
  transactions,
  transfers,
  rules,
  parsers,
  categories,
  context,
  espending,
  exportPage,
  settings,
};

export type Messages = typeof en;
export type Namespace = keyof Messages;
