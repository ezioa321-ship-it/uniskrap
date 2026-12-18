"""Rule-based page classification. Produces *leads* (unverified discoveries), never verified records.

Everything quoted in `snippets` is verbatim page text, so a human or Claude can verify it at the source.
"""
import hashlib
import json
import re
from html.parser import HTMLParser

from ggo.paths import DATA

INTAKE = re.compile(r"\b(?:20(?:26|27)\s*[/–-]\s*(?:20)?2[78]|(?:fall|autumn|spring|winter|summer|intake)\s+2027|2027)\b", re.I)
DEGREE = {
    # word-bounded: "Matemática" and "Management" are not master's degrees
    "masters": re.compile(r"\b(?:master\w*|m\.?sc|mres|mphil|mba|llm|maestr[ií]a|mag[ií]ster|m[aá]ster|mestrado|postgraduate\w*"
                          r"|graduate (?:program\w*|studies|school|admissions?|degrees?)|магистр\w*)\b|(?-i:\bM\.?A\b)|硕士|碩士|修士|석사", re.I),
    "doctoral": re.compile(r"(?:\b(?:ph\.?d|doctoral|doctorate|dphil|promotion|doktorand\w*|doctorat|doctorado|dottorato|аспирантур\w*)\b|博士|박사)", re.I),
}
KIND = {
    "scholarship": re.compile(r"(?:\b(?:scholarships?|bursar(?:y|ies)|tuition (?:fee )?waivers?|stipends?|fellowships?|financial aid|funding opportunit"
                             r"|stipendi\w*|bourses?|becas?|borsa di studio|beurs\w*)|奨学金|장학금|奖学金)", re.I),
    "research_position": re.compile(r"\b(?:ph\.?d (?:position|vacanc|studentship|candidate)s?|doctoral (?:position|researcher|candidate)s?|studentships?|(?:graduate|research) assistantships?)", re.I),
    "admission": re.compile(r"(?:\b(?:admissions?|how to apply|application (?:deadline|procedure|process|period)|entry requirements|apply now"
                           r"|bewerbung\w*|zulassung\w*|candidature|admisi[oó]n|ammissione|toelating)|入学|입학|招生)", re.I),
}
EVIDENCE = re.compile(r"\b(?:deadline|closing date|apply by|applications? (?:open|close|period|window)|"
                      r"submit(?:ted)? (?:by|before)|start(?:s|ing)? (?:date|in)|2027)\b", re.I)
URL_HINT = re.compile(r"master|msc|postgrad|graduate|phd|doctor|scholarship|funding|studentship|fellowship|"
                      r"financial-aid|admission|apply|tuition|vacanc|stipend|bewerb|promotion|bourse|beca|toelating", re.I)
OUT_OF_SCOPE = re.compile(r"post-?doc|post-doctoral|professorship|faculty position|undergraduate|bachelor", re.I)
SKIP_URL = re.compile(r"\.(?:jpe?g|png|gif|svg|zip|docx?|xlsx?|pptx?|mp4|mp3|css|js)(?:$|\?)|/(?:news|events?|blog|staff|people)/", re.I)


