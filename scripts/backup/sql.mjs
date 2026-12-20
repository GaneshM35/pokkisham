/** Counts COPY rows for one table without returning row contents. */
export function countCopyRows(sql, schema, table) {
  const header = new RegExp(`^COPY\\s+(?:"?${schema}"?\\.)?"?${table}"?\\s*\\(`, 'i');
  const lines = sql.split(/\r?\n/);
  let counting = false;
  let count = 0;
  let seen = false;
  for (const line of lines) {
    if (!counting) {
      if (header.test(line)) {
        counting = true;
        seen = true;
      }
      continue;
    }
    if (line === '\\.') {
      counting = false;
      continue;
    }
    count += 1;
  }
  return seen ? count : null;
}

export function dumpMentions(sql, pattern) {
  return pattern.test(sql);
}
