import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export function project(t, files) {
  // Keep out-of-root fixtures inside the same disposable sandbox.
  const sandbox = mkdtempSync(join(tmpdir(), "mdpeek-"));
  t.after(() => rmSync(sandbox, { recursive: true, force: true, maxRetries: 3 }));
  const root = join(sandbox, "project");
  mkdirSync(root);
  for (const [name, text] of Object.entries(files)) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return root;
}
