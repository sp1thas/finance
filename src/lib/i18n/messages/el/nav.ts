import type { nav as source } from "../en/nav";
import type { TranslationOf } from "../types";

export const nav: TranslationOf<typeof source> = {
  metaDescription: "Ανάλυση και κατηγοριοποίηση τραπεζικών κινήσεων με ένα LLM που ελέγχετε εσείς.",
  overview: "Επισκόπηση",
  analytics: "Αναλύσεις",
  reports: "Αναφορές",
  import: "Εισαγωγή",
  accounts: "Λογαριασμοί",
  review: "Έλεγχος",
  transactions: "Συναλλαγές",
  transfers: "Μεταφορές",
  rules: "Κανόνες",
  parsers: "Αναλυτές αρχείων",
  categories: "Κατηγορίες",
  context: "Πλαίσιο",
  eSpending: "Ηλεκτρονικές δαπάνες",
  export: "Εξαγωγή",
  settings: "Ρυθμίσεις",
  signOut: "Αποσύνδεση",
  mainNavigation: "Κύρια πλοήγηση",
  footer: "Τοπικά πρώτα. SQLite σε αυτόν τον υπολογιστή, OpenRouter ή τοπικό μοντέλο.",
  exposure:
    "Αυτός ο διακομιστής είναι προσβάσιμος και εκτός αυτού του υπολογιστή (host {host}). Ο κωδικός σας και τα δεδομένα σας περνούν από αυτή τη σύνδεση, γι' αυτό εξυπηρετήστε τον μέσω HTTPS (για παράδειγμα πίσω από reverse proxy) και κρατήστε την προεπιλεγμένη σύνδεση loopback, εκτός αν χρειάζεστε απομακρυσμένη πρόσβαση.",
};
