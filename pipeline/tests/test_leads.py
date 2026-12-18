from ggo.crawl import canonical, merge, same_site
from ggo.leads import classify, load_subjects, parse_html, url_score

SUBJECTS = load_subjects()
PAGE = """<html><head><title>MSc Food Safety - Admissions</title><script>var x="2027 PhD";</script></head>
<body><nav>Home Admissions</nav><h1>MSc Food Safety</h1>
<p>Applications for the master's programme starting in September 2027 open on 1 October 2026.</p>
<p>Application deadline: 15.<span>\n</span>März 2027 for international applicants.</p>
<p>Our food safety and food microbiology labs are world class. Food safety matters.</p>
<a href="/apply">Apply now</a></body></html>"""


def test_parse_html_strips_script_and_nav():
    p = parse_html(PAGE)
    assert p.title.startswith("MSc Food Safety")
    assert "var x" not in p.text and "Home Admissions" not in p.text
    assert p.links == ["/apply"]


def test_classify_admission_page():
    p = parse_html(PAGE)
    lead = classify("https://u.example/msc-food-safety", p.title, p.text, SUBJECTS)
    assert lead["kind"] == "admission" and lead["degrees"] == ["masters"]
    assert lead["intake_2027"] and lead["subjects"][0] == "food-safety"
    assert any("15. März 2027" in s for s in lead["snippets"])  # date not split mid-sentence or across elements
    assert all(s in p.text.replace("15.\n", "15. ") for s in lead["snippets"])  # evidence is verbatim


def test_irrelevant_and_out_of_scope_pages_dropped():
    assert classify("https://u.example/news", "Campus news", "The cafeteria reopened.", SUBJECTS) is None
    text = "PhD holders may apply. Fellowship stipend. Fellowship funding. Doctoral degree required."
    assert classify("https://u.example/x", "Postdoc fellowship", text, SUBJECTS) is None


def test_non_english_scholarship():
    text = "Das Stipendium für Masterstudierende. Bewerbung bis 31. Mai 2027. Stipendien für Master."
    lead = classify("https://u.example/stipendien", "Master-Stipendium", text, SUBJECTS)
    assert lead["kind"] == "scholarship" and lead["intake_2027"]


def test_url_helpers():
    assert url_score("https://u.example/graduate/phd-scholarship-2027") > url_score("https://u.example/graduate")
    assert url_score("https://u.example/scholarship.pdf.jpg") == 0
    assert canonical("HTTPS://U.Example/a/b/#frag") == "https://u.example/a/b"
    assert same_site("https://grad.u.example/x", "u.example")
    assert not same_site("https://u.example.evil.com/x", "u.example")


def test_merge_tracks_changes():
    other = {"id": "o", "url": "o", "uni": "I2", "hash": "x"}
    first = merge([other], [{"id": "a", "url": "u", "uni": "I1", "hash": "h1"}, {"id": "b", "url": "v", "uni": "I1", "hash": "h"}], "I1", "t1")
    same = merge(first, [{"id": "a", "url": "u", "uni": "I1", "hash": "h1"}], "I1", "t2")
    assert [lead["id"] for lead in same] == ["a", "o"]  # b vanished from I1; other universities untouched
    same = [lead for lead in same if lead["id"] == "a"]
    assert same[0]["first_seen"] == "t1" and same[0]["last_checked"] == "t2" and same[0]["last_changed"] == "t1"
    same[0]["extracted"] = True
    changed = merge(same, [{"id": "a", "url": "u", "uni": "I1", "hash": "h2"}], "I1", "t3")
    assert merge(changed, [], "I1", "t4") == []
    assert merge(same, [], "I1", "t4") == same  # extracted leads are kept
    assert changed[0]["last_changed"] == "t3" and changed[0]["extracted"] is False


