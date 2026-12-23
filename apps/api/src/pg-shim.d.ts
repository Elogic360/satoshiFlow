/** Minimal pg typings — the workspace depends on `pg` without @types/pg. */
declare module 'pg' {
  export class Pool {
    constructor(config: {
      connectionString: string;
      connectionTimeoutMillis?: number;
      max?: number;
      idleTimeoutMillis?: number;
    });
    query(sql: string): Promise<unknown>;
    end(): Promise<void>;
  }

  const pg: { Pool: typeof Pool };
  export default pg;
}
