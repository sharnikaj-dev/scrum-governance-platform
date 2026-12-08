"""FastAPI authentication dependencies + role-based access control."""
from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from db import fetch_one, get_db
from security import decode_token


def get_current_user(
    authorization: str = Header(default=""),
    db: Session = Depends(get_db),
) -> dict:
    if not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "AUTH_REQUIRED", "message": "Please sign in to continue."},
        )
    token = authorization.split(" ", 1)[1].strip()
    payload = decode_token(token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN", "message": "Session expired. Please sign in again."},
        )
    user = fetch_one(
        db,
        "SELECT id, name, email, role, avatar_initials FROM users WHERE id = :id",
        {"id": payload["uid"]},
    )
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "USER_NOT_FOUND", "message": "Account no longer exists."},
        )
    return user


def require_roles(*roles: str):
    def checker(user: dict = Depends(get_current_user)) -> dict:
        if user["role"] not in roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "ROLE_FORBIDDEN",
                    "message": (
                        f"This action requires one of: {', '.join(roles)}. "
                        f"You are signed in as {user['role']}."
                    ),
                },
            )
        return user

    return checker
