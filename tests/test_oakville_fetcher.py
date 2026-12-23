from datetime import datetime, timezone
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

import pytest
import requests

import oakville_fetcher

TORONTO_TZ = ZoneInfo("America/Toronto")


def _make_response(payload, status_code=200):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = payload
    resp.raise_for_status.return_value = None
    return resp


def test_fetch_page_sends_expected_form_fields():
    expected = {"classes": [], "nextKey": None}
    with patch(
        "perfectmind_fetcher.requests.post", return_value=_make_response(expected)
    ) as mock_post:
        result = oakville_fetcher.fetch_page(
            "https://example.com/ClassesV2",
            {"Content-Type": "application/x-www-form-urlencoded"},
            {"calendarId": "cal-1", "widgetId": "wid-1"},
            date_string="2026-12-23",
            after="2026-12-24",
            page=0,
        )

    assert result == expected
    _, kwargs = mock_post.call_args
    assert kwargs["data"] == {
        "calendarId": "cal-1",
        "widgetId": "wid-1",
        "dateString": "2026-12-23",
        "after": "2026-12-24",
        "page": "0",
    }
    assert kwargs["timeout"] == 30


def test_fetch_page_raises_on_persistent_request_error():
    with (
        patch(
            "perfectmind_fetcher.requests.post",
            side_effect=requests.exceptions.Timeout("timed out"),
        ) as mock_post,
        patch("perfectmind_fetcher.time.sleep"),
    ):
        with pytest.raises(requests.exceptions.Timeout):
            oakville_fetcher.fetch_page(
                "https://example.com/ClassesV2",
                {},
                {},
                date_string="2026-12-23",
            )

    assert mock_post.call_count == 3


def test_fetch_all_oakville_schedule_keeps_page_zero_and_uses_next_key():
    pages = [
        {
            "classes": [
                {"OccurrenceDate": "20261223", "EventName": "Fun Swim"},
                {"OccurrenceDate": "20261224", "EventName": "Length Swim"},
            ],
            "nextKey": "2026-12-24",
        },
        {
            "classes": [
                {"OccurrenceDate": "20261228", "EventName": "Leisure Swim"},
            ],
            "nextKey": None,
        },
        {"classes": [], "nextKey": None},
    ]

    with (
        patch("oakville_fetcher.datetime") as mock_dt,
        patch("oakville_fetcher.fetch_page", side_effect=pages) as mock_fetch,
    ):
        mock_dt.now.return_value = datetime(2026, 12, 23, 8, 0, tzinfo=TORONTO_TZ)

        classes = oakville_fetcher.fetch_all_oakville_schedule(days_to_fetch=14)

    assert len(classes) == 3
    assert [c["EventName"] for c in classes] == ["Fun Swim", "Length Swim", "Leisure Swim"]

    # Critical PerfectMind invariant: every pagination call must keep page=0
    assert mock_fetch.call_count == 3
    for call in mock_fetch.call_args_list:
        assert call.kwargs.get("page", 0) == 0

    first_args = mock_fetch.call_args_list[0].args
    second_args = mock_fetch.call_args_list[1].args
    third_args = mock_fetch.call_args_list[2].args
    assert first_args[3] == "2026-12-23" and first_args[4] is None
    assert second_args[3] == "2026-12-23" and second_args[4] == "2026-12-24"
    assert third_args[3] == "2026-12-29" and third_args[4] is None


def test_fetch_all_oakville_schedule_stops_at_end_date_and_filters_past_window():
    pages = [
        {
            "classes": [
                {"OccurrenceDate": "20270106", "EventName": "In Window Swim"},
                {"OccurrenceDate": "20270110", "EventName": "Out Of Window Swim"},
            ],
            "nextKey": "2027-01-11",
        }
    ]
    with (
        patch("oakville_fetcher.datetime") as mock_dt,
        patch("oakville_fetcher.fetch_page", side_effect=pages) as mock_fetch,
    ):
        mock_dt.now.return_value = datetime(2026, 12, 23, 14, 30, tzinfo=TORONTO_TZ)

        classes = oakville_fetcher.fetch_all_oakville_schedule(days_to_fetch=14)

    assert mock_fetch.call_count == 1
    assert [c["EventName"] for c in classes] == ["In Window Swim"]


