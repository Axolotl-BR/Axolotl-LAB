"""Entrada na ShardCloud: sobe o FastAPI (API + front compilado) em 0.0.0.0:80."""
import pathlib
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent

# Deploy pelo painel: Files > Upload File não extrai zip. Se existir lab-deploy.zip na raiz, aplica aqui
# e apaga, antes de importar o app. O zip vem de `git archive HEAD` (sem .env nem data/, que ficam intocados).
# shortcut: extractall não remove arquivo que saiu do repositório; ok porque nada lê arquivo órfão.
_pacote = ROOT / "lab-deploy.zip"
if _pacote.is_file():
    with zipfile.ZipFile(_pacote) as z:
        z.extractall(ROOT)
    _pacote.unlink()
    print("deploy: lab-deploy.zip aplicado", flush=True)

import uvicorn  # noqa: E402

sys.path.insert(0, str(ROOT / "backend"))
from app import app  # noqa: E402

if app is None:
    raise SystemExit("SECRET_KEY não definida: configure as variáveis de ambiente (veja README).")

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=80)
