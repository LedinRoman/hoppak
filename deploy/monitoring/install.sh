#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
install -d -m 0755 /usr/local/lib/hoppak-monitor
install -d -m 0700 /var/lib/hoppak-monitor
install -m 0644 monitor.py /usr/local/lib/hoppak-monitor/monitor.py
install -m 0644 hoppak-monitor.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now hoppak-monitor.timer
systemctl start hoppak-monitor.service
python3 /usr/local/lib/hoppak-monitor/monitor.py verify
