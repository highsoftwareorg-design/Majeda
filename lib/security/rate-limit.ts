/**
 * מגביל קצב בזיכרון התהליך (משימה 18.4). ללא טבלה/עמודה חדשות.
 *
 * מגבלה ידועה (best-effort בלבד): ב-Vercel serverless לכל מופע יש מונה נפרד,
 * ולכן ההגנה חלקית — מופע חדש או מופע שנזרק מאפס את המונה. למניעה מלאה נדרש
 * אחסון משותף (למשל Upstash/Vercel KV), שאינו בהיקף המשימה.
 */

export type RateLimiterOptions = {
  /** מספר הבקשות המותרות בתוך חלון אחד */
  limit: number;
  /** אורך החלון במילישניות */
  windowMs: number;
  /** תקרה למספר המפתחות בזיכרון (הגנה מפני גידול בלתי מוגבל) */
  maxKeys?: number;
};

export type RateLimiter = {
  /**
   * רושם בקשה למפתח (למשל IP) ומחזיר `true` אם המותרת, `false` אם חרגה.
   * הבקשה שחרגה נספרת גם היא (כך שהחסימה נמשכת עד סוף החלון).
   */
  hit(key: string): boolean;
};

export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const { limit, windowMs } = options;
  const maxKeys = options.maxKeys ?? 10_000;
  const windows = new Map<string, { count: number; windowStart: number }>();

  function prune(now: number) {
    for (const [key, entry] of windows) {
      if (now - entry.windowStart >= windowMs) windows.delete(key);
    }
    // אם עדיין אין מקום למפתח חדש, מפנים את המפתח הוותיק ביותר (סדר הכנסה של Map)
    while (windows.size >= maxKeys) {
      const oldest = windows.keys().next().value;
      if (oldest === undefined) break;
      windows.delete(oldest);
    }
  }

  return {
    hit(key: string): boolean {
      const now = Date.now();
      let entry = windows.get(key);

      if (!entry || now - entry.windowStart >= windowMs) {
        if (!entry) prune(now);
        entry = { count: 0, windowStart: now };
        windows.set(key, entry);
      }

      entry.count += 1;
      return entry.count <= limit;
    },
  };
}
