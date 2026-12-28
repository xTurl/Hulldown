import { DatabaseSync } from 'node:sqlite';

// Fast, isolated SQL tests. The restart tests exercise the packaged driver's API.
export default class MemoryDatabase extends DatabaseSync {
  constructor() {
    super(':memory:');
  }

  pragma(sql: string) {
    return this.prepare('PRAGMA ' + sql).get()?.user_version;
  }

  transaction<T extends unknown[], U>(operation: (...args: T) => U) {
    return (...args: T) => {
      this.exec('SAVEPOINT batch');
      try {
        const result = operation(...args);
        this.exec('RELEASE batch');
        return result;
      } catch (error) {
        this.exec('ROLLBACK TO batch; RELEASE batch');
        throw error;
      }
    };
  }
}
