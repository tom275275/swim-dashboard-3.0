"""Live end-to-end verification tests against municipal APIs and the deployed site.

Skipped during normal PR runs (`pytest`). Execute explicitly via:
    pytest -m live -v

Optional environment variables:
    LIVE_SITE_URL       Base URL of deployed dashboard (default: https://dashboard-red-two-63.vercel.app)
    MAX_STALENESS_HOURS Maximum allowed age of deployed schedule.json in hours (default: 30)
    MIN_PARITY_RATIO    Minimum required event match ratio vs live API (default: 0.90)
"""

import os
import re
from collections import Counter
from datetime import datetime, timedelta, timezone

import pytest
import requests

import burlington_fetcher
import mississauga_fetcher
import oakville_fetcher
import ymca_fetcher

pytestmark = pytest.mark.live

LIVE_SITE_URL = os.environ.get(
    "LIVE_SITE_URL", "https://dashboard-red-two-63.vercel.app"
).rstrip("/")
MAX_STALENESS_HOURS = float(os.environ.get("MAX_STALENESS_HOURS", "30"))
MIN_PARITY_RATIO = float(os.environ.get("MIN_PARITY_RATIO", "0.90"))

REQUIRED_EVENT_KEYS = {
    "city",
    "center",
    "facility",
    "activity",
    "date",
    "start_time",
    "end_time",
    "source",
}
VALID_CITIES = {"Oakville", "Burlington", "Mississauga", "YMCA"}
TIME_RE = re.compile(r"^\d{2}:\d{2}$")


@pytest.fixture(scope="module")
def deployed_schedule():
    resp = requests.get(f"{LIVE_SITE_URL}/schedule.json", timeout=30)
    resp.raise_for_status()
    return resp.json()


def _event_signature(event):
    return (
        event["date"],
        event["start_time"],
        event["end_time"],
        event["center"].strip(),
        event["activity"].strip(),
    )


def _assert_city_live_parity(city, live_events, deployed_events):
    """Compare upcoming sessions on overlapping future dates against the live API.

    Uses dates starting tomorrow through the minimum max date present in both
    datasets so mid-day PerfectMind cutoffs (already-ended today sessions) and
    1-day rolling window edges do not cause false positives.
    """
    tomorrow = (datetime.now(timezone.utc).date() + timedelta(days=1)).strftime("%Y-%m-%d")

    live_future = [e for e in live_events if e["date"] >= tomorrow]
    deployed_city = [
        e for e in deployed_events if e["city"] == city and e["date"] >= tomorrow
    ]

    assert live_future, f"{city} live API returned 0 upcoming events from {tomorrow} onward"
    assert deployed_city, f"{city} deployed schedule has 0 upcoming events from {tomorrow} onward"

    window_end = min(
        max(e["date"] for e in live_future),
        max(e["date"] for e in deployed_city),
    )

    live_counts = Counter(
        _event_signature(e) for e in live_future if tomorrow <= e["date"] <= window_end
    )
    deployed_counts = Counter(
        _event_signature(e) for e in deployed_city if tomorrow <= e["date"] <= window_end
    )

    total_live = sum(live_counts.values())
    total_deployed = sum(deployed_counts.values())
    matched = sum((live_counts & deployed_counts).values())

    assert total_live > 0, f"{city} had 0 live events in overlap window {tomorrow}..{window_end}"

    recall = matched / total_live
    precision = matched / total_deployed if total_deployed else 0.0

    only_live = list((live_counts - deployed_counts).elements())[:5]
    only_deployed = list((deployed_counts - live_counts).elements())[:5]

    assert recall >= MIN_PARITY_RATIO and precision >= MIN_PARITY_RATIO, (
        f"{city} parity below {MIN_PARITY_RATIO:.0%} for {tomorrow}..{window_end}: "
        f"matched={matched}, live={total_live} (recall={recall:.1%}), "
        f"deployed={total_deployed} (precision={precision:.1%}). "
        f"Sample live-only: {only_live}. Sample deployed-only: {only_deployed}."
    )


def test_live_site_freshness_and_html_sync(deployed_schedule):
    generated_at_str = deployed_schedule["generated_at"]
    generated_at = datetime.strptime(generated_at_str, "%Y-%m-%dT%H:%M:%SZ").replace(
        tzinfo=timezone.utc
    )
    age_hours = (datetime.now(timezone.utc) - generated_at).total_seconds() / 3600

    assert age_hours >= -0.1, f"Deployed schedule timestamp is in the future: {generated_at_str}"
    assert age_hours <= MAX_STALENESS_HOURS, (
        f"Deployed schedule is stale ({age_hours:.1f}h old, generated_at={generated_at_str}, "
        f"limit={MAX_STALENESS_HOURS}h)"
    )

    html_resp = requests.get(f"{LIVE_SITE_URL}/", timeout=30)
    html_resp.raise_for_status()
    assert generated_at_str in html_resp.text, (
        f"Rendered HTML at {LIVE_SITE_URL}/ does not contain generated_at={generated_at_str} "
        f"from /schedule.json — Next.js cache or Vercel deploy may be stale"
    )


def test_live_deployed_schedule_schema(deployed_schedule):
    events = deployed_schedule["events"]
    assert isinstance(events, list) and len(events) > 0
    assert deployed_schedule["total_events"] == len(events)

    prev_key = None
    for idx, event in enumerate(events):
        missing = REQUIRED_EVENT_KEYS - set(event.keys())
        assert not missing, f"Live event {idx} missing keys: {missing}"
        assert event["city"] in VALID_CITIES
        assert event["center"]
        assert event["activity"]
        datetime.strptime(event["date"], "%Y-%m-%d")
        assert TIME_RE.match(event["start_time"])
        assert TIME_RE.match(event["end_time"])
        assert event["start_time"] < event["end_time"]

        key = (event["date"], event["start_time"])
        if prev_key is not None:
            assert key >= prev_key, f"Live events out of order at {idx}: {prev_key} > {key}"
        prev_key = key


def test_live_oakville_api_parity(deployed_schedule):
    live_events = oakville_fetcher.fetch_schedule(days=14)
    _assert_city_live_parity("Oakville", live_events, deployed_schedule["events"])


def test_live_burlington_api_parity(deployed_schedule):
    live_events = burlington_fetcher.fetch_schedule(days=14)
    _assert_city_live_parity("Burlington", live_events, deployed_schedule["events"])


def test_live_mississauga_api_parity(deployed_schedule):
    live_events = mississauga_fetcher.fetch_schedule(days=14)
    _assert_city_live_parity("Mississauga", live_events, deployed_schedule["events"])


def test_live_ymca_api_parity(deployed_schedule):
    live_events = ymca_fetcher.fetch_schedule(days=14)
    _assert_city_live_parity("YMCA", live_events, deployed_schedule["events"])
