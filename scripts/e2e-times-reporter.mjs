// A Vitest reporter that writes when each test file began and ended to `ORD_E2E_TIMES_FILE`, for
// `test-e2e.mjs`. Vitest's own report leaves out the time a file spends in its hooks.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const now = () => performance.timeOrigin + performance.now();

export default class TimesReporter {
  started = new Map();
  files = [];

  onTestModuleQueued(module) {
    this.started.set(module.moduleId, now());
  }

  onTestModuleEnd(module) {
    const endedAt = now();
    this.files.push({
      file: module.relativeModuleId.replaceAll('\\', '/'),
      startedAt: this.started.get(module.moduleId) ?? endedAt,
      endedAt,
    });
  }

  onTestRunEnd() {
    const target = process.env.ORD_E2E_TIMES_FILE;
    if (!target) return;
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(this.files));
  }
}
