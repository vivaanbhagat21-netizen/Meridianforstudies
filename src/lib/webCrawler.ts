import type { Task } from "../types";
import { uid } from "./dates";

export type AcademicTaskDraft = {
  title: string;
  subject?: string;
  due?: string | null;
  noDueDate?: boolean;
  notes?: string;
  points?: number | string;
  rubricCriterion?: string;
  gradeType?: string;
  done?: boolean;
  status?: string;
  url?: string;
  sourceUrl?: string;
};

export type RankedAcademicTask = Task & {
  rankScore: number;
  urgencyLabel: string;
  noDueDate?: boolean;
  points?: number | string;
  gradeType?: string;
  rubricCriterion?: string;
  targetGrade?: string;
};

// High stakes assessments (Difficulty 5)
const HIGH_STAKES_KEYWORDS = [
  "ia",
  "internal assessment",
  "extended essay",
  "ee",
  "tok essay",
  "theory of knowledge",
  "tok exhibition",
  "personal project",
  "myp project",
  "exhibition",
  "final exam",
  "mock exam",
  "summative assessment",
  "summative",
  "portfolio submission",
  "capstone",
  "term paper",
  "dissertation",
  "final draft"
];

// Substantial coursework & unit evaluations (Difficulty 4)
const MEDIUM_HIGH_KEYWORDS = [
  "lab report",
  "research paper",
  "formal essay",
  "oral presentation",
  "investigation",
  "case study",
  "unit test",
  "criterion a",
  "criterion b",
  "criterion c",
  "criterion d",
  "midterm",
  "performance task",
  "design project",
  "analysis essay"
];

// Regular practice & formative work (Difficulty 3)
const MEDIUM_KEYWORDS = [
  "problem set",
  "worksheet",
  "exercise",
  "questions",
  "formative",
  "homework",
  "assignment",
  "quiz",
  "draft",
  "reflection",
  "discussion board",
  "chapter questions",
  "practice set"
];

// Light checks & quick activities (Difficulty 1 - 2)
const LOW_STAKES_KEYWORDS = [
  "reading",
  "check-in",
  "exit ticket",
  "survey",
  "attendance",
  "sign-up",
  "prep",
  "notebook check",
  "warm up"
];

/**
 * Intelligent Academic Grading & Difficulty Evaluation
 * Analyzes title, description, and points to determine accurate difficulty (1-5),
 * required focus minutes, grade type, rubric criteria, and target expectations.
 */
