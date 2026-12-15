// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToString } from "react-dom/server";

const pathnameMock = vi.hoisted(() => ({ value: "/" as string | null }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathnameMock.value,
}));

import { AccessibilityWidget } from "@/components/accessibility/AccessibilityWidget";
import { ar } from "@/lib/i18n/ar";
import { he } from "@/lib/i18n/he";

/** משימה 25.17 — SSR (סביבת node, אין window): ברירת מחדל ערבית בנתיב ציבורי, עברית תמיד בלא-ציבורי. */

beforeEach(() => {
  pathnameMock.value = "/";
});

describe("AccessibilityWidget SSR", () => {
  it.each(["/", "/privacy", "/terms", "/accessibility"])("%s renders Arabic by default", (p) => {
    pathnameMock.value = p;
    const out = renderToString(<AccessibilityWidget />);
    expect(out).toContain(ar.widget.trigger.label);
    expect(out).not.toContain(he.widget.trigger.label);
  });

  it.each(["/dashboard", "/login", "/sign/x"])("%s renders Hebrew (never Arabic)", (p) => {
    pathnameMock.value = p;
    const out = renderToString(<AccessibilityWidget />);
    expect(out).toContain(he.widget.trigger.label);
    expect(out).not.toContain(ar.widget.trigger.label);
  });
});
