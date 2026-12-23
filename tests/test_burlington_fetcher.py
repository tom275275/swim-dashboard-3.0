from datetime import datetime
from unittest.mock import MagicMock, patch

import requests

import burlington_fetcher


def _make_response(payload, status_code=200):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = payload
    resp.raise_for_status.return_value = None
    return resp


def test_fetch_page_returns_none_on_http_error():
    resp = _make_response({}, status_code=500)
    resp.raise_for_status.side_effect = requests.exceptions.HTTPError("500 Server Error")

    with patch("burlington_fetcher.requests.post", return_value=resp):
        result = burlington_fetcher.fetch_page(
            "https://example.com/ClassesV2",
            {},
            {},
            date_string="2026-12-23",
        )

    assert result is None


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
        mock_dt.now.return_value = datetime(2026, 12, 23, 8, 0)
        mock_dt.strptime.side_effect = datetime.strptime

        classes = burlington_fetcher.fetch_all_burlington_schedule(days_to_fetch=14)

    assert len(classes) == 2
    assert mock_fetch.call_count == 3
    for call in mock_fetch.call_args_list:
        assert call.kwargs.get("page", 0) == 0


def test_fetch_schedule_normalizes_burlington_events():
    raw_classes = [
        {
            "OccurrenceDate": "20261226",
            "FormattedStartTime": "11:30 AM",
            "FormattedEndTime": "01:30 PM",
            "Location": "Tansley Woods Community Centre",
            "EventName": "Fun Swim",
        },
        {
            "OccurrenceDate": "",
            "FormattedStartTime": "09:00 AM",
            "FormattedEndTime": "10:00 AM",
            "Location": "Aldershot Pool",
            "EventName": "Lap Swim",
        },
    ]

    with patch("burlington_fetcher.fetch_all_burlington_schedule", return_value=raw_classes):
        events = burlington_fetcher.fetch_schedule(days=14)

    assert events == [
        {
            "city": "Burlington",
            "center": "Tansley Woods Community Centre",
            "facility": "Tansley Woods Community Centre",
            "activity": "Fun Swim",
            "date": "2026-12-26",
            "start_time": "11:30",
            "end_time": "13:30",
            "source": "perfectmind",
        }
    ]
