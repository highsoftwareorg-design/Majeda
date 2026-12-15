/**
 * משימה 25.17 — מילון תוסף הנגישות (`AccessibilityWidget`) בערבית.
 * תרגום מקצועי ראשוני; מונחי נגישות לפי המקובל בערבית (إمكانية الوصول). כפוף לסקירה לפני פרסום
 * (ראו OQ-25.4 ב-PLAN §25).
 */

import type { WidgetDict } from "../types";

export const widgetAr: WidgetDict = {
  trigger: {
    label: "فتح قائمة إمكانية الوصول",
    title: "قائمة إمكانية الوصول",
  },
  closeLabel: "إغلاق قائمة إمكانية الوصول",
  panelTitle: "تعديلات إمكانية الوصول",
  panelDescription: "تُحفظ الإعدادات في هذا المتصفح فقط، ويمكن إعادة ضبطها في أي وقت.",
  textSize: "حجم النص",
  decreaseText: "تصغير النص",
  increaseText: "تكبير النص",
  normalText: "عادي (100%)",
  optionsGroupLabel: "خيارات العرض",
  options: {
    highContrast: "تباين عالٍ",
    grayscale: "درجات الرمادي",
    highlightLinks: "تمييز الروابط",
    readableFont: "خط سهل القراءة",
    stopMotion: "إيقاف الحركات",
    largeCursor: "مؤشر فأرة مكبَّر",
  },
  motionReloadNote: "ستعود الحركات إلى العمل بعد تحديث الصفحة فقط.",
  storageFailed: "المتصفح يمنع الحفظ المحلي، لذلك ستُطبَّق الإعدادات حتى إغلاق الصفحة فقط.",
  reset: "إعادة ضبط الإعدادات",
  statementLink: "بيان إمكانية الوصول",
};
