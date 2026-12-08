import type { Messages } from "../en";
import type { TranslationOf } from "../types";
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

/** Greek. A key left out falls back to English; src/lib/__tests__/i18n.test.ts lists any that are missing. */
export const el: { [N in keyof Messages]: TranslationOf<Messages[N]> } = {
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
