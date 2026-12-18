// Static guidance content. Links only, no fees, dates or rules: those change and must be read on the official page.
// `checked` = date the link was last opened by an automated check; null = the site blocks automated checks.

export const LINKS_CHECKED = "2026-12-14";
const L = (name, href, checked = LINKS_CHECKED) => ({ name, href, checked });
const X = (name, href) => L(name, href, null);

export const COUNTRY_GUIDES = [
  { cc: "DE", study: L("Study in Germany (DAAD)", "https://www.study-in-germany.de/en/"),
    funding: [L("DAAD scholarship database", "https://www2.daad.de/deutschland/stipendium/datenbank/en/21148-scholarship-database/")],
    visa: L("Federal Foreign Office: visa service", "https://www.auswaertiges-amt.de/en/visa-service") },
  { cc: "FR", study: L("Campus France", "https://www.campusfrance.org/en"),
    funding: [L("CampusBourses scholarship search", "https://campusbourses.campusfrance.org/")],
    visa: X("France-Visas", "https://france-visas.gouv.fr/en/") },
  { cc: "NL", study: L("Study in NL", "https://www.studyinnl.org/"),
    funding: [L("Study in NL: scholarships", "https://www.studyinnl.org/finances/scholarships")],
    visa: L("IND (Immigration and Naturalisation Service)", "https://ind.nl/en") },
  { cc: "SE", study: L("Study in Sweden", "https://studyinsweden.se/"),
    funding: [L("Swedish Institute scholarships", "https://si.se/en/apply/scholarships/")],
    visa: L("Swedish Migration Agency: studying in Sweden", "https://www.migrationsverket.se/English/Private-individuals/Studying-and-researching-in-Sweden.html") },
  { cc: "FI", study: L("Study in Finland", "https://www.studyinfinland.fi/"),
    funding: [L("Study in Finland: scholarships", "https://www.studyinfinland.fi/scholarships")],
    visa: X("Finnish Immigration Service: studying", "https://migri.fi/en/studying-in-finland") },
  { cc: "NO", study: L("Study in Norway", "https://www.studyinnorway.no/"), funding: [],
    visa: L("UDI: study permits", "https://www.udi.no/en/want-to-apply/studies/") },
  { cc: "HU", study: L("Study in Hungary", "https://studyinhungary.hu/"),
    funding: [L("Stipendium Hungaricum", "https://stipendiumhungaricum.hu/")],
    visa: L("National Directorate-General for Aliens Policing", "https://oif.gov.hu/") },
  { cc: "IT", study: L("Study in Italy (Ministry of Foreign Affairs)", "https://studyinitaly.esteri.it/"), funding: [],
    visa: L("Visa for Italy", "https://vistoperitalia.esteri.it/") },
  { cc: "IE", study: L("Education in Ireland", "https://www.educationinireland.com/"),
    funding: [L("Higher Education Authority", "https://hea.ie/")],
    visa: L("Irish Immigration Service", "https://www.irishimmigration.ie/") },
  { cc: "GB", study: X("Study UK (British Council)", "https://study-uk.britishcouncil.org/"),
    funding: [X("Chevening", "https://www.chevening.org/")],
    visa: L("GOV.UK: Student visa", "https://www.gov.uk/student-visa") },
  { cc: "US", study: L("EducationUSA", "https://educationusa.state.gov/"),
    funding: [L("Fulbright Foreign Student Program", "https://foreign.fulbrightonline.org/")],
    visa: X("U.S. Department of State: student visa", "https://travel.state.gov/content/travel/en/us-visas/study/student-visa.html") },
  { cc: "CA", study: L("EduCanada", "https://www.educanada.ca/"),
    funding: [L("EduCanada: scholarships", "https://www.educanada.ca/scholarships-bourses/index.aspx?lang=eng")],
    visa: X("IRCC: study in Canada", "https://www.canada.ca/en/immigration-refugees-citizenship/services/study-canada.html") },
  { cc: "AU", study: L("Study Australia", "https://www.studyaustralia.gov.au/"),
    funding: [X("Research Training Program", "https://www.education.gov.au/research-block-grants/research-training-program")],
    visa: L("Home Affairs: Student visa (subclass 500)", "https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/student-500") },
  { cc: "NZ", study: X("Study with New Zealand", "https://www.studywithnewzealand.govt.nz/"),
    funding: [L("MFAT: Manaaki New Zealand Scholarships", "https://www.mfat.govt.nz/en/aid-and-development/scholarships/")],
    visa: L("Immigration New Zealand", "https://www.immigration.govt.nz/") },
  { cc: "JP", study: L("Study in Japan", "https://www.studyinjapan.go.jp/en/"), funding: [],
    visa: X("Ministry of Foreign Affairs: visas", "https://www.mofa.go.jp/j_info/visit/visa/") },
  { cc: "KR", study: L("Study in Korea", "https://www.studyinkorea.go.kr/"), funding: [],
    visa: L("Korea Visa Portal", "https://www.visa.go.kr/") },
  { cc: "TR", study: L("Türkiye Scholarships", "https://www.turkiyeburslari.gov.tr/"), funding: [],
    visa: L("Ministry of Foreign Affairs: visa information", "https://www.mfa.gov.tr/visa-information-for-foreigners.en.mfa") },
];

