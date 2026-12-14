from fastapi import FastAPI

from ggo.api import registry

app = FastAPI(title="Global Graduate Opportunities API", version="0.1.0")
app.include_router(registry.router)


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}
