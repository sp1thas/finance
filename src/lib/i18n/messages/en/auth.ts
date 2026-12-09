/** Sign-in and first-run setup. */
export const auth = {
  loginDescription: "Enter your password to continue.",
  password: "Password",
  signIn: "Sign in",
  signInFailed: "Sign in failed",
  setupTitle: "Welcome to Pennyloom",
  setupDescription: "Choose a password. It protects your ledger and is stored only as a salted hash.",
  setupCode: "Setup code",
  setupCodeHint:
    "Printed once in the server log when Pennyloom starts: the terminal running npm start, docker logs or journalctl.",
  passwordHint: "At least {min} characters. A passphrase works well.",
  confirmPassword: "Confirm password",
  mismatch: "Passwords do not match.",
  setPassword: "Set password",
  setupFailed: "Setup failed",
  language: "Language",
} satisfies Record<string, string>;