export const EU_LINKS = [
  L("Erasmus+", "https://erasmus-plus.ec.europa.eu/"),
  L("Erasmus Mundus catalogue", "https://www.eacea.ec.europa.eu/scholarships/erasmus-mundus-catalogue_en"),
  L("EURAXESS (research jobs and funded PhDs in Europe)", "https://euraxess.ec.europa.eu/"),
];

export const TEST_LINKS = [
  L("IELTS", "https://www.ielts.org/"), L("TOEFL (ETS)", "https://www.ets.org/toefl.html"),
  L("PTE Academic", "https://www.pearsonpte.com/"), L("Duolingo English Test", "https://englishtest.duolingo.com/"),
];

// Guidance sections: [heading, [ [title, html] ... ] ]. General practice only; no institution-specific rules.
export const PREP = [
  ["Academic documents", [
    ["Academic CV", `<p>Two pages is usual for Master's applicants; PhD applicants may need more for publications. Order: contact details,
      education (degree, institution, dates, grade and scale), research experience, publications, work experience, skills, awards, referees.</p>
      <p>Put your grade with its scale ("CGPA 3.62 / 4.00"). List methods and tools you actually used. No photo, age or marital status unless the call asks for them.</p>`],
    ["Statement of purpose / motivation letter", `<p>Answer three questions: why this field, why this programme (name specific courses, labs or staff), and why now (what you have done that prepares you).
      Open with a concrete experience, not a quotation. Keep to the published word or page limit; 800–1,000 words is common when none is given.</p>`],
    ["Research proposal (PhD)", `<p>Title; background and gap (what is known, what is missing); research questions; methods and data; expected contribution; timeline; key references.
      Match the length the call asks for. Show the proposal to the potential supervisor before applying when the call allows it.</p>`],
    ["Personal statement", `<p>Usually broader than a statement of purpose: who you are, what shaped your goals, obstacles you handled. Use evidence, not adjectives.</p>`],
    ["Recommendation letters", `<p>Ask 4–6 weeks before the deadline. Send each referee your CV, the programme list with deadlines, your statement draft and a short note on what you
      did with them (course, project, grade). Prefer referees who supervised your research or work.</p>`],
    ["Transcripts, certificates and translations", `<ul><li>Degree certificate and full transcript, with the grading scale explained.</li>
      <li>Certified translations if documents are not in English or the language the institution asks for.</li>
      <li>Some countries require attestation or verification by a national body: check the official country or university page.</li>
      <li>Passport copy (valid well beyond your intended start date).</li></ul>`],
  ]],
  ["Tests and language requirements", [
    ["Which tests are accepted", `<p>Each programme publishes the tests and minimum scores it accepts, often with sub-score minimums. Record the requirement in your
      tracker notes together with the link to the page that states it.</p>`],
    ["Score validity", `<p>Test providers state how long results are reported for, and institutions decide how old a result they accept. Check both on the official pages
      before you book. Your test date is stored in your profile, so the planner can show how old your result is.</p>`],
    ["Waivers", `<p>Some institutions waive the English test, for example after a degree taught in English. Only rely on a waiver that the institution itself publishes,
      and keep the page link and any confirmation email.</p>`],
  ]],
  ["Application planning", [
    ["Fees and fee waivers", `<p>Application fees vary by institution. Fee waivers, where offered, are announced by the institution: ask the admissions office before paying if you think you qualify.</p>`],
    ["Scholarship-specific steps", `<p>Many scholarships need a separate application, sometimes with an earlier deadline than admission, and some need a nomination by the university.
      The detail page of each scholarship says whether a separate application is needed when the source states it.</p>`],
    ["Contacting a supervisor", `<p>Read two or three of their recent papers first. Keep the email short: who you are, the specific link to their work, your relevant experience,
      a one-paragraph research idea, and a question (are they taking students for the next intake?). Attach your CV. Follow up once after two weeks.</p>`],
    ["Interviews", `<p>Prepare a 2-minute summary of your background, one research project explained in plain words, why this programme, and two questions for the panel.
      Test your camera, microphone and connection for online interviews.</p>`],
    ["File naming and organisation", `<p>One folder per application. Name files <code>Surname_Firstname_Document_Programme.pdf</code>. Keep the final submitted
      versions and a screenshot or PDF of the submission confirmation.</p>`],
  ]],
];

