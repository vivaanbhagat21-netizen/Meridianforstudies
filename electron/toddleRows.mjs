// Read the compact assignment rows on Toddle's deadline dashboard.
// This function is also embedded in the page's crawler script.
export function extractToddleRows(doc, parseDate, add) {
  const clean = s => String(s || "").replace(/\s+/g, " ").trim();
  const meta = /^(?:due(?: on| date| by)?|no due date|no deadline|undated|status|submission pending|not submitted|submitted|turned in|graded|missing|overdue|pending|completed|late)$/i;
  const badge = /^(?:QT|AT|SA|FA|AS|HW|WS|AP|PR|EX)$/;
  const dateLine = /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*[.,]?\s+)?(?:\d{1,2}\s+[a-z]{3,9}|\w{3,9}\s+\d{1,2}|\d{4}-\d{2}-\d{2}|\d{1,2}[\/-]\d{1,2}|today|tomorrow|yesterday)\b/i;
  const timeLine = /^\d{1,2}(?::\d{2})?\s*(?:am|pm)$/i;
  const seen = new Set();
  let count = 0;
  const leaves = doc.querySelectorAll("span, div, p, time, td");
  for (const leaf of leaves) {
    if (!meta.test(clean(leaf.textContent))) continue;
    let row = leaf.parentElement;
    for (let depth = 0; row && depth < 8; depth++, row = row.parentElement) {
      const raw = row.innerText || row.textContent || "";
      if (raw.length > 650) break;
      const lines = raw.split(/\n/).map(clean).filter(Boolean);
      if (lines.length < 3 || lines.length > 15) continue;
      // A list container must never be treated as a single assignment.
      if (lines.filter(l => /^status$/i.test(l)).length > 1 ||
          lines.filter(l => /^due on$/i.test(l)).length > 1) break;
      const content = lines.filter(l => !meta.test(l) && !badge.test(l) && !dateLine.test(l) && !timeLine.test(l));
      if (content.length < 2 || content.length > 3) continue;
      const title = content[0];
      const subject = content[1];
      if (title.length < 4 || title.length > 160 || /^(?:upcoming|overdue|no due date|assignments and deadlines)\b/i.test(title)) continue;
      if (!lines.some(l => meta.test(l))) continue;
      const dateText = lines.filter(l => dateLine.test(l) || timeLine.test(l)).join(" ");
      const parsed = parseDate(dateText);
      const key = [title, subject, parsed.due || ""].join("|").toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        const done = lines.some(l => /^(?:submitted|turned in|graded|completed)$/i.test(l)) &&
          !lines.some(l => /^(?:not submitted|submission pending|missing|overdue|late)$/i.test(l));
        add(title, subject, parsed.due, parsed.noDueDate, null, raw.slice(0, 300), done);
        count++;
      }
      break;
    }
  }
  return count;
}
