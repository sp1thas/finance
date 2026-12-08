/** A namespace in a translation: any subset of the English keys, nothing else. Missing keys fall back to English. */
export type TranslationOf<T> = { [K in keyof T]?: string };
