import { PREPARE_PAGE_FOR_CRAWL_SCRIPT, UNIVERSAL_CRAWLER_SCRIPT } from "./crawlerScript.mjs";

// Click only the named assignment tabs on Toddle's dashboard.
function selectToddleTab(label) {
  const pattern = new RegExp("^" + label + "(?:\\s*\\(\\d+\\))?$", "i");
  const candidates = Array.from(document.querySelectorAll('button, [role="tab"], [role="button"], a, div, span'));
  const tab = candidates.find(el => {
    const text = (el.textContent || "").replace(/\s+/g, " ").trim();
    return pattern.test(text) && !Array.from(el.children).some(child => pattern.test((child.textContent || "").trim()));
  });
  if (!tab) return false;
  tab.click();
  return true;
}

// Toddle may render only the rows currently visible in its scroll area.
function scrollToddleList(step) {
  const areas = Array.from(document.querySelectorAll("main, [role=main], section, div"))
    .filter(el => el.clientHeight > 120 && el.scrollHeight > el.clientHeight + 80 &&
      /submission pending|due on|no due date|status/i.test(el.innerText || ""))
    .sort((a, b) => (a.scrollHeight - a.clientHeight) - (b.scrollHeight - b.clientHeight));
  const area = areas[0];
  if (!area) return false;
  if (step < 0) {
    area.scrollTop = 0;
    return false;
  }
  const previous = area.scrollTop;
  area.scrollTop = Math.min(step * Math.floor(area.clientHeight * 0.8), area.scrollHeight);
  return area.scrollTop > previous;
}

export async function crawlAcademicPage(execute, hostname) {
  async function bounded(script, ms = 6000) {
    let timer;
    try {
      return await Promise.race([
        execute(script),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("The school page stopped responding. Reload it and try again.")), ms);
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  if (!/toddle/i.test(hostname || "")) {
    try { await bounded(PREPARE_PAGE_FOR_CRAWL_SCRIPT, 4500); } catch { /* Scan the current page. */ }
    return await bounded(UNIVERSAL_CRAWLER_SCRIPT);
  }

  const results = [];
  let page = null;
  const collect = async () => {
    const result = await bounded(UNIVERSAL_CRAWLER_SCRIPT);
    page ||= result;
    if (Array.isArray(result?.tasks)) results.push(...result.tasks);
  };
  await collect();
  let clicked = false;
  try {
    for (const label of ["Upcoming", "Overdue", "No due date"]) {
      const selected = await bounded(`(${selectToddleTab.toString()})(${JSON.stringify(label)})`);
      if (!selected) continue;
      clicked = true;
      await wait(1000);
      await collect();
      try {
        for (let step = 1; step <= 20; step++) {
          const moved = await bounded("(" + scrollToddleList.toString() + ")(" + step + ")");
          if (moved !== true) break;
          await wait(400);
          await collect();
        }
      } finally {
        try { await bounded("(" + scrollToddleList.toString() + ")(-1)"); } catch { /* Page changed. */ }
      }
    }
  } finally {
    if (clicked) {
      try { await bounded(`(${selectToddleTab.toString()})("Upcoming")`); } catch { /* Page may have navigated. */ }
    }
  }
  const seen = new Set();
  const tasks = results.filter(task => {
    if (!task?.title) return false;
    const key = [task.title, task.subject || "", task.due || ""].join("|").toLowerCase().trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { ...page, tasks, tasksCount: tasks.length };
}
