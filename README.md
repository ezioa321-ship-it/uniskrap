# Global Graduate Opportunities (GGO)

A zero-cost tool for finding Master's/PhD admissions, funded positions and scholarships (2027 intake onward)
at every university OpenAlex knows (~32k), with verbatim evidence and honest verification labels.
It runs entirely on free GitHub features. Design and status: [docs/PLAN.md](docs/PLAN.md).

- `pipeline/`: Python: university import, polite crawler, rule classifier, record validator
- `site/`: static website (GitHub Pages); CV matching runs in the browser
- `.claude/commands/extract-leads.md`: Claude Code command that turns leads into validated records

## Run locally

```bash
pip install -e 'pipeline[dev]'
```

```bash
python -m ggo.crawl --batch 20
```

```bash
python -m ggo.records sync
```

```bash
python -m http.server -d site 8000
```

Then open http://localhost:8000. Refresh the university list with `python -m ggo.universities`. It takes about 2 minutes.

## Extract records with Claude (no API key)

In a Claude Code session on this repo, run `/extract-leads 10`. Claude reads the next leads' official pages, writes
schema-checked records into `site/data/records.json`, validates them and commits.

## Tests

```bash
cd pipeline && pytest -q
```

```bash
node --test site/tests/*.test.mjs
```

## Going live (free)

1. Make the repository public. On GitHub's free plan, Pages only serves public repos.
2. Settings → Pages → Source: **GitHub Actions**. The `Deploy site` workflow publishes `site/` on every push.
3. The `Crawl universities` workflow runs every 6 hours by itself. Use "Run workflow" to start one now.

Optional: set a repository variable or secret `GGO_BOT_CONTACT` (e.g. a project URL) to identify the crawler to site owners.
