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
    "masters": re.compile(r"\b(?:master'?s?|m\.?sc|m\.?a\.?|mres|mphil|postgraduate taught|graduate program)", re.I),
    "doctoral": re.compile(r"(?:\b(?:ph\.?d|doctoral|doctorate|dphil|promotion|doktorand\w*|doctorat|doctorado|dottorato)\b|博士|박사)", re.I),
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
    """Stdlib HTML → title, visible text, links."""
    SKIP = {"script", "style", "noscript", "svg", "nav", "footer", "header"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title, self.parts, self.links, self._skip, self._in_title = "", [], [], 0, False

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self._skip += 1
        elif tag == "title":
            self._in_title = True
        elif tag == "a":
            href = dict(attrs).get("href")
            if href:
                self.links.append(href)
        if tag in ("p", "li", "br", "div", "h1", "h2", "h3", "h4", "tr", "td"):
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in self.SKIP:
            self._skip = max(0, self._skip - 1)
        elif tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        elif not self._skip:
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


def match_subjects(head: str, low: str, subjects: list[dict]) -> list[str]:
    """Subjects named in the title/URL, or mentioned at least 3 times in the text (generic words are common)."""
    hits = []
    for s in subjects:
        rx = re.compile(r"\b(?:" + "|".join(map(re.escape, s["keywords"])) + r")\b")
        n = len(rx.findall(low))
        if rx.search(head) or n >= 3:
            hits.append((bool(rx.search(head)), n, s["slug"]))
    return [slug for *_, slug in sorted(hits, reverse=True)[:4]]


def classify(url: str, title: str, text: str, subjects: list[dict]) -> dict | None:
    """Return lead fields, or None when the page is not a graduate opportunity page."""
    head = f"{title}\n{url}"
    degrees = [d for d, rx in DEGREE.items() if rx.search(head) or len(rx.findall(text)) >= 2]
    kinds = {k: len(rx.findall(head)) * 5 + len(rx.findall(text)) for k, rx in KIND.items()}
    kind, score = max(kinds.items(), key=lambda kv: kv[1])
    if not degrees or score < 2 or OUT_OF_SCOPE.search(title):
        return None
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
    }


def url_score(url: str) -> int:
    if SKIP_URL.search(url):
        return 0
    return len(URL_HINT.findall(url)) + (3 if "2027" in url else 0)


def text_hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def lead_id(url: str) -> str:
    return hashlib.sha1(url.encode()).hexdigest()[:12]
