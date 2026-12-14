import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseCV, assess, eligibility } from "../cv.js";

const subjects = JSON.parse(readFileSync(new URL("../data/subjects.json", import.meta.url)));
const CV = `Rahim Uddin
Nationality: Bangladeshi
EDUCATION
B.Sc. in Food Engineering, Bangladesh Agricultural University, 2018 - 2022, CGPA 3.62 out of 4.00
Thesis on food safety of street foods.
EXPERIENCE
Research Assistant, Food Microbiology Laboratory, Jan 2023 - Dec 2024
Quality Assurance Officer, ACI Foods Ltd., Jan 2025 - present
PUBLICATIONS
Uddin R., Karim S. (2024). Microbial safety of street foods in Dhaka. Food Control 150. https://doi.org/10.1016/j.foodcont.2024.110001
Uddin R. (2023). HACCP adoption in small food processors in Bangladesh. Journal of Food Safety 43(2).
SKILLS
IELTS Academic overall band 7.0 (L 7.5, R 7.0)
`;

test("parseCV extracts the main signals", () => {
  const p = parseCV(CV, subjects, new Date("2026-12-14"));
  assert.equal(p.gpa, 3.62); assert.equal(p.gpaScale, 4);
  assert.equal(p.englishTest, "IELTS"); assert.equal(p.englishScore, 7);
  assert.equal(p.highestDegree, "bachelors");
  assert.equal(p.publications, 2);
  assert.equal(p.researchMonths, 23);  // Jan 2023 – Dec 2024
  assert.equal(p.workMonths, 23);      // Jan 2025 – Dec 2026 (present)
  assert.ok(p.subjects.includes("food-safety"));
  assert.equal(p.nationality, "Bangladeshi");
});

test("assess gives an explainable band and lists unknowns", () => {
  const p = parseCV(CV, subjects, new Date("2026-12-14"));
  const a = assess(p, "masters");
  assert.equal(a.points, 40 + 12 + 10 + 7 + 3);  // GPA 90.5% of scale, IELTS 7, 2 pubs, 23m research, 23m work
  assert.equal(a.band.label, "101–250");
  assert.equal(a.reach.label, "Top 100");
  assert.equal(a.unknowns.length, 0);
  const empty = assess(parseCV("", subjects), "doctoral");
  assert.equal(empty.band.label, "1000+");
  assert.ok(empty.unknowns.includes("GPA and its scale"));
});

test("doctoral target without research drops one band", () => {
  const p = { gpa: 3.9, gpaScale: 4, englishTest: "IELTS", englishScore: 8, publications: 0, researchMonths: 0, workMonths: 0, gre: 330 };
  assert.equal(assess(p, "masters").band.label, "101–250");
  assert.equal(assess(p, "doctoral").band.label, "251–500");
});

test("eligibility uses published lists only", () => {
  assert.equal(eligibility({ eligible_nationalities: ["BD", "NP"] }, "BD").status, "yes");
  assert.equal(eligibility({ eligible_nationalities: ["NP"] }, "BD").status, "no");
  assert.equal(eligibility({ excluded_nationalities: ["BD"], international_eligible: "yes" }, "BD").status, "no");
  assert.equal(eligibility({ international_eligible: "yes" }, "BD").status, "maybe");
  assert.equal(eligibility({}, "BD").status, "unknown");
});

const BD = `CAREER OBJECTIVE
Motivated graduate seeking a fully funded PhD position in food safety.
EDUCATION
B.Sc. (Hons) in Food Engineering and Tea Technology, Shahjalal University of Science and Technology
CGPA: 3.45 (out of 4.00), 2017 - 2022
HSC, Dhaka College, GPA 5.00 out of 5.00, 2016
SSC, GPA 5.00/5.00, 2014
EXPERIENCE
Research Assistant, Department of Food Engineering, 03/2022 - 02/2024
Quality Control Officer, PRAN Foods Ltd., 01/2023 - Present
Teaching Assistant, SUST, Jan 2022 - Jun 2022
Quality Control Officer (part-time), PRAN Foods Ltd., 06/2023 - 12/2023
IELTS Academic: Overall 6.5 (L 7.0, R 6.5, W 6.0, S 6.5)`;

