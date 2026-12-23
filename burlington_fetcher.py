"""
burlington_fetcher.py - City of Burlington PerfectMind swim schedule fetcher.

Thin wrapper around perfectmind_fetcher.py with Burlington calendar credentials.
"""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from perfectmind_fetcher import (
    DEFAULT_HEADERS,
    fetch_all_classes,
    fetch_page,
    normalize_classes,
    parse_and_display_schedule,
)

TORONTO_TZ = ZoneInfo("America/Toronto")

URL = "https://cityofburlington.perfectmind.com/22818/Clients/BookMe4BookingPagesV2/ClassesV2"
HEADERS = DEFAULT_HEADERS.copy()
BASE_DATA = {
    "calendarId": "598fc12b-1445-4708-8de3-4a997690a6a3",
    "widgetId": "9fa0aeb1-bf02-4386-8a83-3a6749a37571",
}
BOOKING_URL = (
    "https://cityofburlington.perfectmind.com/22818/Clients/BookMe4"
    f"?widgetId={BASE_DATA['widgetId']}"
)


def fetch_all_burlington_schedule(days_to_fetch=14):
    start_date = datetime.now(TORONTO_TZ).date()
    return fetch_all_classes(
        URL,
        HEADERS,
        BASE_DATA,
        days_to_fetch=days_to_fetch,
        page_fetcher=fetch_page,
        start_date=start_date,
    )


def fetch_schedule(days=14):
    """Fetch Burlington swim schedule and return a normalized list of events.

    Returns a list of dicts with core keys:
        city, center, facility, activity, date, start_time, end_time, source
    plus optional metadata keys (spots, is_full, booking_url) when present.
    """
    start_date = datetime.now(TORONTO_TZ).date()
    end_date = start_date + timedelta(days=days)
    raw_classes = fetch_all_burlington_schedule(days)
    return normalize_classes(
        raw_classes,
        city="Burlington",
        strip_address_suffix=False,
        start_date=start_date,
        end_date=end_date,
        booking_url=BOOKING_URL,
    )


if __name__ == "__main__":
    print("Fetching Burlington Swim Schedule (Target: 14 days)...", flush=True)
    classes = fetch_all_burlington_schedule(14)
    if classes:
        parse_and_display_schedule(classes)
