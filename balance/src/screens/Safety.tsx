import { Icon } from '../components/Icon';
import { Top } from '../components/ui';
import { PRO_TEXT } from '../domain/safety';
import { KCAL_AUTO_MIN, KCAL_HARD_MIN } from '../domain/targets';

const RULES = [
  'קצב ירידה של עד חצי ק״ג בשבוע. ירידה מהירה יותר פוגעת בשריר, באנרגיה ובמערכת החיסון.',
  `היעד הקלורי לא יורד אוטומטית מתחת ל־${KCAL_AUTO_MIN} קק״ל או מתחת לחילוף החומרים הבסיסי שלך.`,
  `יעד ידני נמוך מהרצפה דורש אישור של רופאה או דיאטנית, ומתחת ל־${KCAL_HARD_MIN} קק״ל לא ניתן לשמור אותו.`,
  'אין צום פיצוי, אין "לשרוף" את הארוחה באימון, ואין דילוג על ארוחות אחרי חריגה.',
  'קינוח ושוקולד לעולם לא מורידים ציון. הם חלק מאכילה מאוזנת.',
  'הקלוריות מאימונים לא מקוזזות מהיעד, והיעד לא משתנה בגלל שקילה אחת.'
];

export function Safety() {
  return (
    <div className="stack">
      <Top title="בטיחות ובריאות" back />
      <div className="card rose">{PRO_TEXT}</div>
      <div className="card stack">
        {RULES.map(r => <div key={r} className="row" style={{ alignItems: 'flex-start' }}><Icon name="check" size={18} /><span>{r}</span></div>)}
      </div>
      <div className="card amber stack">
        <h3>מתי כדאי לפנות לאשת מקצוע</h3>
        <div>אם את אוכלת שוב ושוב הרבה פחות ממה שצריך, מרגישה סחרחורת או חולשה, מרגישה שהאוכל תופס מקום גדול מדי במחשבות, או מרגישה דחף לפצות על אכילה (הקאה, משלשלים, צום או אימון כפייתי), חשוב לדבר עם רופאת המשפחה, הראומטולוגית או דיאטנית.</div>
        <div className="small">בישראל אפשר לפנות גם לעמותת אחת לאחת (תמיכה בהפרעות אכילה), או לקו הסיוע של ער״ן בטלפון 1201, בכל שעה.</div>
      </div>
    </div>
  );
}
