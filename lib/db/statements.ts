/**
 * Split a .sql file into statements, leaving dollar-quoted blocks alone.
 *
 * Splitting on ";" is the obvious way and it is wrong here: several
 * migrations in this project wrap an ALTER TYPE in DO $$ ... $$, and a
 * plain split cuts through the middle of one and hands Postgres half a
 * block. The error it gives back — "unterminated dollar-quoted string" —
 * does not mention the splitter, so it costs a while to find.
 *
 * Comment lines go too: the driver used here sends one statement per
 * request and a request containing only a comment is not a statement.
 */
export function sqlStatements(sql: string): string[] {
  const out: string[] = [];
  let buf = "";
  let tag: string | null = null;
  let i = 0;
  while (i < sql.length) {
    if (tag) {
      if (sql.startsWith(tag, i)) {
        buf += tag;
        i += tag.length;
        tag = null;
        continue;
      }
      buf += sql[i++];
      continue;
    }
    const open = /^\$[A-Za-z_]*\$/.exec(sql.slice(i));
    if (open) {
      tag = open[0];
      buf += tag;
      i += tag.length;
      continue;
    }
    if (sql.startsWith("--", i)) {
      const nl = sql.indexOf("\n", i);
      i = nl === -1 ? sql.length : nl;
      continue;
    }
    if (sql[i] === ";") {
      if (buf.trim()) out.push(buf.trim());
      buf = "";
      i++;
      continue;
    }
    buf += sql[i++];
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}
