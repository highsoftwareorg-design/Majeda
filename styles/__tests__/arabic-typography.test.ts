// @vitest-environment node
/**
 * משימה 25.4 (tester) — גופני ערבית וטיפוגרפיה: בדיקות מבנה על טקסט המקור/CSS.
 */
import fs from "fs";
import path from "path";
import { describe, it, expect } from "vitest";

const ROOT = path.resolve(__dirname, "..", "..");
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const css = read("styles", "tokens.css");
const layout = read("app", "layout.tsx");
const card = read("components", "landing", "TreatmentCard.tsx");
const dialog = read("components", "landing", "TreatmentDetailDialog.tsx");

/** מחזיר את גוף הבלוק (ללא הערות) לפי selector מדויק */
function blocks(selector: string): { body: string; index: number }[] {
  const out: { body: string; index: number }[] = [];
  const re = new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) out.push({ body: m[2], index: m.index });
  return out;
}

describe("25.4 CSS — html[lang=ar]", () => {
  const ar = blocks('html[lang="ar"]');

  it("קיים בלוק html[lang=\"ar\"] יחיד", () => {
    expect(ar).toHaveLength(1);
  });

  it("ממפה את --font-heading/--font-body לגופני הערבית", () => {
    expect(ar[0].body).toMatch(/--font-heading:\s*var\(--font-heading-ar\)/);
    expect(ar[0].body).toMatch(/--font-body:\s*var\(--font-body-ar\)/);
  });

  it("ריווח אותיות 0 לכל טוקני ה-tracking בערבית", () => {
    const names = [...ar[0].body.matchAll(/(--type-[a-z0-9-]*tracking[a-z-]*):\s*([^;]+);/g)];
    const map = Object.fromEntries(names.map((m) => [m[1], m[2].trim()]));
    for (const k of [
      "--type-display-tracking",
      "--type-h2-tracking",
      "--type-eyebrow-tracking",
      "--type-label-tracking",
      "--type-label-tracking-sm",
    ]) {
      expect(map[k], k).toBe("0");
    }
    expect(Object.values(map).every((v) => v === "0")).toBe(true);
  });

  it("בעברית (ברירת מחדל ב-:root) טוקני ה-label tracking נשארים מרווחים", () => {
    expect(css).toMatch(/--type-label-tracking:\s*0\.12em/);
    expect(css).toMatch(/--type-label-tracking-sm:\s*0\.08em/);
  });

  it("אין מיפוי גופן ערבי מחוץ ל-html[lang=\"ar\"] (he/admin)", () => {
    const refs = [...css.matchAll(/var\(--font-(heading|body)-ar\)/g)];
    expect(refs.length).toBe(2);
    // כל ההפניות נמצאות בתוך גוף בלוק ה-ar בלבד
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(ar[0].body, "");
    expect(stripped).not.toMatch(/--font-(heading|body)-ar/);
    expect(css).not.toMatch(/html\[lang=["']he["']\][^{]*\{[^}]*-ar/);
    expect(css).not.toMatch(/:root\s*\{[^}]*--font-(heading|body):\s*var\(--font-(heading|body)-ar\)/);
  });

  it("כלל 'גופן קריא' מופיע אחרי כלל ה-ar (דורס אותו באותה ספציפיות)", () => {
    const readable = blocks('html[data-a11y-font="readable"]');
    expect(readable).toHaveLength(1);
    expect(readable[0].index).toBeGreaterThan(ar[0].index);
    expect(readable[0].body).toMatch(/--font-heading:\s*var\(--font-body\)/);
  });

  it("'גופן קריא' אינו מושפע מ-lang (אין selector משולב שמוריד אותו)", () => {
    expect(css).not.toMatch(/html\[lang=["']ar["']\]\[data-a11y-font/);
  });
});

describe("25.4 layout — גופנים", () => {
  it("Amiri ו-IBM Plex Sans Arabic עם משתנים נכונים", () => {
    expect(layout).toMatch(/Amiri\(\{[^}]*variable:\s*"--font-heading-ar"/);
    expect(layout).toMatch(/IBM_Plex_Sans_Arabic\(\{[^}]*variable:\s*"--font-body-ar"/);
  });

  it("preload:false לשני גופני הערבית ולהם subset arabic", () => {
    for (const fn of ["Amiri", "IBM_Plex_Sans_Arabic"]) {
      const m = layout.match(new RegExp(`${fn}\\(\\{([^}]*)\\}\\)`, "s"));
      expect(m, fn).not.toBeNull();
      expect(m![1]).toMatch(/preload:\s*false/);
      expect(m![1]).toMatch(/subsets:\s*\[[^\]]*"arabic"/);
    }
  });

  it("הגופנים העבריים לא שונו (David Libre / Assistant, subset hebrew, עדיין preload ברירת מחדל)", () => {
    const d = layout.match(/David_Libre\(\{([^}]*)\}\)/)![1];
    const a = layout.match(/Assistant\(\{([^}]*)\}\)/)![1];
    expect(d).toMatch(/variable:\s*"--font-heading"/);
    expect(d).toMatch(/"hebrew"/);
    expect(d).not.toMatch(/preload:\s*false/);
    expect(a).toMatch(/variable:\s*"--font-body"/);
    expect(a).toMatch(/"hebrew"/);
    expect(a).not.toMatch(/preload:\s*false/);
  });

  it("משתני כל ארבעת הגופנים מוחלים על <html>, ו-lang/dir ברירת מחדל he/rtl", () => {
    for (const v of ["davidLibre", "assistant", "amiri", "ibmPlexSansArabic"]) {
      expect(layout).toContain(`\${${v}.variable}`);
    }
    expect(layout).toMatch(/lang="he"/);
    expect(layout).toMatch(/dir="rtl"/);
  });
});

describe("25.4 רכיבי נחיתה — tracking דרך טוקן", () => {
  it("אין tracking קבוע (em) ברכיבים", () => {
    for (const src of [card, dialog]) {
      expect(src).not.toMatch(/tracking-\[[^\]]*em\]/);
      expect(src).not.toMatch(/tracking-(wide|wider|widest)\b/);
    }
  });

  it("TreatmentCard משתמש ב-tracking-(--type-label-tracking)", () => {
    expect(card).toMatch(/tracking-\(--type-label-tracking\)/);
  });

  it("TreatmentDetailDialog משתמש בשני טוקני ה-label", () => {
    expect(dialog).toMatch(/tracking-\(--type-label-tracking\)/);
    expect(dialog).toMatch(/tracking-\(--type-label-tracking-sm\)/);
  });

  it("הטוקנים שהרכיבים מפנים אליהם מוגדרים ב-tokens.css", () => {
    for (const src of [card, dialog]) {
      for (const m of src.matchAll(/tracking-\((--[a-z0-9-]+)\)/g)) {
        expect(css).toMatch(new RegExp(`${m[1]}:\\s*[^;]+;`));
      }
    }
  });
});
