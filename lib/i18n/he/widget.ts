/**
 * משימה 25.17 — מילון תוסף הנגישות (`AccessibilityWidget`) בעברית.
 * הטקסטים זהים מילה במילה למה שהיה מוטמע בקומפוננטה לפני 25.17.
 */

import type { WidgetDict } from "../types";

export const widgetHe: WidgetDict = {
  trigger: {
    label: "פתיחת תפריט נגישות",
    title: "תפריט נגישות",
  },
  closeLabel: "סגירת תפריט הנגישות",
  panelTitle: "התאמות נגישות",
  panelDescription: "ההגדרות נשמרות בדפדפן הזה בלבד ואפשר לאפס אותן בכל רגע.",
  textSize: "גודל טקסט",
  decreaseText: "הקטנת הטקסט",
  increaseText: "הגדלת הטקסט",
  normalText: "רגיל (100%)",
  optionsGroupLabel: "אפשרויות תצוגה",
  options: {
    highContrast: "ניגודיות גבוהה",
    grayscale: "גווני אפור",
    highlightLinks: "הדגשת קישורים",
    readableFont: "גופן קריא",
    stopMotion: "עצירת אנימציות",
    largeCursor: "סמן עכבר מוגדל",
  },
  motionReloadNote: "האנימציות יחזרו לפעול רק לאחר רענון הדף.",
  storageFailed: "הדפדפן חוסם שמירה מקומית — ההגדרות יחולו רק עד סגירת הדף.",
  reset: "איפוס הגדרות",
  statementLink: "הצהרת הנגישות",
};
