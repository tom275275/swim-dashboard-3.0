"""
ymca_fetcher.py - YMCA of Oakville drop-in swim schedule fetcher

Fetches live weekly drop-in swim sessions (Family Swim & Lane Swim) from YMCA of
Oakville's public WordPress Ninja Tables Pro AJAX endpoint and applies holiday
closures / modified facility hours from their Holiday/Tentative Schedule page
via the WordPress REST API.

Usage:
    python ymca_fetcher.py
"""

import html
import re
import time
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import requests

TORONTO_TZ = ZoneInfo("America/Toronto")

NINJA_TABLES_URL = (
    "https://ymcaofoakville.org/wp-admin/admin-ajax.php"
    "?action=wp_ajax_ninja_tables_public_action"
    "&table_id=37819&target_action=get-all-data&default_sorting=manual_sort"
)
HOLIDAY_PAGE_URL = "https://ymcaofoakville.org/wp-json/wp/v2/pages/41470"
AQUATICS_SCHEDULE_URL = "https://ymcaofoakville.org/schedules/online/?table_filter=Aquatics"
HOLIDAY_SCHEDULE_WEB_URL = "https://ymcaofoakville.org/schedules/tentative/"

REQUEST_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/javascript, */*; q=0.01",
    "Referer": "https://ymcaofoakville.org/schedules/online/",
}

DEFAULT_MAX_RETRIES = 3
DEFAULT_BACKOFF_BASE = 1.0
RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}

INCLUDED_PROGRAMS = {
    "family swim": "Family Swim",
    "lane swim": "Lane Swim",
}

WEEKDAY_MAP = {
    "monday": 0,
    "tuesday": 1,
    "wednesday": 2,
    "thursday": 3,
    "friday": 4,
    "saturday": 5,
    "sunday": 6,
}

MONTH_MAP = {
    "january": 1,
    "jan": 1,
    "february": 2,
    "feb": 2,
    "march": 3,
    "mar": 3,
    "april": 4,
    "apr": 4,
    "may": 5,
    "june": 6,
    "jun": 6,
    "july": 7,
    "jul": 7,
    "august": 8,
    "aug": 8,
    "september": 9,
    "sep": 9,
    "sept": 9,
    "october": 10,
    "oct": 10,
    "november": 11,
    "nov": 11,
    "december": 12,
    "dec": 12,
}

MONTH_PATTERN = "|".join(sorted(MONTH_MAP.keys(), key=len, reverse=True))
DATE_MENTION_RE = re.compile(
    rf"\b(?P<month>{MONTH_PATTERN})\.?\s+(?P<day>\d{{1,2}})(?:st|nd|rd|th)?(?:,?\s+(?P<year>\d{{4}}))?\b",
    re.IGNORECASE,
)
OPEN_HOURS_RE = re.compile(
    r"\bopen\s+(?P<start>\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)\s*(?:to|-|–|—)\s*"
    r"(?P<end>\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?)",
    re.IGNORECASE,
)
CLOSED_RE = re.compile(r"\bclosed\b", re.IGNORECASE)
FOOTER_STOP_RE = re.compile(
    r"^(?:ymca of oakville|peter gilgan family ymca|410 rebecca|terms\s*&\s*etiquette)$",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class WeeklySwimSlot:
    weekday: int
    activity: str
    facility: str
    start_time: str
    end_time: str


@dataclass(frozen=True)
class HolidayRule:
    closed: bool
    open_time: str | None = None
    close_time: str | None = None


def _is_retryable(exc):
    if isinstance(exc, requests.exceptions.HTTPError):
        response = exc.response
        return response is not None and response.status_code in RETRYABLE_STATUS_CODES
    return isinstance(exc, requests.exceptions.RequestException)


def _get_json_with_retries(
    url,
    max_retries=DEFAULT_MAX_RETRIES,
    backoff_base=DEFAULT_BACKOFF_BASE,
    timeout=30,
):
    last_error = None
    for attempt in range(max_retries):
        try:
            response = requests.get(url, headers=REQUEST_HEADERS, timeout=timeout)
            response.raise_for_status()
            return response.json()
        except requests.exceptions.RequestException as exc:
            last_error = exc
            if not _is_retryable(exc) or attempt == max_retries - 1:
                print(f"Error fetching YMCA data from {url}: {exc}", flush=True)
                raise
            delay = backoff_base * (2 ** attempt)
            print(
                f"Transient YMCA error ({exc}); retrying in {delay:.1f}s "
                f"(attempt {attempt + 2}/{max_retries})...",
                flush=True,
            )
            time.sleep(delay)

    raise last_error  # pragma: no cover


def _parse_time_to_24h(time_str):
    cleaned = re.sub(r"\s+", " ", (time_str or "").replace(".", "").strip()).upper()
    cleaned = re.sub(r"(\d)(AM|PM)$", r"\1 \2", cleaned)
    for fmt in ("%I:%M %p", "%I %p"):
        try:
            return datetime.strptime(cleaned, fmt).strftime("%H:%M")
        except ValueError:
            continue
    return None


def _resolve_date(month, day, explicit_year, reference_date):
    if explicit_year is not None:
        try:
            return date(explicit_year, month, day)
        except ValueError:
            return None

    candidates = []
    for year in (reference_date.year - 1, reference_date.year, reference_date.year + 1):
        try:
            candidate = date(year, month, day)
        except ValueError:
            continue
        candidates.append((abs((candidate - reference_date).days), candidate))

    if not candidates:
        return None
    candidates.sort(key=lambda item: item[0])
    return candidates[0][1]


def parse_weekly_swim_rows(rows):
    """Extract normalized recurring Family Swim and Lane Swim slots from Ninja Tables JSON."""
    if not isinstance(rows, list):
        raise ValueError("Expected list of schedule rows from YMCA Ninja Tables endpoint")

    slots = []
    seen = set()

    for row in rows:
        if not isinstance(row, dict):
            continue

        row_type = (row.get("type") or "").strip().lower()
        status = (row.get("status") or "").strip().lower()
        if row_type != "drop-in" or (status and status != "open"):
            continue

        program_key = re.sub(r"\s+", " ", (row.get("program") or "").strip()).lower()
        activity = INCLUDED_PROGRAMS.get(program_key)
        if not activity:
            continue

        facility = re.sub(r"\s+", " ", (row.get("room") or "").strip())
        if "pool" not in facility.lower():
            continue

        day_key = (row.get("day") or "").strip().lower()
        weekday = WEEKDAY_MAP.get(day_key)
        if weekday is None:
            continue

        start_time = _parse_time_to_24h(row.get("starttime", ""))
        end_time = _parse_time_to_24h(row.get("endtime", ""))
        if not start_time or not end_time or start_time >= end_time:
            continue

        slot = WeeklySwimSlot(
            weekday=weekday,
            activity=activity,
            facility=facility,
            start_time=start_time,
            end_time=end_time,
        )
        if slot not in seen:
            seen.add(slot)
            slots.append(slot)

    if not slots:
        raise ValueError("No drop-in Family Swim or Lane Swim rows found in YMCA schedule data")

    return slots


def parse_holiday_hours(rendered_html, reference_date):
    """Parse YMCA holiday closures and modified facility hours from WordPress HTML.

    Returns a dict mapping `datetime.date` -> `HolidayRule`.
    """
    if not rendered_html:
        return {}

    text = re.sub(r"<[^>]+>", "\n", rendered_html)
    lines = [
        re.sub(r"\s+", " ", html.unescape(line).replace("\xa0", " ")).strip()
        for line in text.splitlines()
    ]
    lines = [line for line in lines if line]

    rules = {}
    current_dates = []

    for line in lines:
        if FOOTER_STOP_RE.match(line):
            break

        date_matches = list(DATE_MENTION_RE.finditer(line))
        if date_matches:
            resolved = []
            for match in date_matches:
                month = MONTH_MAP[match.group("month").lower()]
                day = int(match.group("day"))
                year = int(match.group("year")) if match.group("year") else None
                parsed_date = _resolve_date(month, day, year, reference_date)
                if parsed_date is not None:
                    resolved.append(parsed_date)
            if resolved:
                current_dates = resolved
                # Also check if hours/closed appear on the same line after the date
                hours_match = OPEN_HOURS_RE.search(line)
                if hours_match:
                    open_time = _parse_time_to_24h(hours_match.group("start"))
                    close_time = _parse_time_to_24h(hours_match.group("end"))
                    if open_time and close_time and open_time < close_time:
                        for d in current_dates:
                            rules[d] = HolidayRule(
                                closed=False, open_time=open_time, close_time=close_time
                            )
                elif CLOSED_RE.search(line):
                    for d in current_dates:
                        rules[d] = HolidayRule(closed=True)
                continue

        if not current_dates:
            continue

        hours_match = OPEN_HOURS_RE.search(line)
        if hours_match:
            open_time = _parse_time_to_24h(hours_match.group("start"))
            close_time = _parse_time_to_24h(hours_match.group("end"))
            if open_time and close_time and open_time < close_time:
                for d in current_dates:
                    rules[d] = HolidayRule(
                        closed=False, open_time=open_time, close_time=close_time
                    )
            continue

        if CLOSED_RE.search(line):
            for d in current_dates:
                rules[d] = HolidayRule(closed=True)

    return rules


def apply_holiday_rule(start_time, end_time, rule):
    """Apply a HolidayRule to a session's (start_time, end_time).

    Returns (adjusted_start, adjusted_end) or None if the session is outside
    holiday operating hours or the facility is closed.
    """
    if rule is None:
        return start_time, end_time
    if rule.closed:
        return None
    if rule.open_time and rule.close_time:
        adjusted_start = max(start_time, rule.open_time)
        adjusted_end = min(end_time, rule.close_time)
        if adjusted_start >= adjusted_end:
            return None
        return adjusted_start, adjusted_end
    return start_time, end_time


def fetch_weekly_schedule(
    max_retries=DEFAULT_MAX_RETRIES,
    backoff_base=DEFAULT_BACKOFF_BASE,
):
    rows = _get_json_with_retries(
        NINJA_TABLES_URL, max_retries=max_retries, backoff_base=backoff_base
    )
    return parse_weekly_swim_rows(rows)


def fetch_holiday_rules(
    reference_date,
    max_retries=DEFAULT_MAX_RETRIES,
    backoff_base=DEFAULT_BACKOFF_BASE,
):
    page = _get_json_with_retries(
        HOLIDAY_PAGE_URL, max_retries=max_retries, backoff_base=backoff_base
    )
    rendered_html = (page.get("content") or {}).get("rendered", "") if isinstance(page, dict) else ""
    return parse_holiday_hours(rendered_html, reference_date)


def fetch_schedule(days=14):
    """Fetch YMCA Oakville Family Swim & Lane Swim events for the next `days` days.

    Returns a normalized list of dicts with keys:
        city, center, facility, activity, date, start_time, end_time, source, booking_url
    """
    today = datetime.now(TORONTO_TZ).date()
    print(f"Fetching YMCA Oakville schedule ({today} for {days} days)...", flush=True)

    slots = fetch_weekly_schedule()
    holiday_rules = fetch_holiday_rules(today)

    slots_by_weekday = {}
    for slot in slots:
        slots_by_weekday.setdefault(slot.weekday, []).append(slot)

    events = []
    for i in range(days):
        d = today + timedelta(days=i)
        rule = holiday_rules.get(d)
        if rule and rule.closed:
            continue

        day_slots = slots_by_weekday.get(d.weekday(), [])
        for slot in day_slots:
            adjusted = apply_holiday_rule(slot.start_time, slot.end_time, rule)
            if adjusted is None:
                continue
            start_time, end_time = adjusted
            events.append({
                "city": "YMCA",
                "center": "YMCA Oakville",
                "facility": slot.facility,
                "activity": slot.activity,
                "date": d.strftime("%Y-%m-%d"),
                "start_time": start_time,
                "end_time": end_time,
                "source": "ninja_tables",
                "booking_url": (
                    HOLIDAY_SCHEDULE_WEB_URL if rule is not None else AQUATICS_SCHEDULE_URL
                ),
            })

    events.sort(key=lambda e: (e["date"], e["start_time"], e["activity"]))
    print(
        f"Found {len(events)} YMCA Oakville swim events "
        f"({len(holiday_rules)} holiday rule(s) loaded).",
        flush=True,
    )
    return events


if __name__ == "__main__":
    print("--- YMCA Oakville ---", flush=True)
    schedule = fetch_schedule()
    print(f"Fetched {len(schedule)} events", flush=True)
    for e in schedule[:10]:
        print(
            f"  {e['date']} ({e['start_time']}–{e['end_time']})  "
            f"{e['activity']} @ {e['facility']}",
            flush=True,
        )
    if len(schedule) > 10:
        print(f"  ... and {len(schedule) - 10} more", flush=True)
