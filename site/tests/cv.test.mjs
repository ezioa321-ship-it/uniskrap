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
