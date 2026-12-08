/** Parsers screen: the versioned parser list and the parser file import. */
export const parsers = {
  eyebrow: "Parsers",
  title: "No bank code, only prompts",
  description:
    "Each account has a versioned parser: a prose prompt you can edit and a spec that runs deterministically. Nothing here is a Python class per bank.",
  saveFailed: "Could not save the parser",
  runFailed: "Could not run the parser",
  emptyTitle: "No parsers yet",
  emptyDescription:
    "A parser is born during the first import of an account: the file is analysed, the parser is proposed, and you approve it.",
  importStatement: "Import a statement",
  "status.draft": "Draft",
  "status.approved": "Approved",
  "status.archived": "Archived",
  statusVersion: "{status} v{version}",
  imported: "Imported",
  createdOn: "created {date}",
  parserPrompt: "Parser prompt",
  savePrompt: "Save prompt",
  approve: "Approve",
  archive: "Archive",
  testLatest: "Test on latest file",
  hideSpec: "Hide spec",
  editSpec: "Edit spec",
  export: "Export",
  exportNote:
    "Export writes the prompt and spec only. The sample header is left out, and values from your statements, IBANs, account numbers and your names are removed from the prompt. Read the file before you share it.",
  noStatement: "No statement on file for this account yet.",
  testsAgainst: "Tests against {filename}.",
  parsedOf: "parsed {parsed} of {total}",
  skipped: "{count} skipped",
  badDates: "{count} bad dates",
  clean: "clean",
  regenerateHint:
    "To regenerate a parser, import a new file for that account: the wizard proposes a new version and archives the old one.",
  // Importing a parser file
  fileTooLarge: "Parser files are limited to 64 KB",
  importedAsDraft: "Imported as draft v{version}. The import wizard offers it for the next matching file.",
  importFailed: "Could not import the parser file",
  importTitle: "Import a parser file",
  importDescription:
    "A JSON file exported from Pennyloom or taken from the parsers folder of the repository. It is checked before anything is stored.",
  account: "Account",
  parserFile: "Parser file (.json)",
  import: "Import",
} satisfies Record<string, string>;
