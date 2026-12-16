"""Sign-in, first-run account setup, sign-out and password change."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request, Response
from sqlalchemy import delete, func, select

from invotrack import __version__
from invotrack.db.models import AuthSession, User
from invotrack.security import (
    hash_password,
    new_token,
    password_problem,
    token_hash,
    verify_password,
)
from invotrack.web.deps import DB, SESSION_COOKIE, Ctx, CurrentUser
from invotrack.web.schemas import (
    AuthState,
    DemoLogin,
    LoginIn,
    PasswordIn,
    ProfileIn,
    ProfileOut,
    SetupIn,
    UserOut,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _demo(ctx: Ctx) -> DemoLogin | None:
    if not ctx.settings.demo_mode:
        return None
    from invotrack.demo import DEMO_EMAIL, DEMO_PASSWORD

    return DemoLogin(email=DEMO_EMAIL, password=DEMO_PASSWORD)


def _no_account_changes_in_demo(ctx: Ctx) -> None:
    if ctx.settings.demo_mode:
        raise HTTPException(status_code=403, detail="Accounts can't be changed in the demo")


def _check_current_password(ctx: Ctx, user: User, password: str, detail: str) -> None:
    """Verify the signed-in user's password, with the same lockout as sign-in."""
    key = f"user:{user.id}"
    wait = ctx.throttle.retry_after(key)
    if wait:
        raise HTTPException(
            status_code=429,
            detail="Too many wrong passwords. Try again later",
            headers={"Retry-After": str(wait)},
        )
    if not verify_password(user.password_hash, password):
        ctx.throttle.fail(key)
        raise HTTPException(status_code=400, detail=detail)
    ctx.throttle.reset(key)


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _start_session(ctx: Ctx, db: DB, response: Response, user: User) -> AuthSession:
    now = datetime.now(UTC)
    db.execute(delete(AuthSession).where(AuthSession.expires_at <= now))
    token = new_token()
    auth = AuthSession(
        token_hash=token_hash(token),
        csrf_token=new_token(),
        user_id=user.id,
        expires_at=now + timedelta(hours=ctx.settings.session_hours),
    )
    db.add(auth)
    user.last_login_at = now
    db.flush()
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=ctx.settings.session_hours * 3600,
        httponly=True,
        secure=ctx.settings.secure_cookies,
        samesite="strict",
        path="/",
    )
    return auth


@router.get("/state", response_model=AuthState)
def state(request: Request, ctx: Ctx, db: DB) -> AuthState:
    """Who is signed in, and whether the first account still needs to be created."""
    setup_required = db.scalar(select(func.count(User.id))) == 0
    token = request.cookies.get(SESSION_COOKIE)
    auth = None
    if token and len(token) <= 100:
        auth = db.scalar(select(AuthSession).where(AuthSession.token_hash == token_hash(token)))
        if auth and auth.expires_at <= datetime.now(UTC):
            auth = None
    return AuthState(
        setup_required=setup_required,
        user=UserOut.model_validate(auth.user) if auth else None,
        csrf_token=auth.csrf_token if auth else None,
        version=__version__,
        demo=_demo(ctx),
    )


@router.post("/setup", response_model=AuthState, status_code=201)
def setup(body: SetupIn, response: Response, ctx: Ctx, db: DB) -> AuthState:
    """Create the owner account. Only works while there are no accounts at all."""
    _no_account_changes_in_demo(ctx)
    if db.scalar(select(func.count(User.id))):
        raise HTTPException(status_code=409, detail="An account already exists. Please sign in")
    email = str(body.email).lower()
    if problem := password_problem(body.password, email):
        raise HTTPException(status_code=422, detail=problem, headers=None)
    user = User(email=email, name=body.name, password_hash=hash_password(body.password))
    db.add(user)
    db.flush()
    auth = _start_session(ctx, db, response, user)
    return AuthState(
        setup_required=False,
        user=UserOut.model_validate(user),
        csrf_token=auth.csrf_token,
        version=__version__,
        demo=_demo(ctx),
    )