def test_fetch_all_oakville_schedule_uses_toronto_tz_across_utc_midnight():
    # 2026-12-24 01:00 UTC == 2026-12-23 20:00 EST
    utc_time = datetime(2026, 12, 24, 1, 0, tzinfo=timezone.utc)
    with (
        patch("oakville_fetcher.datetime") as mock_dt,
        patch("oakville_fetcher.fetch_page", return_value={"classes": [], "nextKey": None}) as mock_fetch,
    ):
        def _fake_now(tz=None):
            assert tz == TORONTO_TZ
            return utc_time.astimezone(tz)

        mock_dt.now.side_effect = _fake_now
        oakville_fetcher.fetch_all_oakville_schedule(days_to_fetch=14)

    assert mock_fetch.call_args_list[0].args[3] == "2026-12-23"


def test_fetch_schedule_normalizes_strips_address_and_whitespace_and_deduplicates():
    raw_classes = [
        {
            "OccurrenceDate": "20261224",
            "FormattedStartTime": "8:55 AM",
            "FormattedEndTime": "9:55 AM",
            "Location": "Oakville Trafalgar Community Centre-325 Reynolds",
            "Facility": "Leisure Pool",
            "EventName": "Leisure Swim",
            "Spots": "16 spot(s) left",
        },
        {
            "OccurrenceDate": "20261224",
            "FormattedStartTime": "1:30 PM",
            "FormattedEndTime": "3:00 PM",
            "Location": " Sixteen Mile Sports Complex ",
            "EventName": "Combo Swim ",
            "Spots": "Full",
        },
        # Duplicate of Combo Swim with clean string
        {
            "OccurrenceDate": "20261224",
            "FormattedStartTime": "1:30 PM",
            "FormattedEndTime": "3:00 PM",
            "Location": "Sixteen Mile Sports Complex",
            "EventName": "Combo Swim",
            "Spots": "Full",
        },
        # Out of 14-day window
        {
            "OccurrenceDate": "20270120",
            "FormattedStartTime": "1:30 PM",
            "FormattedEndTime": "3:00 PM",
            "Location": "White Oaks Pool",
            "Facility": "Pool",
            "EventName": "Length Swim",
        },
        {
            "OccurrenceDate": "bad-date",
            "FormattedStartTime": "10:00 AM",
            "FormattedEndTime": "11:00 AM",
            "Location": "White Oaks Pool",
            "Facility": "Pool",
            "EventName": "Length Swim",
        },
    ]

    with (
        patch("oakville_fetcher.datetime") as mock_dt,
        patch("oakville_fetcher.fetch_all_oakville_schedule", return_value=raw_classes),
    ):
        mock_dt.now.return_value = datetime(2026, 12, 23, 8, 0, tzinfo=TORONTO_TZ)
        events = oakville_fetcher.fetch_schedule(days=14)

    assert len(events) == 2
    assert events[0] == {
        "city": "Oakville",
        "center": "Oakville Trafalgar Community Centre",
        "facility": "Leisure Pool",
        "activity": "Leisure Swim",
        "date": "2026-12-24",
        "start_time": "08:55",
        "end_time": "09:55",
        "source": "perfectmind",
        "spots": "16 spot(s) left",
        "booking_url": oakville_fetcher.BOOKING_URL,
    }
    assert events[1] == {
        "city": "Oakville",
        "center": "Sixteen Mile Sports Complex",
        "facility": "Sixteen Mile Sports Complex",
        "activity": "Combo Swim",
        "date": "2026-12-24",
        "start_time": "13:30",
        "end_time": "15:00",
        "source": "perfectmind",
        "spots": "Full",
        "is_full": True,
        "booking_url": oakville_fetcher.BOOKING_URL,
    }
