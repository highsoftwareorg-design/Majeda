/**
 * בדיקות לעמוד החתימה הציבורי /sign/[token] — משימה 18.3.
 *
 * בודק:
 * 1. metadata: noindex/nofollow/nocache, referrer no-referrer, כותרת ניטרלית (ללא שם לקוח/ה).
 * 2. dynamic = force-dynamic ו-revalidate = 0 (ללא מטמון).
 * 3. צמצום PII: השליפה מ-Prisma מבקשת רק firstName ו-birthDate (ללא lastName/phone).
 * 4. props לרכיב הטופס: שם פרטי בלבד, isMinor בוליאני; אין lastName/phone/birthDate/clientId.
 * 5. טוקן לא קיים → notFound.
 *
 * הרצה (PowerShell): `npx vitest run app/sign/__tests__/page.test.tsx`
 */

import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";

// מוק ל-Prisma — ללא DB אמיתי
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    signedConsent: {
      findUnique: vi.fn(),
    },
  },
}));

// מוק ל-notFound של Next (בריצה אמיתית הוא זורק)
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

// מוק לרכיב הטופס — לכידת ה-props שהעמוד מעביר לו
vi.mock("@/components/consent/SignConsentForm", () => ({
  SignConsentForm: vi.fn(() => null),
}));

import { prisma } from "@/lib/db/prisma";
import { SignConsentForm } from "@/components/consent/SignConsentForm";
import SigningPage, { metadata, dynamic, revalidate } from "@/app/sign/[token]/page";

const findUnique = prisma.signedConsent.findUnique as unknown as ReturnType<typeof vi.fn>;
const formMock = SignConsentForm as unknown as ReturnType<typeof vi.fn>;

function makeConsent(overrides: Record<string, unknown> = {}) {
  return {
    id: "consent-1",
    signedAt: null,
    signingTokenExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    template: {
      name: "טופס הסכמה כללי",
      isGeneral: true,
      fields: [
        { id: "cb-1", type: "checkbox", label: "קראתי והבנתי", required: true },
      ],
    },
    client: {
      firstName: "מרים",
      birthDate: new Date("1980-05-10T00:00:00.000Z"),
    },
    appointment: null,
    ...overrides,
  };
}

async function renderPage(token = "tok-123") {
  const element = await SigningPage({ params: Promise.resolve({ token }) });
  return render(element as React.ReactElement);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("/sign/[token] — metadata (18.3)", () => {
  it("מונע אינדוקס ומעקב (robots index/follow = false, nocache)", () => {
    expect(metadata.robots).toMatchObject({
      index: false,
      follow: false,
      nocache: true,
      googleBot: { index: false, follow: false },
    });
  });

  it("referrer = no-referrer", () => {
    expect(metadata.referrer).toBe("no-referrer");
  });

  it("כותרת ניטרלית בעברית ללא שם לקוח/ה", () => {
    expect(typeof metadata.title).toBe("string");
    expect(metadata.title).toBe("חתימה על טופס הסכמה");
    expect(String(metadata.title)).not.toContain("מרים");
  });

  it("ללא מטמון: dynamic = force-dynamic ו-revalidate = 0", () => {
    expect(dynamic).toBe("force-dynamic");
    expect(revalidate).toBe(0);
  });
});

describe("/sign/[token] — צמצום PII (18.3)", () => {
  it("שליפת Prisma מבקשת רק שם פרטי ותאריך לידה של הלקוח/ה", async () => {
    findUnique.mockResolvedValue(makeConsent());
    await renderPage("tok-abc");

    const args = findUnique.mock.calls[0][0] as {
      where: { signingToken: string };
      include: { client: { select: Record<string, boolean> } };
    };
    expect(args.where).toEqual({ signingToken: "tok-abc" });
    expect(args.include.client.select).toEqual({ firstName: true, birthDate: true });
    expect(args.include.client.select).not.toHaveProperty("lastName");
    expect(args.include.client.select).not.toHaveProperty("phone");
  });

  it("הרכיב מקבל clientFirstName בלבד, ללא שם משפחה/טלפון/תאריך לידה", async () => {
    findUnique.mockResolvedValue(makeConsent());
    await renderPage();

    expect(formMock).toHaveBeenCalledTimes(1);
    const props = formMock.mock.calls[0][0] as Record<string, unknown>;

    expect(props.clientFirstName).toBe("מרים");
    expect(props).not.toHaveProperty("clientName");
    expect(props).not.toHaveProperty("lastName");
    expect(props).not.toHaveProperty("phone");
    expect(props).not.toHaveProperty("birthDate");
    expect(props).not.toHaveProperty("clientId");
  });

  it("isMinor מועבר כבוליאני בלבד (בגיר/ה → false)", async () => {
    findUnique.mockResolvedValue(makeConsent());
    await renderPage();

    const props = formMock.mock.calls[0][0] as Record<string, unknown>;
    expect(props.isMinor).toBe(false);
  });

  it("isMinor מועבר כ-true לקטין/ה, בלי לחשוף את תאריך הלידה", async () => {
    findUnique.mockResolvedValue(
      makeConsent({ client: { firstName: "נועה", birthDate: new Date("2010-01-01T00:00:00.000Z") } })
    );
    await renderPage();

    const props = formMock.mock.calls[0][0] as Record<string, unknown>;
    expect(props.isMinor).toBe(true);
    expect(props.clientFirstName).toBe("נועה");
    expect(props).not.toHaveProperty("birthDate");
  });
});

describe("/sign/[token] — טוקן לא קיים", () => {
  it("קורא ל-notFound ואינו מרנדר את הטופס", async () => {
    findUnique.mockResolvedValue(null);
    await expect(
      SigningPage({ params: Promise.resolve({ token: "missing" }) })
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(formMock).not.toHaveBeenCalled();
  });
});
