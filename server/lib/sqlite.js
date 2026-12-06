import { EventEmitter } from 'node:events';
import { Worker } from 'node:worker_threads';

let worker;
let sequence = 0;
const pending = new Map();

function dispatch(message, callback) {
  if (!worker) {
    worker = new Worker(new URL('./sqlite-worker.js', import.meta.url));
    const current = worker;
    worker.on('message', ({ requestId, result, error }) => {
      const done = pending.get(requestId);
      pending.delete(requestId);
      if (!pending.size) current.unref();
      done?.(error && Object.assign(new Error(error.message), error), result);
    });
    const fail = (error) => {
      if (worker !== current) return;
      const callbacks = [...pending.values()];
      pending.clear();
      worker = null;
      for (const done of callbacks) done(error);
    };
    current.on('error', fail);
    current.on('exit', (code) => fail(new Error(`SQLite worker exited (${code})`)));
  }
  const requestId = ++sequence;
  pending.set(requestId, callback);
  worker.ref();
  worker.postMessage({ ...message, requestId });
}

// Small callback-compatible boundary around Node's SQLite, with I/O off the HTTP thread.
// Each connection stays ordered; busy retries yield so another connection can commit.
export class Database extends EventEmitter {
  constructor(filename, callback) {
    super();
    this.id = ++sequence;
    this.queue = [];
    this.active = false;
    this.closing = false;
    this.enqueue({ operation: 'open', filename }, callback);
  }

  enqueue(command, callback) {
    if (this.closing && command.operation !== 'close') {
      queueMicrotask(() => this.complete(callback, new Error('Database is closed')));
      return this;
    }
    this.queue.push({ command, callback, started: Date.now() });
    this.drain();
    return this;
  }

  complete(callback, error, result) {
    if (callback) callback.call(result || this, error || null, result);
    else if (error) this.emit('error', error);
  }

  drain() {
    if (this.active || !this.queue.length) return;
    this.active = true;
    const task = this.queue[0];
    dispatch({ ...task.command, databaseId: this.id }, (error, result) => {
      const busy = error && [5, 6].includes(error.errcode & 255);
      if (busy && Date.now() - task.started < 5000) {
        setTimeout(() => { this.active = false; this.drain(); }, 10);
        return;
      }
      this.queue.shift();
      // Keep callbacks ordered, including any operations they append to this connection.
      try { this.complete(task.callback, error, result); }
      finally { this.active = false; this.drain(); }
    });
  }

  run(sql, ...args) {
    const callback = typeof args.at(-1) === 'function' ? args.pop() : undefined;
    const params = Array.isArray(args[0]) ? args[0] : args;
    return this.enqueue({ operation: 'run', sql, params }, callback);
  }

  get(sql, params, callback) {
    if (typeof params === 'function') { callback = params; params = []; }
    return this.enqueue({ operation: 'get', sql, params: params || [] }, callback);
  }

  all(sql, params, callback) {
    if (typeof params === 'function') { callback = params; params = []; }
    return this.enqueue({ operation: 'all', sql, params: params || [] }, callback);
  }

  exec(sql, callback) { return this.enqueue({ operation: 'exec', sql }, callback); }
  serialize(callback) { callback(); return this; }

  prepare(sql) {
    const database = this;
    let failure;
    return {
      run(...args) {
        const callback = typeof args.at(-1) === 'function' ? args.pop() : undefined;
        database.run(sql, ...args, function (error) {
          if (error) failure ||= error;
          callback?.call(this, error);
        });
        return this;
      },
      finalize(callback) {
        database.enqueue({ operation: 'barrier' }, (error) => database.complete(callback, failure || error));
      },
    };
  }

  close(callback) {
    if (this.closing) { queueMicrotask(() => this.complete(callback, new Error('Database is closed'))); return this; }
    this.closing = true;
    return this.enqueue({ operation: 'close' }, callback);
  }
}

export default { Database };
