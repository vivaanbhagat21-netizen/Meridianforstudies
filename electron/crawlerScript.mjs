/**
 * Shared Academic Crawler Module (single source of truth for both Electron main
 * background crawling and Study Browser foreground crawling).
 */

import { extractToddleRows } from "./toddleRows.mjs";

/**
 * Pure-JS recursive extractor for structured JSON/GraphQL API payloads from
 * Toddle, Google Classroom, Canvas LMS, ManageBac, and similar portals.
 */
export function extractTasksFromJson(payload, sourceLabel = "Academic API") {
  const results = [];
  const seen = new Set();
  const visited = new WeakSet();

  const EVENT_TYPE_RE = /\b(event|calendar|holiday|announcement|meeting|schedule|timetable|reminder|notification|user|profile|school|setting|theme|permission)\b/i;
  const BAD_TITLE_RE = /^(you have no upcoming tasks|no due date\s*\(\d+\)|see what['’]s next|quick task|upcoming|overdue|not submitted|submitted|turned in|graded|done|view all|show more|load more|settings|home|dashboard|calendar|classes|courses|inbox|notifications?)$/i;
  const TASK_KEYS_HINT = ["due", "duedate", "due_date", "dueat", "due_at", "deadline", "submissiondate", "submission_date", "unlock_at", "lock_at", "enddate", "end_date"];

  function cleanStr(v) {
    return typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  }

  function parseDue(rawDue) {
    if (rawDue === null || rawDue === undefined || rawDue === "") {
      return { due: null, noDueDate: true };
    }
    if (typeof rawDue === "number" && Number.isFinite(rawDue)) {
      const ms = rawDue > 1e12 ? rawDue : rawDue * 1000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime()) && d.getFullYear() >= 2020 && d.getFullYear() <= 2035) {
        return { due: d.toISOString(), noDueDate: false };
      }
      return { due: null, noDueDate: true };
    }
    if (typeof rawDue === "object") {
      // Handle Google Classroom style { year, month, day }
      if (rawDue.year && rawDue.month && rawDue.day) {
        const d = new Date(
          Number(rawDue.year),
          Number(rawDue.month) - 1,
          Number(rawDue.day),
          23,
          59,
          0,
          0
        );
        if (!Number.isNaN(d.getTime())) {
          return { due: d.toISOString(), noDueDate: false };
        }
      }
      return { due: null, noDueDate: true };
    }
    const str = String(rawDue).trim();
    if (!str || /no due date|no deadline|undated|none|null/i.test(str)) {
      return { due: null, noDueDate: true };
    }
    const d = new Date(str);
    if (!Number.isNaN(d.getTime()) && d.getFullYear() >= 2020 && d.getFullYear() <= 2035) {
      return { due: d.toISOString(), noDueDate: false };
    }
    return { due: null, noDueDate: true };
  }

  function pickSubject(item) {
    const direct =
      item.subject ||
      item.className ||
      item.class_name ||
      item.courseName ||
      item.course_name ||
      item.subjectName ||
      item.subject_name ||
      item.context_name;
    if (typeof direct === "string" && direct.trim()) return cleanStr(direct);
    if (item.course && typeof item.course === "object") {
      return cleanStr(item.course.name || item.course.title || "");
    }
    if (item.class && typeof item.class === "object") {
      return cleanStr(item.class.name || item.class.title || "");
    }
    if (item.subject && typeof item.subject === "object") {
      return cleanStr(item.subject.name || item.subject.title || "");
    }
    return "";
  }

  function record(item, hintIsTaskArray) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return;
    const rawType = String(
      item.type || item.kind || item.itemType || item.item_type || item.eventType || item.category || item.__typename || ""
    ).toLowerCase();
    if (rawType && EVENT_TYPE_RE.test(rawType) && !/task|assignment|assessment|homework|submission|coursework|quiz|exam/i.test(rawType)) {
      return;
    }

    const title = cleanStr(
      item.title ||
        item.name ||
        item.taskName ||
        item.task_name ||
        item.assignmentName ||
        item.assignment_name ||
        item.label ||
        ""
    );
    if (!title || title.length < 3 || title.length > 200) return;
    if (BAD_TITLE_RE.test(title)) return;

    const rawDue =
      item.due ??
      item.dueDate ??
      item.due_date ??
      item.dueAt ??
      item.due_at ??
      item.deadline ??
      item.submissionDate ??
      item.submission_date ??
      item.plannable_date ??
      item.due_on ??
      null;

    const hasTaskShape =
      hintIsTaskArray ||
      rawDue !== null ||
      rawDue !== undefined ||
      /task|assignment|assessment|homework|submission|coursework|quiz|exam/i.test(rawType) ||
      item.maxPoints !== undefined ||
      item.points_possible !== undefined ||
      item.submission_types !== undefined ||
      item.assignment_id !== undefined ||
      item.taskId !== undefined;

    if (!hasTaskShape) return;

    // Require at least one explicit academic signal if there is no due date
    const lowerKeys = Object.keys(item).map((k) => k.toLowerCase());
    const hasDueKey = lowerKeys.some((k) => TASK_KEYS_HINT.includes(k));
    const hasAcademicKey = lowerKeys.some((k) =>
      ["assignment_id", "taskid", "course_id", "courseid", "classid", "maxpoints", "points_possible", "rubric", "submitted", "turnedin"].includes(k)
    );
    const hasTaskType = /task|assignment|assessment|homework|submission|coursework|quiz|exam/i.test(rawType);
    if (!hasDueKey && !hasAcademicKey && !hasTaskType && !hintIsTaskArray) return;

    const subject = pickSubject(item) || sourceLabel;
    const { due, noDueDate } = parseDue(rawDue);
    const notes = cleanStr(item.description || item.instructions || item.body || item.notes || "");
    const statusStr = String(item.status || item.submissionStatus || item.state || item.workflow_state || "").toLowerCase();
    const done =
      item.submitted === true ||
      item.completed === true ||
      item.isCompleted === true ||
      item.done === true ||
      ["completed", "turned_in", "turned in", "submitted", "graded", "done"].includes(statusStr);
    const ptsRaw = item.points ?? item.maxPoints ?? item.points_possible ?? item.max_points ?? null;
    const points = typeof ptsRaw === "number" && Number.isFinite(ptsRaw) ? ptsRaw : null;
    const extId = item.id ?? item.taskId ?? item.assignment_id ?? item.assignmentId ?? item.plannable_id ?? null;

    const dayKey = due ? due.slice(0, 10) : "nodue";
    const key = extId
      ? `id:${String(extId)}`
      : `${title.toLowerCase()}|${subject.toLowerCase()}|${dayKey}`;
    if (seen.has(key)) return;
    seen.add(key);

    results.push({
      id: extId ? String(extId) : undefined,
      title,
      subject,
      due,
      noDueDate,
      points,
      notes: notes.slice(0, 400),
      status: /^(overdue|late|missing)$/i.test(statusStr) ? "Overdue" : undefined,
      done
    });
  }

  function walk(node, depth, hintKey) {
    if (!node || typeof node !== "object" || depth > 8) return;
    if (visited.has(node)) return;
    visited.add(node);

    const hintIsTaskArray = /task|assignment|assessment|coursework|homework|submission|todo|deadline|plannable/i.test(
      String(hintKey || "")
    );

    if (Array.isArray(node)) {
      for (const el of node) {
        if (el && typeof el === "object") {
          record(el, hintIsTaskArray);
          walk(el, depth + 1, hintKey);
        }
      }
      return;
    }

    for (const k of Object.keys(node)) {
      const child = node[k];
      if (child && typeof child === "object") {
        walk(child, depth + 1, k);
      }
    }
  }

  walk(payload, 0, "");
  return results;
}

