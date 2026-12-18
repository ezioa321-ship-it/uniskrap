"""Polite batch crawler: robots.txt → sitemap (or homepage links) → candidate pages → leads.

Usage: python -m ggo.crawl --batch 200 [--domains du.ac.bd,tum.de]
Each run takes the least-recently-crawled university domains (best research rank first among ties),
so repeated scheduled runs sweep every institution over time. Never bypasses logins or CAPTCHAs:
anything non-public simply yields no lead.
"""
import argparse
import asyncio
import gzip
import json
import os
import re
import time
from datetime import UTC, datetime
from urllib.parse import urljoin, urlsplit, urlunsplit
from urllib.robotparser import RobotFileParser

import httpx

from ggo.leads import classify, clean_title, lead_id, load_subjects, parse_html, text_hash, url_score
from ggo.paths import DATA, ROOT

UA = "GGO-Bot/0.2 (graduate-opportunity indexer; " + (os.environ.get("GGO_BOT_CONTACT") or "respects robots.txt") + ")"
STATE = ROOT / "pipeline" / "state" / "crawl_state.json"
LEADS = DATA / "leads"
DELAY = float(os.environ.get("GGO_DOMAIN_DELAY", "3"))  # seconds between requests to one domain
PAGES_PER_DOMAIN = 8
MAX_BYTES = 3_000_000
LOC = re.compile(rb"<loc>\s*([^<\s]+)\s*</loc>")


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def canonical(url: str) -> str:
    p = urlsplit(url)
    return urlunsplit((p.scheme.lower(), p.netloc.lower(), p.path.rstrip("/") or "/", p.query, ""))


def same_site(url: str, domain: str) -> bool:
    host = (urlsplit(url).hostname or "").lower()
    return host == domain or host.endswith("." + domain)


class DomainCrawler:
    def __init__(self, client: httpx.AsyncClient, uni: dict, subjects: list[dict]):
        self.c, self.uni, self.subjects = client, uni, subjects
        self.domain = uni["domain"]
        self.base = f"{urlsplit(uni['homepage']).scheme or 'https'}://{urlsplit(uni['homepage']).hostname}"
        self.robots = RobotFileParser()
        self.requests = 0
        self._last = 0.0
        self.delay = DELAY

    async def get(self, url: str) -> httpx.Response | None:
        wait = self._last + self.delay - time.monotonic()
        if wait > 0:
            await asyncio.sleep(wait)
        self._last = time.monotonic()
        self.requests += 1
        try:
            async with self.c.stream("GET", url) as r:
                body = b""
                async for chunk in r.aiter_bytes():
                    body += chunk
                    if len(body) > MAX_BYTES:
                        break
                r._content = body
                return r
        except (httpx.HTTPError, httpx.InvalidURL, ValueError, UnicodeError):  # bad/odd URLs = failed fetch
            return None

    async def load_robots(self) -> None:
        r = await self.get(self.base + "/robots.txt")
        if r is not None and r.status_code in (401, 403):
            self.robots.disallow_all = True  # stdlib convention: access-restricted robots = no crawling
        elif r is not None and r.status_code == 200:
            self.robots.parse(r.text.splitlines())
        else:
            self.robots.allow_all = True
        self.delay = max(DELAY, float(self.robots.crawl_delay(UA) or 0))

    def allowed(self, url: str) -> bool:
        return self.robots.can_fetch(UA, url)

    async def sitemap_urls(self) -> list[str]:
        queue = [urljoin(self.base + "/", sm) for sm in (self.robots.site_maps() or ["/sitemap.xml"])][:3]
        urls, fetched = [], 0
        while queue and fetched < 6:
            sm = queue.pop(0)
            if not self.allowed(sm):
                continue
            r = await self.get(sm)
            fetched += 1
            if r is None or r.status_code != 200:
                continue
            body = r.content
            if body[:2] == b"\x1f\x8b":
                try:
                    body = gzip.decompress(body)
                except (OSError, EOFError):
                    continue
            locs = [urljoin(sm, m.decode("utf-8", "ignore")) for m in LOC.findall(body)]  # some sites use relative locs
            if b"<sitemapindex" in body[:2000]:
                queue += sorted(locs, key=url_score, reverse=True)[:4]  # follow the most relevant children
            else:
                urls += locs
        return urls

    async def homepage_links(self) -> list[str]:
        r = await self.get(self.uni["homepage"])
        if r is None or r.status_code != 200 or "html" not in r.headers.get("content-type", ""):
            return []
        return [urljoin(str(r.url), href) for href in parse_html(r.text).links]

    async def run(self) -> tuple[list[dict], dict]:
        await self.load_robots()
        if self.robots.disallow_all:
            return [], {"status": "robots_disallow"}
        if self.delay > 30:
            return [], {"status": "crawl_delay_too_long"}  # honour it by not crawling in a batch run
        found = await self.sitemap_urls()
        source = "sitemap"
        if not any(url_score(u) for u in found):
            found, source = await self.homepage_links(), "homepage"
        candidates = sorted({canonical(u) for u in found if same_site(u, self.domain) and url_score(u)},
                            key=lambda u: (-url_score(u), len(u)))
        leads = []
        for url in candidates[:PAGES_PER_DOMAIN]:
            if not self.allowed(url):
                continue
            r = await self.get(url)
            if r is None or r.status_code != 200 or not same_site(str(r.url), self.domain) \
                    or "html" not in r.headers.get("content-type", ""):
                continue  # off-site redirect (e.g. login) or non-HTML. shortcut: PDFs skipped until PDF text extraction is added
            lead = self.lead(url, r.text)
            if lead:
                leads.append(lead)
        return leads, {"status": "ok", "discovery": source, "candidates": len(candidates), "leads": len(leads)}

    def lead(self, url: str, html: str) -> dict | None:
        page = parse_html(html)
        title = clean_title(page.title, page.h1, self.uni["name"])
        info = classify(url, title, page.text, self.subjects, page.description)
        if not info:
            return None
        return {"id": lead_id(url), "url": url, "title": title or url, "uni": self.uni["id"], "uni_name": self.uni["name"],
                "country": self.uni["country"], **info, "hash": text_hash(page.text), "status": "unverified_discovery"}

    async def refresh(self, urls: list[str]) -> dict[str, dict | None]:
        """Re-read known lead pages (same politeness rules). url → new lead, None = no longer a lead; missing = fetch failed."""
        await self.load_robots()
        out = {}
        if self.robots.disallow_all or self.delay > 30:
            return {u: None for u in urls} if self.robots.disallow_all else {}
        for url in urls:
            if not self.allowed(url):
                out[url] = None
                continue
            r = await self.get(url)
            if r is None or r.status_code >= 500:
                continue  # transient: keep the old lead
            ok = r.status_code == 200 and same_site(str(r.url), self.domain) and "html" in r.headers.get("content-type", "")
            out[url] = self.lead(url, r.text) if ok else None
        return out


