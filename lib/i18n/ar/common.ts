/**
 * משימה 25.2 — المعجم المشترك بالعربية (namespace `common`).
 * العربية الفصحى المعاصرة بصياغة مهنية وودودة لعيادة تجميل في أم الفحم.
 * الأسماء الذاتية للغات ("العربية" و"עברית") تُعرض بالشكل المتداول لكل لغة.
 *
 * الطباعة: `CommonDict` يضمن في tsc عدم وجود مفتاح ناقص أو زائد مقارنةً بـ `he/common.ts`.
 */

import type { CommonDict } from "../types";

export const commonAr: CommonDict = {
  languageSwitch: {
    groupLabel: "اختيار اللغة",
    arabic: "العربية",
    hebrew: "עברית",
  },
  backToHome: "العودة إلى الصفحة الرئيسية",
  draft: "مسودة",
  // مسودة ترجمة بانتظار مراجعة الجهة المختصة (OQ-25.4 للصفحات القانونية).
  legalDraft: {
    privacy: {
      ariaLabel: "حالة سياسة الخصوصية",
      text: "هذه السياسة لا تُعدّ استشارة قانونية. قبل النشر الرسمي يلزم مراجعتها واعتمادها من محامٍ/ة.",
    },
    accessibility: {
      ariaLabel: "حالة بيان إمكانية الوصول",
      text: "هذا البيان نموذج أولي. يلزم مراجعته واعتماده من مستشار/ة إمكانية وصول معتمد/ة قبل النشر الرسمي.",
    },
    terms: {
      ariaLabel: "حالة الشروط والأحكام",
      text: "هذه الشروط لا تُعدّ استشارة قانونية. وهي بحاجة إلى مراجعة واعتماد من محامٍ/ة ومن مالك/ة العيادة قبل النشر الرسمي وقبل الاعتماد عليها.",
    },
  },
  footer: {
    legalNavLabel: "الروابط القانونية",
    privacy: "سياسة الخصوصية",
    accessibility: "بيان إمكانية الوصول",
    terms: "الشروط والأحكام",
    allRightsReserved: "جميع الحقوق محفوظة",
  },
  whatsappFloatLabel: "تواصل معنا عبر واتساب",
  logoAlt: "شعار MAJIDA Beauté Center",
  // مسودة ترجمة بانتظار مراجعة الجهة المختصة (OQ-25.4 للصفحات القانونية).
  meta: {
    home: {
      title: "MAJIDA Beauté Center | جمال أبدي، بلمسة شخصية",
      description:
        "MAJIDA Beauté Center — عيادة جمال وعلاجات تجميلية. جمال أبدي، بلمسة شخصية. تعرّفي على علاجاتنا واحجزي موعدك اليوم.",
      ogLocale: "ar_AR",
    },
    privacy: {
      title: "سياسة الخصوصية | MAJIDA Beauté Center",
      description:
        "سياسة الخصوصية لـ MAJIDA Beauté Center: ما المعلومات التي نجمعها، ولأي غرض تُستخدم، ومع من تُشارَك، وكيف تمارسين حقوقك.",
      ogLocale: "ar_AR",
    },
    accessibility: {
      title: "بيان إمكانية الوصول | MAJIDA Beauté Center",
      description:
        "بيان إمكانية الوصول لموقع MAJIDA Beauté Center: التسهيلات المنفذة، القيود المعروفة، وطرق التواصل معنا.",
      ogLocale: "ar_AR",
    },
    terms: {
      title: "الشروط والأحكام | MAJIDA Beauté Center",
      description:
        "الشروط والأحكام لموقع MAJIDA Beauté Center: الخدمات، المواعيد والإلغاءات، الخصوصية، المسؤولية والقانون المطبق.",
      ogLocale: "ar_AR",
    },
  },
};
