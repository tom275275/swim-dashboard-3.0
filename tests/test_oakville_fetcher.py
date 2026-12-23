from datetime import datetime
from unittest.mock import MagicMock, patch

import requests

import oakville_fetcher


def _make_response(payload, status_code=200):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = payload
    resp.raise_for_status.return_value = None
    return resp


def test_fetch_page_sends_expected_form_fields():
    expected = {"classes": [], "nextKey": None}
    with patch("oakville_fetcher.requests.post", return_value=_make_response(expected)) as mock_post:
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


def test_fetch_page_returns_none_on_request_error():
    with patch(
        "oakville_fetcher.requests.post",
        side_effect=requests.exceptions.Timeout("timed out"),
    ):
        result = oakville_fetcher.fetch_page(
            "https://example.com/ClassesV2",
            {},
            {},
            date_string="2026-12-23",
        )

    assert result is None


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
        mock_dt.now.return_value = datetime(2026, 12, 23, 8, 0)
        mock_dt.strptime.side_effect = datetime.strptime

        classes = oakville_fetcher.fetch_all_oakville_schedule(days_to_fetch=14)

    assert len(classes) == 3
    assert [c["EventName"] for c in classes] == ["Fun Swim", "Length Swim", "Leisure Swim"]

    # Critical PerfectMind invariant: every pagination call must keep page=0
    assert mock_fetch.call_count == 3
    for call in mock_fetch.call_args_list:
        assert call.kwargs.get("page", 0) == 0

    # First call has no cursor; second uses nextKey without advancing dateString;
    # third advances dateString after nextKey is exhausted
    first_args = mock_fetch.call_args_list[0].args
    second_args = mock_fetch.call_args_list[1].args
    third_args = mock_fetch.call_args_list[2].args
    assert first_args[3] == "2026-12-23" and first_args[4] is None
    assert second_args[3] == "2026-12-23" and second_args[4] == "2026-12-24"
    assert third_args[3] == "2026-12-29" and third_args[4] is None


def test_fetch_all_oakville_schedule_stops_at_end_date():
    pages = [
        {
            "classes": [
                {"OccurrenceDate": "20270110", "EventName": "Combo Swim"},
            ],
            "nextKey": "2027-01-11",
        }
    ]
    with (
        patch("oakville_fetcher.datetime") as mock_dt,
        patch("oakville_fetcher.fetch_page", side_effect=pages) as mock_fetch,
    ):
        mock_dt.now.return_value = datetime(2026, 12, 23, 8, 0)
        mock_dt.strptime.side_effect = datetime.strptime

        classes = oakville_fetcher.fetch_all_oakville_schedule(days_to_fetch=14)

    assert len(classes) == 1
    assert mock_fetch.call_count == 1


def test_fetch_schedule_normalizes_events_and_strips_address_suffix():
    raw_classes = [
        {
            "OccurrenceDate": "20261224",
            "FormattedStartTime": "8:55 AM",
            "FormattedEndTime": "9:55 AM",
            "Location": "Oakville Trafalgar Community Centre-325 Reynolds",
            "EventName": "Leisure Swim",
        },
        {
            "OccurrenceDate": "20261224",
            "FormattedStartTime": "1:30 PM",
            "FormattedEndTime": "3:00 PM",
            "Location": "Sixteen Mile Sports Complex",
            "EventName": "Combo Swim",
        },
        {
            "OccurrenceDate": "bad-date",
            "FormattedStartTime": "10:00 AM",
            "FormattedEndTime": "11:00 AM",
            "Location": "White Oaks Pool",
            "EventName": "Length Swim",
        },
    ]

    with patch("oakville_fetcher.fetch_all_oakville_schedule", return_value=raw_classes):
        events = oakville_fetcher.fetch_schedule(days=14)

    assert len(events) == 2
    assert events[0] == {
        "city": "Oakville",
        "center": "Oakville Trafalgar Community Centre",
        "facility": "Oakville Trafalgar Community Centre-325 Reynolds",
        "activity": "Leisure Swim",
        "date": "2026-12-24",
        "start_time": "08:55",
        "end_time": "09:55",
        "source": "perfectmind",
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
    }
