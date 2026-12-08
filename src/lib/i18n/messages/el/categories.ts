import type { categories as source } from "../en/categories";
import type { TranslationOf } from "../types";

export const categories: TranslationOf<typeof source> = {
  metaTitle: "Κατηγορίες · Pennyloom",
  eyebrow: "Κατηγορίες",
  title: "Ένα δέντρο, χωρίς ελεύθερο κείμενο",
  description:
    "Η κατανάλωση ακολουθεί το COICOP 2018. Μεταφορές, μετρητά, κεφάλαιο δανείων, φόροι και δωρεές βρίσκονται κάτω από το Expenses › Excluded και δεν λογίζονται ως κατανάλωση.",
  addFailed: "Δεν ήταν δυνατή η προσθήκη της κατηγορίας",
  treeTitle: "COICOP 2018",
  treeDescription:
    "Οι διαιρέσεις, οι ομάδες και οι τάξεις είναι σταθερές. Όσες προσθέτετε είναι δικές σας τελικές κατηγορίες, και ο κατηγοριοποιητής μπορεί να επιλέξει μόνο από όσες υπάρχουν.",
  inUse: "{count} σε χρήση",
  footer:
    "Τα τρία επίπεδα κάτω από το Expenses είναι του COICOP και δεν αλλάζουν. Μια τελική κατηγορία που προσθέτετε είναι αμέσως διαθέσιμη στους κανόνες, στον κατηγοριοποιητή και στην εξαγωγή.",
  expand: "Ανάπτυξη",
  collapse: "Σύμπτυξη",
  yours: "δική σας",
  addLeafTitle: "Προσθήκη τελικής κατηγορίας κάτω από {name}",
  newLeafPlaceholder: "Νέα τελική κατηγορία κάτω από {name}",
  add: "Προσθήκη",
  cancel: "Ακύρωση",
};