def load_json(path, default):
    return json.loads(path.read_text()) if path.exists() else default


def merge(existing: list[dict], fresh: list[dict], uni_id: str, ts: str) -> list[dict]:
    """Replace one university's leads with a fresh crawl; keep first_seen, bump last_changed only on text change.
    Leads no longer found are dropped unless a record was already extracted from them."""
    fresh_ids = {lead["id"] for lead in fresh}
    by_id = {lead["id"]: lead for lead in existing
             if lead["uni"] != uni_id or lead["id"] in fresh_ids or lead.get("extracted")}
    for lead in fresh:
        old = by_id.get(lead["id"])
        lead["first_seen"] = old["first_seen"] if old else ts
        lead["last_checked"] = ts
        lead["last_changed"] = ts if not old or old["hash"] != lead["hash"] else old.get("last_changed", ts)
        if old and old.get("extracted"):
            lead["extracted"] = old["extracted"] and old["hash"] == lead["hash"]  # changed page needs re-extraction
        by_id[lead["id"]] = lead
    return sorted(by_id.values(), key=lambda lead: (lead["uni"], lead["url"]))


def pick(unis: list[dict], state: dict, batch: int, only: set[str] | None) -> list[dict]:
    pool = [u for u in unis if u["domain"] and u["homepage"] and (not only or u["domain"] in only)]
    return sorted(pool, key=lambda u: (state.get(u["domain"], {}).get("last_crawled", ""), u["research_rank"]))[:batch]


