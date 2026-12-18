declare module "bun:sqlite" {
  export class Database {
    constructor(filename?: string, options?: unknown);
    close(): void;
  }
}
