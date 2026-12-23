"""
oakville_fetcher.py - Town of Oakville PerfectMind swim schedule fetcher.

Thin wrapper around perfectmind_fetcher.py with Oakville calendar credentials
and address-suffix stripping.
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

URL = "https://townofoakville.perfectmind.com/24974/Clients/BookMe4BookingPagesV2/ClassesV2"
HEADERS = DEFAULT_HEADERS.copy()
BASE_DATA = {
    "calendarId": "be3ea5f4-ef36-101d-d685-729ff55fe6b0",
    "widgetId": "9defe1d4-77c5-443d-9302-4960d6d2ee7b",
}
BOOKING_URL = (
    "https://townofoakville.perfectmind.com/24974/Clients/BookMe4"
    f"?widgetId={BASE_DATA['widgetId']}"
)


def fetch_all_oakville_schedule(days_to_fetch=14):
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
    """Fetch Oakville swim schedule and return a normalized list of events.

    Returns a list of dicts with core keys:
        city, center, facility, activity, date, start_time, end_time, source
    plus optional metadata keys (spots, is_full, booking_url) when present.
    """
    start_date = datetime.now(TORONTO_TZ).date()
    end_date = start_date + timedelta(days=days)
    raw_classes = fetch_all_oakville_schedule(days)
    return normalize_classes(
        raw_classes,
        city="Oakville",
        strip_address_suffix=True,
        start_date=start_date,
        end_date=end_date,
        booking_url=BOOKING_URL,
    )


if __name__ == "__main__":
    print("Fetching Oakville Swim Schedule (Target: 14 days)...", flush=True)
    classes = fetch_all_oakville_schedule(14)
    if classes:
        parse_and_display_schedule(classes)