export function rateAcademicDifficultyAndGrade(
  title: string,
  notes: string,
  rawPoints?: number | string
): {
  difficulty: number;
  lengthMinutes: number;
  gradeType: string;
  rubricCriteria?: string;
  points?: number;
  suggestedTarget: string;
} {
  const combined = `${title} ${notes}`.toLowerCase();

  // 1. Detect Point Values / Marks
  let detectedPoints: number | undefined;
  if (typeof rawPoints === "number" && !isNaN(rawPoints)) {
    detectedPoints = rawPoints;
  } else if (typeof rawPoints === "string" && rawPoints.trim()) {
    const num = parseFloat(rawPoints.replace(/[^0-9.]/g, ""));
    if (!isNaN(num)) detectedPoints = num;
  }

  if (detectedPoints === undefined) {
    const ptMatch = combined.match(/(\d+(?:\.\d+)?)\s*(?:pts?|points?|marks?|%)/i);
    if (ptMatch) {
      detectedPoints = parseFloat(ptMatch[1]);
    }
  }

  // 2. Detect Rubric Criteria (IB MYP/DP, Cambridge, etc.)
  let rubricCriteria: string | undefined;
  if (/criterion\s*a\b/i.test(combined)) rubricCriteria = "Criterion A: Knowing & Understanding";
  else if (/criterion\s*b\b/i.test(combined)) rubricCriteria = "Criterion B: Inquiring & Designing";
  else if (/criterion\s*c\b/i.test(combined)) rubricCriteria = "Criterion C: Processing & Evaluating";
  else if (/criterion\s*d\b/i.test(combined)) rubricCriteria = "Criterion D: Reflecting & Applying";
  else if (/\bia\b|\binternal assessment\b/i.test(combined)) rubricCriteria = "IB IA Component (20-25% Final Grade)";
  else if (/\bee\b|\bextended essay\b/i.test(combined)) rubricCriteria = "Extended Essay (4,000 words core)";
  else if (/\btok\b|\btheory of knowledge\b/i.test(combined)) rubricCriteria = "TOK Matrix Component";

  // 3. Determine Difficulty & Focus Duration
  // If points are very high (>=70) or explicitly marked major
  if (detectedPoints !== undefined && detectedPoints >= 70) {
    return {
      difficulty: 5,
      lengthMinutes: 150,
      gradeType: `Major Summative (${detectedPoints} pts)`,
      rubricCriteria,
      points: detectedPoints,
      suggestedTarget: "IB Level 7 / 95%+"
    };
  }

  // Check High Stakes Keywords
  for (const kw of HIGH_STAKES_KEYWORDS) {
    if (new RegExp(`\\b${kw}\\b`, "i").test(combined)) {
      return {
        difficulty: 5,
        lengthMinutes: 150,
        gradeType: "High Stakes Core / Summative",
        rubricCriteria,
        points: detectedPoints,
        suggestedTarget: "IB Level 7 / A*"
      };
    }
  }

  // Points 35 - 69 -> Difficulty 4
  if (detectedPoints !== undefined && detectedPoints >= 35) {
    return {
      difficulty: 4,
      lengthMinutes: 90,
      gradeType: `Substantial Assessment (${detectedPoints} pts)`,
      rubricCriteria,
      points: detectedPoints,
      suggestedTarget: "IB Level 6-7 / A"
    };
  }

  // Check Medium-High Keywords
  for (const kw of MEDIUM_HIGH_KEYWORDS) {
    if (new RegExp(`\\b${kw}\\b`, "i").test(combined)) {
      return {
        difficulty: 4,
        lengthMinutes: 90,
        gradeType: "Coursework / Lab Report",
        rubricCriteria,
        points: detectedPoints,
        suggestedTarget: "IB Level 6 / A"
      };
    }
  }

  // Check Low Stakes Keywords
  for (const kw of LOW_STAKES_KEYWORDS) {
    if (new RegExp(`\\b${kw}\\b`, "i").test(combined)) {
      return {
        difficulty: 2,
        lengthMinutes: 25,
        gradeType: "Quick Check-in / Preparation",
        rubricCriteria,
        points: detectedPoints,
        suggestedTarget: "Completion / 100%"
      };
    }
  }

  // Check Medium Keywords
  for (const kw of MEDIUM_KEYWORDS) {
    if (new RegExp(`\\b${kw}\\b`, "i").test(combined)) {
      return {
        difficulty: 3,
        lengthMinutes: 50,
        gradeType: "Formative Assignment",
        rubricCriteria,
        points: detectedPoints,
        suggestedTarget: "IB Level 5-6 / B+"
      };
    }
  }

  // Points <= 10 -> Difficulty 2
  if (detectedPoints !== undefined && detectedPoints <= 10 && detectedPoints > 0) {
    return {
      difficulty: 2,
      lengthMinutes: 30,
      gradeType: `Short Practice (${detectedPoints} pts)`,
      rubricCriteria,
      points: detectedPoints,
      suggestedTarget: "Full Marks / 100%"
    };
  }

  // Standard academic task baseline
  return {
    difficulty: 3,
    lengthMinutes: 45,
    gradeType: detectedPoints ? `Academic Task (${detectedPoints} pts)` : "Standard School Assignment",
    rubricCriteria,
    points: detectedPoints,
    suggestedTarget: "IB Level 5-6 / B"
  };
}

/**
 * Ranks and enriches assignments from any academic crawler.
 * CRITICAL RULE: Assignments with NO DUE DATE are NEVER treated with high priority.
 * Their urgency score is 0, rank score is based solely on modest baseline difficulty (10-50),
 * and they never jump ahead of real upcoming deadlines.
 */