class PageText(HTMLParser):
    """Stdlib HTML → title, first h1, meta description, visible text, links."""
    SKIP = {"script", "style", "noscript", "svg", "nav", "footer", "header"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title, self.h1, self.description, self.parts, self.links = "", "", "", [], []
        self._skip, self._in, self._done = 0, None, set()

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in self.SKIP:
            self._skip += 1
        # Only the page's own first <title> and <h1>: icon SVGs (accessibility toolbars) carry <title>s too.
        elif tag in ("title", "h1") and not self._skip and tag not in self._done:
            self._in = tag
        elif tag == "meta" and not self.description and (a.get("name") or a.get("property") or "").lower() in ("description", "og:description"):
            self.description = " ".join((a.get("content") or "").split())
        elif tag == "a" and a.get("href"):
            self.links.append(a["href"])
        if tag in ("p", "li", "br", "div", "h1", "h2", "h3", "h4", "tr", "td"):
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in self.SKIP:
            self._skip = max(0, self._skip - 1)
        elif tag == self._in:
            self._done.add(tag)
            self._in = None

    def handle_data(self, data):
        if self._in == "title":
            self.title += data
            return
        if self._skip:
            return
        if self._in == "h1":
            self.h1 += data
        self.parts.append(data)

    @property
    def text(self) -> str:
        return re.sub(r"[ \t\r\f\v\xa0]+", " ", re.sub(r"\n\s*\n+", "\n", "".join(self.parts))).strip()


def parse_html(html: str) -> PageText:
    p = PageText()
    p.feed(html)
    p.close()
    return p


def load_subjects() -> list[dict]:
    return json.loads((DATA / "subjects.json").read_text())


def sentences(text: str):
    text = re.sub(r"(\b\d{1,2}\.)[ \t]*\n\s*", r"\1 ", text)  # "15.\nMärz" split across HTML elements
    for line in text.split("\n"):
        # no split after a digit: "15. März", "1. October"
        yield from (s.strip() for s in re.split(r"(?<=[^0-9][.!?])\s+", line) if len(s.strip()) > 15)


SEP = re.compile(r"\s+[–—-]\s+|\s*[|»«›‹]\s*")
GENERIC = re.compile(r"^(?:home|admissions?|apply( now)?|scholarships?|financial aid|graduate|postgraduate|programmes?|programs?|study|"
                     r"page|welcome|untitled|inicio|startseite|accueil)$", re.I)


def clean_title(title: str, h1: str, org: str) -> str:
    """The page's own name for itself: drop the site/university suffix and decoration; prefer the h1 when the title is generic."""
    norm = lambda x: re.sub(r"\W+", " ", x).strip().lower()
    org_n = norm(org)
    parts = [p.strip() for p in SEP.split(" ".join(title.split())) if p.strip()]
    keep = [p for p in parts if not (org_n and (norm(p) in org_n or org_n in norm(p))) and len(norm(p)) > 1]
    if len(keep) > 1 and re.fullmatch(r"[A-Z]{2,8}", keep[-1]):
        keep = keep[:-1]  # trailing site acronym ("… | AUBG")
    specific = [p for p in keep if not GENERIC.match(norm(p)) and not re.fullmatch(r"[A-Z]{2,8}", p)]
    best = " – ".join(specific[:2])
    h1 = " ".join(h1.split())
    if not best and 4 <= len(h1) <= 160:
        best = h1
    return (best or " ".join(title.split()))[:200]


def summary(description: str, text: str) -> str:
    """A verbatim description: the page's meta description, else its first substantial sentence."""
    if len(description) >= 40:
        return description[:300]
    return next((s[:300] for s in sentences(text) if len(s) >= 80 and s.count(" ") >= 10), "")


FACTS = {
    "duration": re.compile(r"\b(?:\d+(?:[.,]5)?|one|two|three|four|five)[- ](?:years?|semesters?|months?|terms?|años|semestres|jahre|semester)\b"
                           r"|\b\d{2,3}\s*(?:ECTS|credits|credit points)\b", re.I),
    "language": re.compile(r"\b(?:taught (?:entirely |fully |completely )?in|language of instruction|teaching language|instruction language"
                           r"|unterrichtssprache|lengua de instrucci[oó]n|langue d'enseignement)\b", re.I),
    # a fee sentence names an amount: a currency sign or code next to a number (a year alone is not a fee)
    "tuition": re.compile(r"\b(?:tuition|fees?|arancel|matr[ií]cula|studiengebühr\w*|frais de scolarit[ée])\b.{0,80}"
                          r"(?:(?:[€$£¥₹৳]|\b(?:EUR|USD|GBP|CHF|SEK|NOK|DKK|CAD|AUD|NZD|JPY|INR|BDT)\b)\s?\d|\d[\d.,\s]*\s?(?:€|EUR|USD|GBP|CHF|SEK|NOK|DKK|CAD|AUD|NZD|JPY|INR|BDT|UF|euros?|dollars?|pounds?)\b)", re.I),
    "funding": re.compile(r"\b(?:fully[- ]funded|scholarships?|stipends?|tuition waivers?|funded (?:position|place)s?|becas?|bourses?|stipendi\w*)\b", re.I),
}


def facts(text: str) -> dict:
    """First sentence per topic, verbatim, so a reader sees duration / language / fees / funding at a glance (unchecked)."""
    out = {}
    for s in sentences(text):
        for k, rx in FACTS.items():
            if k not in out and len(s) <= 260 and rx.search(s) and not (k == "duration" and re.search(r"experience|ago|since|founded|aged?\b|older|mayores|edad|alter", s, re.I)):
                out[k] = s
    return out


def match_subjects(head: str, low: str, subjects: list[dict]) -> list[str]:
    """Subjects named in the title/URL, or mentioned at least 3 times in the text (generic words are common)."""
    hits = []
    for s in subjects:
        rx = re.compile(r"\b(?:" + "|".join(map(re.escape, s["keywords"])) + r")\b")
        n = len(rx.findall(low))
        if rx.search(head) or n >= 3:
            hits.append((bool(rx.search(head)), n, s["slug"]))
    return [slug for *_, slug in sorted(hits, reverse=True)[:4]]


def classify(url: str, title: str, text: str, subjects: list[dict], description: str = "") -> dict | None:
    """Return lead fields, or None when the page is not a graduate opportunity page."""
    head = f"{title}\n{url}"
    # A page titled for one level ("Doctorado en …") is about that level, whatever else the page mentions.
    degrees = [d for d, rx in DEGREE.items() if rx.search(title)] \
        or [d for d, rx in DEGREE.items() if rx.search(head) or len(rx.findall(text)) >= 2]
    kinds = {k: len(rx.findall(head)) * 5 + len(rx.findall(text)) for k, rx in KIND.items()}
    kind, score = max(kinds.items(), key=lambda kv: kv[1])
    if not degrees or score < 2 or OUT_OF_SCOPE.search(title):
        return None
    if any(rx.search(title) for rx in DEGREE.values()) and not any(KIND[k].search(head) for k in ("scholarship", "research_position")):
        kind = "admission"  # a programme page that mentions funding is still a programme
    low = f"{title}\n{text}".lower()
    snippets, seen = [], set()
    for s in sentences(text):
        if EVIDENCE.search(s) and s not in seen:
            seen.add(s)
            snippets.append(s[:300])
            if len(snippets) == 4:
                break
    return {
        "kind": kind,
        "degrees": degrees,
        "subjects": match_subjects(head.lower(), low, subjects),
        "intake_2027": bool(INTAKE.search(f"{title}\n{text}")),
        "snippets": snippets,
        "summary": summary(description, text),
        "facts": facts(text),
    }


def url_score(url: str) -> int:
    if SKIP_URL.search(url):
        return 0
    return len(URL_HINT.findall(url)) + (3 if "2027" in url else 0)


def text_hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def lead_id(url: str) -> str:
    return hashlib.sha1(url.encode()).hexdigest()[:12]
