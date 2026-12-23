from datetime import date, datetime, timezone
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

import pytest
import requests

import ymca_fetcher

TORONTO_TZ = ZoneInfo("America/Toronto")

SAMPLE_NINJA_ROWS = [
    # Included drop-in swims
    {
        "program": "Family Swim",
        "day": "Wednesday",
        "starttime": "07:00 PM",
        "endtime": "08:00 PM",
        "room": "Leisure Pool",
        "type": "Drop-in",
        "status": "Open",
        "category": "Aquatics",
    },
    {
        "program": "Lane Swim",
        "day": "Wednesday",
        "starttime": "06:30 AM",
        "endtime": "08:45 AM",
        "room": "Main Pool",
        "type": "Drop-in",
        "status": "Open",
        "category": "Aquatics",
    },
    {
        "program": "Lane Swim",
        "day": "Thursday",
        "starttime": "07:15 AM",
        "endtime": "08:45 AM",
        "room": "Main Pool",
        "type": "Drop-in",
        "status": "Open",
        "category": "Aquatics",
    },
    {
        "program": "Lane Swim",
        "day": "Thursday",
        "starttime": "09:45 AM",
        "endtime": "04:00 PM",
        "room": "Main Pool",
        "type": "Drop-in",
        "status": "Open",
        "category": "Aquatics",
    },
    {
        "program": "Family Swim",
        "day": "Thursday",
        "starttime": "04:00 PM",
        "endtime": "08:00 PM",
        "room": "Leisure Pool",
        "type": "Drop-in",
        "status": "Open",
        "category": "Aquatics",
    },
    {
        "program": "Lane Swim",
        "day": "Friday",
        "starttime": "06:30 AM",
        "endtime": "08:45 AM",
        "room": "Main Pool",
        "type": "Drop-in",
        "status": "Open",
        "category": "Aquatics",
    },
    {
        "program": "Family Swim",
        "day": "Friday",
        "starttime": "07:00 PM",
        "endtime": "08:00 PM",
        "room": "Leisure Pool",
        "type": "Drop-in",
        "status": "Open",
        "category": "Aquatics",
    },
    {
        "program": "Family Swim",
        "day": "Saturday",
        "starttime": "12:15 PM",
        "endtime": "03:00 PM",
        "room": "Leisure Pool",
        "type": "Drop-in",
        "status": "Open",
        "category": "Aquatics",
    },
    # Excluded entries (Reserved fitness, Registered lessons, non-pool, closed)
    {
        "program": "AquaFit",
        "day": "Wednesday",
        "starttime": "09:00 AM",
        "endtime": "09:45 AM",
        "room": "Main Pool",
        "type": "Reserved",
        "status": "Open",
        "category": "Group Fitness",
    },
    {
        "program": "Aqua Zumba",
        "day": "Saturday",
        "starttime": "08:00 AM",
        "endtime": "08:45 AM",
        "room": "Main Pool",
        "type": "Reserved",
        "status": "Open",
        "category": "Group Fitness",
    },
    {
        "program": "Swim Lessons",
        "day": "Wednesday",
        "starttime": "04:00 PM",
        "endtime": "07:00 PM",
        "room": "Leisure Pool",
        "type": "Registered",
        "status": "Open",
        "category": "Aquatics",
    },
    {
        "program": "Family Swim",
        "day": "Wednesday",
        "starttime": "07:00 PM",
        "endtime": "08:00 PM",
        "room": "Leisure Pool",
        "type": "Drop-in",
        "status": "Closed",
        "category": "Aquatics",
    },
    {
        "program": "Open Gym",
        "day": "Wednesday",
        "starttime": "05:00 PM",
        "endtime": "07:00 PM",
        "room": "Gymnasium",
        "type": "Drop-in",
        "status": "Open",
        "category": "Sports",
    },
]

