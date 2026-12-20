// The console of the app; the lib in tsconfig.json leaves out DOM and Node types on purpose.
declare const console: { error(...data: unknown[]): void };