test("Bangladeshi CV: CGPA not SSC/HSC, goal is not a degree, MM/YYYY ranges, overlaps counted once", () => {
  const p = parseCV(BD, subjects, new Date("2026-12-14"));
  assert.deepEqual([p.gpa, p.gpaScale, p.gpaScaleGuessed], [3.45, 4, false]);
  assert.equal(p.highestDegree, "bachelors");
  assert.equal(p.researchMonths, 23);
  assert.equal(p.workMonths, 47 + 5);  // overlapping part-time job adds nothing
  assert.deepEqual(p.subjects, ["food-science", "food-safety"]);  // not "engineering"
});

test("Indian CV: M.Tech percentage beats B.Tech CGPA, study years are not work, skills words are not subjects", () => {
  const p = parseCV(`Education: M.Tech Biotechnology, IIT Delhi (2019-2021) - 78.5%
B.Tech Biotechnology, 2015-2019, CGPA 8.4/10
Nationality: Indian
Skills: management, design of experiments, law of mass action`, subjects);
  assert.deepEqual([p.gpa, p.gpaScale, p.highestDegree, p.workMonths], [78.5, 100, "masters", 0]);
  assert.deepEqual(p.subjects, ["biotechnology"]);
  assert.equal(p.nationality, "Indian");
  assert.equal(assess(p).reasons[0], "GPA 78.5/100 (79% of scale): +34");  // percentage table, not GPA ratio
});

test("GPA without a scale is guessed and flagged", () => {
  const p = parseCV("M.Sc. in Microbiology, University of Dhaka\nCGPA 3.71", subjects);
  assert.deepEqual([p.gpa, p.gpaScale, p.gpaScaleGuessed], [3.71, 4, true]);
});

test("requirement checks give evidence-backed outcomes, never a score", async () => {
  const { checkRequirements } = await import("../cv.js");
  const rec = { eligible_nationalities: ["BD"], requirements: [
    { kind: "english_test", name: "IELTS Academic", level: "required", min_value: "6.5" },
    { kind: "age_limit", name: "Age limit", level: "required", min_value: "up to 29 (master's), up to 35 (PhD)" },
    { kind: "work_experience", name: "Work experience", level: "required", min_value: "3 years" },
    { kind: "other", name: "Leadership", level: "required" },
    { kind: "document", name: "CV", level: "not_required" }] };
  const p = { iso2: "BD", target: "masters", englishTest: "IELTS", englishScore: 7, birthYear: 2000, workMonths: 24 };
  const out = checkRequirements(rec, p, undefined, 2026).map(r => r.outcome);
  assert.deepEqual(out, ["meets", "meets", "meets", "fails", "manual"]);
  const empty = checkRequirements(rec, {}, undefined, 2026).map(r => r.outcome);
  assert.deepEqual(empty, ["missing", "missing", "missing", "missing", "manual"]);
  // PhD target uses the PhD limit (35): 36 is too close to call, 41 is over.
  assert.equal(checkRequirements(rec, { ...p, target: "doctoral", birthYear: 1990 }, undefined, 2026)[2].outcome, "manual");
  assert.equal(checkRequirements(rec, { ...p, target: "doctoral", birthYear: 1985 }, undefined, 2026)[2].outcome, "fails");
});

