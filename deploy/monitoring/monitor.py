#!/usr/bin/env python3
"""Host-local, read-only telemetry collection for both Hoppak environments."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

ENVIRONMENTS = {
    "production": {
        "origin": "https://76-13-250-251.sslip.io",
        "profile": "hopper-profile", "db": "hopper-postgres", "rooms": ["hopper-game-1"],
    },
    "staging": {
        "origin": "https://staging.76-13-250-251.sslip.io",
        "profile": "hs-profile", "db": "hs-postgres", "rooms": ["hs-game_blue", "hs-game_green"],
    },
}
DB_SQL = """
SELECT json_build_object(
  'connections', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()
    AND backend_type = 'client backend' AND pid <> pg_backend_pid()),
  'max_connections', current_setting('max_connections')::int,
  'active', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()
    AND state = 'active' AND pid <> pg_backend_pid()),
  'idle_transaction', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()
    AND state IN ('idle in transaction', 'idle in transaction (aborted)')),
  'locked', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'),
  'deadlocks', stats.deadlocks, 'rollbacks', stats.xact_rollback, 'commits', stats.xact_commit,
  'online', (SELECT CASE WHEN ts > now() - interval '3 minutes' THEN count END
    FROM public.online_snapshots ORDER BY id DESC LIMIT 1)
) FROM pg_stat_database stats WHERE stats.datname = current_database();
"""
ERROR_LINE = re.compile(r"\b(?:ERROR|FATAL|PANIC|UnhandledPromiseRejection|uncaughtException)\b")
ANSI = re.compile(r"\x1b\[[0-9;]*m")
NUMBER = re.compile(r"^([0-9.]+)%$")
ROUTE = re.compile(r"^(?:GET|POST|PUT|DELETE|PATCH|OPTIONS|HEAD|OTHER) /api/[a-zA-Z0-9_/:.\-*]{1,95}$")

def command(args, *, sql=None, timeout=8, combined=False):
    try:
        result = subprocess.run(
            args, text=True, input=sql, stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT if combined else subprocess.DEVNULL, timeout=timeout, check=True,
        )
        return result.stdout
    except (OSError, subprocess.SubprocessError):
        return None

def object_from(value):
    try:
        parsed = json.loads(value or "")
        return parsed if isinstance(parsed, dict) else None
    except ValueError:
        return None

def host_stats(previous):
    values = Path("/proc/stat").read_text().splitlines()[0].split()
    ticks = [int(value) for value in values[1:9]]
    total, idle = sum(ticks), ticks[3] + ticks[4]
    past = (previous or {}).get("cpu_ticks")
    cpu_pct = round(100 * (1 - (idle - past[1]) / (total - past[0])), 1) if past and total > past[0] and idle >= past[1] else None
    memory = dict(line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines() if ":" in line)
    available = int(memory["MemAvailable"].split()[0])
    ram = int(memory["MemTotal"].split()[0])
    disk = shutil.disk_usage("/")
    return {
        "cpu_pct": cpu_pct, "cpu_ticks": [total, idle], "load1": os.getloadavg()[0],
        "ram_pct": round(100 * (ram - available) / ram, 1), "ram_total_mib": round(ram / 1024),
        "disk_pct": round(100 * disk.used / disk.total, 1), "disk_free_gib": round(disk.free / 2**30, 1),
    }

def percent(value):
    match = NUMBER.fullmatch(value or "")
    return float(match.group(1)) if match else None

def container_stats():
    names = {config["profile"] for config in ENVIRONMENTS.values()}
    names |= {config["db"] for config in ENVIRONMENTS.values()}
    names |= {name for config in ENVIRONMENTS.values() for name in config["rooms"]}
    running = set((command(["docker", "ps", "--format", "{{.Names}}"]) or "").splitlines()) & names
    if not running:
        return {}
    output = command(["docker", "stats", "--no-stream", "--format", "{{json .}}", *sorted(running)], timeout=10)
    stats = {}
    for line in (output or "").splitlines():
        item = object_from(line)
        if not item or item.get("Name") not in running:
            continue
        stats[item["Name"]] = {"cpu_pct": percent(item.get("CPUPerc")), "ram_pct": percent(item.get("MemPerc"))}
    return stats

def database(container):
    return object_from(command(["docker", "exec", "-i", container, "sh", "-c",
        'PGOPTIONS="-c statement_timeout=2500 -c lock_timeout=1000" exec psql -X -qAt -v ON_ERROR_STOP=1 '
        '-U "$POSTGRES_USER" -d "$POSTGRES_DB"'], sql=DB_SQL))

def health(origin):
    output = command(["curl", "-fsS", "--max-time", "5", "--write-out", "\n%{time_total}", origin + "/api/health"], timeout=6)
    if not output:
        return {"ok": False}
    body, _, seconds = output.rstrip().rpartition("\n")
    parsed = object_from(body)
    if not parsed or not parsed.get("ok"):
        return {"ok": False}
    return {"ok": True, "rooms": parsed.get("rooms"), "seats": parsed.get("players"),
            "uptime": parsed.get("uptime"), "probe_ms": round(float(seconds) * 1000), "stats": parsed.get("stats")}

def recent_logs(container):
    return (command(["docker", "logs", "--since", "75s", "--tail", "300", container], combined=True) or "").splitlines()

def read_service_logs(container, include_api=False):
    severe, windows, incidents = 0, [], []
    for line in recent_logs(container):
        line = ANSI.sub("", line)
        severe += bool(ERROR_LINE.search(line))
        if not (include_api and line.startswith("{")):
            continue
        item = object_from(line)
        if not item:
            continue
        if item.get("event") == "hoppak_http_window":
            windows.append(item)
        elif item.get("event") == "hoppak_http_incident" and ROUTE.fullmatch(item.get("route", "")):
            incidents.append({key: item.get(key) for key in ("at", "route", "status", "ms")})
    return severe, windows[-2:], incidents[-40:]

def socket_rate(current, previous, seconds):
    if seconds <= 0 or not current.get("ok") or not previous.get("ok"):
        return None
    if abs(current.get("uptime", 0) - previous.get("uptime", 0) - seconds) > 8:
        return None
    a, b = current.get("stats") or {}, previous.get("stats") or {}
    def rate(key, multiplier=1):
        return round(multiplier * (a[key] - b[key]) / seconds, 1) if key in a and key in b and a[key] >= b[key] else None
    return {"messages_in": rate("msgsIn"), "snapshots": rate("snaps"), "out_kib": rate("bytesOut", 1 / 1024)}

def collect(directory):
    now = datetime.now(timezone.utc)
    previous = last_sample(directory, now)
    machine = host_stats((previous or {}).get("host"))
    environments = {}
    with ThreadPoolExecutor(max_workers=13) as pool:
        stats = pool.submit(container_stats)
        jobs = {}
        for name, config in ENVIRONMENTS.items():
            logs = {container: pool.submit(read_service_logs, container, container == config["profile"])
                    for container in [config["profile"], config["db"], *config["rooms"]]}
            jobs[name] = (pool.submit(health, config["origin"]), pool.submit(database, config["db"]), logs)
        resources = stats.result()
        for name, (public, db, logs) in jobs.items():
            envelopes = {container: job.result() for container, job in logs.items()}
            _, windows, incidents = envelopes[ENVIRONMENTS[name]["profile"]]
            health_now = public.result()
            old_health = (previous or {}).get("environments", {}).get(name, {}).get("public", {})
            seconds = (now - datetime.fromisoformat(previous["at"])).total_seconds() if previous else 0
            environment = {"public": health_now, "ws": socket_rate(health_now, old_health, seconds),
                           "db": db.result(), "api": windows[-1] if windows else None,
                           "incidents": incidents}
            environment["containers"] = {
                container: {"running": container in resources, **resources.get(container, {}), "errors_sample": values[0]}
                for container, values in envelopes.items()
            }
            environments[name] = environment
    record = {"at": now.isoformat(), "host": machine, "environments": environments}
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    os.umask(0o077)
    with (directory / (now.date().isoformat() + ".jsonl")).open("a") as out:
        out.write(json.dumps(record, separators=(",", ":")) + "\n")
    for path in directory.glob("????-??-??.jsonl"):
        if path.stem < (now - timedelta(days=13)).date().isoformat():
            path.unlink(missing_ok=True)
    return record

def day_samples(directory, day):
    file = directory / (day.isoformat() + ".jsonl")
    if not file.is_file():
        return []
    with file.open() as data:
        return [item for line in data if (item := object_from(line)) and item.get("at")]

def last_sample(directory, now):
    samples = day_samples(directory, now.date()) or day_samples(directory, (now - timedelta(days=1)).date())
    return samples[-1] if samples else None

def report(directory, environment, minutes):
    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(minutes=minutes)).isoformat()
    samples = day_samples(directory, (now - timedelta(days=1)).date()) + day_samples(directory, now.date())
    latest, history, incidents, seen = None, [], [], set()
    for sample in samples:
        if sample["at"] < cutoff or environment not in sample.get("environments", {}):
            continue
        env = sample["environments"][environment]
        host = {key: value for key, value in sample["host"].items() if key != "cpu_ticks"}
        api = env.get("api") or {}
        db = env.get("db") or {}
        health_now = env.get("public") or {}
        history.append({
            "at": sample["at"], "cpu_pct": host["cpu_pct"], "ram_pct": host["ram_pct"],
            "connections": db.get("connections"), "online": db.get("online"),
            "rooms": health_now.get("rooms"), "p95_ms": api.get("p95_ms"), "failed": api.get("failed"),
        })
        for event in env.get("incidents", []):
            unique = tuple(event.get(key) for key in ("at", "route", "status", "ms"))
            if unique not in seen:
                incidents.append(event)
                seen.add(unique)
        latest = {"at": sample["at"], "host": host, **env}
    return {"environment": environment, "latest": latest, "history": history, "incidents": incidents[-100:]}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--directory", type=Path, default=Path("/var/lib/hoppak-monitor"))
    parser.add_argument("action", choices=["collect", "read", "verify"])
    parser.add_argument("--environment", choices=ENVIRONMENTS, default="production")
    parser.add_argument("--minutes", type=int, choices=[60, 360, 1440], default=60)
    parser.add_argument("--require-http", action="store_true")
    args = parser.parse_args()
    if args.action == "collect":
        collect(args.directory)
    elif args.action == "read":
        print(json.dumps(report(args.directory, args.environment, args.minutes), separators=(",", ":")))
    else:
        record = last_sample(args.directory, datetime.now(timezone.utc))
        assert record and (datetime.now(timezone.utc) - datetime.fromisoformat(record["at"])).total_seconds() < 120
        for env, snapshot in record["environments"].items():
            assert snapshot["public"]["ok"] and snapshot["db"] is not None, env
            if args.require_http:
                assert snapshot["api"] is not None, env
            print(json.dumps({"environment": env, "at": record["at"], "health": True,
                              "database": True, "http_window": snapshot["api"] is not None}))

if __name__ == "__main__":
    main()
