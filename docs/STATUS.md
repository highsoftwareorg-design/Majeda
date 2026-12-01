# STATUS — מצב העבודה והעברת מקל בין סשנים

> קובץ זה הוא נקודת הכניסה לכל סשן חדש (מחשב אחר, Claude Desktop, ענן). קראו אותו לפני כל עבודה.
> עודכן לאחרונה: 2026-12-01. אין בקובץ סודות או נתוני לקוחות, ואין להוסיף.
> מקור האמת למשימות נשאר `PLAN.md`. לא לקרוא אותו כולו, רק עם Grep או offset/limit.

## איפה אנחנו

- **פרודקשן** (https://www.majida-beauty.online, פרויקט Vercel `majida-beaute`): מריץ את הקוד עד הקומיט `b32bba5`. WhatsApp במצב mock. אין שליחה אמיתית.
- **סעיף 14 (תבניות WhatsApp מאושרות, PLAN §14)**: הקוד נכתב ועובר בדיקות מול mocks בלבד (tsc נקי, 1755 בדיקות עברו). הקוד נמצא בענף **`wip/whatsapp-templates`** (לא ב-`main`). לעבוד מהענף הזה, ולמזג ל-`main` רק אחרי הפעלה מוצלחת.
- **מיגרציית DB של סעיף 14 כבר הורצה בפרודקשן** (2026-12-01, 8 עמודות נוספו ואומתו ב-Neon; DB משותף ללוקאל ולפרודקשן). היא תואמת לאחור, והקוד הישן ממשיך לעבוד.
- **מייל יומי לאדמין (FR-FU-07) לא ממומש:** `lib/followups/email.ts` רק כותב ל-console. נדרש מזהה ספק מייל (Resend/SendGrid), `EMAIL_PROVIDER_API_KEY`, `EMAIL_FROM_ADDRESS`, `ADMIN_EMAIL`.
- **הגדרות Twilio Console:** ה-webhook ו-status callback של השולח `+972559223456` הוגדרו ל-`https://www.majida-beauty.online/api/whatsapp/webhook` (2026-12-01, ללא Messaging Service).
- **לא בוצע ואסור לבצע ללא אישור מפורש של הבעלים**: מיגרציית DB, הגשת תבניות ל-Meta, משתני Twilio ב-Vercel, פריסה, הודעת בדיקה אמיתית.

## מה נותר לסגירת סעיף 14 (PLAN 14.9), בסדר הזה

1. קומיט ודחיפה של קוד סעיף 14. **זהירות:** אם ל-Vercel מחובר חיבור Git, דחיפה ל-main עלולה לפרוס אוטומטית לפני המיגרציה. אם יש ספק, לדחוף לענף נפרד.
2. ~~הרצת המיגרציה על DB הפרודקשן~~ **בוצע** (2026-12-01).
3. משתני סביבה בפרודקשן (בלי להדפיס ערכים): `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `WHATSAPP_MODE=real`, `TWILIO_WEBHOOK_URL=https://www.majida-beauty.online/api/whatsapp/webhook`, `CLINIC_ADDRESS`.
4. יצירת 4 התבניות והגשתן ל-Meta: `npx tsx scripts/whatsapp-templates.ts create`, אחר כך `submit <name> --confirm-submit`, אחר כך `sync`. אישור Meta יכול לקחת שעות עד ימים.
5. הבעלים מגדיר בקונסולת Twilio את ה-webhook ואת status-callback לכתובת שבסעיף 3.
6. הבעלים מריץ `vercel --prod --yes` בטרמינל שלו (ה-classifier חוסם זאת מהסוכן). הפריסה גם מיישמת את שינוי הדומיין.
7. smoke test, והודעת בדיקה אחת בלבד לטלפון הבדיקה של הבעלים, באישורו. לאחר מכן להחליף `WHATSAPP_MODE` ל-real.

## החלטות פתוחות של הבעלים

- **cron:** `vercel.json` מריץ `0 6 * * *` (יומי), אבל חלונות התזכורת הם ±10 דקות. נדרש Vercel Pro (כל 5 דקות) או cron חיצוני שקורא ל-`/api/cron/run` עם `CRON_SECRET`.
- תבניות נוספות: קישור חתימת הסכמה (`consent_signing_link`, כרגע טקסט חופשי ב-`app/api/consent-tokens/route.ts`) ואישור תור (`appointment_confirmation`).
- נעילת עריכת תבנית מאושרת בצד שרת (409) ב-`PATCH /api/whatsapp/templates/:id`.
- הסרת לוג מספרי טלפון ב-`lib/whatsapp/mock.ts`.
- PLAN 2.24.1 (גופן כותרות: David Libre מול Frank Ruhl Libre), 2.24.4 (תמונות אמיתיות מהקליניקה), 11.8 (ייבוא לקוחות מ-Excel).

## נוסחי התבניות הסופיים (מאושרים על ידי הבעלים, ניסוח נשי)

1. `appointment_reminder_24h` (UTILITY, כפתורים "מאשרת" | "צריכה לשנות")
2. `appointment_reminder_3h` (UTILITY, ללא כפתורים)
3. `post_treatment_followup` (UTILITY, תזכורת מעקב, ללא כפתורים)
4. `promo_general` (MARKETING, כפתור "הסרה")

הנוסח המלא ב-`lib/whatsapp/template-definitions.ts` וב-`docs/whatsapp-templates.md`.

## כללי עבודה שחשוב להכיר

- הממשק כולו בעברית, RTL, מותאם נייד (skill `hebrew-ui`).
- vitest בכלי Bash לבדו נכשל ("failed to find the runner"). להריץ דרך PowerShell: `powershell.exe -NoProfile -Command "npx vitest run <path>; exit $LASTEXITCODE"`. לא לשנות גרסאות vitest/vite. סוויטה מלאה אמינה רק ברקע.
- כל route.ts שאינו ציבורי חייב `await auth()` (בדיקה קבועה ב-`app/api/__tests__/auth-coverage.test.ts`). נתיבים ציבוריים ב-`lib/auth/public-paths.ts`.
- עבודה אחרי תגובה ב-Vercel חייבת `after()` של Next.
- משתני `NEXT_PUBLIC_*` נקבעים בזמן build, ולכן שינוי דורש פריסה מחדש.
- פריסה לפרודקשן מריץ הבעלים בלבד.

## בעיות ידועות שאינן חוסמות

אזהרת הצבת middleware→proxy של Next 16, עמודי פיתוח ציבוריים (`/test-logo`, `/test-shadcn`, `/test-tokens`), ESLint שבור (`eslint-config-next/core-web-vitals`), `CLOUDFLARE_R2_TOKEN` ו-`@vercel/blob` שאינם בשימוש, `tsx` אינו תלות מוצהרת.

## איך לעדכן קובץ זה

בסוף כל סשן משמעותי: לעדכן את התאריך ואת הסעיפים "איפה אנחנו" ו"מה נותר", ולקמט את השינוי.
