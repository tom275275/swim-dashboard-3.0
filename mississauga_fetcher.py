import json
import time
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import requests

TORONTO_TZ = ZoneInfo("America/Toronto")
BASE_URL = "https://anc.ca.apm.activecommunities.com/activemississauga"
DEFAULT_TIMEOUT = 30
DEFAULT_MAX_RETRIES = 3
DEFAULT_BACKOFF_BASE = 1.0

# All 21 Mississauga centre IDs from the Drop In Programs calendar (calendar_id: 1).
# We pass them all and filter by pool-based facilities on our side.
ALL_CENTER_IDS = [
    290, 248, 261, 240, 403, 267, 250, 243, 252, 253,
    125, 65, 100, 119, 401, 82, 396, 91, 128, 106, 110
]


def _is_retryable_error(exc: requests.exceptions.RequestException) -> bool:
    """Return True if a request error is transient and should be retried."""
    if isinstance(exc, requests.exceptions.HTTPError):
        response = exc.response
        if response is None:
            return True
        return response.status_code == 429 or 500 <= response.status_code < 600
    return True


def _post_with_retry(
    url,
    payload,
    *,
    max_retries=DEFAULT_MAX_RETRIES,
    backoff_base=DEFAULT_BACKOFF_BASE,
):
    """POST to Active Communities with exponential backoff on transient failures."""
    attempts = max(1, max_retries)
    for attempt in range(attempts):
        try:
            response = requests.post(
                url,
                headers={"Content-Type": "application/json"},
                json=payload,
                timeout=DEFAULT_TIMEOUT,
            )
            response.raise_for_status()
            return response.json()
        except requests.exceptions.RequestException as exc:
            should_retry = _is_retryable_error(exc) and attempt < attempts - 1
            if should_retry:
                delay = backoff_base * (2**attempt)
                print(
                    f"Transient error fetching Mississauga schedule: {exc}. "
                    f"Retrying in {delay:.1f}s (attempt {attempt + 2}/{attempts})...",
                    flush=True,
                )
                time.sleep(delay)
                continue
            print(f"Error fetching Mississauga schedule: {exc}", flush=True)
            raise


def fetch_schedule(days=14):
    """Fetch Mississauga swim schedule and return a normalized list of events.

    Returns a list of dicts with core keys:
        city, center, facility, activity, date, start_time, end_time, source
    plus optional booking_url when activity_detail_url is present and uses https.
    """
    start = datetime.now(TORONTO_TZ)
    end = start + timedelta(days=days)

    payload = {
        "calendar_id": 1,
        "center_ids": ALL_CENTER_IDS,
        "display_all": 0,
        "search_start_time": start.strftime("%Y-%m-%d 00:00:00"),
        "search_end_time": end.strftime("%Y-%m-%d 23:59:59"),
        "facility_ids": [],
        "activity_category_ids": [],
        "activity_sub_category_ids": [],
        "activity_ids": [],
        "activity_min_age": None,
        "activity_max_age": None,
        "event_type_ids": []
    }

    print(
        f"Fetching Mississauga schedule "
        f"({start.strftime('%Y-%m-%d')} to {end.strftime('%Y-%m-%d')})...",
        flush=True
    )

    data = _post_with_retry(
        f"{BASE_URL}/rest/onlinecalendar/multicenter/events?locale=en-US",
        payload,
    )

    events = []
    center_events = data.get("body", {}).get("center_events", [])

    for center in center_events:
        center_name = (center.get("center_name") or "").strip()
        for event in center.get("events", []):
            # Only keep pool-based events (excludes gyms, arenas, fitness studios, etc.)
            facilities = event.get("facilities", [])
            pool_facilities = [f for f in facilities if "Pool" in (f.get("facility_name") or "")]
            if not pool_facilities:
                continue

            # Parse start/end datetimes from "YYYY-MM-DD HH:MM:SS"
            try:
                start_dt = datetime.strptime(event["start_time"], "%Y-%m-%d %H:%M:%S")
                end_dt = datetime.strptime(event["end_time"], "%Y-%m-%d %H:%M:%S")
            except (KeyError, ValueError):
                continue

            # The API doesn't strictly honour the date range — filter both ends ourselves
            if start_dt.date() < start.date() or start_dt.date() > end.date():
                continue

            event_dict = {
                "city": "Mississauga",
                "center": center_name,
                "facility": (pool_facilities[0].get("facility_name") or "").strip(),
                "activity": (event.get("title") or "").strip(),
                "date": start_dt.strftime("%Y-%m-%d"),
                "start_time": start_dt.strftime("%H:%M"),
                "end_time": end_dt.strftime("%H:%M"),
                "source": "active_communities",
            }
            booking_url = (event.get("activity_detail_url") or "").strip()
            if booking_url.startswith("https://"):
                event_dict["booking_url"] = booking_url

            events.append(event_dict)

    print(
        f"Found {len(events)} pool events across {len(center_events)} centres.",
        flush=True
    )
    return events


if __name__ == "__main__":
    events = fetch_schedule(14)

    with open("mississauga_schedule.json", "w") as f:
        json.dump(events, f, indent=2)

    print(f"\nSaved {len(events)} events to mississauga_schedule.json")

    if events:
        print("\nSample events:")
        for e in events[:5]:
            print(
                f"  {e['date']} {e['start_time']}-{e['end_time']} "
                f"| {e['activity']} @ {e['facility']} ({e['center']})"
            )
