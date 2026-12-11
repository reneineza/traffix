import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Structural guard against ambiguous PostgREST embeds.
 *
 * PostgREST resolves `parent(...)` inside a select by finding the foreign key
 * between the two tables. When a table has MORE THAN ONE foreign key to the
 * same parent, that is ambiguous and the request is refused outright — at
 * runtime, against the real database, with a message that does not name the
 * offending query.
 *
 * This bit the Members page: `project_members` has two foreign keys to
 * `profiles` (`user_id` and `added_by`), and a bare `profiles(...)` embed
 * meant the page could never load. Nothing caught it, because the schema and
 * the query are correct in isolation — only their combination is wrong.
 *
 * So this test reads both: it derives the ambiguous pairs from the migrations,
 * then checks that every embed of such a parent names its foreign key.
 */

const ROOT = process.cwd();
const MIGRATIONS = path.join(ROOT, "supabase", "migrations");
const QUERY_FILES = [
  "src/lib/data/queries.js",
  "src/lib/data/analysis-runner.js",
  "src/lib/data/report-builder.js",
];

/** All migration SQL, concatenated in apply order. */
function readMigrations() {
  return fs
    .readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => fs.readFileSync(path.join(MIGRATIONS, f), "utf8"))
    .join("\n");
}

/**
 * Map every `create table` body to the parent tables it references, counting
 * how many foreign keys point at each.
 *
 * Deliberately simple: it only understands the inline
 * `references public.<table>(id)` form, which is the only form this schema
 * uses. A migration that adds a foreign key by `alter table` would slip past,
 * which is a limitation worth knowing rather than papering over.
 */
function foreignKeyCounts(sql) {
  const tables = {};
  const createRe = /create table if not exists public\.(\w+)\s*\(([\s\S]*?)\n\);/g;

  let match;
  while ((match = createRe.exec(sql)) !== null) {
    const [, table, body] = match;
    const counts = {};
    const refRe = /references public\.(\w+)\s*\(/g;
    let ref;
    while ((ref = refRe.exec(body)) !== null) {
      counts[ref[1]] = (counts[ref[1]] ?? 0) + 1;
    }
    tables[table] = counts;
  }
  return tables;
}

/**
 * Strip JavaScript comments.
 *
 * Without this the scan reads prose as code: the comment explaining why an
 * embed needs a hint itself contains `profiles(...)`, and the test flagged
 * its own documentation. Comments are not queries.
 */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}

/**
 * Find `.from("<table>")` followed by a select, and return the embeds that
 * appear in it. Crude but adequate: the query files put the select directly
 * after the from, and the point is to catch the bare-embed shape.
 */
function embedsByFromTable(source) {
  const found = [];
  const fromRe = /\.from\(\s*["'`](\w+)["'`]\s*\)/g;

  let match;
  while ((match = fromRe.exec(source)) !== null) {
    const table = match[1];
    // The select that belongs to this from: everything up to the next .from()
    // or the end of the statement chain.
    const rest = source.slice(match.index, match.index + 2000);
    const nextFrom = rest.indexOf(".from(", 1);
    const scope = nextFrom === -1 ? rest : rest.slice(0, nextFrom);

    // A bare embed is `word(` not preceded by `!hint` and not a JS call.
    const embedRe = /(?:^|[\s,`"'(])(\w+)(!\w+)?\s*\(/g;
    let embed;
    while ((embed = embedRe.exec(scope)) !== null) {
      found.push({ table, parent: embed[1], hinted: Boolean(embed[2]) });
    }
  }
  return found;
}

describe("PostgREST embeds are unambiguous", () => {
  const sql = readMigrations();
  const fkCounts = foreignKeyCounts(sql);

  it("parses the schema", () => {
    // Guard the guard: if the regex stops matching, the test must fail loudly
    // rather than silently pass by checking nothing.
    expect(Object.keys(fkCounts).length).toBeGreaterThan(15);
    expect(fkCounts.project_members).toBeDefined();
  });

  it("knows project_members has two foreign keys to profiles", () => {
    // The specific case that broke. If the schema changes so this is no longer
    // true, this test should be revisited rather than deleted.
    expect(fkCounts.project_members.profiles).toBe(2);
  });

  it("names the foreign key on every embed that would otherwise be ambiguous", () => {
    const problems = [];

    for (const relative of QUERY_FILES) {
      const file = path.join(ROOT, relative);
      if (!fs.existsSync(file)) continue;
      const source = stripComments(fs.readFileSync(file, "utf8"));

      for (const { table, parent, hinted } of embedsByFromTable(source)) {
        const count = fkCounts[table]?.[parent];
        if (count > 1 && !hinted) {
          problems.push(
            `${relative}: .from("${table}") embeds "${parent}" without naming a foreign key, ` +
              `but ${table} has ${count} foreign keys to ${parent}. ` +
              `Use ${parent}!${table}_<column>_fkey(...).`
          );
        }
      }
    }

    expect(problems).toEqual([]);
  });
});
