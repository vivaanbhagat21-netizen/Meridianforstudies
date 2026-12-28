import path from "node:path";

export function macProcessMatches(output, names, ownPid) {
  const normalize = name => path.posix.basename(String(name).trim())
    .replace(/\.(?:exe|app)$/i, "").toLowerCase();
  const wanted = new Set(names.map(normalize).filter(Boolean));
  return String(output).split(/\r?\n/).flatMap(line => {
    const match = line.match(/^\s*(\d+)\s+(.+?)\s*$/);
    if (!match) return [];
    const pid = Number(match[1]);
    const name = normalize(match[2]);
    return pid > 1 && pid !== ownPid && wanted.has(name) ? [{ pid, name }] : [];
  });
}
