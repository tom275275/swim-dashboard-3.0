"""
perfectmind_fetcher.py - Shared PerfectMind API client for municipal swim schedules.

Used by oakville_fetcher.py and burlington_fetcher.py. Handles retry with
exponential backoff, Toronto timezone date ranges, cursor pagination (keeping
page=0), strict [start_date, end_date] filtering, whitespace normalization,
and event deduplication.
"""

import re
import time
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import requests

TORONTO_TZ = ZoneInfo("America/Toronto")
DEFAULT_HEADERS = {"Content-Type": "application/x-www-form-urlencoded"}
DEFAULT_TIMEOUT = 30
DEFAULT_MAX_RETRIES = 3
DEFAULT_BACKOFF_BASE = 1.0
MAX_ITERATIONS = 50

_ZERO_SPOTS_RE = re.compile(r"\b0\s+spot(?:\(s\)|s)?\b", re.IGNORECASE)


def _is_spots_full(spots_raw: str) -> bool:
    """Return True when a PerfectMind Spots string indicates the session is full."""
    normalized = spots_raw.strip().lower()
    if not normalized:
        return False
    return normalized == "full" or bool(_ZERO_SPOTS_RE.search(normalized))


def _is_retryable_error(exc: requests.exceptions.RequestException) -> bool:
    """Return True if a request error is transient and should be retried."""
    if isinstance(exc, requests.exceptions.HTTPError):
        response = exc.response
        if response is None:
            return True
        return response.status_code == 429 or 500 <= response.status_code < 600
    return True


def fetch_page(
    url,
    headers,
    base_data,
    date_string=None,
    after=None,
    page=0,
    *,
    max_retries=DEFAULT_MAX_RETRIES,
    backoff_base=DEFAULT_BACKOFF_BASE,
):
    """Fetch a single page of classes from a PerfectMind ClassesV2 endpoint.

    Retries transient network errors and HTTP 5xx/429 responses with exponential
    backoff, and raises requests.exceptions.RequestException on persistent failure.
    """
    data = base_data.copy()
    if date_string:
        data["dateString"] = date_string
    if after:
        data["after"] = after
    data["page"] = str(page)

    attempts = max(1, max_retries)
    for attempt in range(attempts):
        attempt_suffix = f" (attempt {attempt + 1}/{attempts})" if attempt > 0 else ""
        print(
            f"Fetching page {page} starting {date_string} (after: {after}){attempt_suffix}...",
            flush=True,
        )
        try:
            response = requests.post(
                url,
                headers=headers,
                data=data,
                timeout=DEFAULT_TIMEOUT,
            )
            response.raise_for_status()
            return response.json()
        except requests.exceptions.RequestException as exc:
            should_retry = _is_retryable_error(exc) and attempt < attempts - 1
            if should_retry:
                delay = backoff_base * (2**attempt)
                print(
                    f"Transient error fetching PerfectMind data: {exc}. "
                    f"Retrying in {delay:.1f}s...",
                    flush=True,
                )
                time.sleep(delay)
                continue
            print(f"Error fetching data: {exc}", flush=True)
            raise


def fetch_all_classes(
    url,
    headers,
    base_data,
    days_to_fetch=14,
    *,
    page_fetcher=None,
    start_date: date | None = None,
):
    """Paginate through a PerfectMind calendar and return raw class dicts within [start_date, end_date]."""
    fetcher = page_fetcher or fetch_page
    effective_headers = headers if headers is not None else DEFAULT_HEADERS

    start = start_date if start_date is not None else datetime.now(TORONTO_TZ).date()
    end = start + timedelta(days=days_to_fetch)

    all_classes = []
    next_key = None
    last_fetched_date_str = None
    iterations = 0

    while True:
        date_string = (
            last_fetched_date_str
            if last_fetched_date_str
            else start.strftime("%Y-%m-%d")
        )

        # Always send page=0: the API uses `page` as an additional offset on top of
        # the `after` cursor, so a non-zero page skips results. All pagination is
        # handled by nextKey/after; page must stay 0 every iteration.
        json_data = fetcher(
            url, effective_headers, base_data, date_string, next_key, page=0
        )

        if not json_data or "classes" not in json_data or not json_data["classes"]:
            print("No more classes found.", flush=True)
            break

        new_classes = json_data["classes"]
        all_classes.extend(new_classes)
        print(f"  Got {len(new_classes)} classes.", flush=True)

        prev_next_key = next_key
        next_key = json_data.get("nextKey")

        last_class = new_classes[-1]
        occ_date = last_class.get("OccurrenceDate")
        if occ_date:
            try:
                last_date = datetime.strptime(occ_date.strip(), "%Y%m%d").date()
            except ValueError:
                last_date = None

            if last_date is not None:
                if last_date > end:
                    print("Reached target end date.", flush=True)
                    break

                # Only advance dateString when the cursor is exhausted.
                # If nextKey is present, the cursor alone handles continuation —
                # sending a new dateString alongside it causes the API to skip ahead.
                if not next_key:
                    next_start_date = last_date + timedelta(days=1)
                    if next_start_date > end:
                        print("Reached target end date.", flush=True)
                        break
                    last_fetched_date_str = next_start_date.strftime("%Y-%m-%d")

        if next_key and next_key == prev_next_key:
            print("Safety break: repeated nextKey cursor.", flush=True)
            break

        iterations += 1
        if iterations > MAX_ITERATIONS:
            print("Safety break: too many iterations.", flush=True)
            break

    # Strictly filter raw classes with parseable dates to [start, end].
    filtered_classes = []
    for cls in all_classes:
        occ_date = (cls.get("OccurrenceDate") or "").strip()
        if occ_date:
            try:
                cls_date = datetime.strptime(occ_date, "%Y%m%d").date()
            except ValueError:
                filtered_classes.append(cls)
                continue
            if cls_date < start or cls_date > end:
                continue
        filtered_classes.append(cls)

    return filtered_classes