async def crawl(batch: int, only: set[str] | None, concurrency: int) -> None:
    # Scholarship providers (government portals etc.) crawl like universities, ahead of them (rank 0).
    providers = [{**p, "domain": urlsplit(p["homepage"]).hostname.removeprefix("www."), "research_rank": 0}
                 for p in load_json(DATA / "providers.json", [])]
    unis = providers + load_json(DATA / "universities.json", [])
    state = load_json(STATE, {})
    subjects = load_subjects()
    todo = pick(unis, state, batch, only)
    results: dict[str, tuple[dict, list[dict], dict]] = {}
    sem = asyncio.Semaphore(concurrency)

    async def one(client, uni):
        async with sem:
            dc = DomainCrawler(client, uni, subjects)
            try:
                leads, info = await asyncio.wait_for(dc.run(), timeout=240)
            except TimeoutError:
                leads, info = [], {"status": "timeout"}
            except Exception as e:  # one broken site must never sink the whole batch
                leads, info = [], {"status": "error", "error": repr(e)[:200]}
            info["requests"] = dc.requests
            results[uni["domain"]] = (uni, leads, info)

    limits = httpx.Limits(max_connections=concurrency * 2)
    async with httpx.AsyncClient(headers={"User-Agent": UA}, timeout=20, follow_redirects=True, limits=limits,
                                 max_redirects=5) as client:
        await asyncio.gather(*(one(client, u) for u in todo))

    ts = now()
    LEADS.mkdir(parents=True, exist_ok=True)
    for cc in sorted({uni["country"] for uni, _, _ in results.values()}):
        path = LEADS / f"{cc}.json"
        leads = load_json(path, [])
        for uni, fresh, info in (v for v in results.values() if v[0]["country"] == cc):
            if info["status"] == "ok":  # a failed fetch must not wipe known leads
                leads = merge(leads, fresh, uni["id"], ts)
        path.write_text(json.dumps(leads, ensure_ascii=False, indent=0))
    for domain, (_, _, info) in results.items():
        prev = state.get(domain, {})
        failures = 0 if info["status"] == "ok" else prev.get("failures", 0) + 1
        state[domain] = {**info, "last_crawled": ts, "failures": failures}
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(state, indent=0, sort_keys=True))
    n = sum(len(v[1]) for v in results.values())
    print(f"crawled {len(results)} domains, {sum(v[2]['requests'] for v in results.values())} requests, {n} leads")


async def refresh(limit: int, concurrency: int) -> None:
    """Re-read the `limit` least-recently-checked known leads, so parser fixes reach existing data without a full re-crawl."""
    providers = [{**p, "domain": urlsplit(p["homepage"]).hostname.removeprefix("www.")} for p in load_json(DATA / "providers.json", [])]
    by_id = {u["id"]: u for u in providers + load_json(DATA / "universities.json", [])}
    files = {path: load_json(path, []) for path in sorted(LEADS.glob("*.json"))}
    todo = sorted((lead for leads in files.values() for lead in leads if not lead.get("extracted") and lead["uni"] in by_id),
                  key=lambda lead: lead.get("last_checked", ""))[:limit]
    groups: dict[str, list[str]] = {}
    for lead in todo:
        groups.setdefault(lead["uni"], []).append(lead["url"])
    subjects, sem, fresh = load_subjects(), asyncio.Semaphore(concurrency), {}

    async def one(client, uni_id, urls):
        async with sem:
            dc = DomainCrawler(client, by_id[uni_id], subjects)
            try:
                fresh.update(await asyncio.wait_for(dc.refresh(urls), timeout=60 + 10 * len(urls)))
            except Exception:  # one broken site must never sink the run; its leads stay as they were
                pass

    async with httpx.AsyncClient(headers={"User-Agent": UA}, timeout=20, follow_redirects=True,
                                 limits=httpx.Limits(max_connections=concurrency * 2), max_redirects=5) as client:
        await asyncio.gather(*(one(client, u, urls) for u, urls in groups.items()))
    ts, updated, dropped = now(), 0, 0
    for path, leads in files.items():
        out = []
        for old in leads:
            if old["url"] not in fresh:
                out.append(old)
            elif (new := fresh[old["url"]]) is None:
                dropped += 1
            else:
                new.update(first_seen=old.get("first_seen", ts), last_checked=ts,
                           last_changed=ts if new["hash"] != old.get("hash") else old.get("last_changed", ts))
                out.append(new)
                updated += 1
        path.write_text(json.dumps(out, ensure_ascii=False, indent=0))
    print(f"refreshed {updated} leads, dropped {dropped}, {len(todo) - updated - dropped} unchanged (fetch failed)")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--batch", type=int, default=150)
    ap.add_argument("--concurrency", type=int, default=20)
    ap.add_argument("--domains", help="comma-separated domains to crawl (testing)")
    ap.add_argument("--refresh", type=int, default=0, help="re-read this many known leads instead of crawling new sites")
    a = ap.parse_args()
    if a.refresh:
        asyncio.run(refresh(a.refresh, a.concurrency))
    else:
        asyncio.run(crawl(a.batch, set(a.domains.split(",")) if a.domains else None, a.concurrency))


if __name__ == "__main__":
    main()
