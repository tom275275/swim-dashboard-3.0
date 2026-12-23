"""
aggregator.py - Unified swim schedule aggregator

Fetches swim schedules from Oakville, Burlington, Mississauga, and YMCA,
normalizes them to a common format, and saves to schedule.json.

If a live municipal fetcher fails, falls back to preserving that city's
upcoming events (date >= today in America/Toronto) from the existing
dashboard/public/schedule.json. Exits with a non-zero exit code if no fallback
data exists for a failed city or if all live city fetchers fail.

Usage:
    python aggregator.py
    python aggregator.py --days 28   (optional: how many days ahead to fetch)
"""

import json
import os
import sys
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from burlington_fetcher import fetch_schedule as fetch_burlington
from mississauga_fetcher import fetch_schedule as fetch_mississauga
from oakville_fetcher import fetch_schedule as fetch_oakville
from ymca_fetcher import fetch_schedule as fetch_ymca

TORONTO_TZ = ZoneInfo("America/Toronto")
DEFAULT_FALLBACK_SCHEDULE_PATH = os.path.join("dashboard", "public", "schedule.json")
PERFECTMIND_CITIES = {"Oakville", "Burlington"}


def load_centres():
    centres_path = os.path.join(os.path.dirname(__file__), "centres.json")
    with open(centres_path) as f:
        return json.load(f)


def load_existing_events(fallback_path=DEFAULT_FALLBACK_SCHEDULE_PATH):
    """Load events from an existing schedule.json file if present and valid."""
    if not fallback_path or not os.path.exists(fallback_path):
        return []
    try:
        with open(fallback_path) as f:
            data = json.load(f)
        events = data.get("events", [])
        return events if isinstance(events, list) else []
    except (OSError, json.JSONDecodeError, AttributeError) as exc:
        print(
            f"WARNING: Could not read fallback schedule from {fallback_path}: {exc}",
            file=sys.stderr,
            flush=True,
        )
        return []


def _event_dedup_key(event):
    return (
        event.get("city", ""),
        (event.get("center") or "").strip(),
        (event.get("facility") or "").strip(),
        (event.get("activity") or "").strip(),
        event.get("date", ""),
        event.get("start_time", ""),
        event.get("end_time", ""),
    )


def _clean_preserved_event(event):
    cleaned = dict(event)
    for field in ("center", "facility", "activity"):
        if isinstance(cleaned.get(field), str):
            cleaned[field] = cleaned[field].strip()
    return cleaned


def _get_fallback_events(city, previous_events, today_str):
    """Extract upcoming events (date >= today_str) for `city` from previous_events."""
    return [
        _clean_preserved_event(event)
        for event in previous_events
        if event.get("city") == city and event.get("date", "") >= today_str
    ]


def _merge_earlier_today_sessions(city, fresh_events, previous_events, now_toronto):
    """Preserve earlier-today PerfectMind sessions dropped by mid-day refreshes.

    PerfectMind omits sessions that have already started on the current day.
    When refreshing mid-day, preserve sessions from `previous_events` that match
    `today` in America/Toronto and have `start_time <= current_time`, without
    introducing duplicates or resurrecting future sessions cancelled since the
    prior run.
    """
    if city not in PERFECTMIND_CITIES or not previous_events:
        return fresh_events

    today_str = now_toronto.strftime("%Y-%m-%d")
    current_time_str = now_toronto.strftime("%H:%M")

    seen = {_event_dedup_key(event) for event in fresh_events}
    preserved = []

    for event in previous_events:
        if (
            event.get("city") == city
            and event.get("date") == today_str
            and event.get("start_time", "") <= current_time_str
        ):
            cleaned = _clean_preserved_event(event)
            key = _event_dedup_key(cleaned)
            if key not in seen:
                seen.add(key)
                preserved.append(cleaned)

    if preserved:
        print(
            f"Preserved {len(preserved)} earlier-today {city} sessions from previous schedule.",
            flush=True,
        )

    return preserved + fresh_events


def main(days=14, fallback_path=DEFAULT_FALLBACK_SCHEDULE_PATH):
    print(f"=== Swim Schedule Aggregator (next {days} days) ===\n", flush=True)

    now_toronto = datetime.now(TORONTO_TZ)
    today_str = now_toronto.strftime("%Y-%m-%d")
    previous_events = load_existing_events(fallback_path)

    live_fetchers = [
        ("Oakville", fetch_oakville),
        ("Burlington", fetch_burlington),
        ("Mississauga", fetch_mississauga),
    ]

    city_events = {}
    failed_live_cities = []
    unrecoverable_failures = []

    for city, fetcher in live_fetchers:
        print(f"--- {city} ---", flush=True)
        try:
            events = fetcher(days)
            events = _merge_earlier_today_sessions(
                city, events, previous_events, now_toronto
            )
            city_events[city] = events
            print(f"{city}: {len(events)} events\n", flush=True)
        except Exception as exc:
            failed_live_cities.append(city)
            fallback = _get_fallback_events(city, previous_events, today_str)
            if fallback:
                print(
                    f"WARNING: {city} fetch failed ({exc}). "
                    f"Falling back to {len(fallback)} upcoming events from {fallback_path}.",
                    file=sys.stderr,
                    flush=True,
                )
                city_events[city] = fallback
                print(f"{city}: {len(fallback)} events (fallback)\n", flush=True)
            else:
                print(
                    f"ERROR: {city} fetch failed ({exc}) and no upcoming fallback events "
                    f"were found in {fallback_path}.",
                    file=sys.stderr,
                    flush=True,
                )
                unrecoverable_failures.append(city)

    if len(failed_live_cities) == len(live_fetchers):
        print(
            f"ERROR: All live city fetchers failed ({', '.join(failed_live_cities)}). "
            "Aborting without overwriting schedule.json.",
            file=sys.stderr,
            flush=True,
        )
        sys.exit(1)

    if unrecoverable_failures:
        print(
            f"ERROR: Unrecoverable fetch failures with no fallback data for: "
            f"{', '.join(unrecoverable_failures)}. Aborting without overwriting schedule.json.",
            file=sys.stderr,
            flush=True,
        )
        sys.exit(1)

    print("--- YMCA ---", flush=True)
    ymca_events = fetch_ymca(days)
    city_events["YMCA"] = ymca_events
    print(f"YMCA: {len(ymca_events)} events\n", flush=True)

    all_events = (
        city_events["Oakville"]
        + city_events["Burlington"]
        + city_events["Mississauga"]
        + city_events["YMCA"]
    )
    all_events.sort(key=lambda e: (e["date"], e["start_time"]))

    output = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "days_fetched": days,
        "total_events": len(all_events),
        "centres": load_centres(),
        "events": all_events,
    }

    with open("schedule.json", "w") as f:
        json.dump(output, f, indent=2)

    print(f"=== Done: {len(all_events)} total events saved to schedule.json ===", flush=True)
    print(f"  Oakville:    {len(city_events['Oakville'])}", flush=True)
    print(f"  Burlington:  {len(city_events['Burlington'])}", flush=True)
    print(f"  Mississauga: {len(city_events['Mississauga'])}", flush=True)
    print(f"  YMCA:        {len(city_events['YMCA'])}", flush=True)


if __name__ == "__main__":
    days = 14
    if len(sys.argv) == 3 and sys.argv[1] == "--days":
        try:
            days = int(sys.argv[2])
        except ValueError:
            print("Invalid --days value, using default of 14.", flush=True)
    main(days)
