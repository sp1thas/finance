import type { exportPage as source } from "../en/exportPage";
import type { TranslationOf } from "../types";

export const exportPage: TranslationOf<typeof source> = {
  metaTitle: "Εξαγωγή · Pennyloom",
  eyebrow: "Εξαγωγή",
  title: "Ένα CSV, σταθερά αναγνωριστικά",
  description:
    "Η επανεξαγωγή δίνει πάντα το ίδιο αποτέλεσμα: κάθε γραμμή φέρει το ULID και το αποτύπωμά της, οπότε δύο εξαγωγές συγχωνεύονται ως ένωση και τα επικαλυπτόμενα αρχεία κινήσεων δεν δημιουργούν ποτέ διπλότυπα.",
  downloadCsv: "Λήψη CSV",
  statRows: "Γραμμές σε αυτή την εξαγωγή",
  statRowsHint: "Ισχύουν τα παρακάτω φίλτρα",
  statColumns: "Στήλες",
  statColumnsHint: "Μαζί με τα επίπεδα COICOP",
  statFormat: "Μορφή",
  statFormatHint: "UTF-8 με BOM για το Excel",
  filtersTitle: "Φίλτρα",
  filtersDescription: "Τα ίδια φίλτρα ισχύουν για τη λήψη και για την προεπισκόπηση.",
  searchPlaceholder: "Περιγραφή, έμπορος, κατηγορία",
  allAccounts: "Όλοι οι λογαριασμοί",
  previewTitle: "Προεπισκόπηση",
  previewDescription:
    "Οι πρώτες {count} γραμμές, ακριβώς όπως θα γραφτούν. Τα ποσά είναι δεκαδικές συμβολοσειρές με πρόσημο.",
  noMatches: "Τίποτα δεν ταιριάζει με αυτά τα φίλτρα.",
  columnsTitle: "Σταθερές στήλες",
  columnsDescription: "Παραμένουν ίδιες από έκδοση σε έκδοση, ώστε τα υπολογιστικά φύλλα που τις χρησιμοποιούν να συνεχίζουν να λειτουργούν.",
};
