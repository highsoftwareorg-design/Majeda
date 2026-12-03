/**
 * @vitest-environment node
 *
 * בדיקות יחידה ל-saveConsentPdf — משימה 18.6 (תמיד מפתח R2 גולמי).
 *
 * כל התלויות ממוקות: Prisma, generateConsentPdf ולקוח R2 (אין רשת, אין PutObject אמיתי).
 *
 * בודק:
 * 1. CLOUDFLARE_R2_PUBLIC_URL מוגדר → pdfStorageKey נשמר כמפתח גולמי, לא כ-URL, והערך המוחזר הוא המפתח.
 * 2. ללא CLOUDFLARE_R2_PUBLIC_URL → אותו מפתח גולמי.
 * 3. העלאה ל-R2 נעשית עם המפתח הגולמי ו-Bucket מתוך קונפיגורציה.
 * 4. ללא R2 (מצב פיתוח) → 'mock-storage-key', בלי עדכון DB ובלי העלאה.
 * 5. consent לא נמצא לאחר יצירת PDF → זריקת שגיאה, בלי עדכון DB.
 *
 * הרצה: powershell.exe -NoProfile -Command "npx vitest run lib/consent/__tests__/storage.test.ts; exit $LASTEXITCODE"
 */

import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const { mockFindUnique, mockUpdate, mockSend, mockGetR2Client, mockGenerate } = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
  mockUpdate: vi.fn(),
  mockSend: vi.fn(),
  mockGetR2Client: vi.fn(),
  mockGenerate: vi.fn(),
}));

vi.mock('@/lib/db/prisma', () => ({
  prisma: {
    signedConsent: {
      findUnique: mockFindUnique,
      update: mockUpdate,
    },
  },
}));

vi.mock('../r2', () => ({
  getR2Client: mockGetR2Client,
  getR2Bucket: () => 'majeda-files',
}));

vi.mock('../pdf', () => ({
  generateConsentPdf: mockGenerate,
}));

vi.mock('@aws-sdk/client-s3', () => ({
  PutObjectCommand: class {
    constructor(public input: Record<string, unknown>) {}
  },
}));

import { saveConsentPdf } from '../storage';

const CONSENT_ID = 'sc-1';
const CLIENT_ID = 'client-1';
const RAW_KEY = `consents/${CLIENT_ID}/${CONSENT_ID}.pdf`;

describe('saveConsentPdf (משימה 18.6)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    mockGenerate.mockResolvedValue(Buffer.from('%PDF-1.4 fake'));
    mockFindUnique.mockResolvedValue({ clientId: CLIENT_ID });
    mockUpdate.mockResolvedValue({});
    mockSend.mockResolvedValue({});
    mockGetR2Client.mockReturnValue({ send: mockSend });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('CLOUDFLARE_R2_PUBLIC_URL מוגדר → נשמר ונוחזר המפתח הגולמי בלבד (לא URL)', async () => {
    vi.stubEnv('CLOUDFLARE_R2_PUBLIC_URL', 'https://files.example.com/');

    const result = await saveConsentPdf(CONSENT_ID);

    expect(result).toBe(RAW_KEY);
    expect(mockUpdate).toHaveBeenCalledOnce();
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: CONSENT_ID },
      data: { pdfStorageKey: RAW_KEY },
    });
    const stored = (mockUpdate.mock.calls[0][0] as { data: { pdfStorageKey: string } }).data
      .pdfStorageKey;
    expect(stored.startsWith('http')).toBe(false);
    expect(stored).not.toContain('files.example.com');
  });

  it('ללא CLOUDFLARE_R2_PUBLIC_URL → אותו מפתח גולמי', async () => {
    vi.stubEnv('CLOUDFLARE_R2_PUBLIC_URL', '');

    const result = await saveConsentPdf(CONSENT_ID);

    expect(result).toBe(RAW_KEY);
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: CONSENT_ID },
      data: { pdfStorageKey: RAW_KEY },
    });
  });

  it('העלאה ל-R2 נעשית עם המפתח הגולמי ו-Bucket מהקונפיגורציה', async () => {
    vi.stubEnv('CLOUDFLARE_R2_PUBLIC_URL', 'https://files.example.com');

    await saveConsentPdf(CONSENT_ID);

    expect(mockSend).toHaveBeenCalledOnce();
    const command = mockSend.mock.calls[0][0] as { input: Record<string, unknown> };
    expect(command.input.Key).toBe(RAW_KEY);
    expect(command.input.Bucket).toBe('majeda-files');
    expect(command.input.ContentType).toBe('application/pdf');
  });

  it('ללא R2 (מצב פיתוח) → mock-storage-key, בלי העלאה ובלי עדכון DB', async () => {
    mockGetR2Client.mockReturnValue(null);

    const result = await saveConsentPdf(CONSENT_ID);

    expect(result).toBe('mock-storage-key');
    expect(mockSend).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('SignedConsent שנעלם לאחר יצירת ה-PDF → זורק שגיאה בלי עדכון DB', async () => {
    mockFindUnique.mockResolvedValue(null);

    await expect(saveConsentPdf(CONSENT_ID)).rejects.toThrow(
      `SignedConsent not found: ${CONSENT_ID}`
    );
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
