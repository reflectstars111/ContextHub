"""Verify VS Code commands against an isolated Hub with synthetic credentials."""
from pathlib import Path
import os
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import threading
from contextlib import contextmanager

from contexthub.server import create_server


@contextmanager
def service(root):
    server = create_server(root, port=0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server, f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


def main():
    test = ROOT / "vscode/test/smoke.js"
    with tempfile.TemporaryDirectory() as temp, service(Path(temp)) as (_, url):
        subprocess.run(["node", str(test)], check=True, env={**os.environ, "CONTEXTHUB_TEST_URL": url})
    with tempfile.TemporaryDirectory() as temp, service(Path(temp)) as (_, url):
        subprocess.run(["node", "-e", """
            const path = require("node:path");
            const { runTests } = require("@vscode/test-electron");
            runTests({
              extensionDevelopmentPath: path.resolve("vscode"),
              extensionTestsPath: path.resolve("vscode/test/smoke.js"),
              extensionTestsEnv: { CONTEXTHUB_TEST_URL: process.env.CONTEXTHUB_TEST_URL },
              launchArgs: ["--disable-extensions", "--disable-gpu", "--skip-welcome"]
            }).catch(e => { console.error(e); process.exitCode = 1; });
        """], check=True, env={**os.environ, "CONTEXTHUB_TEST_URL": url}, cwd=ROOT)


if __name__ == "__main__":
    main()
