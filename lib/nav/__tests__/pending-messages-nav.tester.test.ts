/**
 * Task 21.10 — ניווט והגנה: פריט בתפריט, matcher של ה-middleware (שני הערכים), public-paths, התנהגות ללא session.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockGetToken } = vi.hoisted(() => ({ mockGetToken: vi.fn() }));
vi.mock("next-auth/jwt", () => ({ getToken: mockGetToken }));

import fs from "fs";
import path from "path";
import { NextRequest } from "next/server";
import { adminNavItems, isAdminNavItemActive } from "@/lib/nav/adminNav";
import middleware, { config } from "@/middleware";
import { isApiPath, isPublicApiPath } from "@/lib/auth/public-paths";

beforeEach(() => {
  mockGetToken.mockReset();
});

describe("adminNav — הודעות ממתינות", () => {
  it("הפריט קיים עם label, href ואייקון, מיד אחרי 'משימות'", () => {
    const idx = adminNavItems.findIndex((i) => i.href === "/pending-messages");
    expect(idx).toBeGreaterThan(-1);
    expect(adminNavItems[idx].label).toBe("הודעות ממתינות");
    expect(adminNavItems[idx].icon).toBeTruthy();
    expect(adminNavItems[idx - 1].label).toBe("משימות");
    expect(adminNavItems[idx - 1].href).toBe("/tasks");
  });

  it("פעיל על הנתיב ותת-נתיב, לא על /pending-messages-x או /tasks", () => {
    const href = "/pending-messages";
    expect(isAdminNavItemActive(href, "/pending-messages")).toBe(true);
    expect(isAdminNavItemActive(href, "/pending-messages/x")).toBe(true);
    expect(isAdminNavItemActive(href, "/pending-messages-x")).toBe(false);
    expect(isAdminNavItemActive(href, "/tasks")).toBe(false);
  });

  it("אין href כפול בניווט", () => {
    const hrefs = adminNavItems.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});

describe("middleware matcher — /pending-messages", () => {
  it("מכיל את שני הערכים: '/pending-messages' ו-'/pending-messages/:path*'", () => {
    expect(config.matcher).toContain("/pending-messages");
    expect(config.matcher).toContain("/pending-messages/:path*");
  });

  it("כל הנתיבים המוגנים האחרים עדיין ב-matcher (אין נסיגה)", () => {
    for (const p of ["/api/:path*", "/dashboard", "/clients", "/calendar", "/settings", "/tasks", "/campaigns", "/treatments", "/consent-templates"]) {
      expect(config.matcher).toContain(p);
    }
  });

  it("כל פריט בתפריט האדמין מכוסה ב-matcher (guard כללי)", () => {
    for (const item of adminNavItems) {
      expect(config.matcher, `חסר matcher עבור ${item.href}`).toContain(item.href);
      expect(config.matcher).toContain(`${item.href}/:path*`);
    }
  });

  it("ללא session: דף → הפניה ל-/login עם callbackUrl; API → 401 JSON", async () => {
    mockGetToken.mockResolvedValue(null);
    const page = await middleware(new NextRequest("http://localhost/pending-messages"));
    expect(page.status).toBe(307);
    const loc = new URL(page.headers.get("location")!);
    expect(loc.pathname).toBe("/login");
    expect(loc.searchParams.get("callbackUrl")).toBe("/pending-messages");

    for (const apiPath of ["/api/pending-messages", "/api/pending-messages/cancel", "/api/pending-messages/restore", "/api/pending-messages/canceled"]) {
      const res = await middleware(new NextRequest(`http://localhost${apiPath}`));
      expect(res.status, apiPath).toBe(401);
    }
  });

  it("עם session → עובר", async () => {
    mockGetToken.mockResolvedValue({ sub: "u1" });
    const res = await middleware(new NextRequest("http://localhost/pending-messages"));
    expect(res.headers.get("location")).toBeNull();
    expect(res.status).toBe(200);
  });
});

describe("public-paths — הנתיבים אינם ציבוריים", () => {
  it.each([
    "/api/pending-messages",
    "/api/pending-messages/cancel",
    "/api/pending-messages/restore",
    "/api/pending-messages/canceled",
  ])("%s הוא API וגם לא ציבורי", (p) => {
    expect(isApiPath(p)).toBe(true);
    expect(isPublicApiPath(p)).toBe(false);
  });

  it("הקובץ public-paths.ts לא מזכיר pending-messages", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../auth/public-paths.ts"), "utf8");
    expect(src).not.toMatch(/pending-messages/);
  });
});

describe("auth-coverage guard — נתיבי pending-messages", () => {
  const apiDir = path.resolve(__dirname, "../../../app/api/pending-messages");
  const routes = ["route.ts", "cancel/route.ts", "restore/route.ts", "canceled/route.ts"];

  it.each(routes)("%s קורא await auth() ומייבא auth", (rel) => {
    const src = fs.readFileSync(path.join(apiDir, rel), "utf8");
    expect(src).toMatch(/import\s*\{\s*auth\s*\}\s*from\s*["']@\/lib\/auth\/auth["']/);
    const handlers = [...src.matchAll(/export\s+(?:async\s+function|function|const)\s+(GET|POST|PATCH|PUT|DELETE)\b/g)];
    expect(handlers.length).toBeGreaterThan(0);
    expect(src.split("await auth()").length - 1).toBeGreaterThanOrEqual(handlers.length);
  });

  it("ה-auth() מופיע לפני כל גישה ל-DB/לוגיקה (ה-handler הראשון קורא auth כפקודה ראשונה)", () => {
    for (const rel of routes) {
      const src = fs.readFileSync(path.join(apiDir, rel), "utf8");
      const handlerIdx = src.search(/export\s+async\s+function\s+(GET|POST)/);
      const authIdx = src.indexOf("await auth()", handlerIdx);
      expect(authIdx, rel).toBeGreaterThan(handlerIdx);
      const beforeAuth = src.slice(handlerIdx, authIdx);
      expect(beforeAuth, rel).not.toMatch(/prisma|restore|cancel[A-Z]|getPending|getCanceled/);
    }
  });
});