export function rankAndEnrichWebTasks(
  rawList: AcademicTaskDraft[],
  defaultSubject = "Academic Webpage"
): RankedAcademicTask[] {
  const now = Date.now();

  const ranked = rawList
    .filter((t) => {
      if (!t.title || t.title.trim().length < 2) return false;
      const l = t.title.toLowerCase().trim();
      if (l.includes("you have no upcoming tasks")) return false;
      if (/no due date\s*\(\d+\)/i.test(l)) return false;
      if (l.includes("see what’s next") || l.includes("see what's next")) return false;
      // Reject standalone dates/times/weekdays used as titles
      if (
        /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s*)?(?:\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2}|\d{1,4}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?)(?:[,\s]+20\d{2})?(?:[,\s]+\d{1,2}(?::\d{2})?\s*(?:am|pm))?$/i.test(l) ||
        /^(?:today|tomorrow|yesterday|no due date|no deadline|\d{1,2}:\d{2}\s*(?:am|pm)?)$/i.test(l)
      ) {
        return false;
      }
      // Reject calendar events, holidays, and non-assignment announcements unless task-specific
      const hasTaskKeyword = /\b(assignment|task|homework|worksheet|essay|quiz|test|exam|project|lab|submission|rubric|draft|due)\b/i.test(
        `${t.title} ${t.notes || ""}`
      );
      const looksLikeEvent = /\b(holiday|winter break|summer break|spring break|half[- ]term|school closed|no school|assembly|parent[- ]teacher|ptm|field trip|sports day|cultural day|celebration|birthday|staff meeting|inset day|orientation|calendar event|school event|timetable|bell schedule)\b/i.test(
        `${t.title} ${t.notes || ""}`
      );
      if (looksLikeEvent && !hasTaskKeyword) return false;
      return true;
    })
    .map((item) => {
      let cleanTitle = item.title.trim().replace(/^[-*•\d.)\s]+/, "");
      cleanTitle = cleanTitle.replace(/^([a-zA-Z]{2,8})([a-zA-Z]{2,8})\b/, (m, p1, p2) => {
        return p1.toLowerCase() === p2.toLowerCase() ? p2 : m;
      });
      cleanTitle = cleanTitle.replace(/^([a-zA-Z]{2,8})\s+([a-zA-Z]{2,8})\b/, (m, p1, p2) => {
        return p1.toLowerCase() === p2.toLowerCase() ? p2 : m;
      });

      let cleanSubject = item.subject?.trim() || defaultSubject;
      if (/^(ib|my)$/i.test(cleanSubject)) {
        cleanSubject = "IB MYP";
      }

      const { difficulty, lengthMinutes, gradeType, rubricCriteria, points, suggestedTarget } =
        rateAcademicDifficultyAndGrade(cleanTitle, item.notes || "", item.points);

      // Check if task explicitly has no due date or empty due date
      const isExplicitNoDue =
        Boolean(item.noDueDate) ||
        !item.due ||
        /no due date|no deadline|undated|none/i.test(item.due || "");

      let dueDate: Date | null = null;
      let hasValidDueDate = false;

      if (!isExplicitNoDue && item.due) {
        const parsed = new Date(item.due);
        if (!isNaN(parsed.getTime())) {
          dueDate = parsed;
          hasValidDueDate = true;
        }
      }

      let rankScore = 0;
      let urgencyLabel = "Normal Current";

      if (!hasValidDueDate) {
        // ASSIGNMENTS WITH NO DUE DATE:
        // Priority is NOT high! Urgency score is 0.
        // Rank score is purely modest difficulty weight (10 - 50 max).
        // It stays in the flexible / backlog pool and NEVER outranks real deadlines.
        const explicitlyOverdue = /^(overdue|late|missing)$/i.test(item.status || "") && !item.done;
        rankScore = (explicitlyOverdue ? 200 : 0) + difficulty * 10;
        urgencyLabel = explicitlyOverdue ? "Overdue" : "No Due Date";
      } else {
        const diffMs = dueDate!.getTime() - now;
        const daysLeft = diffMs / (1000 * 60 * 60 * 24);

        if (daysLeft < 0) {
          // Overdue task
          rankScore = 200 + difficulty * 10;
          urgencyLabel = "Overdue";
        } else if (daysLeft <= 1) {
          // Due in 24 hours
          rankScore = 150 + difficulty * 10 + Math.round((1 - Math.max(0, daysLeft)) * 20);
          urgencyLabel = "Critical: Due within 24h";
        } else if (daysLeft <= 3) {
          // Due soon
          rankScore = 100 + difficulty * 10;
          urgencyLabel = "Due Soon (Next 3 Days)";
        } else if (daysLeft <= 7) {
          // Due this week
          rankScore = 60 + difficulty * 8;
          urgencyLabel = "Upcoming This Week";
        } else {
          // Scheduled ahead
          rankScore = 20 + difficulty * 5;
          urgencyLabel = "Scheduled Ahead";
        }
      }

      const task: RankedAcademicTask = {
        id: uid("task"),
        title: cleanTitle,
        subject: cleanSubject,
        due: hasValidDueDate && dueDate ? dueDate.toISOString() : "",
        noDueDate: !hasValidDueDate,
        difficulty,
        lengthMinutes,
        source: "lms",
        notes: item.notes || `Imported from academic webpage (${defaultSubject})`,
        done: Boolean(item.done),
        status: item.status,
        points: points || item.points,
        gradeType,
        rubricCriterion: rubricCriteria || item.rubricCriterion,
        targetGrade: suggestedTarget,
        rankScore,
        urgencyLabel
      };

      return task;
    });

  // Sort descending: highest rankScore first (Overdue & Critical -> Due Soon -> Scheduled Ahead -> No Due Date)
  return ranked.sort((a, b) => b.rankScore - a.rankScore);
}

/**
 * Re-export the single shared crawler script from electron/crawlerScript.mjs
 * so foreground Study Browser crawling and background auto-crawling never drift.
 */
export {
  UNIVERSAL_CRAWLER_SCRIPT,
  PREPARE_PAGE_FOR_CRAWL_SCRIPT
} from "../../electron/crawlerScript.mjs";