SAMPLE_HOLIDAY_HTML = """
<div>
  <h2>Holiday Schedule</h2>
  <h3>Thursday, December 24</h3>
  <p>Open 6:00 AM to 2:00 PM</p>
  <h3>Friday, December 25 and Saturday, December 26</h3>
  <p>Closed</p>
  <h3>Thursday, December 31</h3>
  <p>Open 6:00 AM to 2:00 PM</p>
  <h3>Friday, January 1</h3>
  <p>Open 8:00 AM to 4:00 PM</p>
  <p>9:00 AM CycleFit, Open Gym and Swim</p>
  <div>YMCA of Oakville</div>
  <p>Monday-Friday &bull; 6am-10pm</p>
</div>
"""


def _make_response(payload, status_code=200):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = payload
    if status_code >= 400:
        err = requests.exceptions.HTTPError(f"HTTP {status_code}")
        err.response = resp
        resp.raise_for_status.side_effect = err
    else:
        resp.raise_for_status.return_value = None
    return resp


def test_parse_weekly_swim_rows_keeps_only_open_dropin_family_and_lane_swims():
    slots = ymca_fetcher.parse_weekly_swim_rows(SAMPLE_NINJA_ROWS)

    assert len(slots) == 8
    assert {s.activity for s in slots} == {"Family Swim", "Lane Swim"}
    assert all("pool" in s.facility.lower() for s in slots)


def test_parse_weekly_swim_rows_raises_when_no_swim_rows_found():
    with pytest.raises(ValueError, match="No drop-in Family Swim or Lane Swim rows"):
        ymca_fetcher.parse_weekly_swim_rows(
            [{"program": "CycleFit", "day": "Monday", "starttime": "9:00 AM", "endtime": "9:45 AM", "room": "Studio", "type": "Drop-in", "status": "Open"}]
        )


def test_parse_holiday_hours_resolves_closures_shortened_hours_and_year_rollover():
    rules = ymca_fetcher.parse_holiday_hours(SAMPLE_HOLIDAY_HTML, reference_date=date(2026, 12, 23))

    assert rules == {
        date(2026, 12, 24): ymca_fetcher.HolidayRule(closed=False, open_time="06:00", close_time="14:00"),
        date(2026, 12, 25): ymca_fetcher.HolidayRule(closed=True),
        date(2026, 12, 26): ymca_fetcher.HolidayRule(closed=True),
        date(2026, 12, 31): ymca_fetcher.HolidayRule(closed=False, open_time="06:00", close_time="14:00"),
        date(2027, 1, 1): ymca_fetcher.HolidayRule(closed=False, open_time="08:00", close_time="16:00"),
    }


def test_parse_holiday_hours_handles_reverse_year_rollover_and_inline_closed():
    html_snippet = "<p>December 31: Open 6am - 2pm</p><p>January 1 - Closed</p>"
    rules = ymca_fetcher.parse_holiday_hours(html_snippet, reference_date=date(2027, 1, 2))

    assert rules[date(2026, 12, 31)] == ymca_fetcher.HolidayRule(
        closed=False, open_time="06:00", close_time="14:00"
    )
    assert rules[date(2027, 1, 1)] == ymca_fetcher.HolidayRule(closed=True)


