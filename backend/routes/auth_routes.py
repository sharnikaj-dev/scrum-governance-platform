"""Authentication + demo role switching."""
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from config import DEMO_PASSWORD
from db import fetch_all, fetch_one, get_db
from deps import get_current_user
from security import create_token, verify_password

router = APIRouter(prefix="/api/auth", tags=["Authentication"])

ROLES = ("Product Owner", "Scrum Master", "Developer")


class LoginRequest(BaseModel):
    email: str
    password: str


class DemoLoginRequest(BaseModel):
    role: str


def public_user(user: dict) -> dict:
    return {
        "id": user["id"],
        "name": user["name"],
        "email": user["email"],
        "role": user["role"],
        "avatar_initials": user["avatar_initials"],
    }


def login_response(user: dict) -> dict:
    return {
        "token": create_token(user["id"], user["role"]),
        "user": public_user(user),
    }


@router.post("/login")
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = fetch_one(
        db,
        """
        SELECT id, name, email, password_hash, role, avatar_initials
        FROM users WHERE email = :email
        """,
        {"email": payload.email.strip().lower()},
    )
    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_CREDENTIALS", "message": "Invalid email or password."},
        )
    return login_response(user)


@router.post("/demo-login")
def demo_login(payload: DemoLoginRequest, db: Session = Depends(get_db)):
    if payload.role not in ROLES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_ROLE", "message": f"Role must be one of {ROLES}."},
        )
    user = fetch_one(
        db,
        """
        SELECT id, name, email, role, avatar_initials
        FROM users WHERE role = :role ORDER BY id ASC LIMIT 1
        """,
        {"role": payload.role},
    )
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "NO_DEMO_USER", "message": "No demo user for that role."},
        )
    result = login_response(user)
    result["demo_password"] = DEMO_PASSWORD
    return result


@router.get("/users")
def list_users(db: Session = Depends(get_db)):
    users = fetch_all(
        db,
        """
        SELECT id, name, email, role, avatar_initials
        FROM users ORDER BY FIELD(role, 'Product Owner', 'Scrum Master', 'Developer'), id
        """,
    )
    return {"users": users, "demo_password": DEMO_PASSWORD}


@router.get("/me")
def me(user: dict = Depends(get_current_user)):
    return public_user(user)
