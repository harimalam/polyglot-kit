from api_app.ratelimit import RateLimiter


def test_window_resets_and_clients_are_separate():
    limiter = RateLimiter(2, 10)
    assert limiter.allow("a", 0) and limiter.allow("a", 1)
    assert not limiter.allow("a", 2)
    assert limiter.allow("b", 2)
    assert limiter.allow("a", 11)  # a new window
