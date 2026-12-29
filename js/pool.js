// Spreads jobs over every CPU core.
(root => {
  class Pool {
    // spawn() returns a Worker. inline is an ops table used when no worker can start.
    constructor({ size, spawn, inline }) {
      this.queue = [];
      this.jobs = new Map();
      this.next = 1;
      this.inline = inline;
      this.threads = [];
      try {
        for (let i = 0; i < size; i++) this.threads.push(this.start(spawn()));
      } catch {
        this.stop();
      }
    }

    get size() {
      return this.threads.length || 1;
    }

    get threaded() {
      return this.threads.length > 0;
    }

    start(worker) {
      const thread = { worker, job: null, inbox: [], answered: false };
      worker.onmessage = ({ data: { id, result, error } }) => {
        const job = this.jobs.get(id);
        this.jobs.delete(id);
        thread.job = null;
        thread.answered = true;
        if (job) error ? job.reject(Error(error)) : job.resolve(result);
        this.pump();
      };
      // A thread that cannot load or crashes hands its job to the others, or to the page.
      worker.onerror = event => {
        event?.preventDefault?.();
        worker.terminate();
        this.threads = this.threads.filter(t => t !== thread);
        const lost = [thread.job, ...thread.inbox].filter(Boolean);
        for (const job of lost) {
          this.jobs.delete(job.id);
          if (job.own) job.resolve(true);
          else if (job.retried) job.reject(Error('Worker failed'));
          // A thread that never answered failed to load, which says nothing about the job.
          else this.queue.unshift({ ...job, retried: thread.answered });
        }
        this.pump();
      };
      return thread;
    }

    // alive: checked just before the job starts, so work for a replaced photo is skipped (null).
    run(op, payload, alive) {
      return new Promise((resolve, reject) => {
        this.queue.push({ id: this.next++, op, payload, alive, resolve, reject });
        this.pump();
      });
    }

    // Give every thread its own copy of something later jobs depend on.
    broadcast(op, payload) {
      if (this.inline) this.inline[op](payload);
      const all = this.threads.map(
        thread =>
          new Promise((resolve, reject) => {
            thread.inbox.push({ id: this.next++, op, payload, own: true, resolve, reject });
          })
      );
      this.pump();
      return Promise.all(all);
    }

    pump() {
      for (const thread of this.threads) {
        if (thread.job) continue;
        const job = thread.inbox.shift() || this.take();
        if (!job) continue;
        thread.job = job;
        this.jobs.set(job.id, job);
        thread.worker.postMessage({ id: job.id, op: job.op, payload: job.payload });
      }
      if (!this.threads.length && this.queue.length && !this.busy) this.runInline();
    }

    take() {
      while (this.queue.length) {
        const job = this.queue.shift();
        if (!job.alive || job.alive()) return job;
        job.resolve(null);
      }
      return null;
    }

    async runInline() {
      this.busy = true;
      for (let job; (job = this.take());) {
        await new Promise(r => setTimeout(r)); // let the page breathe
        try {
          job.resolve(this.inline[job.op](job.payload));
        } catch (error) {
          job.reject(error);
        }
      }
      this.busy = false;
    }

    stop() {
      for (const t of this.threads) t.worker.terminate();
      this.threads = [];
    }
  }
  root.Pool = Pool;
})(globalThis);
