"""Import every higher-education institution from OpenAlex (CC0, free) into site/data/universities.json.

Usage: python -m ggo.universities
research_rank orders institutions by OpenAlex h-index. It is an open research-strength proxy,
NOT a QS or US News rank (those datasets are proprietary and are only linked to, never copied).
"""
import json
import time
from urllib.parse import urlsplit

import httpx

from ggo.paths import DATA

API = "https://api.openalex.org/institutions"
FIELDS = "id,display_name,homepage_url,country_code,ror,summary_stats,geo,works_count"


def domain_of(url: str | None) -> str | None:
    host = (urlsplit(url).hostname or "") if url else ""
    return host.lower().removeprefix("www.") or None


def get(client: httpx.Client, **params) -> dict:
    r = client.get(API, params={"filter": "type:education", **params})
    r.raise_for_status()
    time.sleep(0.2)
    return r.json()


def fetch_all(client: httpx.Client) -> list[dict]:
    # Anonymous access allows page-based paging up to 10k results, so page per country.
    groups = get(client, group_by="country_code")["group_by"]
    rows = []
    for g in groups:
        cc = g["key"].rsplit("/", 1)[-1]
        if cc == "unknown":
            continue
        for page in range(1, min(50, -(-g["count"] // 200)) + 1):
            rows += get(client, filter=f"type:education,country_code:{cc}", **{"per-page": 200, "page": page},
                        select=FIELDS)["results"]
    return rows


def normalize(raw: list[dict]) -> list[dict]:
    out = []
    for i in raw:
        if not i.get("country_code"):
            continue
        out.append({
            "id": i["id"].rsplit("/", 1)[-1],
            "name": i["display_name"],
            "country": i["country_code"],
            "city": (i.get("geo") or {}).get("city"),
            "homepage": i.get("homepage_url"),
            "domain": domain_of(i.get("homepage_url")),
            "h_index": (i.get("summary_stats") or {}).get("h_index") or 0,
            "works": i.get("works_count") or 0,
        })
    out.sort(key=lambda u: (-u["h_index"], -u["works"], u["name"]))
    for rank, u in enumerate(out, 1):
        u["research_rank"] = rank
    return out


def main() -> None:
    with httpx.Client(timeout=60, headers={"User-Agent": "GGO-Bot/0.2 (academic opportunity indexer)"}) as c:
        unis = normalize(fetch_all(c))
    (DATA / "universities.json").write_text(json.dumps(unis, ensure_ascii=False, separators=(",", ":")))
    print(f"universities: {len(unis)} in {len({u['country'] for u in unis})} countries")


if __name__ == "__main__":
    main()
