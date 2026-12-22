// CV reading and profile assessment. Runs only in the browser: the CV never leaves the device.
// Everything here is a rough, explainable guide, never a probability of admission.

const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec";
const MONTH_INDEX = Object.fromEntries(MONTHS.split("|").map((m, i) => [m, m === "sept" ? 8 : i > 8 ? i - 1 : i]));
const DATE = `(?:\\b(${MONTHS})[a-z]*\\.?\\s*|\\b(\\d{1,2})\\s*[/.\\-]\\s*)?((?:19|20)\\d\\d)`;  // "Jan 2023", "01/2023", "2023"
const RANGE = new RegExp(`${DATE}\\s*(?:-|–|—|to|until)\\s*(?:${DATE}|(present|current|now|ongoing|till date|to date))`, "gi");
const RESEARCH_CONTEXT = /research|laborator|\blab\b|investigat|scientist|fellow|\bra\b/i;
const JOB = /\b(?:engineer|officer|manager|analyst|intern|assistant|developer|consultant|executive|associate|lecturer|teacher|coordinator|specialist|technician)\b/i;
// Degree words, highest first. SSC/HSC/O/A-level are school certificates and never count as a degree.
const DEGREES = [
  ["doctoral", /\b(?:ph\.?\s?d|d\.?phil|doctor of philosophy|doctorate)\b/i],
  ["masters", /\b(?:m\.?\s?sc|m\.?\s?s\.?|m\.?\s?tech|m\.?\s?eng|m\.?\s?a\.?|mba|mphil|mph|mres|llm|m\.?\s?pharm|m\.?\s?phil|master'?s?)\b/i],
  ["bachelors", /\b(?:b\.?\s?sc|b\.?\s?s\.?|b\.?\s?tech|b\.?\s?eng|b\.?\s?a\.?|bba|mbbs|b\.?\s?pharm|llb|bachelor'?s?|hons|honou?rs)\b/i],
];
const SCHOOL = /\b(?:ssc|hsc|o[\s-]?levels?|a[\s-]?levels?|secondary|higher secondary|matriculation|intermediate|class (?:10|12|x|xii))\b/i;
const EDU = /\b(?:universit|college|institute|school|faculty|iit|nit|buet|sust)\w*/i;
const ASPIRATION = /\b(?:seek|pursu|apply|applying|aspir|interest|objective|goal|prospective|looking for|wish|plan|hope|intend)\w*/i;
const LEVEL = { bachelors: 1, masters: 2, doctoral: 3 };

function num(x) { const n = parseFloat(x); return Number.isFinite(n) ? n : null; }
const ym = (mon, mm, yr, end) => +yr * 12 + (mon ? MONTH_INDEX[mon.toLowerCase()] : mm ? Math.min(+mm, 12) - 1 : end ? 11 : 0);

function gradeOn(line) {
  const r = line.match(/(\d{1,2}(?:\.\d{1,2})?)\s*\(?\s*(?:\/|out of|on a scale of)\s*(\d{1,3}(?:\.\d{1,2})?)/i);
  if (r && +r[1] <= +r[2]) return { gpa: num(r[1]), scale: num(r[2]) };
  const pc = line.match(/\b(\d{2}(?:\.\d{1,2})?)\s*%/);
  if (pc && +pc[1] <= 100) return { gpa: num(pc[1]), scale: 100 };
  const g = line.match(/\bc?gpa\b\D{0,10}(\d{1,2}(?:\.\d{1,2})?)\b/i);
  if (g) { const v = num(g[1]); return { gpa: v, scale: v <= 4 ? 4 : v <= 5 ? 5 : 10, guessed: true }; }
  return null;
}

function mergedMonths(spans) {
  let total = 0, end = -Infinity;
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {  // overlapping jobs are counted once
    if (b > end) { total += b - Math.max(a, end); end = b; }
  }
  return Math.min(total, 240);
}

export function parseCV(text, subjects = [], today = new Date()) {
  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const t = lines.join(" ");
  const p = { gpa: null, gpaScale: null, gpaScaleGuessed: false, englishTest: null, englishScore: null, gre: null,
              publications: 0, researchMonths: 0, workMonths: 0, highestDegree: null, subjects: [], nationality: null };

  // Degrees and grades, line by line; a grade belongs to the degree on its line or the 2 lines above.
  let best = null, recent = null, recentAt = -9;
  lines.forEach((line, i) => {
    const school = SCHOOL.test(line);
    const deg = !school && !ASPIRATION.test(line) && DEGREES.find(([, rx]) => rx.test(line))?.[0];
    if (deg) { recent = deg; recentAt = i; if (!p.highestDegree || LEVEL[deg] > LEVEL[p.highestDegree]) p.highestDegree = deg; }
    if (school) { recent = null; return; }
    const g = gradeOn(line);
    const level = deg || (i - recentAt <= 2 ? recent : null);
    if (g && (level || /\bc?gpa\b/i.test(line)) && (!best || LEVEL[level] > LEVEL[best.level])) best = { ...g, level };
  });
  if (best) { p.gpa = best.gpa; p.gpaScale = best.scale; p.gpaScaleGuessed = !!best.guessed; }

  for (const [name, rx] of [["IELTS", /\bIELTS\b[^\d]{0,40}(\d(?:\.[05])?)\b/i],
                            ["TOEFL", /\bTOEFL\b[^\d]{0,40}(\d{2,3})\b/i],
                            ["PTE", /\bPTE\b[^\d]{0,40}(\d{2})\b/i],
                            ["Duolingo", /\bDuolingo\b[^\d]{0,40}(\d{2,3})\b/i]]) {
    const m = t.match(rx);
    if (m) { p.englishTest = name; p.englishScore = num(m[1]); break; }
  }
  const gre = t.match(/\bGRE\b[^\d]{0,40}(3[0-4]\d)\b/i);
  if (gre) p.gre = num(gre[1]);

  const dois = new Set(t.match(/\b10\.\d{4,9}\/[^\s,;]+/g) || []).size;
  const head = lines.findIndex(l => /^(?:research |selected |peer[- ]reviewed )?publications?\b/i.test(l));
  let cited = 0;
  if (head >= 0) for (const l of lines.slice(head + 1)) {
    if (/^[A-Z][A-Z &/]{3,}$/.test(l) || /^(?:experience|education|skills|awards|references|conferences|projects|certifications)\b/i.test(l)) break;
    if (/\b(?:19|20)\d\d\b/.test(l) && l.length > 40) cited++;
  }
  p.publications = Math.min(30, Math.max(dois, cited));

  const research = [], work = [];
  const now = today.getFullYear() * 12 + today.getMonth();
  lines.forEach((line, i) => {
    for (const m of line.matchAll(RANGE)) {
      const start = ym(m[1], m[2], m[3]), end = m[7] ? now : ym(m[4], m[5], m[6], true);
      if (end <= start || end - start > 240) continue;
      // judge a range by its own line; borrow the line above only when this one holds little besides the dates
      const ctx = line.replace(m[0], "").replace(/[^a-z]/gi, "").length < 15 ? `${lines[i - 1] || ""} ${line}` : line;
      const isResearch = RESEARCH_CONTEXT.test(ctx), isJob = JOB.test(ctx);
      if (!isResearch && !isJob && (EDU.test(ctx) || DEGREES.some(([, rx]) => rx.test(ctx)) || SCHOOL.test(ctx))) continue;  // a study period
      (isResearch ? research : work).push([start, end]);
    }
  });
  p.researchMonths = mergedMonths(research);
  p.workMonths = mergedMonths(work);

  // Subjects: specific phrases beat generic words inside them ("food engineering" is not "engineering");
  // education, objective and research lines count 3x, so a skills-list word does not decide a subject.
  const scores = {};
  for (const line of lines) {
    const low = line.toLowerCase(), weight = DEGREES.some(([, rx]) => rx.test(line)) || ASPIRATION.test(line) || RESEARCH_CONTEXT.test(line) ? 3 : 1;
    const hits = subjects.flatMap(s => s.keywords.flatMap(k => [...low.matchAll(new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g"))]
      .map(m => ({ slug: s.slug, a: m.index, b: m.index + k.length }))));
    for (const h of hits) if (!hits.some(o => o !== h && o.a <= h.a && o.b >= h.b && o.b - o.a > h.b - h.a)) scores[h.slug] = (scores[h.slug] || 0) + weight;
  }
  p.subjects = Object.entries(scores).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([slug]) => slug);

  const nat = lines.map(l => l.match(/\bnationality\s*[:\-]?\s*([A-Za-z][A-Za-z ]{2,30}?)\s*(?:[,;|(]|$)/i)).find(Boolean);
  p.nationality = nat ? nat[1].trim() : (/\bbangladesh/i.test(t) ? "Bangladeshi" : null);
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
    // Percentage systems (India, UK, much of Europe) mark lower: 70%+ there is like 3.6/4.
    const cuts = p.gpaScale === 100 ? [0.8, 0.7, 0.65, 0.6, 0.55, 0.5] : [0.9, 0.85, 0.8, 0.75, 0.7, 0.6];
    const g = [40, 34, 28, 22, 16, 10][cuts.findIndex(c => ratio >= c)] ?? 4;
    pts += g;
    reasons.push(`GPA ${p.gpa}/${p.gpaScale} (${Math.round(ratio * 100)}% of scale): +${g}`);
    if (g < 22) gaps.push("Your grade is below what top-ranked programmes usually expect; strong research or test scores help offset it.");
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

// Requirement-by-requirement check of one record against the profile. Never a score:
// each row says which published requirement, what the profile says, and one of four outcomes.
export const OUTCOME = {
  meets: "Meets stated requirement", fails: "Does not meet stated requirement",
  missing: "Information missing", manual: "Manual confirmation needed",
};
const firstNum = s => { const m = String(s ?? "").match(/\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
// Minimum length in months: the first number (or lower end of a range) with its unit.
// "2 years" → 24, "24 months (2 years)" → 24, "3+ years" → 36, "two (2) years" → 24, "2–3 years" → 24, "18" → 18.
function months(s) {
  const m = String(s).match(/(\d+(?:\.\d+)?)[^a-z\d]*?(?:(?:to|–|-)\s*\d+(?:\.\d+)?\s*)?\+?\)?\s*(years?|yrs?|months?)/i);
  if (m) {
    const extra = /^y/i.test(m[2]) && String(s).slice(m.index + m[0].length).match(/^\s*(?:and\s*)?(\d+)\s*months?/i);  // "1 year and 6 months"
    return /^y/i.test(m[2]) ? m[1] * 12 + (extra ? +extra[1] : 0) : +m[1];
  }
  return /year|month/i.test(s) ? NaN : firstNum(s);
}
// Minimum for the applicant's own test: the number right after its name (in the minimum, then in the name);
// otherwise the only number, but only when no other test is named anywhere.
const TESTS = /\b(?:IELTS|TOEFL|PTE|Duolingo|Cambridge)\b/gi;
const TOP = { IELTS: 9, TOEFL: 120, PTE: 90, DUOLINGO: 160 };  // above this the number belongs to another format (e.g. TOEFL PBT)
const names = (s, test) => new RegExp(`\\b${test}\\b`, "i").test(s);
function minFor(test, name, need) {
  for (const s of [need, name]) {
    const own = s.match(new RegExp(`\\b${test}\\b[^0-9]{0,25}(\\d+(?:\\.\\d+)?)`, "i"));
    if (own) return +own[1];
  }
  const others = `${name} ${need}`.match(TESTS) || [];
  return others.some(t => t.toUpperCase() !== test.toUpperCase()) ? NaN : firstNum(need);
}

function checkOne(q, p, year) {
  const row = (outcome, yours, note = "") => ({ outcome, yours, note });
  const need = q.min_value || "";
  switch (q.kind) {
    case "english_test": {
      if (!p.englishTest || p.englishScore == null) return row("missing", "No English test score in your profile");
      const yours = `${p.englishTest} ${p.englishScore}`;
      if (!names(`${q.name} ${need}`, p.englishTest)) return row("manual", yours, "The requirement names a different test; check whether yours is accepted.");
      const min = minFor(p.englishTest, q.name, need);
      if (isNaN(min) || min > (TOP[p.englishTest.toUpperCase()] ?? Infinity)) return row("manual", yours, "No minimum published for your test format here.");
      if (p.englishScore < min) return row("fails", yours);
      return q.sub_scores || /band|each|section|sub-?score|component|skill/i.test(`${q.name} ${need} ${q.details || ""}`)
        ? row("manual", yours, "Your overall score meets the minimum; check the section / band minimums too.") : row("meets", yours);
    }
    case "age_limit": {
      if (!p.birthYear) return row("missing", "No birth year in your profile");
      const part = need.split(/[,;]/).find(x => (p.target === "doctoral" ? /ph\.?d|doctor/i : /master/i).test(x)) || need;
      const age = year - p.birthYear, yours = `about ${age} (born ${p.birthYear})`;
      const born = part.match(/\b(19|20)\d{2}\b/);  // "born on or after April 2, 1992"
      if (born) {
        const y = +born[0], dir = /after|later/i.test(part) ? 1 : /before|earlier/i.test(part) ? -1 : 0;
        if (!dir || p.birthYear === y) return row("manual", yours, "The limit is a birth date: check your exact date of birth against it.");
        return row((p.birthYear - y) * dir > 0 ? "meets" : "fails", yours);
      }
      const n = (part.match(/\d+/g) || []).map(Number), close = "Close to the limit: your exact birth date and the cut-off date matter.";
      if (!n.length) return row("manual", yours);
      const [lo, hi] = n.length >= 2 && /between|–|-|\bto\b/i.test(part) ? [n[0], n[1]]          // "between 18 and 35"
        : /at least|minimum|\bmin\b|over|above|older/i.test(part) ? [n[0], Infinity] : [-Infinity, n[0]];  // "at least 21" / "up to 29"
      if (Math.abs(age - lo) <= 1 || Math.abs(age - hi) <= 1) return row("manual", yours, close);
      return row(age > lo && age < hi ? "meets" : "fails", yours);
    }
    case "min_grade": {
      if (p.gpa == null || !p.gpaScale) return row("missing", "No grade in your profile");
      // Compare only on the same scale (x / 4 with a 4-point grade, % with a 100-point grade); anything else is the provider's conversion.
      const yours = `${p.gpa} / ${p.gpaScale}`;
      const same = [...need.matchAll(/(\d+(?:\.\d+)?)\s*(?:\/|out of)\s*(\d+(?:\.\d+)?)/gi)].find(m => +m[2] === p.gpaScale);
      const pct = p.gpaScale === 100 && !/top|rank|percentile|best/i.test(need) && need.match(/(\d+(?:\.\d+)?)\s*%/);  // "top 10%" is a rank
      const min = same ? +same[1] : pct ? +pct[1] : NaN;
      if (isNaN(min)) return row("manual", yours, "Published on a different grading scale; the provider decides how your grade converts.");
      return row(p.gpa >= min ? "meets" : "fails", yours);
    }
    case "work_experience": case "research_experience": {
      const have = q.kind === "work_experience" ? p.workMonths : p.researchMonths, what = q.kind === "work_experience" ? "work" : "research";
      if (have == null) return row("missing", `No ${what} experience entered in your profile`);
      const yours = `${have} months of ${what} experience`;
      if (isNaN(months(need))) return have ? row("manual", yours, "No minimum length published here; check what counts.") : row("fails", yours);
      return row(have >= months(need) ? "meets" : "fails", yours);
    }
    case "prior_degree":
      return p.highestDegree ? row("manual", `Highest degree: ${p.highestDegree}${p.degreeTitle ? ` (${p.degreeTitle})` : ""}`) : row("missing", "No completed degree in your profile");
    default:
      return row("manual", "Not checked automatically");
  }
}

export function checkRequirements(rec, p, nat = eligibility(rec, p?.iso2), year = new Date().getFullYear()) {
  p ||= {};
  const rows = [{
    requirement: "Nationality / country of citizenship", published: nat.text,
    ...(nat.status === "yes" ? { outcome: "meets" } : nat.status === "no" ? { outcome: "fails" } : { outcome: p.iso2 ? "manual" : "missing" }),
    yours: p.iso2 || "Not set", note: "",
  }];
  for (const q of rec.requirements || []) {
    if (q.level === "not_required" || q.kind === "document") continue;  // documents are listed separately, not checked
    rows.push({ requirement: q.name, published: [q.min_value && `minimum ${q.min_value}`, q.details].filter(Boolean).join(" — "),
      evidence: q.evidence, optional: q.level === "optional", ...checkOne(q, p, year) });
  }
  return rows;
}
