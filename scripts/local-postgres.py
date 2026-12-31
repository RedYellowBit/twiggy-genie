"""Run only against a fresh local PostgreSQL cluster with synthetic accounts."""
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
os.chdir(root)
pg = Path(os.environ.get("PG_BIN") or Path(shutil.which("initdb") or ".").parent)
node = shutil.which("node")
if not node or not shutil.which("initdb", path=str(pg)):
    raise SystemExit("Put Node on PATH and set PG_BIN to your PostgreSQL bin directory.")
pg = pg.resolve()
env = {**os.environ, "PGPASSWORD": secrets.token_hex(24), "PGUSER": "twiglab",
       "PGHOST": "127.0.0.1", "TWIGGY_TRACE": "1"}
for key in ("MCP_BASE_URL", "VERCEL", "TEST_URL", "PGSERVICE", "PGSERVICEFILE"):
    env.pop(key, None)
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    env["PGPORT"] = str(sock.getsockname()[1])


def run(name, *args):
    program = pg / (name + (".exe" if os.name == "nt" else ""))
    subprocess.run([program, *args], env=env, check=True, stdout=subprocess.DEVNULL)


with tempfile.TemporaryDirectory(prefix="twig-lab-") as tmp:
    directory = Path(tmp) / "db"
    with tempfile.NamedTemporaryFile(dir=tmp, delete=False) as password:
        password.write(env["PGPASSWORD"].encode() + b"\n")
    run("initdb", "-D", directory, "--auth=scram-sha-256", "--username=twiglab",
        "--pwfile", password.name, "--encoding=UTF8", "--locale=C")
    options = "-h 127.0.0.1 -p " + env["PGPORT"]
    if os.name != "nt":
        options += " -k '" + tmp + "'"
    run("pg_ctl", "-D", directory, "-l", Path(tmp) / "local.log", "-o", options, "-w", "start")
    try:
        run("createdb", "-h", "127.0.0.1", "-p", env["PGPORT"], "twiggy_test")
        env["TWIGGY_TEST_DB"] = "postgresql://twiglab@127.0.0.1:" + env["PGPORT"] + "/twiggy_test"
        env["DATABASE_URL"] = env["TWIGGY_TEST_DB"]
        for script in ("postgres", "recovery-postgres", "checkout-bench"):
            subprocess.run([node, "--import", "tsx", "tests/" + script + ".ts"], env=env, check=True)
    finally:
        run("pg_ctl", "-D", directory, "-m", "fast", "-w", "stop")
