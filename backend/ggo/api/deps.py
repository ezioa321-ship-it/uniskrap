import secrets

from fastapi import Header, HTTPException, status

from ggo import config


def require_admin(authorization: str = Header(default="")) -> None:
    # Fail closed: with no token configured, admin endpoints are disabled.
    token = authorization.removeprefix("Bearer ")
    if not config.ADMIN_TOKEN or not secrets.compare_digest(token, config.ADMIN_TOKEN):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "admin token required")
