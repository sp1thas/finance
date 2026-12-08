/** An error whose message is safe and useful to show the user (bad input, missing setup). */
export class PublicError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "PublicError";
  }
}