@router.post("/login", response_model=AuthState)
def login(body: LoginIn, request: Request, response: Response, ctx: Ctx, db: DB) -> AuthState:
    email = str(body.email).lower()
    keys = (f"email:{email}", f"ip:{_client_ip(request)}")
    wait = ctx.throttle.retry_after(*keys)
    if wait:
        minutes = max(1, round(wait / 60))
        raise HTTPException(
            status_code=429,
            detail=f"Too many attempts. Try again in {minutes} minute{'s' if minutes > 1 else ''}",
            headers={"Retry-After": str(wait)},
        )
    user = db.scalar(select(User).where(User.email == email))
    if not verify_password(user.password_hash if user else None, body.password) or user is None:
        ctx.throttle.fail(*keys)
        raise HTTPException(status_code=401, detail="Email or password is incorrect")
    ctx.throttle.reset(f"email:{email}")
    auth = _start_session(ctx, db, response, user)
    return AuthState(
        setup_required=False,
        user=UserOut.model_validate(user),
        csrf_token=auth.csrf_token,
        version=__version__,
        demo=_demo(ctx),
    )


@router.post("/logout", status_code=204)
def logout(signed: CurrentUser, response: Response, db: DB) -> None:
    db.delete(signed.session)
    response.delete_cookie(SESSION_COOKIE, path="/")


@router.post("/password", status_code=204)
def change_password(body: PasswordIn, signed: CurrentUser, ctx: Ctx, db: DB) -> None:
    _no_account_changes_in_demo(ctx)
    user = signed.user
    _check_current_password(ctx, user, body.current_password, "Your current password is incorrect")
    if problem := password_problem(body.new_password, user.email):
        raise HTTPException(status_code=422, detail=problem)
    user.password_hash = hash_password(body.new_password)
    # Sign out every other browser.
    db.execute(
        delete(AuthSession).where(
            AuthSession.user_id == user.id, AuthSession.id != signed.session.id
        )
    )


def _profile(signed: CurrentUser, ctx: Ctx, db: DB) -> ProfileOut:
    user = signed.user
    others = db.scalar(
        select(func.count(AuthSession.id)).where(
            AuthSession.user_id == user.id,
            AuthSession.id != signed.session.id,
            AuthSession.expires_at > datetime.now(UTC),
        )
    )
    return ProfileOut(
        name=user.name,
        email=user.email,
        created_at=user.created_at,
        last_login_at=user.last_login_at,
        other_sessions=others or 0,
        locked=ctx.settings.demo_mode,
    )


@router.get("/profile", response_model=ProfileOut)
def profile(signed: CurrentUser, ctx: Ctx, db: DB) -> ProfileOut:
    return _profile(signed, ctx, db)


@router.patch("/profile", response_model=ProfileOut)
def update_profile(body: ProfileIn, signed: CurrentUser, ctx: Ctx, db: DB) -> ProfileOut:
    """Change your name, or your sign-in email (which needs your current password)."""
    _no_account_changes_in_demo(ctx)
    user = signed.user
    email = str(body.email).lower()
    if email != user.email:
        _check_current_password(
            ctx,
            user,
            body.current_password or "",
            "Enter your current password to change your email",
        )
        taken = db.scalar(select(User.id).where(User.email == email, User.id != user.id))
        if taken:
            raise HTTPException(status_code=409, detail="Another account already uses that email")
        user.email = email
    user.name = body.name
    db.flush()
    return _profile(signed, ctx, db)


@router.post("/sign-out-others", response_model=ProfileOut)
def sign_out_others(signed: CurrentUser, ctx: Ctx, db: DB) -> ProfileOut:
    """End every other browser's session for this account. This browser stays signed in."""
    _no_account_changes_in_demo(ctx)
    db.execute(
        delete(AuthSession).where(
            AuthSession.user_id == signed.user.id, AuthSession.id != signed.session.id
        )
    )
    db.flush()
    return _profile(signed, ctx, db)
