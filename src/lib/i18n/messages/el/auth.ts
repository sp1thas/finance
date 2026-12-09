import type { auth as source } from "../en/auth";
import type { TranslationOf } from "../types";

export const auth: TranslationOf<typeof source> = {
  loginDescription: "Εισαγάγετε τον κωδικό σας για να συνεχίσετε.",
  password: "Κωδικός πρόσβασης",
  signIn: "Σύνδεση",
  signInFailed: "Η σύνδεση απέτυχε",
  setupTitle: "Καλώς ήρθατε στο Pennyloom",
  setupDescription:
    "Ορίστε έναν κωδικό πρόσβασης. Προστατεύει τα οικονομικά σας δεδομένα και αποθηκεύεται μόνο ως κατακερματισμένη τιμή με salt.",
  setupCode: "Κωδικός ρύθμισης",
  setupCodeHint:
    "Εμφανίζεται μία φορά στο αρχείο καταγραφής του διακομιστή όταν ξεκινά το Pennyloom: στο τερματικό όπου τρέχει το npm start, στο docker logs ή στο journalctl.",
  passwordHint: "Τουλάχιστον {min} χαρακτήρες. Μια φράση-κωδικός είναι καλή επιλογή.",
  confirmPassword: "Επιβεβαίωση κωδικού",
  mismatch: "Οι κωδικοί δεν ταιριάζουν.",
  setPassword: "Ορισμός κωδικού",
  setupFailed: "Η ρύθμιση απέτυχε",
  language: "Γλώσσα",
};