export const TEMPLATES = [
  ["Academic CV outline", `FIRSTNAME SURNAME
Email · Phone · City, Country · LinkedIn / ORCID / GitHub

EDUCATION
Degree, Subject — University, Country (Month Year – Month Year)
Grade: [value] / [scale]   Thesis: [title] (supervisor: [name])

RESEARCH EXPERIENCE
Role — Lab / Group, Institution (Month Year – Month Year)
- What you did, with the method or tool and the result

PUBLICATIONS
[Authors] ([Year]). [Title]. [Journal / Conference]. [DOI]

WORK EXPERIENCE
Role — Organisation (Month Year – Month Year)
- Responsibility and outcome

SKILLS
Laboratory / Analytical: …   Software: …   Languages: English ([test] [score]), …

AWARDS
[Award], [Year]

REFEREES
Name, Title, Institution, Email`],
  ["Statement of purpose outline", `1. Opening: a specific moment or problem that drew you to [field].
2. Preparation: degree, key courses, project/thesis and what you learned (methods, results).
3. Experience: research or work since graduating, and the skills it gave you.
4. Why this programme: [courses / labs / staff] at [university] and how they fit your goals.
5. Goals: what you want to do after the degree, and how this programme leads there.
6. Close: one or two sentences tying it together.`],
  ["Motivation letter (scholarship)", `Dear Selection Committee,

I am applying for the [scholarship name] to study [programme] at [university] starting [intake].

[Paragraph 1: your background and main achievement.]
[Paragraph 2: why this programme and this country.]
[Paragraph 3: how you meet the scholarship's stated criteria (quote them) with evidence.]
[Paragraph 4: your plan after graduation and the impact on your field or home country.]

Yours sincerely,
[Name]`],
  ["Research proposal outline", `Title:
1. Background and problem (what is known, with key references)
2. Gap and research questions (RQ1, RQ2 …)
3. Objectives
4. Methods and data (design, samples, analysis, ethics)
5. Expected results and contribution
6. Timeline (year by year)
7. References`],
  ["Supervisor enquiry email", `Subject: Prospective PhD student — [topic] — [intake]

Dear Professor [Surname],

I am [name], a [degree] graduate in [subject] from [university] (grade [value]/[scale]). I read your paper "[title]" ([year]) and am interested in [specific question it raises].

In my [thesis / role] I [what you did, method, result]. I would like to work on [one-sentence idea] in your group.

Are you planning to take PhD students for [intake]? I have attached my CV and a short outline.

Kind regards,
[Name]
[Email] · [ORCID / LinkedIn]`],
  ["Recommendation request email", `Subject: Request for a recommendation letter — [programme], deadline [date]

Dear [Title Surname],

I am applying to [programme(s)] and would be grateful if you could write a recommendation letter for me. You know my work from [course / project], where I [specific contribution].

The first deadline is [date]. I have attached my CV, draft statement and a list of programmes with submission instructions. I am happy to meet to discuss.

Thank you for considering this.
[Name]`],
  ["Application checklist", `[ ] Programme requirements read on the official page (link saved)
[ ] Deadline and time zone noted; scholarship deadline noted separately
[ ] CV updated for this programme
[ ] Statement / motivation letter tailored and within the word limit
[ ] Research proposal (if required)
[ ] Transcripts and degree certificate (+ certified translations if needed)
[ ] English test result valid on the date required
[ ] Referees asked and confirmed; links sent
[ ] Passport valid
[ ] Application fee paid or waiver confirmed
[ ] Scholarship application submitted (if separate)
[ ] Confirmation email / PDF saved`],
];
