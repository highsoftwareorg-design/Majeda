import type { NextConfig } from "next";

/**
 * כותרות אבטחה לכל הנתיבים. ללא CSP חוסם (ראו PLAN §18.9 / Notes §18).
 * HSTS לא מוגדר כאן: Vercel מטפל ב-HTTPS (החלטה פתוחה לבעלים).
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

/**
 * נתיבי חתימה על הסכמה (טוקן ציבורי): ללא מטמון, ללא אינדוקס, ללא referrer.
 * ב-Next, כותרת שמופיעה בשני מקורות תואמים נדרסת לפי הסדר: הכללים הספציפיים
 * מוגדרים אחרי הכללי כדי ש-`Referrer-Policy: no-referrer` יגבר.
 */
const signHeaders = [
  { key: "Cache-Control", value: "no-store" },
  { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
  { key: "Referrer-Policy", value: "no-referrer" },
];

const nextConfig: NextConfig = {
  /* config options here */
  agentRules: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/sign/:path*", headers: signHeaders },
      { source: "/api/sign/:path*", headers: signHeaders },
    ];
  },
};

export default nextConfig;