test("requirement checks: per-test minimums, units, documents and blank vs zero", async () => {
  const { checkRequirements } = await import("../cv.js");
  const out = (reqs, p) => checkRequirements({ requirements: reqs }, p, undefined, 2026).slice(1).map(r => `${r.requirement}:${r.outcome}`);
  const eng = [{ kind: "english_test", name: "English proficiency", level: "required", min_value: "IELTS 6.5 / TOEFL iBT 90" }];
  assert.deepEqual(out(eng, { englishTest: "TOEFL", englishScore: 70 }), ["English proficiency:fails"]);
  assert.deepEqual(out(eng, { englishTest: "TOEFL", englishScore: 95 }), ["English proficiency:meets"]);
  assert.deepEqual(out(eng, { englishTest: "PTE", englishScore: 70 }), ["English proficiency:manual"]);
  const work = [{ kind: "work_experience", name: "Work", level: "required", min_value: "24 months (2 years)" }];
  assert.deepEqual(out(work, { workMonths: 30 }), ["Work:meets"]);
  assert.deepEqual(out(work, { workMonths: 0 }), ["Work:fails"]);
  assert.deepEqual(out(work, {}), ["Work:missing"]);
  const docs = [{ kind: "document", name: "Portfolio", level: "not_required" }, { kind: "english_test", name: "IELTS", level: "required", min_value: "6.5" },
    { kind: "document", name: "CV", level: "required" }];
  assert.deepEqual(out(docs, { englishTest: "IELTS", englishScore: 7 }), ["IELTS:meets"]);
});

test("requirement checks: ranges, birth-date limits, scales and test names", async () => {
  const { checkRequirements } = await import("../cv.js");
  const o = (q, p) => checkRequirements({ requirements: [{ level: "required", name: "R", ...q }] }, p, undefined, 2026)[1].outcome;
  for (const v of ["3+ years", "two (2) years", "2–3 years"]) assert.equal(o({ kind: "work_experience", min_value: v }, { workMonths: 6 }), "fails", v);
  assert.equal(o({ kind: "english_test", name: "IELTS Academic / TOEFL iBT", min_value: "6.5 / 90" }, { englishTest: "TOEFL", englishScore: 60 }), "manual");
  assert.equal(o({ kind: "english_test", name: "Tests accepted", min_value: "IELTS 6.5" }, { englishTest: "PTE", englishScore: 70 }), "manual");
  const born = { kind: "age_limit", min_value: "born on or after April 2, 1992" };
  assert.equal(o(born, { birthYear: 1995 }), "meets");
  assert.equal(o(born, { birthYear: 1990 }), "fails");
  assert.equal(o(born, { birthYear: 1992 }), "manual");
  const grade = { kind: "min_grade", min_value: "2:1 or 60%" };
  assert.equal(o(grade, { gpa: 3.9, gpaScale: 4 }), "manual");
  assert.equal(o(grade, { gpa: 55, gpaScale: 100 }), "fails");
});

test("requirement checks: age ranges, test formats, band minimums, compound durations, rank grades", async () => {
  const { checkRequirements } = await import("../cv.js");
  const o = (q, p) => checkRequirements({ requirements: [{ level: "required", name: "R", ...q }] }, p, undefined, 2026)[1].outcome;
  assert.equal(o({ kind: "age_limit", min_value: "between 18 and 35" }, { birthYear: 2000 }), "meets");
  assert.equal(o({ kind: "age_limit", min_value: "18–35" }, { birthYear: 1980 }), "fails");
  assert.equal(o({ kind: "age_limit", min_value: "at least 21 years old" }, { birthYear: 1990 }), "meets");
  assert.equal(o({ kind: "age_limit", min_value: "at least 21 years old" }, { birthYear: 2010 }), "fails");
  assert.equal(o({ kind: "english_test", name: "TOEFL", min_value: "TOEFL PBT 550 / iBT 80" }, { englishTest: "TOEFL", englishScore: 100 }), "manual");
  assert.equal(o({ kind: "english_test", name: "IELTS", min_value: "6.5 overall, no band below 6.0" }, { englishTest: "IELTS", englishScore: 7 }), "manual");
  assert.equal(o({ kind: "english_test", name: "IELTS", min_value: "6.5 overall, no band below 6.0" }, { englishTest: "IELTS", englishScore: 6 }), "fails");
  assert.equal(o({ kind: "work_experience", min_value: "1 year and 6 months" }, { workMonths: 12 }), "fails");
  assert.equal(o({ kind: "work_experience", min_value: "2 years 6 months" }, { workMonths: 30 }), "meets");
  assert.equal(o({ kind: "min_grade", min_value: "top 10% of the graduating class" }, { gpa: 55, gpaScale: 100 }), "manual");
});
