/**
 * משימה 25.19 (tester) — (1) אין עברית קשיחה ברכיבים המתורגמים; (2) אין מאפייני CSS פיזיים (25.18).
 * סריקת מקור אחרי הסרת הערות.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const ROOT = process.cwd();
const DIRS = ["components/landing", "components/legal", "components/i18n", "components/accessibility"];
const EXTRA_FILES = ["app/page.tsx", "app/privacy/page.tsx", "app/terms/page.tsx", "app/accessibility/page.tsx"];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "__tests__") continue;
      walk(p, out);
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

const FILES = [
  ...DIRS.flatMap((d) => walk(resolve(ROOT, d))),
  ...EXTRA_FILES.map((f) => resolve(ROOT, f)),
];
const rel = (f: string) => relative(ROOT, f).split(sep).join("/");

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const HEBREW_RE = /[֐-׿]/;

/**
 * חריגים מתועדים לעברית קשיחה (קובץ => הסבר). ריק בכוונה: כל הוספה כאן חייבת נימוק.
 */
const HEBREW_EXCEPTIONS: Record<string, string> = {};

describe("25.19 — no hardcoded Hebrew in translated components", () => {
  it("scans a meaningful set of files", () => {
    expect(FILES.length).toBeGreaterThan(25);
    expect(FILES.map(rel)).toContain("components/landing/Hero.tsx");
    expect(FILES.map(rel)).toContain("components/legal/TermsContent.tsx");
    expect(FILES.map(rel)).toContain("components/i18n/PublicI18nShell.tsx");
    expect(FILES.map(rel)).toContain("components/accessibility/AccessibilityWidget.tsx");
  });

  it("no Hebrew letters in code (comments stripped) outside the dictionaries", () => {
    const offenders: string[] = [];
    for (const f of FILES) {
      if (HEBREW_EXCEPTIONS[rel(f)]) continue;
      const code = stripComments(readFileSync(f, "utf8"));
      code.split("\n").forEach((line, i) => {
        if (HEBREW_RE.test(line)) offenders.push(`${rel(f)}:${i + 1}: ${line.trim().slice(0, 100)}`);
      });
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  });
});

/* ------------------------------ 25.18: logical CSS ------------------------------ */

const CSS_FILES = [
  ...["components/landing", "components/legal", "components/i18n"].flatMap((d) => walk(resolve(ROOT, d))),
  ...EXTRA_FILES.map((f) => resolve(ROOT, f)),
];

const PHYSICAL_RE =
  /^-?(?:m[lr]|p[lr]|left|right|inset-[xy]?-?(?:l|r)|scroll-m[lr]|scroll-p[lr])-|^text-(?:left|right)$|^rounded-(?:l|r|tl|tr|bl|br)(?:-|$)|^border-(?:l|r)(?:-|$)|^float-(?:left|right)$|^clear-(?:left|right)$/;

/** חריגים מתועדים: קובץ => אסימונים מותרים. */
const PHYSICAL_EXCEPTIONS: Record<string, string[]> = {
  // סמן הלשוניות נמדד ב-offsetLeft (הערת הקובץ 25.18).
  "components/landing/TreatmentCategoryTabs.tsx": ["left-0"],
};

function classTokens(code: string): string[] {
  const out: string[] = [];
  for (const raw of code.split(/[\s"'`{}<>=]+/)) {
    if (!raw) continue;
    // מסירים וריאנטים (md:, max-lg:, hover:) — רק החלק האחרון אחרי ':' שאינו בתוך סוגריים מרובעים.
    const base = raw.replace(/^(?:[^[\]:]*(?:\[[^\]]*\])?[^[\]:]*:)+/, "");
    out.push(base.replace(/^!/, ""));
  }
  return out;
}

describe("25.18 — no physical left/right utilities in landing/legal/i18n", () => {
  it("every token is logical (except documented exceptions)", () => {
    const offenders: string[] = [];
    for (const f of CSS_FILES) {
      const allowed = PHYSICAL_EXCEPTIONS[rel(f)] ?? [];
      const code = stripComments(readFileSync(f, "utf8"));
      for (const t of classTokens(code)) {
        if (PHYSICAL_RE.test(t) && !allowed.includes(t)) offenders.push(`${rel(f)}: ${t}`);
      }
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  });

  it("the documented exception is still the only physical use in TreatmentCategoryTabs", () => {
    const code = stripComments(readFileSync(resolve(ROOT, "components/landing/TreatmentCategoryTabs.tsx"), "utf8"));
    const physical = classTokens(code).filter((t) => PHYSICAL_RE.test(t));
    expect(new Set(physical)).toEqual(new Set(["left-0"]));
  });

  it("no inline physical styles (marginLeft/Right, paddingLeft/Right, textAlign left/right)", () => {
    const offenders: string[] = [];
    for (const f of CSS_FILES) {
      const code = stripComments(readFileSync(f, "utf8"));
      if (/\b(margin|padding|border)(Left|Right)\b|textAlign:\s*["'](left|right)["']|\b(left|right):\s*[\d"'`]/.test(code))
        offenders.push(rel(f));
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  });
});