def normalize_classes(
    raw_classes,
    city,
    *,
    strip_address_suffix=False,
    start_date: date | None = None,
    end_date: date | None = None,
    booking_url: str | None = None,
):
    """Normalize raw PerfectMind class dicts into the unified schedule schema.

    Applies strict [start_date, end_date] filtering (when bounds are provided),
    populates facility from PerfectMind's Facility field (falling back to
    center_name when missing or empty), extracts optional spots/is_full and
    booking_url metadata, strips leading/trailing whitespace, and deduplicates
    identical events across pagination boundaries.
    """
    events = []
    seen = set()

    clean_booking_url = (booking_url or "").strip()
    if not clean_booking_url.startswith("https://"):
        clean_booking_url = ""

    for cls in raw_classes:
        occ_date = (cls.get("OccurrenceDate") or "").strip()
        start_time_str = (cls.get("FormattedStartTime") or "").strip()
        end_time_str = (cls.get("FormattedEndTime") or "").strip()

        try:
            event_date = datetime.strptime(occ_date, "%Y%m%d").date()
        except ValueError:
            continue

        if start_date is not None and event_date < start_date:
            continue
        if end_date is not None and event_date > end_date:
            continue

        date_str = event_date.strftime("%Y-%m-%d")

        try:
            start_time = datetime.strptime(start_time_str, "%I:%M %p").strftime("%H:%M")
        except ValueError:
            start_time = start_time_str

        try:
            end_time = datetime.strptime(end_time_str, "%I:%M %p").strftime("%H:%M")
        except ValueError:
            end_time = end_time_str

        location = (cls.get("Location") or "").strip()
        if strip_address_suffix:
            # PerfectMind sometimes appends the street address to the location name
            # (e.g. "Oakville Trafalgar Community Centre-325 Reynolds"). Strip it.
            center_name = location.split("-")[0].strip()
        else:
            center_name = location

        facility = (cls.get("Facility") or "").strip() or center_name
        activity = (cls.get("EventName") or "").strip()

        dedup_key = (
            city,
            center_name,
            facility,
            activity,
            date_str,
            start_time,
            end_time,
        )
        if dedup_key in seen:
            continue
        seen.add(dedup_key)

        event = {
            "city": city,
            "center": center_name,
            "facility": facility,
            "activity": activity,
            "date": date_str,
            "start_time": start_time,
            "end_time": end_time,
            "source": "perfectmind",
        }

        spots_raw = (cls.get("Spots") or "").strip()
        if spots_raw:
            event["spots"] = spots_raw
        if _is_spots_full(spots_raw):
            event["is_full"] = True

        if clean_booking_url:
            event["booking_url"] = clean_booking_url

        events.append(event)

    return events


def parse_and_display_schedule(classes):
    """Print a diagnostic summary of raw PerfectMind classes."""
    print(f"\nTotal Results Fetched: {len(classes)}", flush=True)

    event_types = set()
    locations = set()
    dates = set()

    for session in classes:
        event_types.add((session.get("EventName") or "Unknown").strip())
        locations.add((session.get("Location") or "Unknown").strip())
        dates.add(session.get("FormattedStartDate", "Unknown"))

    print("\n--- Swim Types Found ---", flush=True)
    for et in sorted(event_types):
        print(f"- {et}", flush=True)

    print("\n--- Locations Found ---", flush=True)
    for loc in sorted(locations):
        print(f"- {loc}", flush=True)

    print("\n--- Date Range ---", flush=True)
    print(f"Unique Days: {len(dates)}", flush=True)

    raw_dates = [
        session.get("OccurrenceDate")
        for session in classes
        if session.get("OccurrenceDate")
    ]
    if raw_dates:
        print(f"From: {min(raw_dates)} To: {max(raw_dates)}", flush=True)