def test_crawler_survives_relative_sitemaps_and_broken_sites(monkeypatch, tmp_path):
    """Regression: uio.no lists '/sitemap-….xml' in robots.txt, which used to crash the whole batch."""
    import asyncio

    import httpx

    from ggo import crawl

    def handler(req):
        if req.url.path == "/robots.txt":
            return httpx.Response(200, text="Sitemap: /sm.xml\n")
        if req.url.path == "/sm.xml":
            return httpx.Response(200, text="<urlset><url><loc>/graduate/phd-scholarship</loc></url></urlset>")
        if req.url.path == "/graduate/phd-scholarship":
            return httpx.Response(200, headers={"content-type": "text/html"}, text=(
                "<title>PhD scholarship</title><p>PhD scholarships for doctoral students.</p>"
                "<p>Scholarship deadline: 1 March 2027.</p>"))
        return httpx.Response(404)

    uni = {"id": "I1", "name": "Demo", "country": "XX", "homepage": "https://demo.example", "domain": "demo.example"}

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=True) as c:
            return await crawl.DomainCrawler(c, uni, crawl.load_subjects()).run()

    monkeypatch.setattr(crawl, "DELAY", 0)
    leads, info = asyncio.run(run())
    assert info["status"] == "ok" and leads[0]["url"] == "https://demo.example/graduate/phd-scholarship"
    assert leads[0]["kind"] == "scholarship" and leads[0]["intake_2027"]


A11Y = """<html><head><title>» Doctorado en Astrofísica y Astroinformática | Universidad de Antofagasta</title>
<meta name="description" content="Programa de doctorado acreditado en astrofísica observacional y astroinformática, con becas ANID."></head>
<body><div class="a11y"><svg><title>Herramientas de accesibilidad</title></svg><svg><title>Aumentar texto</title></svg></div>
<h1>Doctorado en Astrofísica y Astroinformática</h1>
<p>El programa tiene una duración de 4 años (8 semestres) y se imparte en español.</p>
<p>Postulaciones 2027 abiertas hasta el 30 de octubre de 2026. Los estudiantes pueden postular a becas ANID de doctorado nacional.</p>
<p>The programme is taught in English and Spanish; doctoral students receive a monthly stipend.</p>
<p>Programa de doctorado con líneas en astronomía. Más información sobre el doctorado y la postulación.</p></body></html>"""


def test_svg_titles_are_not_page_title_and_programme_pages_stay_programmes():
    from ggo.leads import clean_title, summary
    p = parse_html(A11Y)
    assert "accesibilidad" not in p.title and p.h1 == "Doctorado en Astrofísica y Astroinformática"
    title = clean_title(p.title, p.h1, "Universidad de Antofagasta")
    assert title == "Doctorado en Astrofísica y Astroinformática"
    lead = classify("https://www.uantof.cl/doctorados/doctorado-en-astrofisica", title, p.text, SUBJECTS, p.description)
    assert lead["kind"] == "admission" and lead["degrees"] == ["doctoral"]  # mentions becas, but it is a programme page
    assert lead["summary"].startswith("Programa de doctorado acreditado")
    assert "4 años" in lead["facts"]["duration"] and "taught in English" in lead["facts"]["language"]
    assert "becas" in lead["facts"]["funding"]
    assert summary("", "short\nThis is a long enough first sentence that describes the programme well and in detail.") .startswith("This is")


def test_clean_title_prefers_h1_over_generic_titles():
    from ggo.leads import clean_title
    assert clean_title("Admissions | University of Oslo", "Master's programmes in Informatics", "University of Oslo") == "Master's programmes in Informatics"
    assert clean_title("MSc Food Safety - Admissions - Wageningen University", "", "Wageningen University & Research") == "MSc Food Safety"


def test_degree_words_are_whole_words_and_acronym_suffixes_dropped():
    from ggo.leads import DEGREE, clean_title
    assert not DEGREE["masters"].search("Doctorado en Física Matemática, Management and Marine studies")
    assert DEGREE["masters"].search("Maestría en Ingeniería") and DEGREE["masters"].search("MA in History")
    assert not DEGREE["masters"].search("ma questo è")  # lower-case Italian "ma" is not an MA
    for t in ("Documents Required for Graduate Studies", "Программа магистратуры", "硕士研究生招生", "Postgraduate admissions"):
        assert DEGREE["masters"].search(t), t
    assert clean_title("Full Scholarships Available - AUBG", "", "American University in Bulgaria") == "Full Scholarships Available"
    assert clean_title("Apply Now - Admissions | AUBG", "Executive MBA admissions", "American University in Bulgaria") == "Executive MBA admissions"


def test_facts_skip_ages_and_years_that_are_not_fees():
    from ggo.leads import facts
    f = facts("Mayores de 25 y 45 años pueden postular por la vía especial.\nPlazos de admisión y matrícula en estudios oficiales de doctorado 2026/2027.\n"
              "The programme lasts 2 years and tuition is EUR 2,500 per year for all students.")
    assert f["duration"].startswith("The programme lasts") and "EUR 2,500" in f["tuition"]
