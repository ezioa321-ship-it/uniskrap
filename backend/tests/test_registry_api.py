from ggo import config

SRC = {"name": "Example Graduate Admissions", "url": "https://www.example.edu/graduate/admissions",
       "category": "university_admissions", "is_official": True}


def test_admin_endpoints_require_token(client, admin):
    assert client.post("/api/admin/sources", json=SRC).status_code == 401
    assert client.post("/api/admin/sources", json=SRC, headers={"Authorization": "Bearer nope"}).status_code == 401
    assert client.post("/api/admin/sources", json=SRC, headers=admin).status_code == 201


def test_admin_fails_closed_without_configured_token(client, admin, monkeypatch):
    monkeypatch.setattr(config, "ADMIN_TOKEN", "")
    assert client.post("/api/admin/sources", json=SRC, headers={"Authorization": "Bearer "}).status_code == 401


def test_countries(client, admin):
    assert client.get("/api/countries").json() == []
    r = client.post("/api/admin/countries", json={"iso2": "BD", "name": "Bangladesh", "region": "Asia"}, headers=admin)
    assert r.status_code == 201
    assert client.post("/api/admin/countries", json={"iso2": "BD", "name": "Bangladesh"}, headers=admin).status_code == 409
    assert client.post("/api/admin/countries", json={"iso2": "bd", "name": "x"}, headers=admin).status_code == 422
    assert [c["iso2"] for c in client.get("/api/countries").json()] == ["BD"]


def test_source_lifecycle(client, admin):
    r = client.post("/api/admin/sources", json=SRC, headers=admin)
    s = r.json()
    assert s["official_domain"] == "example.edu"
    assert s["last_crawled_at"] is None and s["crawl_method"] == "html" and s["is_active"]
    assert client.post("/api/admin/sources", json=SRC, headers=admin).status_code == 409

    p = client.patch(f"/api/admin/sources/{s['id']}", json={"is_active": False, "paused_reason": "site redesign"},
                     headers=admin).json()
    assert not p["is_active"] and p["paused_reason"] == "site redesign"
    assert client.get("/api/sources", params={"active": True}).json() == []
    assert len(client.get("/api/sources", params={"active": False}).json()) == 1

    p = client.patch(f"/api/admin/sources/{s['id']}", json={"is_active": True}, headers=admin).json()
    assert p["is_active"] and p["paused_reason"] is None

    assert client.delete(f"/api/admin/sources/{s['id']}", headers=admin).status_code == 204
    assert client.get(f"/api/sources/{s['id']}").status_code == 404


def test_source_validation(client, admin):
    bad_domain = SRC | {"official_domain": "other.edu"}
    assert client.post("/api/admin/sources", json=bad_domain, headers=admin).status_code == 422
    lookalike = SRC | {"url": "https://example.edu.evil.com/x", "official_domain": "example.edu"}
    assert client.post("/api/admin/sources", json=lookalike, headers=admin).status_code == 422
    secondary = SRC | {"category": "secondary"}
    assert client.post("/api/admin/sources", json=secondary, headers=admin).status_code == 422
    assert client.post("/api/admin/sources", json=SRC | {"priority": 9}, headers=admin).status_code == 422
    assert client.post("/api/admin/sources", json=SRC | {"url": "ftp://example.edu/x"}, headers=admin).status_code == 422

    s = client.post("/api/admin/sources", json=SRC | {"category": "secondary", "is_official": False,
                                                       "url": "https://www.example.edu/b"}, headers=admin).json()
    assert client.patch(f"/api/admin/sources/{s['id']}", json={"is_official": True}, headers=admin).status_code == 422


def test_source_unknown_country_rejected(client, admin):
    assert client.post("/api/admin/sources", json=SRC | {"country_id": 999}, headers=admin).status_code == 409
