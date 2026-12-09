import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface Snapshot {
  today: string;
  cases: Record<string, Record<string, number>>;
  /** Category names by number: labels[group][n - 1] is the category figure id "line-n" or "category-n" stands for. */
  labels?: Record<string, string[]>;
}

/** Old category name to new name, for renames the user has agreed to. */
export type LabelMapping = Record<string, string>;

function figures(snapshot: Snapshot) {
  const entries = new Map<string, number>();
  for (const [group, values] of Object.entries(snapshot.cases)) {
    if (!values || typeof values !== "object" || Array.isArray(values)) throw Error();
    for (const [key, value] of Object.entries(values)) {
      if (!Number.isFinite(value)) throw Error();
      entries.set(group + "/" + key, value);
    }
  }
  return entries;
}

/** Numbers whose category name differs, other than by an agreed mapping. A snapshot without a table (older tool) is not checked. */
function labelDifferences(a: Snapshot, b: Snapshot, mapping: LabelMapping): string[] {
  if (!a.labels || !b.labels) return [];
  const out: string[] = [];
  for (const group of [...new Set([...Object.keys(a.labels), ...Object.keys(b.labels)])].sort()) {
    const left = a.labels[group] ?? [];
    const right = b.labels[group] ?? [];
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      const was = left[i];
      const now = right[i];
      if (was === now) continue;
      if (was !== undefined && now !== undefined && Object.hasOwn(mapping, was) && mapping[was] === now) continue;
      out.push(`labels/${group}/${i + 1}: ${was ?? "(none)"} -> ${now ?? "(none)"}`);
    }
  }
  return out;
}

export function compareSnapshots(a: Snapshot, b: Snapshot, mapping: LabelMapping = {}) {
  if (!a.today || a.today !== b.today) throw Error("Choose snapshots taken for the same day.");
  const left = figures(a);
  const right = figures(b);
  const result = { same: 0, changed: [] as string[], onlyInA: [] as string[], onlyInB: [] as string[], labelChanges: labelDifferences(a, b, mapping) };
  for (const key of [...new Set([...left.keys(), ...right.keys()])].sort()) {
    if (!left.has(key)) result.onlyInB.push(key);
    else if (!right.has(key)) result.onlyInA.push(key);
    else if (left.get(key) !== right.get(key)) result.changed.push(key);
    else result.same++;
  }
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [a, b, ...rest] = process.argv.slice(2);
    // Options: --allow <file of figure ids, one per line>, --map <json file of old name to new name>.
    const files: Record<string, string> = {};
    for (let i = 0; i < rest.length; i += 2) {
      const name = rest[i], file = rest[i + 1];
      if ((name !== "--allow" && name !== "--map") || !file || Object.hasOwn(files, name)) throw Error();
      files[name] = file;
    }
    if (!a || !b) throw Error();
    const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
    const mapping: LabelMapping = files["--map"] ? read(files["--map"]) : {};
    if (!mapping || typeof mapping !== "object" || Array.isArray(mapping) || Object.values(mapping).some(v => typeof v !== "string")) throw Error();
    const result = compareSnapshots(read(a), read(b), mapping);
    const allowed = new Set(files["--allow"] ? readFileSync(files["--allow"], "utf8").split(/\r?\n/).map(s => s.trim()) : []);
    console.log(`same: ${result.same}, changed: ${result.changed.length}, onlyInA: ${result.onlyInA.length}, onlyInB: ${result.onlyInB.length}, labelChanges: ${result.labelChanges.length}`);
    const differences = [...result.changed, ...result.onlyInA, ...result.onlyInB, ...result.labelChanges];
    for (const id of differences) console.log(id);
    process.exitCode = differences.every(id => allowed.has(id)) ? 0 : 1;
  } catch {
    console.error("Supply two valid snapshots for the same day and, optionally, --allow followed by a file of figure IDs, one per line, and --map followed by a JSON file of old category name to new name.");
    process.exitCode = 2;
  }
}
