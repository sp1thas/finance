import type { rules as source } from "../en/rules";
import type { TranslationOf } from "../types";

export const rules: TranslationOf<typeof source> = {
  eyebrow: "Κανόνες",
  title: "Κείμενο μέσα, κριτήριο έξω",
  description:
    "Ένας κανόνας είναι μια πρόταση που μπορείτε να ελέγξετε και ένα κριτήριο αντιστοίχισης που εκτελείται. Κάθε κανόνας δοκιμάζεται στο ιστορικό πριν εγκριθεί, ώστε ένας υπερβολικά γενικός κανόνας να μην αλλοιώνει αθόρυβα το βιβλίο.",

  errorCompile: "Η μεταγλώττιση του κανόνα απέτυχε",
  errorImprove: "Η βελτίωση του prompt απέτυχε",
  errorSave: "Η αποθήκευση του κανόνα απέτυχε",
  errorUpdate: "Η ενημέρωση του κανόνα απέτυχε",
  errorScan: "Ο έλεγχος των κανόνων απέτυχε",
  errorRemove: "Η αφαίρεση του κανόνα απέτυχε",
  errorDelete: "Η διαγραφή του κανόνα απέτυχε",
  toastApproved: "Ο κανόνας εγκρίθηκε",
  toastApprovedApplied_one: "Ο κανόνας εγκρίθηκε και εφαρμόστηκε σε {count} συναλλαγή",
  toastApprovedApplied_other: "Ο κανόνας εγκρίθηκε και εφαρμόστηκε σε {count} συναλλαγές",
  toastProposed: "Ο κανόνας αποθηκεύτηκε ως προτεινόμενος",
  toastRemoved: "Αφαιρέθηκε ο κανόνας «{prompt}»",
  confirmDelete:
    "Διαγραφή αυτού του κανόνα; Οι συναλλαγές που έχει ήδη κατηγοριοποιήσει διατηρούν την κατηγορία τους.",

  writeTitle: "Γράψτε έναν κανόνα",
  writeDescription:
    "Απλή διατύπωση μέσα, ένα δοκιμασμένο κριτήριο έξω. Το prompt μένει ως αυτό που ελέγχετε· το κριτήριο είναι αυτό που εκτελείται.",
  ruleCount_one: "{count} κανόνας",
  ruleCount_other: "{count} κανόνες",
  instructionPlaceholder:
    "Ό,τι είναι από Wolt είναι φαγητό σε πακέτο στα Εστιατόρια. Η Scaleway είναι φιλοξενία στις Επικοινωνίες.",
  modelPicksCategory: "Αφήστε το μοντέλο να επιλέξει κατηγορία",
  compileWithAi: "Μεταγλώττιση με AI",
  improvePrompt: "Βελτίωση prompt",
  improveTitle:
    "Αναδιατύπωση του prompt με βάση την ταξινόμηση, τους λογαριασμούς και τους υπάρχοντες κανόνες αυτού του βιβλίου",
  needsKey: "Χρειάζεται κλειδί ή τοπική διεύθυνση μοντέλου στις Ρυθμίσεις",
  clarified: "Διευκρινίσεις",
  compiledRule: "Μεταγλωττισμένος κανόνας",
  closeDraft: "Κλείσιμο",
  matcher: "Κριτήριο αντιστοίχισης",
  compiledFromSentence: "Μεταγλωττίστηκε από τη διατύπωσή σας.",
  testAgainstHistory: "Δοκιμή στο ιστορικό",
  matchesOf: "Ταιριάζει σε {matched} από {total}",
  conflicts_one: "{count} σύγκρουση",
  conflicts_other: "{count} συγκρούσεις",
  clean: "καθαρό",
  noConflicts: "χωρίς συγκρούσεις",
  approveApply: "Έγκριση και εφαρμογή",
  saveProposed: "Αποθήκευση ως προτεινόμενος",

  waitingTitle: "Σε αναμονή έγκρισης",
  waitingDescription: "Ένας προτεινόμενος κανόνας δεν αγγίζει το βιβλίο μέχρι να τον εγκρίνετε.",
  approve: "Έγκριση",
  dismiss: "Απόρριψη",

  inForceTitle: "Ενεργοί κανόνες",
  inForceDescription: "Πρώτα προτεραιότητα, μετά εξειδίκευση. Η δοκιμή δείχνει τι θα έπιανε ο καθένας.",
  findDuplicates: "Εύρεση διπλοτύπων",
  noDuplicates_one: "Κανένα διπλότυπο ή περιττός κανόνας σε {count} κανόνα.",
  noDuplicates_other: "Κανένα διπλότυπο ή περιττός κανόνας σε {count} κανόνες.",
  findings_one: "{count} εύρημα σε {scanned} κανόνες.",
  findings_other: "{count} ευρήματα σε {scanned} κανόνες.",
  removeNote: "Η αφαίρεση ενός κανόνα εδώ δεν αλλάζει τις συναλλαγές που έχει ήδη κατηγοριοποιήσει.",
  close: "Κλείσιμο",
  "kind.redundant": "περιττός",
  "kind.duplicate": "διπλότυπος",
  "kind.conflict": "σύγκρουση",
  keeps: "διατηρεί",
  remove: "Αφαίρεση",
  keepBoth: "Διατήρηση και των δύο",

  emptyTitle: "Δεν υπάρχουν ακόμη εγκεκριμένοι κανόνες",
  emptyDescription:
    "Κατηγοριοποιήστε μια συναλλαγή στον Έλεγχο: η πρόταση γενίκευσης δημιουργεί τον πρώτο σας κανόνα με ζωντανή δοκιμή αντιστοίχισης.",
  openReview: "Άνοιγμα ελέγχου",

  "status.approved": "εγκεκριμένος",
  "status.disabled": "ανενεργός",
  "status.proposed": "προτεινόμενος",
  hits_one: "{count} αντιστοίχιση",
  hits_other: "{count} αντιστοιχίσεις",
  "provenance.ai": "AI",
  "provenance.from-transaction": "από συναλλαγή",
  "provenance.user": "εσείς",
  test: "Δοκιμή",
  disable: "Απενεργοποίηση",
  enable: "Ενεργοποίηση",
  deleteRule: "Διαγραφή κανόνα",
  toggleDetails: "Εμφάνιση ή απόκρυψη λεπτομερειών",
  conflict: "σύγκρουση",
  ok: "εντάξει",
  createdRunTest: "Δημιουργήθηκε {date}. Εκτελέστε τη δοκιμή για να δείτε την εμβέλειά του.",

  footer:
    "Οι κανόνες πιάνουν τις μελλοντικές εισαγωγές πριν κληθεί οποιοδήποτε μοντέλο, οπότε ένας τακτοποιημένος έμπορος δεν κοστίζει τίποτα.",
  noKeyFooter: "Χωρίς κλειδί API: η μεταγλώττιση νέων κανόνων από κείμενο είναι απενεργοποιημένη.",
};