/**
 * Async helper script run before DOM extraction to expand collapsed sections
 * and trigger lazy-loaded / virtualized rows.
 */
export const PREPARE_PAGE_FOR_CRAWL_SCRIPT = `
(async function() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    // 1. Expand collapsed assignment sections ("View all", "Show more", "No due date (N)", etc.)
    const expandRe = /^(view all|show all|show more|load more|see all|see more|no due date\\s*\\(\\d+\\)|upcoming\\s*\\(\\d+\\)|overdue\\s*\\(\\d+\\))$/i;
    const clickables = Array.from(document.querySelectorAll('button, [role="button"], a'));
    let clicked = 0;
    for (const el of clickables) {
      if (clicked >= 6) break;
      const txt = (el.textContent || '').replace(/\\s+/g, ' ').trim();
      if (!txt || txt.length > 36) continue;
      if (!expandRe.test(txt)) continue;
      const expanded = el.getAttribute('aria-expanded');
      if (expanded === 'true') continue;
      try {
        el.click();
        clicked++;
      } catch (e) {}
    }
    if (clicked > 0) await sleep(500);

    // 2. Scroll window & main scrollable containers to hydrate lazy/virtual lists
    const scrollables = Array.from(document.querySelectorAll('main, [role="main"], [class*="scroll" i], [style*="overflow"]'))
      .filter((el) => el.scrollHeight > el.clientHeight + 80 && el.clientHeight > 120)
      .slice(0, 3);

    const targets = [document.scrollingElement || document.documentElement, ...scrollables];
    for (const t of targets) {
      const orig = t.scrollTop;
      const maxScroll = Math.min(t.scrollHeight, 4000);
      for (let pos = 0; pos <= maxScroll; pos += 900) {
        t.scrollTop = pos;
        await sleep(120);
      }
      t.scrollTop = orig;
    }
  } catch (e) {}
  return true;
})();
`;

