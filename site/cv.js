// CV reading and profile assessment. Runs only in the browser: the CV never leaves the device.
// Everything here is a rough, explainable guide, never a probability of admission.

const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec";
const RANGE = new RegExp(
  `(?:\\b(${MONTHS})[a-z]*\\.?\\s+)?((?:19|20)\\d\\d)\\s*(?:-|–|—|to)\\s*(?:(?:(${MONTHS})[a-z]*\\.?\\s+)?((?:19|20)\\d\\d)|(present|current|now|ongoing))`,
  "gi");
const MONTH_INDEX = Object.fromEntries(MONTHS.split("|").map((m, i) => [m, m === "sept" ? 8 : i > 8 ? i - 1 : i]));
const RESEARCH_CONTEXT = /research|laborator|\blab\b|thesis|investigat|scientist|fellow/i;

function num(x) { const n = parseFloat(x); return Number.isFinite(n) ? n : null; }

export function parseCV(text, subjects = [], today = new Date()) {
  const t = text.replace(/\s+/g, " ");
  const p = { gpa: null, gpaScale: null, englishTest: null, englishScore: null, gre: null, publications: 0,
              researchMonths: 0, workMonths: 0, highestDegree: null, subjects: [], nationality: null };

  const gpa = t.match(/\b(?:c?gpa|grade point average)\b[^\d]{0,25}(\d(?:\.\d{1,2})?)\s*(?:\/|out of|on a scale of)\s*(\d{1,2}(?:\.\d{1,2})?)/i)
    || t.match(/\b(\d\.\d{1,2})\s*\/\s*(4(?:\.0+)?|5(?:\.0+)?|10(?:\.0+)?)\b/);
  if (gpa) { p.gpa = num(gpa[1]); p.gpaScale = num(gpa[2]); }
  if (p.gpa !== null && p.gpaScale && p.gpa > p.gpaScale) { p.gpa = p.gpaScale = null; }

  for (const [name, rx] of [["IELTS", /\bIELTS\b[^\d]{0,40}(\d(?:\.5)?)\b/i],
                            ["TOEFL", /\bTOEFL\b[^\d]{0,40}(\d{2,3})\b/i],
                            ["PTE", /\bPTE\b[^\d]{0,40}(\d{2})\b/i],
                            ["Duolingo", /\bDuolingo\b[^\d]{0,40}(\d{2,3})\b/i]]) {
    const m = t.match(rx);
    if (m) { p.englishTest = name; p.englishScore = num(m[1]); break; }
  }
  const gre = t.match(/\bGRE\b[^\d]{0,40}(3[0-4]\d)\b/i);
  if (gre) p.gre = num(gre[1]);

  if (/\b(?:ph\.?d|doctor of philosophy|dphil)\b/i.test(t)) p.highestDegree = "doctoral";
  else if (/\b(?:m\.?sc|master'?s?|m\.?s\.|mphil|mba|m\.?eng|m\.?pharm|mph)\b/i.test(t)) p.highestDegree = "masters";
  else if (/\b(?:b\.?sc|bachelor'?s?|b\.?s\.|b\.?tech|bba|b\.?pharm|mbbs|b\.?eng|honou?rs)\b/i.test(t)) p.highestDegree = "bachelors";

  const dois = new Set(t.match(/\b10\.\d{4,9}\/[^\s,;]+/g) || []).size;
  const sec = text.match(/publications?[^\n]*\n([\s\S]{0,6000}?)(?:\n\s*(?:experience|education|skills|awards|references|conferences|projects|certifications)\b|$)/i);
  const cited = sec ? sec[1].split("\n").filter(l => /\b(?:19|20)\d\d\b/.test(l) && l.trim().length > 40).length : 0;
  p.publications = Math.min(30, Math.max(dois, cited));

  const lines = text.split("\n");
  for (const [li, line] of lines.entries()) for (const m of line.matchAll(RANGE)) {
    const start = +m[2] * 12 + (m[1] ? MONTH_INDEX[m[1].toLowerCase()] : 0);
    const end = m[5] ? today.getFullYear() * 12 + today.getMonth()
                     : +m[4] * 12 + (m[3] ? MONTH_INDEX[m[3].toLowerCase()] : 11);
    const months = end - start;
    if (months <= 0 || months > 240) continue;
    // judge a date range by its own entry; borrow the previous line only when this one holds just the dates
    const ctx = line.replace(m[0], "").replace(/[^a-z]/gi, "").length < 15 ? `${lines[li - 1] || ""} ${line}` : line;
    if (/\b(?:b\.?sc|bachelor|m\.?sc|master|university|school|college)\b/i.test(ctx) && !RESEARCH_CONTEXT.test(ctx)
        && !/\b(?:engineer|officer|manager|analyst|intern|assistant|developer|consultant|executive|associate)\b/i.test(ctx)) continue;
    if (RESEARCH_CONTEXT.test(ctx)) p.researchMonths += months; else p.workMonths += months;
  }
  p.researchMonths = Math.min(p.researchMonths, 240);
  p.workMonths = Math.min(p.workMonths, 240);

  const low = t.toLowerCase();
  p.subjects = subjects.map(s => [s.slug, s.keywords.reduce((n, k) => n + (low.split(k).length - 1), 0)])
    .filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([slug]) => slug);
  const nat = t.match(/\bnationality\s*[:\-]?\s*([A-Za-z]+)/i);
  p.nationality = nat ? nat[1] : (/\bbangladesh/i.test(t) ? "Bangladeshi" : null);
  return p;
}

export const BANDS = [
  { min: 80, label: "Top 100", rank: [1, 150] },
  { min: 65, label: "101–250", rank: [100, 350] },
  { min: 50, label: "251–500", rank: [250, 700] },
  { min: 35, label: "501–1000", rank: [500, 1500] },
  { min: 0, label: "1000+", rank: [1000, 100000] },
];

const ENGLISH = { IELTS: [7.5, 7, 6.5, 6], TOEFL: [110, 100, 90, 80], PTE: [73, 65, 58, 50], Duolingo: [140, 125, 115, 105] };

export function assess(p, target = "masters") {
  let pts = 0;
  const reasons = [], unknowns = [], gaps = [];
  const ratio = p.gpa && p.gpaScale ? p.gpa / p.gpaScale : null;
  if (ratio === null) unknowns.push("GPA and its scale");
  else {
    const g = ratio >= 0.9 ? 40 : ratio >= 0.85 ? 34 : ratio >= 0.8 ? 28 : ratio >= 0.75 ? 22 : ratio >= 0.7 ? 16 : ratio >= 0.6 ? 10 : 4;
    pts += g;
    reasons.push(`GPA ${p.gpa}/${p.gpaScale} (${Math.round(ratio * 100)}% of scale): +${g}`);
    if (ratio < 0.75) gaps.push("A GPA below ~75% of the scale limits top-ranked options; strong research or test scores help offset it.");
  }
  const cut = ENGLISH[p.englishTest];
  if (!cut || p.englishScore === null) unknowns.push("English test score (IELTS/TOEFL/PTE/Duolingo)");
  else {
    const e = [15, 12, 9, 5][cut.findIndex(c => p.englishScore >= c)] ?? 0;
    pts += e;
    reasons.push(`${p.englishTest} ${p.englishScore}: +${e}`);
    if (e < 9) gaps.push(`Many universities ask for ${p.englishTest} ${cut[2]} or more.`);
  }
  const pub = Math.min(p.publications || 0, 4) * 5;
  if (pub) reasons.push(`${p.publications} publication(s): +${pub}`);
  pts += pub;
  const r = p.researchMonths >= 24 ? 10 : p.researchMonths >= 12 ? 7 : p.researchMonths >= 6 ? 4 : 0;
  if (r) reasons.push(`${p.researchMonths} months research experience: +${r}`);
  pts += r;
  const w = p.workMonths >= 24 ? 5 : p.workMonths >= 12 ? 3 : 0;
  if (w) reasons.push(`${p.workMonths} months work experience: +${w}`);
  pts += w;
  if (p.gre) {
    const g = p.gre >= 325 ? 10 : p.gre >= 315 ? 6 : p.gre >= 305 ? 3 : 0;
    pts += g;
    reasons.push(`GRE ${p.gre}: +${g}`);
  }
  let i = BANDS.findIndex(b => pts >= b.min);
  if (target === "doctoral" && !p.publications && p.researchMonths < 12) {
    i = Math.min(i + 1, BANDS.length - 1);
    gaps.push("PhD admissions weigh research heavily: no publications and under 12 months of research lowers the band by one.");
  }
  if (target === "doctoral" && p.highestDegree === "bachelors") gaps.push("Some countries (much of Europe) expect a Master's before a PhD; the US, Canada and Australia often admit from a Bachelor's.");
  return {
    points: pts, band: BANDS[i], reasons, unknowns, gaps,
    reach: BANDS[Math.max(i - 1, 0)], safe: BANDS[Math.min(i + 1, BANDS.length - 1)],
  };
}

// Eligibility of a scholarship record for a nationality (ISO2), from published lists only.
export function eligibility(rec, iso2) {
  if (!iso2) return { status: "unknown", text: "Set your nationality to check eligibility" };
  if ((rec.excluded_nationalities || []).includes(iso2)) return { status: "no", text: "Not eligible based on published criteria" };
  const list = rec.eligible_nationalities || [];
  if (list.length) return list.includes(iso2)
    ? { status: "yes", text: "Eligible based on published country list" }
    : { status: "no", text: "Not on the published country list" };
  if (rec.international_eligible === "yes") return { status: "maybe", text: "Open to international applicants; confirm country rules with the provider" };
  return { status: "unknown", text: "Eligibility not stated or not verified" };
}
