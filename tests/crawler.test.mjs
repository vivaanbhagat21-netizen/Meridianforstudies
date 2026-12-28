import test from "node:test";
import assert from "node:assert/strict";
import { crawlAcademicPage } from "../electron/crawlPage.mjs";
import {
  UNIVERSAL_CRAWLER_SCRIPT,
  PREPARE_PAGE_FOR_CRAWL_SCRIPT,
  extractTasksFromJson
} from "../electron/crawlerScript.mjs";

test("UNIVERSAL_CRAWLER_SCRIPT and PREPARE_PAGE_FOR_CRAWL_SCRIPT compile cleanly", () => {
  assert.equal(typeof UNIVERSAL_CRAWLER_SCRIPT, "string");
  assert.equal(typeof PREPARE_PAGE_FOR_CRAWL_SCRIPT, "string");
  assert.doesNotThrow(() => new Function(UNIVERSAL_CRAWLER_SCRIPT));
  assert.doesNotThrow(() => new Function(PREPARE_PAGE_FOR_CRAWL_SCRIPT));
  assert.ok(
    UNIVERSAL_CRAWLER_SCRIPT.includes("/\\d{1,4}[\\/\\-]\\d{1,2}/"),
    "Expected escaped digit regex in crawler script"
  );
  assert.ok(
    !UNIVERSAL_CRAWLER_SCRIPT.includes("/d{1,4}["),
    "Found broken single-escaped regex matching literal 'd'"
  );
  assert.ok(
    !UNIVERSAL_CRAWLER_SCRIPT.includes("â€"),
    "Found mojibake encoding artifact in crawler script"
  );
});

test("extractTasksFromJson handles deep LMS payloads, keeps same title in different subjects, and filters events", () => {
  const payload = {
    data: {
      viewer: {
        dashboard: {
          terms: {
            current: {
              assignments: [
                {
                  id: "a1",
                  title: "Worksheet 1",
                  subject: "IB Mathematics",
                  dueDate: "2026-12-28T16:00:00Z",
                  instructions: "Complete problems 1-10"
                },
                {
                  id: "a2",
                  title: "Worksheet 1",
                  subject: "IB Physics",
                  dueDate: "2026-12-29T16:00:00Z",
                  instructions: "Kinematics graphs"
                },
                {
                  // Duplicate ID should be deduped
                  id: "a1",
                  title: "Worksheet 1",
                  subject: "IB Mathematics",
                  dueDate: "2026-12-28T16:00:00Z"
                },
                {
                  // Calendar holiday event should be ignored
                  type: "holiday",
                  title: "Winter Break",
                  dueDate: "2026-12-20T00:00:00Z"
                }
              ],
              courseWork: [
                {
                  id: "gc-99",
                  title: "Essay Outline",
                  course: { name: "English Literature" },
                  dueDate: { year: 2026, month: 12, day: 30 },
                  maxPoints: 20
                }
              ]
            }
          }
        }
      }
    }
  };

  const tasks = extractTasksFromJson(payload, "Test LMS");
  assert.equal(tasks.length, 3);
  const titles = tasks.map((t) => `${t.subject}:${t.title}`);
  assert.ok(titles.includes("IB Mathematics:Worksheet 1"));
  assert.ok(titles.includes("IB Physics:Worksheet 1"));
  assert.ok(titles.includes("English Literature:Essay Outline"));
  assert.ok(tasks.find((t) => t.id === "gc-99")?.due?.startsWith("2026-12-30"));
});

function makeEl({ tag = "div", text = "", attrs = {}, children = [], parent = null }) {
  const el = {
    tagName: tag.toUpperCase(),
    textContent: text,
    innerText: text,
    children,
    parentElement: parent,
    getAttribute: (k) => attrs[k] ?? null,
    closest: () => null,
    querySelector: () => null,
    contains: (target) => {
      if (target === el) return true;
      return children.some((c) => c.contains(target));
    }
  };
  for (const c of children) c.parentElement = el;
  return el;
}

test("structured assignments retain overdue and undated work without treating missing work as done", () => {
  const tasks = extractTasksFromJson({
    assignments: [
      { id: "old", title: "History essay", dueDate: "2020-01-02T12:00:00Z", status: "overdue" },
      { id: "none", title: "Reading notes", dueDate: null, status: "not submitted" },
      { id: "late", title: "Lab report", status: "missing" }
    ]
  });
  assert.equal(tasks.length, 3);
  assert.equal(tasks[0].due, "2020-01-02T12:00:00.000Z");
  assert.equal(tasks[0].status, "Overdue");
  assert.equal(tasks[1].noDueDate, true);
  assert.equal(tasks[1].done, false);
  assert.equal(tasks[2].noDueDate, true);
  assert.equal(tasks[2].status, "Overdue");
});

test("Toddle rows keep real titles when due labels precede them", () => {
  const badge = makeEl({ tag: "span", text: "HW" });
  const row = makeEl({ text: "Due on\nBiology report\nBiology\nNo due date", children: [badge] });
  const mockDocument = {
    title: "Toddle",
    querySelectorAll: (selector) => selector.includes("div, span") ? [badge] : []
  };
  const fn = new Function("window", "document", "localStorage", "sessionStorage",
    `return (${UNIVERSAL_CRAWLER_SCRIPT.trim().replace(/;$/, "")});`);
  const result = fn({ location: { hostname: "web.toddleapp.com", href: "https://web.toddleapp.com" } },
    mockDocument, { length: 0 }, { length: 0 });
  assert.equal(row.children[0], badge);
  assert.ok(result.tasks.some(t => t.title === "Biology report" && t.noDueDate));
  assert.ok(!result.tasks.some(t => t.title === "Due on"));
});