/**
 * In-browser Universal Academic Crawler Script.
 * Runs on Google Classroom, Toddle, Canvas LMS, ManageBac, and any permitted webpage.
 */
export const UNIVERSAL_CRAWLER_SCRIPT = `
(function() {
  const results = [];
  const seen = new Set();

  function clean(str) {
    return (str || '').replace(/\\s+/g, ' ').trim();
  }

  function add(title, subject, due, noDueDate, points, notes, done, externalId) {
    if (!title || typeof title !== 'string') return;
    let cleanTitle = clean(title).replace(/^[-*•\\d.)\\s]+/, '');
    if (cleanTitle.length < 3 || cleanTitle.length > 200) return;
    if (/^(you have no upcoming tasks|no due date \\(\\d+\\)|see what['’]s next|quick task\\b|view all|show more|load more)$/i.test(cleanTitle)) return;
    if (/^(?:due(?: on| date| by)?|no due date|no deadline|undated|overdue|upcoming|not submitted|submitted|turned in|graded|pending)[:\\s]*$/i.test(cleanTitle)) return;
    // Reject bare date/time strings as task titles
    if (
      /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\\s*)?(?:\\d{1,2}\\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\s+\\d{1,2}|\\d{1,4}[\\/\\-]\\d{1,2}(?:[\\/\\-]\\d{2,4})?)(?:[,\\s]+20\\d{2})?(?:[,\\s]+\\d{1,2}(?::\\d{2})?\\s*(?:am|pm))?$/i.test(cleanTitle) ||
      /^(?:today|tomorrow|yesterday|no due date|no deadline|\\d{1,2}:\\d{2}\\s*(?:am|pm)?)$/i.test(cleanTitle)
    ) return;
    // Reject calendar events/holidays/meetings when there is no assignment/task keyword
    const combinedText = cleanTitle + " " + clean(notes || "");
    const hasTaskKeyword = /\\b(assignment|task|homework|worksheet|essay|quiz|test|exam|project|lab|submission|rubric|draft|due|assessment|coursework|reading|problem set)\\b/i.test(combinedText);
    const looksLikeEvent = /\\b(holiday|winter break|summer break|spring break|half[- ]term|school closed|no school|assembly|parent[- ]teacher|ptm|field trip|sports day|cultural day|celebration|birthday|staff meeting|inset day|orientation|calendar event|school event|timetable|bell schedule)\\b/i.test(combinedText);
    if (looksLikeEvent && !hasTaskKeyword) return;
    cleanTitle = cleanTitle.replace(/^([a-zA-Z]{2,8})([a-zA-Z]{2,8})\\b/, function(m, p1, p2) {
      return p1.toLowerCase() === p2.toLowerCase() ? p2 : m;
    });
    cleanTitle = cleanTitle.replace(/^([a-zA-Z]{2,8})\\s+([a-zA-Z]{2,8})\\b/, function(m, p1, p2) {
      return p1.toLowerCase() === p2.toLowerCase() ? p2 : m;
    });

    let cleanSub = clean(subject);
    if (/^(ib|my)$/i.test(cleanSub)) {
      cleanSub = "IB MYP";
    }
    const finalSub = cleanSub || document.title.split(/[-–|]/)[0]?.trim() || "Webpage";
    const dayKey = due ? String(due).slice(0, 10) : "nodue";
    const key = externalId
      ? "id:" + String(externalId)
      : cleanTitle.toLowerCase() + "|" + finalSub.toLowerCase() + "|" + dayKey;
    if (seen.has(key)) return;
    seen.add(key);

    results.push({
      id: externalId ? String(externalId) : undefined,
      title: cleanTitle,
      subject: finalSub,
      due: due || null,
      noDueDate: Boolean(noDueDate),
      points: points || null,
      notes: clean(notes) || "",
      status: /\\b(overdue|missing)\\b/i.test(notes || "") ? "Overdue" : undefined,
      done: Boolean(done)
    });
  }

  const hostname = window.location.hostname.toLowerCase();
  const currentYear = new Date().getFullYear();

  function parseDateFromText(text) {
    if (!text) return { due: null, noDueDate: true };
    const t = text.toLowerCase();

    if (/\\bno due date\\b|\\bno deadline\\b|\\bundated\\b/i.test(t) && !/\\(\\d+\\)/.test(t)) {
      return { due: null, noDueDate: true };
    }

    const now = new Date();

    if (/\\btomorrow\\b/i.test(t)) {
      const d = new Date(now);
      d.setDate(d.getDate() + 1);
      const timeMatch = t.match(/(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)/i);
      if (timeMatch) {
        let h = parseInt(timeMatch[1], 10);
        const m = parseInt(timeMatch[2] || "0", 10);
        if (timeMatch[3].toLowerCase() === "pm" && h < 12) h += 12;
        if (timeMatch[3].toLowerCase() === "am" && h === 12) h = 0;
        d.setHours(h, m, 0, 0);
      } else {
        d.setHours(23, 59, 0, 0);
      }
      return { due: d.toISOString(), noDueDate: false };
    }

    if (/\\btoday\\b/i.test(t)) {
      const d = new Date(now);
      const timeMatch = t.match(/(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)/i);
      if (timeMatch) {
        let h = parseInt(timeMatch[1], 10);
        const m = parseInt(timeMatch[2] || "0", 10);
        if (timeMatch[3].toLowerCase() === "pm" && h < 12) h += 12;
        if (timeMatch[3].toLowerCase() === "am" && h === 12) h = 0;
        d.setHours(h, m, 0, 0);
      } else {
        d.setHours(23, 59, 0, 0);
      }
      return { due: d.toISOString(), noDueDate: false };
    }

    if (/\\byesterday\\b/i.test(t)) {
      const d = new Date(now);
      d.setDate(d.getDate() - 1);
      d.setHours(23, 59, 0, 0);
      return { due: d.toISOString(), noDueDate: false };
    }

    const months = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*";
    const timePart = "(?:[,\\\\s]+\\\\d{1,2}(?::\\\\d{2})?\\\\s*(?:am|pm))?";
    const dmyRegex = new RegExp("(\\\\d{1,2}\\\\s+" + months + "(?:[,\\\\s]+20\\\\d{2})?" + timePart + ")", "i");
    const mdyRegex = new RegExp("(" + months + "\\\\s+\\\\d{1,2}(?:[,\\\\s]+20\\\\d{2})?" + timePart + ")", "i");
    const isoRegex = /(\\d{4}-\\d{2}-\\d{2}(?:[T\\s]\\d{2}:\\d{2}(?::\\d{2})?)?)/;
    const dueRegex = /due(?:\\s+date|\\s+on|\\s+by)?[:\\s]+([A-Za-z0-9,.:\\- ]+?(?:am|pm)?)/i;

    const m1 = text.match(dmyRegex);
    const m2 = text.match(mdyRegex);
    const m3 = text.match(isoRegex);
    const m4 = text.match(dueRegex);

    let candidate = (m1 && m1[1]) || (m2 && m2[1]) || (m3 && m3[1]) || (m4 && m4[1]) || "";
    if (!candidate && text.length < 40 && (new RegExp(months, "i").test(text) || /\\d{1,4}[\\/\\-]\\d{1,2}/.test(text))) {
      candidate = text;
    }
    if (!candidate) {
      const slashMatch = text.match(/\\b(\\d{1,2})[\\/\\-](\\d{1,2})(?:[\\/\\-](\\d{2,4}))?\\b/);
      if (slashMatch) {
        let p1 = parseInt(slashMatch[1], 10);
        let p2 = parseInt(slashMatch[2], 10);
        let yr = slashMatch[3] ? parseInt(slashMatch[3], 10) : currentYear;
        if (yr < 100) yr += 2000;
        let month, day;
        if (p1 > 12 && p2 <= 12) {
          day = p1; month = p2;
        } else if (p2 > 12 && p1 <= 12) {
          month = p1; day = p2;
        } else {
          day = p1; month = p2;
        }
        if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
          const d = new Date(yr, month - 1, day, 23, 59, 0, 0);
          if (!isNaN(d.getTime())) {
            return { due: d.toISOString(), noDueDate: false };
          }
        }
      }
      return { due: null, noDueDate: true };
    }

    try {
      candidate = candidate.replace(/,/g, " ").replace(/\\s+/g, " ").trim();
      const hasExplicitYear = /\\b20\\d{2}\\b/.test(candidate);
      if (!hasExplicitYear && candidate.match(/[A-Za-z]+\\s+\\d{1,2}|\\d{1,2}\\s+[A-Za-z]+/)) {
        const timeIdx = candidate.search(/\\b\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)\\b/i);
        if (timeIdx > 0) {
          candidate = candidate.slice(0, timeIdx).trim() + " " + currentYear + " " + candidate.slice(timeIdx).trim();
        } else {
          candidate = candidate + " " + currentYear;
        }
      }
      const parsed = new Date(candidate);
      if (!isNaN(parsed.getTime())) {
        return { due: parsed.toISOString(), noDueDate: false };
      }
    } catch (e) {}

    return { due: null, noDueDate: true };
  }

  // 1. Google Classroom Extractor
  if (hostname.includes("classroom.google.com")) {
    try {
      const items = document.querySelectorAll(
        '[data-stream-item-id], [data-assignment-id], [role="listitem"], .as3vBf, [jsaction*="assignment"], article, a[href*="/c/"][href*="/a/"]'
      );
      items.forEach(el => {
        const text = el.innerText || "";
        if (text.length < 8) return;

        const titleEl = el.querySelector('h2, h3, h4, [class*="title"], [class*="Title"], .YVvGBb');
        const title = titleEl ? titleEl.textContent : text.split('\\n')[0];
        const dateParsed = parseDateFromText(text);
        const ptMatch = text.match(/(\\d+)\\s*points?/i);
        const points = ptMatch ? parseInt(ptMatch[1], 10) : null;
        const isDone = /turned in|graded|submitted|done/i.test(text);
        const subject = document.title.split(/[-–|]/)[0]?.trim() || "Google Classroom";
        const extId = el.getAttribute && (el.getAttribute("data-assignment-id") || el.getAttribute("data-stream-item-id"));

        if (title && title.trim().length > 3) {
          add(title, subject, dateParsed.due, dateParsed.noDueDate, points, text.slice(0, 300), isDone, extId || undefined);
        }
      });
    } catch (e) {}
  }

  // 2. Toddle LMS Extractor
  let toddleRowsFound = 0;
  if (hostname.includes("toddle") || hostname.includes("toddleapp")) {
    try {
      // 2a. Deep scan both localStorage and sessionStorage (depth 8)
      const stores = [];
      try { if (typeof localStorage !== "undefined") stores.push(localStorage); } catch (e) {}
      try { if (typeof sessionStorage !== "undefined") stores.push(sessionStorage); } catch (e) {}

      const storageHintRe = /task|assignment|submission|coursework|assessment|deadline|todo|homework/i;
      for (const store of stores) {
        for (let i = 0; i < store.length; i++) {
          const key = store.key(i);
          const val = store.getItem(key);
          if (!val || (!storageHintRe.test(key || "") && !storageHintRe.test(val))) continue;
          try {
            const parsed = JSON.parse(val);
            function findToddleTasks(obj, depth) {
              if (!obj || depth > 8) return;
              if (Array.isArray(obj)) {
                for (const item of obj) {
                  if (item && typeof item === "object") {
                    const rawType = String(item.type || item.kind || item.itemType || item.eventType || item.category || item.__typename || "").toLowerCase();
                    if (/\\b(event|calendar|holiday|announcement|meeting|schedule|timetable|reminder)\\b/.test(rawType) && !/task|assignment|assessment|submission/.test(rawType)) {
                      findToddleTasks(item, depth + 1);
                      continue;
                    }
                    const title = item.title || item.name || item.taskName || item.assignmentName;
                    const subject = item.subject || item.className || item.courseName || item.subjectName;
                    const due = item.due || item.dueDate || item.deadline || item.submissionDate;
                    const notes = item.description || item.instructions || "";
                    const done = item.status === "completed" || item.status === "turned_in" || item.submitted === true;
                    const extId = item.id || item.taskId || item.assignmentId;
                    if (title && typeof title === "string" && (due || subject || extId)) {
                      let dateParsed = { due: null, noDueDate: true };
                      if (typeof due === "number" && !isNaN(due)) {
                        const d = new Date(due > 1e12 ? due : due * 1000);
                        if (!isNaN(d.getTime())) dateParsed = { due: d.toISOString(), noDueDate: false };
                      } else {
                        dateParsed = parseDateFromText(String(due || ""));
                      }
                      add(title, typeof subject === "string" ? subject : "", dateParsed.due, dateParsed.noDueDate, null, typeof notes === "string" ? notes : "", done, extId);
                    }
                    findToddleTasks(item, depth + 1);
                  }
                }
              } else if (typeof obj === "object") {
                for (const k of Object.keys(obj)) {
                  findToddleTasks(obj[k], depth + 1);
                }
              }
            }
            findToddleTasks(parsed, 0);
          } catch (e) {}
        }
      }

      // Helper to parse a single Toddle task row's text
      function parseToddleRowText(rawText) {
        const lines = (rawText || "").split('\\n').map(l => clean(l)).filter(Boolean);
        if (lines.length === 0) return null;

        const isChrome = (l) =>
          /^(QT|AT|SA|FA|AS|HW|Quick task|Assignment|Assessment|Task|Homework|View all|See what['’]s next|Assignments and deadlines|Submitted|Turned in|Graded|Overdue|Upcoming|Not submitted|Pending|Due|Due on|Due date|No due date|No deadline|Undated)$/i.test(l) ||
          /^(Upcoming|Overdue|No due date|Not submitted)\\s*\\(\\d+\\)$/i.test(l);

        const isDateLine = (l) => {
          if (l.length > 40) return false;
          return /\\b(?:\\d{1,2}\\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\\s+\\d{1,2}|\\d{1,2}[\\/\\-]\\d{1,2}(?:[\\/\\-]\\d{2,4})?|today|tomorrow|yesterday|no due date)\\b/i.test(l);
        };

        const isSubjectLine = (l) =>
          /\\b(IB|MYP|DP|PYP|IGCSE|Math|Mathematics|Science|Biology|Chemistry|Physics|English|History|Geography|Economics|French|Spanish|Hindi|Computer|Art|Music|Design|Individuals|Literature|Language|Grade|Year)\\b|\\(MYP\\s*\\d+\\)/i.test(l);

        let dateText = "";
        const contentLines = [];
        for (const l of lines) {
          if (isChrome(l)) continue;
          if (!dateText && isDateLine(l)) {
            dateText = l;
            continue;
          }
          contentLines.push(l);
        }

        if (contentLines.length === 0) return null;

        let title = contentLines[0];
        let subject = "Toddle Class";

        if (contentLines.length >= 2) {
          const subIdx = contentLines.findIndex((l, idx) => idx > 0 && isSubjectLine(l));
          if (subIdx !== -1) {
            subject = contentLines[subIdx];
            title = contentLines.find((_, idx) => idx !== subIdx) || contentLines[0];
          } else if (isSubjectLine(contentLines[0]) && !isSubjectLine(contentLines[1])) {
            subject = contentLines[0];
            title = contentLines[1];
          } else {
            subject = contentLines[1];
          }
        }

        const dateParsed = parseDateFromText(dateText || rawText);
        const isDone = !/\\b(not submitted|missing|unsubmitted)\\b/i.test(rawText) && /\\b(submitted|turned in|completed|done|graded)\\b/i.test(rawText);
        return { title, subject, dateParsed, isDone };
      }

      toddleRowsFound = (${extractToddleRows.toString()})(document, parseDateFromText, add);
      if (!toddleRowsFound) {
      // 2b. Tight-row discovery: stop walking up as soon as a parent contains >1 anchor
      const dateOrBadgeRegex = /\\b(?:\\d{1,2}\\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\s+\\d{1,2}|\\d{1,2}[\\/\\-]\\d{1,2}(?:[\\/\\-]\\d{2,4})?|today|tomorrow|yesterday|no due date|no deadline|undated|overdue)\\b|^(?:QT|AT|SA|FA|AS|HW|Quick task|Assignment|Assessment|Homework|Task|Quiz|Project)$/i;
      const anchorEls = [];
      const allLeaves = document.querySelectorAll('div, span, p, time, td, a');
      allLeaves.forEach(el => {
        if (el.children && el.children.length > 2) return;
        const txt = clean(el.textContent || "");
        if (!txt || txt.length > 48) return;
        if (/^(Upcoming|Overdue|No due date|Not submitted)\\s*\\(\\d+\\)$/i.test(txt)) return;
        if (dateOrBadgeRegex.test(txt)) {
          anchorEls.push(el);
        }
      });
      const anchorSet = new Set(anchorEls);

      function countDistinctAnchors(container) {
        let count = 0;
        const checked = [];
        for (const a of anchorEls) {
          if (container.contains && container.contains(a)) {
            // Skip nested/same-line anchors inside the same direct row child? Count distinct text nodes
            const aText = clean(a.textContent || "");
            if (!checked.includes(aText)) {
              checked.push(aText);
              count++;
              if (count > 2) return count;
            }
          }
        }
        return count;
      }

      const seenRows = new Set();
      anchorEls.forEach(el => {
        if (!anchorSet.has(el)) return;
        let row = el.parentElement;
        let bestRow = null;
        for (let up = 0; up < 4 && row; up++) {
          const rowText = (row.innerText || row.textContent || "").trim();
          if (rowText.length > 450) break;
          if (/Assignments and deadlines/i.test(rowText) || /Upcoming\\s*\\(\\d+\\)/i.test(rowText)) break;

          const lines = rowText.split('\\n').map(l => clean(l)).filter(Boolean);
          // Count separate task-like date anchors inside this parent
          if (bestRow && countDistinctAnchors(row) >= 2 && lines.length >= 4) {
            // Stop before merging two separate sibling task rows into one container
            break;
          }
          if (rowText.length >= 8 && lines.length >= 2) {
            bestRow = row;
            // Once we have a clean single-task row with title + metadata, stop walking up
            if (lines.length >= 2 && lines.length <= 5 && rowText.length <= 240) {
              break;
            }
          }
          row = row.parentElement;
        }

        if (bestRow && !seenRows.has(bestRow)) {
          seenRows.add(bestRow);
          const rowText = bestRow.innerText || bestRow.textContent || "";
          const inStrictEvent = Boolean(
            bestRow.closest && bestRow.closest('[class*="calendar-event" i], [data-testid*="calendar-event" i]')
          );
          const hasTaskIndicator = /\\b(QT|AT|SA|FA|AS|HW|Quick task|Assignment|Assessment|Task|Homework|Quiz|Submission|Due|Project|Essay|Worksheet)\\b/i.test(rowText);
          if (inStrictEvent && !hasTaskIndicator) return;
          const parsedRow = parseToddleRowText(rowText);
          if (parsedRow && parsedRow.title && parsedRow.title.length > 3) {
            add(
              parsedRow.title,
              parsedRow.subject,
              parsedRow.dateParsed.due,
              parsedRow.dateParsed.noDueDate,
              null,
              rowText.slice(0, 300),
              parsedRow.isDone
            );
          }
        }
      });

      // 2c. Classic DOM cards in Toddle
      const cards = document.querySelectorAll(
        '[data-testid*="task"], [data-testid*="assignment"], [class*="TaskCard"], [class*="taskCard"], [class*="task-card"], [class*="AssignmentCard"], [class*="assignmentCard"], .assignment-item, li[class*="task"]'
      );
      cards.forEach(card => {
        const text = card.innerText || card.textContent || "";
        if (text.length < 10 || text.length > 400) return;

        const parsedRow = parseToddleRowText(text);
        if (parsedRow && parsedRow.title && parsedRow.title.length > 3) {
          add(parsedRow.title, parsedRow.subject, parsedRow.dateParsed.due, parsedRow.dateParsed.noDueDate, null, text.slice(0, 300), parsedRow.isDone);
          return;
        }

        const titleEl = card.querySelector('h2, h3, h4, h5, [class*="title"], [class*="Title"], [data-testid*="title"]');
        const subjectEl = card.querySelector('[class*="subject"], [class*="Subject"], [class*="class"], [data-testid*="class"], [data-testid*="subject"]');
        const dueEl = card.querySelector('[class*="due"], [class*="Due"], [data-testid*="due"], [class*="date"]');

        const title = titleEl ? titleEl.textContent : text.split('\\n')[0];
        const subject = subjectEl ? subjectEl.textContent : "Toddle Class";
        const dateParsed = parseDateFromText(dueEl ? dueEl.textContent : text);
        const isDone = /submitted|turned in|completed|done|graded/i.test(text);

        if (title && title.trim().length > 3) {
          add(title, subject, dateParsed.due, dateParsed.noDueDate, null, text.slice(0, 300), isDone);
        }
      });
      }
    } catch (e) {}
  }

  // 3. Canvas LMS Extractor
  if (hostname.includes("instructure.com") || hostname.includes("canvas")) {
    try {
      const items = document.querySelectorAll('.assignment, .ig-row, .todo-list-item, [class*="PlannerApp"] li, [class*="Grouping-styles"] li');
      items.forEach(el => {
        const text = el.innerText || el.textContent || "";
        const titleEl = el.querySelector('.ig-title, .title, a[href*="assignments"]');
        const title = titleEl ? titleEl.textContent : text.split('\\n')[0];
        const dateParsed = parseDateFromText(text);
        const ptMatch = text.match(/(\\d+)\\s*(?:pts|points)/i);
        const points = ptMatch ? parseInt(ptMatch[1], 10) : null;
        const isDone = /submitted|graded|done/i.test(text);

        if (title && title.trim().length > 3) {
          add(title, "Canvas Course", dateParsed.due, dateParsed.noDueDate, points, text.slice(0, 300), isDone);
        }
      });
    } catch (e) {}
  }

  // 4. ManageBac Extractor
  if (hostname.includes("managebac")) {
    try {
      const items = document.querySelectorAll('.task-node, .deadline, .assignment-item, tr[class*="task"], li[class*="task"]');
      items.forEach(el => {
        const text = el.innerText || el.textContent || "";
        const titleEl = el.querySelector('a, h4, .title');
        const title = titleEl ? titleEl.textContent : text.split('\\n')[0];
        const dateParsed = parseDateFromText(text);
        if (title && title.trim().length > 3) {
          add(title, "ManageBac", dateParsed.due, dateParsed.noDueDate, null, text.slice(0, 300), false);
        }
      });
    } catch (e) {}
  }

  // 5. Universal fallback when Toddle rows could not be read.
  if (!toddleRowsFound) try {
    const candidates = document.querySelectorAll('article, section, .card, [class*="card"], li, tr, [role="listitem"]');
    candidates.forEach(el => {
      const text = el.innerText || el.textContent || "";
      if (text.length < 15 || text.length > 600) return;

      const dateParsed = parseDateFromText(text);
      const hasKeyword = /due|deadline|overdue|undated|assignment|homework|assessment|project|exam|quiz|submission|reading|worksheet|coursework/i.test(text);
      if (!hasKeyword) return;

      const lines = text.split('\\n').map(l => clean(l)).filter(l => l.length > 2 && !/^(QT|AT|SA|FA|Quick task)$/i.test(l));
      if (lines.length === 0) return;

      const title = lines.find(l => !/^(?:due(?: on| date| by)?|no due date|no deadline|undated|overdue|upcoming|not submitted|submitted|turned in|graded|pending)(?:\\s*[:(].*|\\s+\\d.*)?$/i.test(l));
      if (!title) return;
      if (title.length < 4 || title.length > 120) return;

      const ptMatch = text.match(/(\\d+)\\s*(?:pts?|points?|marks?)/i);
      const points = ptMatch ? parseInt(ptMatch[1], 10) : null;
      const isDone = !/not submitted|unsubmitted|missing/i.test(text) && /submitted|turned in|completed|done/i.test(text);

      add(title, document.title.split(/[-–|]/)[0]?.trim() || "Webpage", dateParsed.due, dateParsed.noDueDate, points, text.slice(0, 300), isDone);
    });
  } catch (e) {}

  return {
    url: window.location.href,
    hostname: window.location.hostname,
    title: document.title,
    tasksCount: results.length,
    tasks: results
  };
})();
`;
