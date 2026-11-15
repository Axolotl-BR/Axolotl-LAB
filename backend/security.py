"""Headers de segurança, checagem de Origin e rate limit."""
import time
from collections import defaultdict, deque
from urllib.parse import urlsplit

from fastapi import Request
from fastapi.responses import JSONResponse, RedirectResponse

# o front não usa script inline nem fonte externa; avatar vem do CDN do Discord
CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: https://cdn.discordapp.com; connect-src 'self'; "
    "frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
)
HEADERS = {
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}
UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}


def client_ip(request: Request) -> str:
    # o último valor do X-Forwarded-For é o que o proxy da hospedagem acrescentou (o resto é forjável)
    fwd = request.headers.get("x-forwarded-for", "")
    return fwd.split(",")[-1].strip() or (request.client.host if request.client else "?")


class RateLimiter:
    """Janela deslizante por chave, em memória.

    shortcut: contagem por processo e zerada no restart, ok com 1 instância; upgrade se escalar.
    """

    def __init__(self) -> None:
        self.hits: dict[str, deque[float]] = defaultdict(deque)

    def allow(self, key: str, limit: int, window: float) -> bool:
        t = time.monotonic()
        q = self.hits[key]
        while q and q[0] <= t - window:
            q.popleft()
        if len(q) >= limit:
            return False
        q.append(t)
        return True


def install(app, public_url: str, *, auth_limit: int = 30) -> None:
    allowed_origin = "{0.scheme}://{0.netloc}".format(urlsplit(public_url))
    limiter = RateLimiter()

    @app.middleware("http")
    async def guard(request: Request, call_next):
        if request.url.path.startswith("/auth/") and not limiter.allow(
            f"auth:{client_ip(request)}", auth_limit, 60
        ):
            if request.method == "GET":  # o navegador navega até /auth/*: volta para a tela de login com aviso
                return RedirectResponse("/?erro=limite", status_code=303)
            return JSONResponse({"detail": "muitas tentativas, aguarde um minuto"}, status_code=429)
        # CSRF: navegador sempre manda Origin em requisição que muda estado; se vier de outro site, recusa
        origin = request.headers.get("origin")
        if request.method in UNSAFE and origin and origin != allowed_origin:
            return JSONResponse({"detail": "origem não permitida"}, status_code=403)
        response = await call_next(request)
        for k, v in HEADERS.items():
            response.headers.setdefault(k, v)
        if request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https":
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
        return response