test("Toddle reads next-year dates, overdue rows and rows without dates", () => {
  const rows = [
    "WS\nUnit-3 Worksheet\nIB MYP Physical and health education\nDue on\nMon. 4 Jan 2027,\n8:30 pm\nStatus\nSubmission pending",
    "FA\nBiology report\nIB Biology\nDue on\nFri. 20 Nov 2026,\nStatus\nMissing",
    "QT\nHistory reflection\nIB History\nNo due date\nStatus\nSubmission pending"
  ];
  const leaves = rows.map(text => {
    const row = makeEl({ text });
    row.innerText = text;
    return makeEl({ tag: "span", text: "Status", parent: row });
  });
  const doc = {
    title: "Toddle",
    querySelectorAll: selector => selector === "span, div, p, time, td" ? leaves : []
  };
  const fn = new Function("window", "document", "localStorage", "sessionStorage",
    "return (" + UNIVERSAL_CRAWLER_SCRIPT.trim().replace(/;$/, "") + ");");
  const result = fn({ location: { hostname: "web.toddleapp.com", href: "https://web.toddleapp.com" } },
    doc, { length: 0 }, { length: 0 });
  assert.equal(result.tasks.length, 3, JSON.stringify(result.tasks));
  assert.equal(new Date(result.tasks[0].due).getFullYear(), 2027);
  assert.equal(new Date(result.tasks[1].due).getFullYear(), 2026);
  assert.equal(result.tasks[2].noDueDate, true);
  assert.equal(result.tasks[2].done, false);
});

test("Toddle crawl checks each assignment tab and deduplicates results", async () => {
  let tab = "Upcoming";
  const visited = [];
  const result = await crawlAcademicPage(async script => {
    if (script.includes("function selectToddleTab")) {
      tab = script.match(/\)\("(Upcoming|Overdue|No due date)"\)$/)?.[1] || tab;
      visited.push(tab);
      return true;
    }
    return { tasks: [{ title: tab + " assignment", subject: "Biology", due: null }] };
  }, "web.toddleapp.com");
  assert.deepEqual(visited, ["Upcoming", "Overdue", "No due date", "Upcoming"]);
  assert.equal(result.tasks.length, 3);
});

test("Toddle DOM extractor keeps adjacent sibling tasks separate and merges universal fallback", () => {
  const row1Date = makeEl({ tag: "span", text: "28 Dec" });
  const row1Title = makeEl({ tag: "div", text: "Lab Analysis Draft" });
  const row1Sub = makeEl({ tag: "div", text: "Biology (MYP 5)" });
  const row1 = makeEl({
    tag: "div",
    text: "Lab Analysis Draft\nBiology (MYP 5)\n28 Dec",
    children: [row1Title, row1Sub, row1Date]
  });

  const row2Date = makeEl({ tag: "span", text: "29 Dec" });
  const row2Title = makeEl({ tag: "div", text: "History Source Check" });
  const row2Sub = makeEl({ tag: "div", text: "Individuals & Societies" });
  const row2 = makeEl({
    tag: "div",
    text: "History Source Check\nIndividuals & Societies\n29 Dec",
    children: [row2Title, row2Sub, row2Date]
  });

  // Shared compact parent (< 450 chars) wrapping BOTH tasks
  const listParent = makeEl({
    tag: "div",
    text: `${row1.textContent}\n${row2.textContent}`,
    children: [row1, row2]
  });

  // Extra article that only matches universal fallback
  const fallbackCard = makeEl({
    tag: "article",
    text: "Chemistry Homework Sheet\nDue 30 Dec 2026\n10 points",
    children: []
  });

  const leaves = [row1Date, row1Title, row1Sub, row2Date, row2Title, row2Sub];
  const mockDocument = {
    title: "Toddle - Home",
    querySelectorAll: (selector) => {
      if (selector.includes("article")) return [fallbackCard];
      if (selector.includes("div, span")) return leaves;
      return [];
    }
  };
  const mockWindow = {
    location: { hostname: "web.toddleapp.com", href: "https://web.toddleapp.com/platform/home" }
  };

  const fn = new Function(
    "window",
    "document",
    "localStorage",
    "sessionStorage",
    `return (${UNIVERSAL_CRAWLER_SCRIPT.trim().replace(/;$/, "")});`
  );
  const result = fn(mockWindow, mockDocument, { length: 0 }, { length: 0 });

  assert.ok(result.tasks.length >= 3, `Expected >= 3 tasks, got ${result.tasks.length}: ${JSON.stringify(result.tasks)}`);
  const titles = result.tasks.map((t) => t.title);
  assert.ok(titles.includes("Lab Analysis Draft"), `Missing row1 in ${JSON.stringify(titles)}`);
  assert.ok(titles.includes("History Source Check"), `Missing row2 in ${JSON.stringify(titles)}`);
  assert.ok(titles.includes("Chemistry Homework Sheet"), `Missing universal fallback task in ${JSON.stringify(titles)}`);
  assert.ok(listParent.textContent.length < 450);
});
