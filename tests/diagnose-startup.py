"""Bounded Linux diagnostic. Run from the exact already-built release tree."""
import json
import tempfile
import os
import re
import resource
import signal
import subprocess
import sys
from pathlib import Path

PIN = "34520355eec2d50ca7963237ad3a58249802caa7"
URL = os.environ.get("TEST_DATABASE_URL", "")
if not re.fullmatch(r"postgresql://postgres@127\.0\.0\.1:\d+/hedwigs_test\w+", URL):
    sys.exit("Local disposable PostgreSQL only")
if subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip() != PIN or subprocess.check_output(["git", "status", "--porcelain"]):
    sys.exit("Build the exact clean app checkout first")
if not Path(".next/standalone/server.js").is_file():
    sys.exit("Standalone build required")
core = min(os.sched_getaffinity(0))
env = {k: os.environ[k] for k in ["PATH", "HOME", "TEST_DATABASE_URL", "TMPDIR"]}
def stop(p):
    if p.poll() is None:
        os.killpg(p.pid, signal.SIGTERM)
        try:
            p.wait(3)
        except subprocess.TimeoutExpired:
            os.killpg(p.pid, signal.SIGKILL)
            p.wait()
def cpu():
    t = resource.getrusage(resource.RUSAGE_CHILDREN)
    return t.ru_utime + t.ru_stime

# Same CPU affinity throughout, staged in reverse order for the other host.
# The competitors are cheap local loops with a wall deadline. No outbound I/O.
# Instrument error categories only. No retries, health criteria or timers changed.
source = Path("tests/release-cold.mjs").read_text()
assert source.count('row.failure = e.name;') == 1
probe = source.replace("row.failure = e.name;", """row.failure = e.name;
    row.reason = e.cause?.code || e.name;
    row.refused = refused;""").replace('let readyAt, first;', 'let readyAt, first, refused = 0;').replace("await delay(300);","refused++; await delay(300);")
rows = []
for host, count in [("localhost",0), ("localhost",3), ("ipv4",3), ("ipv4",0)]:
    commands = ["taskset", "-c", str(core)]
    sample = tempfile.NamedTemporaryFile(mode="w",suffix=".mjs")
    sample.write(probe)
    sample.flush()
    args = commands + ["node", sample.name] + (["--ipv4"] if host == "ipv4" else [])
    jobs = []
    start = cpu()
    try:
        for _ in range(count):
            jobs.append(subprocess.Popen(commands + [sys.executable, "-c", "import time\nend=time.monotonic()+128\nwhile time.monotonic()<end: pass"], env=env, start_new_session=True))
        p = subprocess.Popen(args, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True)
        jobs.append(p)
        out, _ = p.communicate(timeout=125)
    finally:
        sample.close()
        for p0 in reversed(jobs):
            stop(p0)
    data = [json.loads(line) for line in out.splitlines() if line.startswith('{"trial":')]
    if len(data) != 5:
        sys.exit("Incomplete trials")
    for row in data:
        row["phase"] = ("ok" if row["ok"] else "no initial connection" if row.get("reason") == "ECONNREFUSED" and row.get("refused")==10 else
                        "first HTTP error" if row.get("cold",{}).get("code",200)!=200 else "first fetch timed out" if row.get("failure")=="TimeoutError" and row.get("refused",10)<10 else "timeout or other")
    rows.append({"host":host,"competitors":count,"core":core,"exit":p.returncode,
        "cpuSecondsIncludingCompetitors":round(cpu()-start,3),"trials":data})
    print(json.dumps(rows[-1], separators=(",",":")),flush=True)
# A reproduction is a failing readiness result. Never relabel it as a pass.
sys.exit(int(any(x["exit"] for x in rows)))
