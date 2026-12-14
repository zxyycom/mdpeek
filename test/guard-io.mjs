import dns from "node:dns";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";

// Preloaded only in the CLI child. A caught I/O error must not hide an attempt.
function forbidden() {
  fs.writeSync(2, "Unexpected network access or forbidden fixture read\n");
  process.exit(97);
}

globalThis.fetch = forbidden;
net.Socket.prototype.connect = forbidden;
dns.lookup = dns.promises.lookup = forbidden;

function guard(original, readsContent) {
  function check(path, ...args) {
    const name = String(path);
    // Even metadata is forbidden for unread.md and network paths.
    if (/mdpeek\.invalid|(?:^|[/\\])unread\.md$/i.test(name)) forbidden();
    // A link at the depth boundary may be checked, but not opened without an anchor.
    if (readsContent && /(?:^|[/\\])(?:outside\.md|private\.md|other\.txt|leaf\.md)$/i.test(name)) forbidden();
    return original.call(this, path, ...args);
  }
  if (original.native) check.native = guard(original.native, readsContent);
  return check;
}

for (const api of [fs, fs.promises]) {
  for (const key of ["readFile", "readFileSync", "open", "openSync", "createReadStream"]) {
    if (api[key]) api[key] = guard(api[key], true);
  }
  for (const key of ["stat", "lstat", "realpath", "access", "exists", "readlink"]) {
    if (api[key]) api[key] = guard(api[key], false);
    const sync = `${key}Sync`;
    if (api[sync]) api[sync] = guard(api[sync], false);
  }
}
syncBuiltinESMExports();
