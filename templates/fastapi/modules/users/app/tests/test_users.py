from types import SimpleNamespace

from api_app.app import create_app
from api_app.auth import AuthUser


class Session:
    def __init__(self, writes: list, fail: list) -> None:
        self.writes, self.fail = writes, fail

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return False

    async def execute(self, statement):
        if self.fail:
            raise OSError(self.fail.pop())
        self.writes.append(statement)

    async def commit(self):
        pass


def setup(fail=()):
    app, writes, failures = create_app(), [], list(fail)
    app.state.database = SimpleNamespace(sessions=lambda: Session(writes, failures))
    return app.state.on_user[0], writes


async def test_writes_once_and_again_only_when_the_profile_changes():
    sync, writes = setup()
    for name in ("Ada", "Ada", "Ada L"):
        await sync(AuthUser(id="u1", name=name))
    assert len(writes) == 2


async def test_a_failed_write_does_not_fail_the_request_and_is_retried():
    sync, writes = setup(fail=["down"])
    await sync(AuthUser(id="u1"))
    await sync(AuthUser(id="u1"))
    assert len(writes) == 1
