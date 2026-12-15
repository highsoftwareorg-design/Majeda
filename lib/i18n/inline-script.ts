/**
 * משימה 25.3 — סקריפט inline קצר ל-`<head>` שמחיל את שפת העמוד הציבורי לפני הציור הראשון.
 *
 * - רץ **רק** בנתיבי `PUBLIC_I18N_PATHS`. בכל נתיב אחר הוא אינו עושה דבר (נשאר `lang="he"` מהשורש).
 * - קורא את עוגיית `majida_lang` בלבד; כל ערך שאינו `he` => `ar` (ברירת המחדל).
 * - בשפה `he` מציב `data-lang-pending` עם טיימר ביטחון, וכלל ה-CSS (styles/globals.css) מסתיר את
 *   שורש התוכן עד ש-PublicI18nShell מסנכרן את השפה אחרי ה-hydration ומסיר את הסימון.
 * - מחרוזת סטטית לחלוטין (ללא קלט משתמש, ללא PII), נבנית מהקבועים כדי שלא ייווצר פער עם הקוד.
 */

import { LANG_COOKIE, PUBLIC_I18N_PATHS } from "./types";

/** מאפיין ההסתרה הזמנית על `<html>` (מטופל ב-CSS ובקומפוננטה PublicI18nShell). */
export const LANG_PENDING_ATTR = "data-lang-pending";

/** זמן מקסימלי להסתרה לפני ש-PublicI18nShell מסיר אותה (מניעת "מסך ריק" לתמיד). */
export const LANG_PENDING_TIMEOUT_MS = 3000;

export function buildLangInlineScript(): string {
  return (
    "(function(){try{" +
    `var P=${JSON.stringify(PUBLIC_I18N_PATHS)};` +
    "var p=window.location.pathname||'/';" +
    "if(p.length>1&&p.charAt(p.length-1)==='/')p=p.slice(0,-1);" +
    "if(P.indexOf(p)===-1)return;" +
    `var n=${JSON.stringify(LANG_COOKIE)}+'=';` +
    "var v='';var c=document.cookie.split(';');" +
    "for(var i=0;i<c.length;i++){var s=c[i];while(s.charAt(0)===' ')s=s.slice(1);" +
    "if(s.indexOf(n)===0){v=s.slice(n.length);break;}}" +
    "var l=v==='he'?'he':'ar';" +
    "var d=document.documentElement;" +
    "d.lang=l;d.dir='rtl';d.setAttribute('data-lang',l);" +
    `if(l==='he'){d.setAttribute(${JSON.stringify(LANG_PENDING_ATTR)},'');` +
    `setTimeout(function(){d.removeAttribute(${JSON.stringify(LANG_PENDING_ATTR)})},${LANG_PENDING_TIMEOUT_MS});}` +
    "}catch(e){}})();"
  );
}
