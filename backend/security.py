"""Headers de segurança, checagem de Origin, limites de requisição e o modelo base dos corpos de API."""
import secrets
import time
from collections import defaultdict, deque
from urllib.parse import urlsplit

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, ConfigDict


class StrictModel(BaseModel):
    """Base de todo corpo de requisição: campo desconhecido é recusado (422), nunca ignorado em silêncio.

    Fecha "mass assignment" (mandar role, id ou project_id a mais) e pedido montado para outra rota.
    """

    model_config = ConfigDict(extra="forbid")


def check_ingest(request: Request) -> None:
    """Ganchos de máquina (/hooks/deploy, /hooks/community): Bearer igual a LAB_INGEST_TOKEN, comparado em tempo constante.

    Sem a variável definida, o gancho fica desligado.
    """
    expected = request.app.state.settings.ingest_token
    got = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
    if not expected or not secrets.compare_digest(got.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="token inválido ou gancho desligado")


# o front não usa script inline nem fonte externa; avatar vem do CDN do Discord
CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: https://cdn.discordapp.com; connect-src 'self'; "
    "object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
)
HEADERS = {
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "X-Permitted-Cross-Domain-Policies": "none",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
}
MAX_JSON = 1024 * 1024  # corpo de API comum; só o upload (PUT /api/files) passa disso
UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}
API_LIMIT, API_WRITE_LIMIT = 600, 120  # por IP e minuto: a equipe nem chega perto; um script em loop para aqui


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
        if len(self.hits) > 10_000:  # muitas chaves (IPs variados): esquece quem não aparece há 1 h
            for k in [k for k, q in self.hits.items() if not q or q[-1] < t - 3600]:
                del self.hits[k]
        q = self.hits[key]
        while q and q[0] <= t - window:
            q.popleft()
        if len(q) >= limit:
            return False
        q.append(t)
        return True


def install(app, public_url: str, *, auth_limit: int = 30) -> None:
    allowed_origin = "{0.scheme}://{0.netloc}".format(urlsplit(public_url))
    limiter = app.state.limiter = RateLimiter()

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
        # navegador moderno diz de onde veio: requisição que muda estado e vem de outro site é recusada mesmo sem Origin
        if request.method in UNSAFE and request.headers.get("sec-fetch-site") not in (None, "same-origin", "none"):
            return JSONResponse({"detail": "origem não permitida"}, status_code=403)
        upload = request.method == "PUT" and request.url.path == "/api/files"
        size = int(request.headers.get("content-length") or 0) if request.headers.get("content-length", "").isdigit() else 0
        if size > MAX_JSON and not upload:
            return JSONResponse({"detail": "corpo grande demais"}, status_code=413)
        # corpo sem tamanho (chunked) escaparia do limite acima; o front sempre manda Content-Length
        if request.method in UNSAFE and "transfer-encoding" in request.headers and not upload:
            return JSONResponse({"detail": "envie o tamanho do corpo (Content-Length)"}, status_code=411)
        if request.url.path.startswith(("/api/", "/hooks/")):  # /hooks: heartbeat e deploy, chamados por máquinas
            ip = client_ip(request)
            if not limiter.allow(f"api:{ip}", API_LIMIT, 60) or (
                request.method in UNSAFE and not limiter.allow(f"api-write:{ip}", API_WRITE_LIMIT, 60)
            ):
                return JSONResponse({"detail": "muitas requisições seguidas, aguarde um minuto"}, status_code=429)
        response = await call_next(request)
        if request.url.path.startswith(("/api/", "/auth/", "/hooks/")):
            response.headers["Cache-Control"] = "no-store"  # resposta de API tem dado da equipe: nada de cache em proxy/navegador
        for k, v in HEADERS.items():
            response.headers.setdefault(k, v)
        if request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https":
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
        return response
