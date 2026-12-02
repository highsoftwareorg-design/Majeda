# STATUS — מצב העבודה והעברת מקל בין סשנים

> קובץ זה הוא נקודת הכניסה לכל סשן חדש (מחשב אחר, Claude Desktop, ענן). קראו אותו לפני כל עבודה.
> עודכן לאחרונה: 2026-12-02 (§17 — תיקוני שליחה, קוד בלבד; ללא פריסה). אין בקובץ סודות או נתוני לקוחות, ואין להוסיף.
> מקור האמת למשימות נשאר `PLAN.md`. לא לקרוא אותו כולו, רק עם Grep או offset/limit.

## איפה אנחנו

- **פרודקשן** (https://www.majida-beauty.online, פרויקט Vercel `majida-beaute`): WhatsApp במצב mock (`WHATSAPP_MODE` לא מוגדר). אין שליחה אמיתית. הבעלים פרסה ב-2026-12-01 כמה פעמים מהתיקייה המקומית (`vercel --prod`), כך שהפריסה האחרונה כוללת קוד מסעיף 14 שנכתב לפני הקומיט האחרון. **נדרשת פריסה אחרונה נקייה מהענף `wip/whatsapp-templates` אחרי אישור Meta.**
- **תבניות WhatsApp: 7 תבניות נוצרו ב-Twilio והוגשו ל-Meta ב-2026-12-02 (סטטוס PENDING)**: appointment_reminder_24h, appointment_reminder_3h, post_treatment_followup, promo_general, admin_daily_followups, consent_signing_link, appointment_confirmation. הבעלים אישרה את הנוסחים וההגשה. לבדוק סטטוס: `set -a; . ./.env.local; set +a; npx tsx scripts/whatsapp-templates.ts sync`. סיכון ידוע: Meta עשויה לדחות או לסווג מחדש תבניות עם URL בתוך משתנה (consent_signing_link, כתובת עם Waze בתבניות התזכורת). תבנית שנדחתה לא נערכת, מגישים נוסח חדש בשם `_v2`.
- **משתני Twilio בפרודקשן (Vercel) נוספו** ב-2026-12-01: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM, TWILIO_WEBHOOK_URL, CLINIC_ADDRESS. **`WHATSAPP_MODE=real` עדיין לא הוגדר**, ויוגדר רק אחרי אישור Meta והודעת בדיקה.
- **cron-job.org:** הבעלים הגדירה job עם `CRON_SECRET` חדש וקיבלה 200. מדריך ב-`docs/cron-setup.md`.
- **סעיף 14 (תבניות WhatsApp מאושרות, PLAN §14)**: הקוד נכתב ועובר בדיקות מול mocks בלבד (tsc נקי, 2159 בדיקות עברו; מלא: 173 קבצים עברו / 8 דולגו, 22 בדיקות דולגו, 0 נכשלו). הקוד נמצא בענף **`wip/whatsapp-templates`** (לא ב-`main`). לעבוד מהענף הזה, ולמזג ל-`main` רק אחרי הפעלה מוצלחת.
- **מיגרציית DB של סעיף 14 כבר הורצה בפרודקשן** (2026-12-01, 8 עמודות נוספו ואומתו ב-Neon; DB משותף ללוקאל ולפרודקשן). היא תואמת לאחור, והקוד הישן ממשיך לעבוד.
- **התזכורת היומית לבעלים (FR-FU-07) נשלחת ב-WhatsApp דרך תבנית `admin_daily_followups`; אין מייל.** (PLAN §15; מודול המייל נמחק ב-15.6.) הנמען הוא מספר המרפאה מ-`CLINIC_WHATSAPP_URL` (`+972507880006`), או `ADMIN_REMINDER_PHONE` (E.164, עקיפה אופציונלית בפרודקשן). **לא** משתמשים ב-`ADMIN_PHONE` (זה מספר בדיקות קמפיין בלבד). התבנית הוגשה ל-Meta ב-2026-12-02 וממתינה לאישור (PENDING). ההודעה נשלחת רק כשמספר המשימות הפתוחות > 0.
- **§17 — תיקוני שליחה (PLAN 17.1–17.9, הושלמו; 17.9 אומת ב-vitest מלא: 2159 עברו, 0 נכשלו; tsc נקי):** בוצע בענף `wip/whatsapp-templates` בלבד, מול mocks; **לא נפרס, לא הורצה מיגרציה, לא נשלחה הודעה אמיתית, `WHATSAPP_MODE` לא שונה.**
  - **תזכורות 24h/3h:** חלון בסיס ±30 דקות (במקום ±10), עם catch-up: תזכורת שהמועד הנומינלי שלה נפל בשעות שקט/שבת נשלחת במועד המותר הראשון, ועד ה-cutoff (3h: שעה לפני; 24h: 12 שעות לפני). תור שנקבע אחרי הגבול העליון של החלון לא מקבל catch-up (לאישור הבעלים, ראו Notes §17).
  - **אישור תור (17.5):** שלב cron נפרד (`lib/whatsapp/confirmations.ts`) שולח אישורי תור ממתינים (PENDING עד 24 שעות) מחוץ לשעות שקט/שבת; אישור שפג או של תור שבוטל/התחיל נסגר כ-`FAILED` עם `errorCode` ייעודי. השליחה ביצירת תור עברה ל-`after()`.
  - **תזכורת הבעלים:** נשלחת רק מ-08:00 ולא בשבת (שישי 18:00 עד שבת 23:00 = שבת, קירוב קיים).
  - **תקרת 3 כשלונות (17.7):** לתור/מעקב/תבנית נשמרות עד 3 שורות `FAILED`, ואז לא מנסים שוב (כולל כתובת מרפאה חסרה). סוג `duplicate_run`, `appointment_not_eligible`, `confirmation_expired` לא נספרים. **התאוששות אחרי אישור תבנית = ידנית.**
  - **מצב mock (17.8):** לא צורך עבודה: בלי claim, בלי חותמת נשלח, בלי FAILED ובלי תקרה; שורת MOCK אחת לתור/תבנית ליומן בלבד. לוג mock ללא גוף הודעה וללא טלפון. ב-real מתעלמים משורות MOCK (מעבר mock→real לא חוסם).
  - **Webhook (17.3):** תור "הקרוב" (לא "הראשון"), נרמול טקסט הסרה/אישור (כולל "הסר אותי"), עדכוני סטטוס מונוטוניים ו-`ErrorCode` של Twilio.
  - **consent-tokens (17.2):** ללא כתובת אפליקציה (`NEXT_PUBLIC_APP_URL` / `NEXT_PUBLIC_SITE_URL`) הבקשה נכשלת; אין fallback ל-localhost.
  - **הפתוח לבעלים (§17 Notes):** שמירת `to` ב-`Message.content` במצב mock; מירוץ שארית בין יצירת אישור לבין cron (הגנה: גיל מינימלי 5 דקות); סגירת מירוץ במעקבים דורשת מיגרציית unique (§16.7, לא בוצעה). **לפני הפעלת `real`:** לבדוק מעקבים ואישורים ממתינים שנצברו במצב mock, ולוודא שתבניות 6–7 מאושרות.
- **הגדרות Twilio Console:** ה-webhook ו-status callback של השולח `+972559223456` הוגדרו ל-`https://www.majida-beauty.online/api/whatsapp/webhook` (2026-12-01, ללא Messaging Service).
- **לא בוצע ואסור לבצע ללא אישור מפורש של הבעלים**: `WHATSAPP_MODE=real`, הודעת בדיקה אמיתית, פריסה לפרודקשן (מריצה הבעלים בלבד), מיגרציות נוספות.

## מה נותר לסגירת סעיף 14 (PLAN 14.9), בסדר הזה

1. קומיט ודחיפה של קוד סעיף 14. **זהירות:** אם ל-Vercel מחובר חיבור Git, דחיפה ל-main עלולה לפרוס אוטומטית לפני המיגרציה. אם יש ספק, לדחוף לענף נפרד.
2. ~~הרצת המיגרציה על DB הפרודקשן~~ **בוצע** (2026-12-01).
3. משתני סביבה בפרודקשן (בלי להדפיס ערכים): `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `WHATSAPP_MODE=real`, `TWILIO_WEBHOOK_URL=https://www.majida-beauty.online/api/whatsapp/webhook`, `CLINIC_ADDRESS`.
4. יצירת 7 התבניות והגשתן ל-Meta (כולל `admin_daily_followups`, `consent_signing_link`, `appointment_confirmation`, רק לאחר אישור הבעלים של הנוסחים): `npx tsx scripts/whatsapp-templates.ts create`, אחר כך `submit <name> --confirm-submit`, אחר כך `sync`. אישור Meta יכול לקחת שעות עד ימים.
5. הבעלים מגדיר בקונסולת Twilio את ה-webhook ואת status-callback לכתובת שבסעיף 3.
6. הבעלים מריץ `vercel --prod --yes` בטרמינל שלו (ה-classifier חוסם זאת מהסוכן). הפריסה גם מיישמת את שינוי הדומיין.
7. smoke test, והודעת בדיקה אחת בלבד לטלפון הבדיקה של הבעלים, באישורו. לאחר מכן להחליף `WHATSAPP_MODE` ל-real.
8. (§16, פעולות בעלים) אישור שני הנוסחים `consent_signing_link` ו-`appointment_confirmation`; פריסה הכוללת 16.5–16.7; החלטה על נעילת קמפיין SENDING; ורק אז הקמת ה-job ב-cron-job.org לפי `docs/cron-setup.md` (כולל בדיקת 401 לפני כל בדיקה שמפעילה משימות).

## החלטות פתוחות של הבעלים

- **cron (החלטה, PLAN §16, 2026-12-01):** Vercel נשאר Hobby (cron מובנה אחד, פעם ביום, `0 6 * * *`, לא נערך). תזכורות כל 5 דקות = cron **חיצוני** (cron-job.org) שקורא ל-`GET https://www.majida-beauty.online/api/cron/run` עם `Authorization: Bearer <CRON_SECRET>`. מדריך מלא והוראות אימות (401 / 200) ב-`docs/cron-setup.md`. **לא מוקם עד שמשימות 16.5–16.7 פרוסות** (הגנה מפני שליחה כפולה והתראת "פעם ביום" לבעלים).
- **חסינות כפילות (§16, ללא שינוי סכמה):** תזכורות 24h/3h — claim אטומי לפני שליחה (16.6). תזכורת הבעלים — פעם ביום לפי יום ישראלי, עם מגבלת 3 כשלונות ביום (16.5). מעקבים וכפילויות AdminTask — בדיקה מוקדמת + אימות אחרי יצירה, best-effort בלבד (16.7). קמפיינים — claim אטומי SCHEDULED→SENDING.
- נעילת עריכת תבנית מאושרת בצד שרת (409) ב-`PATCH /api/whatsapp/templates/:id`.
- PLAN 2.24.1 (גופן כותרות: David Libre מול Frank Ruhl Libre), 2.24.4 (תמונות אמיתיות מהקליניקה), 11.8 (ייבוא לקוחות מ-Excel).

### החלטות פתוחות של הבעלים (§16)

- **מיגרציה: unique חלקי** על `Message(sourceType, sourceId)` לסטטוסים שאינם `FAILED`, ו-`AdminTask` על `followUpId` ב-OPEN. סוגר את שארית המירוץ במעקבים ובתזכורת הבעלים. **לא בוצעה; לא לבצע ללא אישור.**
- **נעילת קמפיין ב-SENDING:** הלולאה על קמפיינים בסטטוס SENDING אינה נעולה; שתי ריצות חופפות עלולות לשלוח שוב לאותם נמענים שיווקיים. דורש lease/`lockedUntil` או הגבלה לריצה אחת לכל קמפיין. **מומלץ להחליט לפני הפעלת cron-job.org.**
- והשארת ה-cron היומי ב-`vercel.json` כגיבוי. (צמצום ניסיונות חוזרים ל-FAILED נסגר ב-§17.7: תקרה קבועה של 3 כשלונות.)

## נוסחי התבניות הסופיים (7; ארבע הראשונות אושרו על ידי הבעלים, ניסוח נשי)

1. `appointment_reminder_24h` (UTILITY, כפתורים "מאשרת" | "צריכה לשנות")
2. `appointment_reminder_3h` (UTILITY, ללא כפתורים)
3. `post_treatment_followup` (UTILITY, תזכורת מעקב, ללא כפתורים)
4. `promo_general` (MARKETING, כפתור "הסרה"; נוסח "לפרטים נוספים: {{3}}")
5. `admin_daily_followups` (UTILITY, ללא כפתורים; תזכורת יומית לבעלים, **ממתין לאישור הבעלים** ולא הוגש)
6. `consent_signing_link` (UTILITY, ללא כפתורים; קישור חתימה על הסכמה, §16, **ממתין לאישור הבעלים** ולא הוגש; סיכון URL משתנה מול Meta)
7. `appointment_confirmation` (UTILITY, ללא כפתורים; אישור תור, §16, **ממתין לאישור הבעלים** ולא הוגש)

הנוסח המלא ב-`lib/whatsapp/template-definitions.ts` וב-`docs/whatsapp-templates.md`. סך הכל **7 תבניות**; ארבע הראשונות אושרו על ידי הבעלים, שלוש האחרונות טרם (משימה 16.9 (א)).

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
