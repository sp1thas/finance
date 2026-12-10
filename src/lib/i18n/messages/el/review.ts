import type { review as source } from "../en/review";
import type { TranslationOf } from "../types";

export const review: TranslationOf<typeof source> = {
  eyebrow: "Έλεγχος",
  title: "Αποφασίστε και μετά γενικεύστε",
  description_one:
    "{count} συναλλαγή{scope} χρειάζεται απόφαση. Όταν επιλέγετε κατηγορία, προτείνεται ένας κανόνας που καλύπτει τον έμπορο την επόμενη φορά — δοκιμασμένος στο ιστορικό πριν τον αποθηκεύσετε.",
  description_other:
    "{count} συναλλαγές{scope} χρειάζονται απόφαση. Όταν επιλέγετε κατηγορία, προτείνεται ένας κανόνας που καλύπτει τον έμπορο την επόμενη φορά — δοκιμασμένος στο ιστορικό πριν τον αποθηκεύσετε.",
  scopeInAccount: " στον λογαριασμό {account}",
  importMore: "Εισαγωγή κι άλλων",

  account: "Λογαριασμός",
  filterByAccount: "Φιλτράρισμα ανά λογαριασμό",
  allAccounts: "Όλοι οι λογαριασμοί",
  emptyPageTitle: "Δεν έμεινε τίποτα σε αυτή τη σελίδα",
  emptyAccountTitle: "Τίποτα σε αναμονή σε αυτόν τον λογαριασμό",
  emptyTitle: "Τίποτα σε αναμονή",
  emptyPageDescription: "Ολοκληρώσατε αυτή τη σελίδα. Η επόμενη σας περιμένει.",
  emptyAccountDescription:
    "Κάθε συναλλαγή αυτού του λογαριασμού έχει απόφαση. Αλλάξτε λογαριασμό ή γενικεύστε τους κανόνες, ώστε η επόμενη εισαγωγή να φτάνει σχεδόν έτοιμη.",
  emptyDescription:
    "Κάθε συναλλαγή έχει απόφαση. Εισαγάγετε άλλο αρχείο κινήσεων ή γενικεύστε τους κανόνες, ώστε η επόμενη εισαγωγή να φτάνει σχεδόν έτοιμη.",
  nextPage: "Επόμενη σελίδα",
  previousPage: "Προηγούμενη σελίδα",
  importStatement: "Εισαγωγή αρχείου κινήσεων",
  openRules: "Άνοιγμα κανόνων",
  previous: "Προηγούμενη",
  next: "Επόμενη",
  thisPage: "Αυτή η σελίδα",

  errorCategorise: "Η κατηγοριοποίηση απέτυχε",
  errorApprove: "Η έγκριση απέτυχε",
  errorSuggest: "Η εκτέλεση προτάσεων απέτυχε",
  errorSharpen: "Η βελτίωση του κανόνα απέτυχε",
  errorSaveRule: "Η αποθήκευση του κανόνα απέτυχε",
  errorImprove: "Η βελτίωση του prompt απέτυχε",
  settledByRules_one: "{count} τακτοποιήθηκε από κανόνα",
  settledByRules_other: "{count} τακτοποιήθηκαν από κανόνες",
  suggestedByModel: "{count} προτάθηκαν από το {model}",
  rulesCoveredBatch: "Οι κανόνες σας κάλυψαν όλη την παρτίδα",
  ruleSaved: "Ο κανόνας αποθηκεύτηκε",
  ruleSavedApplied_one: "Ο κανόνας αποθηκεύτηκε και εφαρμόστηκε σε {count} συναλλαγή",
  ruleSavedApplied_other: "Ο κανόνας αποθηκεύτηκε και εφαρμόστηκε σε {count} συναλλαγές",

  acrossMerchants_one: "{count} συναλλαγή σε εμπόρους:",
  acrossMerchants_other: "{count} συναλλαγές σε εμπόρους:",
  queueTitle: "Ουρά · {count}",
  queueDescription:
    "j / k για μετακίνηση, Enter για έγκριση. Η «Πρόταση» εφαρμόζει πρώτα τους εγκεκριμένους κανόνες σας και μετά το μοντέλο.",
  suggestCategories: "Πρόταση κατηγοριών",
  suggest25: "Πρόταση για 25",
  filterQueue: "Φιλτράρισμα της ουράς",
  uncategorisedLower: "χωρίς κατηγορία",
  decide: "Απόφαση",
  category: "Κατηγορία",
  acceptSuggestion: "Αποδοχή πρότασης",
  approve: "Έγκριση",
  skip: "Παράλειψη",
  dismissError: "Απόρριψη",

  widenTitle: "Γενικεύστε το με έναν κανόνα",
  proposalBadge: "πρόταση",
  closeProposal: "Κλείσιμο",
  matchesPast: "Ταιριάζει σε {matched} από {total} παλαιότερες συναλλαγές",
  conflictsOther_one: " · {count} ανήκει ήδη σε άλλη κατηγορία",
  conflictsOther_other: " · {count} ανήκουν ήδη σε άλλη κατηγορία",
  noConflicts: " · χωρίς συγκρούσεις",
  testingHistory: "Δοκιμή στο ιστορικό…",
  applyExisting: "Εφαρμογή στις αντίστοιχες συναλλαγές που υπάρχουν ήδη στο βιβλίο",
  saveRule: "Αποθήκευση κανόνα",
  sharpenWithAi: "Βελτίωση με AI",
  notNow: "Όχι τώρα",
  aiHintReady: "Οι προτάσεις AI χρησιμοποιούν το μοντέλο κατηγοριοποίησης που επιλέξατε.",
  aiHintMissing:
    "Προσθέστε κλειδί API ή διεύθυνση τοπικού μοντέλου στις Ρυθμίσεις για να λαμβάνετε προτάσεις AI.",
  allTransactions: "Όλες οι συναλλαγές",

  "status.suggested": "προτεινόμενη",
  "status.uncategorized": "χωρίς κατηγορία",
  "status.approved": "εγκεκριμένη",
  "status.excluded": "εξαιρούμενη",

  barTitle: "Γενικεύστε το σε κανόνα",
  barMatches: "ταιριάζει σε {matched} από {total}",
  barConflicts_one: " · {count} σύγκρουση",
  barConflicts_other: " · {count} συγκρούσεις",
  barClean: " · καθαρό",
  barTesting: "δοκιμή…",
  barApplyExisting_one: "εφαρμογή σε {count} υπάρχουσα",
  barApplyExisting_other: "εφαρμογή σε {count} υπάρχουσες",
  improvePrompt: "Βελτίωση prompt",
  improveTitle: "Αναδιατύπωση του prompt με βάση την ταξινόμηση και τους κανόνες του βιβλίου",
  improve: "Βελτίωση",
  barConflictNote_one:
    "{count} συναλλαγή που ταιριάζει έχει ήδη άλλη κατηγορία. Αντικαθίσταται μόνο αν αφήσετε ενεργή την «εφαρμογή σε υπάρχουσες».",
  barConflictNote_other:
    "{count} συναλλαγές που ταιριάζουν έχουν ήδη άλλη κατηγορία. Αντικαθίστανται μόνο αν αφήσετε ενεργή την «εφαρμογή σε υπάρχουσες».",

  pickerPlaceholder: "Αναζήτηση κατηγορίας…",
  pickerNoMatch: "Καμία κατηγορία δεν ταιριάζει με «{query}».",
};
