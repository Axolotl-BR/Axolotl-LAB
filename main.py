"""Entrada na ShardCloud: sobe o FastAPI (API + front compilado) em 0.0.0.0:80."""
import pathlib
import sys

import uvicorn

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent / "backend"))
from app import app  # noqa: E402

if app is None:
    raise SystemExit("SECRET_KEY não definida: configure as variáveis de ambiente (veja README).")

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=80)
