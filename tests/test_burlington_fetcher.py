from datetime import datetime, timezone
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

import pytest
import requests

import burlington_fetcher

TORONTO_TZ = ZoneInfo("America/Toronto")


def _make_response(payload, status_code=200):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = payload
    resp.raise_for_status.return_value = None
    return resp


def test_fetch_page_raises_after_retries_on_http_500():
    resp = _make_response({}, status_code=500)
    resp.raise_for_status.side_effect = requests.exceptions.HTTPError(
        "500 Server Error", response=resp
    )

    with (
        patch("perfectmind_fetcher.requests.post", return_value=resp) as mock_post,
        patch("perfectmind_fetcher.time.sleep"),
    ):
        with pytest.raises(requests.exceptions.HTTPError):
            burlington_fetcher.fetch_page(
                "https://example.com/ClassesV2",
                {},
                {},
                date_string="2026-12-23",
            )

    assert mock_post.call_count == 3


def test_fetch_all_burlington_schedule_paginates_with_page_zero():
    pages = [
        {
            "classes": [
                {"OccurrenceDate": "20261224", "EventName": "Fun Swim"},
            ],
            "nextKey": "2026-12-26",
        },
        {
            "classes": [
                {"OccurrenceDate": "20261226", "EventName": "Combo Swim"},
            ],
            "nextKey": "2026-12-27",
        },
        {"classes": [], "nextKey": "0001-01-01"},
    ]

    with (
        patch("burlington_fetcher.datetime") as mock_dt,
        patch("burlington_fetcher.fetch_page", side_effect=pages) as mock_fetch,
    ):
        mock_dt.now.return_value = datetime(2026, 12, 23, 8, 0, tzinfo=TORONTO_TZ)

        classes = burlington_fetcher.fetch_all_burlington_schedule(days_to_fetch=14)

    assert len(classes) == 2
    assert mock_fetch.call_count == 3
    for call in mock_fetch.call_args_list:
        assert call.kwargs.get("page", 0) == 0


def test_fetch_all_burlington_schedule_uses_toronto_tz_across_utc_midnight():
    # 2026-07-15 02:30 UTC == 2026-07-14 22:30 EDT
    utc_time = datetime(2026, 7, 15, 2, 30, tzinfo=timezone.utc)
    with (
        patch("burlington_fetcher.datetime") as mock_dt,
        patch(
            "burlington_fetcher.fetch_page",
            return_value={"classes": [], "nextKey": None},
        ) as mock_fetch,
    ):
        def _fake_now(tz=None):
            assert tz == TORONTO_TZ
            return utc_time.astimezone(tz)

        mock_dt.now.side_effect = _fake_now
        burlington_fetcher.fetch_all_burlington_schedule(days_to_fetch=14)

    assert mock_fetch.call_args_list[0].args[3] == "2026-07-14"


def test_fetch_schedule_normalizes_strips_whitespace_and_deduplicates_burlington_events():
    raw_classes = [
        {
            "OccurrenceDate": "20261226",
            "FormattedStartTime": "11:30 AM",
            "FormattedEndTime": "01:30 PM",
            "Location": " Tansley Woods Community Centre ",
            "Facility": " Leisure Pool ",
            "EventName": " Fun Swim ",
            "Spots": "0 spots left",
        },
        {
            "OccurrenceDate": "20261226",
            "FormattedStartTime": "11:30 AM",
            "FormattedEndTime": "01:30 PM",
            "Location": "Tansley Woods Community Centre",
            "Facility": "Leisure Pool",
            "EventName": "Fun Swim",
            "Spots": "0 spots left",
        },
        {
            "OccurrenceDate": "20261226",
            "FormattedStartTime": "11:30 AM",
            "FormattedEndTime": "01:30 PM",
            "Location": "Tansley Woods Community Centre",
            "Facility": "Lap Pool",
            "EventName": "Lap Swim",
            "Spots": "12 spots left",
        },
        {
            "OccurrenceDate": "20270120",
            "FormattedStartTime": "11:30 AM",
            "FormattedEndTime": "01:30 PM",
            "Location": "Aldershot Pool",
            "EventName": "Out Of Window Swim",
        },
        {
            "OccurrenceDate": "",
            "FormattedStartTime": "09:00 AM",
            "FormattedEndTime": "10:00 AM",
            "Location": "Aldershot Pool",
            "EventName": "Lap Swim",
        },
    ]

    with (
        patch("burlington_fetcher.datetime") as mock_dt,
        patch(
            "burlington_fetcher.fetch_all_burlington_schedule",
            return_value=raw_classes,
        ),
    ):
        mock_dt.now.return_value = datetime(2026, 12, 23, 8, 0, tzinfo=TORONTO_TZ)
        events = burlington_fetcher.fetch_schedule(days=14)

    assert events == [
        {
            "city": "Burlington",
            "center": "Tansley Woods Community Centre",
            "facility": "Leisure Pool",
            "activity": "Fun Swim",
            "date": "2026-12-26",
            "start_time": "11:30",
            "end_time": "13:30",
            "source": "perfectmind",
            "spots": "0 spots left",
            "is_full": True,
            "booking_url": burlington_fetcher.BOOKING_URL,
        },
        {
            "city": "Burlington",
            "center": "Tansley Woods Community Centre",
            "facility": "Lap Pool",
            "activity": "Lap Swim",
            "date": "2026-12-26",
            "start_time": "11:30",
            "end_time": "13:30",
            "source": "perfectmind",
            "spots": "12 spots left",
            "booking_url": burlington_fetcher.BOOKING_URL,
        },
    ]