def test_fetch_schedule_applies_holiday_closures_and_clips_hours():
    responses = [
        _make_response(SAMPLE_NINJA_ROWS),
        _make_response({"content": {"rendered": SAMPLE_HOLIDAY_HTML}}),
    ]

    with (
        patch("ymca_fetcher.datetime") as mock_dt,
        patch("ymca_fetcher.requests.get", side_effect=responses) as mock_get,
    ):
        mock_dt.now.return_value = datetime(2026, 12, 23, 9, 0, tzinfo=TORONTO_TZ)
        mock_dt.strptime.side_effect = datetime.strptime
        events = ymca_fetcher.fetch_schedule(days=10)

    assert mock_get.call_count == 2
    by_date = {}
    for e in events:
        by_date.setdefault(e["date"], []).append(e)

    # Dec 23 (regular Wed): both Lane Swim and Family Swim (19:00-20:00)
    assert [(e["activity"], e["start_time"], e["end_time"], e["facility"]) for e in by_date["2026-12-23"]] == [
        ("Lane Swim", "06:30", "08:45", "Main Pool"),
        ("Family Swim", "19:00", "20:00", "Leisure Pool"),
    ]
    assert all(e["booking_url"] == ymca_fetcher.AQUATICS_SCHEDULE_URL for e in by_date["2026-12-23"])
    assert all(e["source"] == "ninja_tables" for e in events)

    # Dec 24 (Open 06:00-14:00): morning Lane Swim kept, 09:45-16:00 clipped to 14:00, 16:00-20:00 Family Swim dropped
    assert [(e["activity"], e["start_time"], e["end_time"]) for e in by_date["2026-12-24"]] == [
        ("Lane Swim", "07:15", "08:45"),
        ("Lane Swim", "09:45", "14:00"),
    ]
    assert all(e["booking_url"] == ymca_fetcher.HOLIDAY_SCHEDULE_WEB_URL for e in by_date["2026-12-24"])

    # Dec 25 & Dec 26 (Closed): 0 events
    assert "2026-12-25" not in by_date
    assert "2026-12-26" not in by_date

    # Jan 1 (Open 08:00-16:00): 06:30-08:45 clipped to 08:00-08:45, 19:00-20:00 Family Swim dropped
    assert [(e["activity"], e["start_time"], e["end_time"]) for e in by_date["2027-01-01"]] == [
        ("Lane Swim", "08:00", "08:45"),
    ]
    assert by_date["2027-01-01"][0]["booking_url"] == ymca_fetcher.HOLIDAY_SCHEDULE_WEB_URL


def test_fetch_schedule_uses_toronto_timezone_after_utc_midnight():
    # 2026-12-24 01:30 UTC is 2026-12-23 20:30 EST (Wednesday)
    utc_time = datetime(2026, 12, 24, 1, 30, tzinfo=timezone.utc)
    responses = [
        _make_response(SAMPLE_NINJA_ROWS),
        _make_response({"content": {"rendered": ""}}),
    ]

    with (
        patch("ymca_fetcher.datetime") as mock_dt,
        patch("ymca_fetcher.requests.get", side_effect=responses),
    ):
        def _fake_now(tz=None):
            assert tz == TORONTO_TZ
            return utc_time.astimezone(tz)

        mock_dt.now.side_effect = _fake_now
        mock_dt.strptime.side_effect = datetime.strptime
        events = ymca_fetcher.fetch_schedule(days=2)

    dates = sorted({e["date"] for e in events})
    assert dates == ["2026-12-23", "2026-12-24"]


def test_get_json_retries_transient_500_and_succeeds():
    responses = [
        _make_response({}, status_code=503),
        _make_response(SAMPLE_NINJA_ROWS, status_code=200),
    ]
    with (
        patch("ymca_fetcher.requests.get", side_effect=responses) as mock_get,
        patch("ymca_fetcher.time.sleep") as mock_sleep,
    ):
        result = ymca_fetcher._get_json_with_retries(
            ymca_fetcher.NINJA_TABLES_URL, max_retries=3, backoff_base=0.5
        )

    assert result == SAMPLE_NINJA_ROWS
    assert mock_get.call_count == 2
    mock_sleep.assert_called_once_with(0.5)


def test_get_json_does_not_retry_http_404():
    with (
        patch("ymca_fetcher.requests.get", return_value=_make_response({}, status_code=404)) as mock_get,
        patch("ymca_fetcher.time.sleep") as mock_sleep,
    ):
        with pytest.raises(requests.exceptions.HTTPError):
            ymca_fetcher._get_json_with_retries(ymca_fetcher.NINJA_TABLES_URL, max_retries=3)

    assert mock_get.call_count == 1
    mock_sleep.assert_not_called()


def test_get_json_raises_after_exhausting_retries():
    with (
        patch("ymca_fetcher.requests.get", side_effect=requests.exceptions.Timeout("timed out")) as mock_get,
        patch("ymca_fetcher.time.sleep") as mock_sleep,
    ):
        with pytest.raises(requests.exceptions.Timeout):
            ymca_fetcher._get_json_with_retries(
                ymca_fetcher.NINJA_TABLES_URL, max_retries=3, backoff_base=0.1
            )

    assert mock_get.call_count == 3
    assert mock_sleep.call_count == 2
