/**
 * בדיקות יחידה ל-deriveR2Key — משימה 18.6 (גזירת מפתח R2 מ-pdfStorageKey).
 *
 * פונקציה טהורה: אין I/O, אין DB, אין רשת.
 */

import { describe, it, expect } from 'vitest';
import { deriveR2Key } from '../r2-key';

describe('deriveR2Key (משימה 18.6)', () => {
  it('מפתח גולמי מוחזר כמו שהוא', () => {
    expect(deriveR2Key('consents/client-1/sc-1.pdf')).toBe('consents/client-1/sc-1.pdf');
  });

  it('מפתח גולמי עם רווחים בקצוות נחתך', () => {
    expect(deriveR2Key('  consents/client-1/sc-1.pdf  ')).toBe('consents/client-1/sc-1.pdf');
  });

  it('URL עם קידומת ציבורית (בלי סלאש סופי ב-env) → מפתח', () => {
    expect(
      deriveR2Key(
        'https://files.example.com/consents/client-1/sc-1.pdf',
        'https://files.example.com'
      )
    ).toBe('consents/client-1/sc-1.pdf');
  });

  it('קידומת ציבורית עם סלאש סופי ב-env → מפתח', () => {
    expect(
      deriveR2Key(
        'https://files.example.com/consents/client-1/sc-1.pdf',
        'https://files.example.com/'
      )
    ).toBe('consents/client-1/sc-1.pdf');
  });

  it('קידומת ציבורית עם נתיב (base/path) → מפתח', () => {
    expect(
      deriveR2Key(
        'https://files.example.com/base/consents/client-1/sc-1.pdf',
        'https://files.example.com/base'
      )
    ).toBe('consents/client-1/sc-1.pdf');
  });

  it('URL עם דומיין אחר ו-pathname /consents/... → מפתח (ללא קידומת)', () => {
    expect(deriveR2Key('https://other.example.org/consents/client-1/sc-1.pdf')).toBe(
      'consents/client-1/sc-1.pdf'
    );
  });

  it('URL עם קידומת ציבורית שאינה תואמת → נגזר מ-pathname', () => {
    expect(
      deriveR2Key(
        'https://other.example.org/consents/client-1/sc-1.pdf',
        'https://files.example.com'
      )
    ).toBe('consents/client-1/sc-1.pdf');
  });

  it('מפתח מקודד (%20 וכו\') מפוענח', () => {
    expect(deriveR2Key('https://cdn.example.com/consents/client%201/sc-1.pdf')).toBe(
      'consents/client 1/sc-1.pdf'
    );
  });

  it('סכמה באותיות גדולות (HTTPS://) מזוהה כ-URL', () => {
    expect(deriveR2Key('HTTPS://cdn.example.com/consents/client-1/sc-1.pdf')).toBe(
      'consents/client-1/sc-1.pdf'
    );
  });

  it('מעבר תיקיות (..) בנתיב גולמי → null', () => {
    expect(deriveR2Key('consents/../secret.pdf')).toBeNull();
  });

  it('מעבר תיקיות מקודד (%2e%2e) ב-URL → null', () => {
    expect(deriveR2Key('https://cdn.example.com/consents/%2e%2e/secret.pdf')).toBeNull();
  });

  it('backslash בנתיב → null', () => {
    expect(deriveR2Key('consents\\client-1\\sc-1.pdf')).toBeNull();
  });

  it('תו בקרה בנתיב → null', () => {
    expect(deriveR2Key('consents/client-1/sc-1\u0007.pdf')).toBeNull();
  });

  it('URL בלי consents/ בנתיב → null', () => {
    expect(deriveR2Key('https://cdn.example.com/files/other.pdf')).toBeNull();
  });

  it('מפתח שאינו מתחיל ב-consents/ → null', () => {
    expect(deriveR2Key('files/client-1/sc-1.pdf')).toBeNull();
  });

  it('מחרוזת ריקה / רווחים בלבד → null', () => {
    expect(deriveR2Key('')).toBeNull();
    expect(deriveR2Key('   ')).toBeNull();
  });

  it('javascript: → null', () => {
    expect(deriveR2Key('javascript:alert(1)')).toBeNull();
  });

  it('file: → null', () => {
    expect(deriveR2Key('file:///consents/client-1/sc-1.pdf')).toBeNull();
  });

  it('mock-storage-key → null (אינו מפתח של PDF חתום)', () => {
    expect(deriveR2Key('mock-storage-key')).toBeNull();
  });

  it('URL עם רצף אחוז פגום → null (בלי לזרוק)', () => {
    expect(deriveR2Key('https://cdn.example.com/consents/%E0%A4%A.pdf')).toBeNull();
  });

  it('ערך שאינו מחרוזת → null', () => {
    expect(deriveR2Key(null as unknown as string)).toBeNull();
    expect(deriveR2Key(123 as unknown as string)).toBeNull();
  });
});
