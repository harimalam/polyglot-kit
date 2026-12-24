"""Keeps the users table in step with Keycloak: a row on someone's first request, updated when the token
shows a new name or email. Someone disabled or deleted in Keycloak keeps their row.

shortcut: what was already written is remembered per process; a row deleted by hand returns after a restart.
"""

import logging

from fastapi import FastAPI
from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert

from ..database.models import User

log = logging.getLogger("api.users")


def install(app: FastAPI) -> None:
    written: dict[str, tuple[str | None, str | None]] = {}

    async def sync(user) -> None:
        sessions = app.state.database.sessions
        seen = (user.email, user.name)
        if sessions is None or written.get(user.id) == seen:
            return
        profile = {"email": user.email, "name": user.name}
        statement = (
            insert(User)
            .values(id=user.id, **profile)
            .on_conflict_do_update(
                index_elements=[User.id], set_={**profile, "updated_at": func.now()}
            )
        )
        try:
            async with sessions() as session:
                await session.execute(statement)
                await session.commit()
        except Exception:  # signing in must not depend on this write
            log.warning("User sync failed", exc_info=True)
            return
        if len(written) >= 10_000:
            written.clear()
        written[user.id] = seen

    app.state.on_user.append(sync)
