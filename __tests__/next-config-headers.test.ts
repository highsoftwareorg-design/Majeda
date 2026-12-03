import { describe, it, expect } from "vitest";
import nextConfig from "../next.config";

type HeaderEntry = { key: string; value: string };
type HeaderRule = { source: string; headers: HeaderEntry[] };

async function loadRules(): Promise<HeaderRule[]> {
  expect(typeof nextConfig.headers).toBe("function");
  return (await nextConfig.headers!()) as HeaderRule[];
}

function rulesFor(rules: HeaderRule[], source: string): HeaderRule[] {
  return rules.filter((r) => r.source === source);
}

function valueOf(headers: HeaderEntry[], key: string): string | undefined {
  // שמות כותרות HTTP אינם תלויי רישיות
  const found = headers.filter((h) => h.key.toLowerCase() === key.toLowerCase());
  return found.length ? found[found.length - 1].value : undefined;
}

describe("next.config headers (PLAN §18.9)", () => {
  it("שומר את ההגדרות הקיימות ללא שינוי", () => {
    expect(nextConfig.agentRules).toBe(false);
    expect(nextConfig.turbopack).toBeDefined();
  });

  describe("כותרות כלליות לכל הנתיבים", () => {
    it("מגדיר כלל /:path* עם ארבעת הכותרים הכלליים בערכים המדויקים", async () => {
      const rules = await loadRules();
      const general = rulesFor(rules, "/:path*");
      expect(general).toHaveLength(1);

      const h = general[0].headers;
      expect(valueOf(h, "X-Content-Type-Options")).toBe("nosniff");
      expect(valueOf(h, "X-Frame-Options")).toBe("DENY");
      expect(valueOf(h, "Referrer-Policy")).toBe("strict-origin-when-cross-origin");
      expect(valueOf(h, "Permissions-Policy")).toBe(
        "camera=(), microphone=(), geolocation=()",
      );
    });

    it("Permissions-Policy כולל camera, microphone ו-geolocation ריקים", async () => {
      const rules = await loadRules();
      const pp = valueOf(rulesFor(rules, "/:path*")[0].headers, "Permissions-Policy") ?? "";
      expect(pp).toContain("camera=()");
      expect(pp).toContain("microphone=()");
      expect(pp).toContain("geolocation=()");
    });

    it("אין Content-Security-Policy חוסמת בשום כלל", async () => {
      const rules = await loadRules();
      for (const rule of rules) {
        for (const h of rule.headers) {
          expect(h.key.toLowerCase()).not.toBe("content-security-policy");
        }
      }
    });

    it("אין HSTS בקוד (Vercel מטפל ב-HTTPS)", async () => {
      const rules = await loadRules();
      for (const rule of rules) {
        for (const h of rule.headers) {
          expect(h.key.toLowerCase()).not.toBe("strict-transport-security");
        }
      }
    });
  });

  describe("נתיבי חתימה", () => {
    it.each(["/sign/:path*", "/api/sign/:path*"])(
      "%s כולל Cache-Control no-store, X-Robots-Tag ו-Referrer-Policy no-referrer",
      async (source) => {
        const rules = await loadRules();
        const matched = rulesFor(rules, source);
        expect(matched).toHaveLength(1);

        const h = matched[0].headers;
        expect(valueOf(h, "Cache-Control")).toBe("no-store");
        expect(valueOf(h, "X-Robots-Tag")).toBe("noindex, nofollow, noarchive");
        expect(valueOf(h, "Referrer-Policy")).toBe("no-referrer");
      },
    );

    it("כלל חתימה מוגדר אחרי הכלל הכללי, כדי שהערך הספציפי ינצח ב-Next", async () => {
      const rules = await loadRules();
      const generalIndex = rules.findIndex((r) => r.source === "/:path*");
      const signIndex = rules.findIndex((r) => r.source === "/sign/:path*");
      const apiSignIndex = rules.findIndex((r) => r.source === "/api/sign/:path*");

      expect(generalIndex).toBeGreaterThanOrEqual(0);
      expect(signIndex).toBeGreaterThan(generalIndex);
      expect(apiSignIndex).toBeGreaterThan(generalIndex);
    });

    it("נתיבי חתימה אינם מגדירים Content-Security-Policy", async () => {
      const rules = await loadRules();
      for (const source of ["/sign/:path*", "/api/sign/:path*"]) {
        for (const h of rulesFor(rules, source)[0].headers) {
          expect(h.key.toLowerCase()).not.toBe("content-security-policy");
        }
      }
    });
  });

  it("אין כותרת CSP בכלל (לא חוסמת ולא Report-Only)", async () => {
    const rules = await loadRules();
    const keys = rules.flatMap((r) => r.headers.map((h) => h.key.toLowerCase()));
    expect(keys).not.toContain("content-security-policy");
    expect(keys).not.toContain("content-security-policy-report-only");
  });
});
