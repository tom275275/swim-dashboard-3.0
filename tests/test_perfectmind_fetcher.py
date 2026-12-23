from datetime import date, datetime, timezone
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

import pytest
import requests

import perfectmind_fetcher

TORONTO_TZ = ZoneInfo("America/Toronto")


def _make_response(payload, status_code=200):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = payload
    resp.raise_for_status.return_value = None
    return resp


def _make_http_error_response(status_code):
    resp = MagicMock()
    resp.status_code = status_code
    resp.raise_for_status.side_effect = requests.exceptions.HTTPError(
        f"{status_code} Error", response=resp
    )
    return resp


def test_fetch_page_sends_expected_form_fields():
    expected = {"classes": [], "nextKey": None}
    with patch(
        "perfectmind_fetcher.requests.post", return_value=_make_response(expected)
    ) as mock_post:
        result = perfectmind_fetcher.fetch_page(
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


def test_fetch_page_retries_transient_errors_and_succeeds():
    expected = {"classes": [{"OccurrenceDate": "20261223"}], "nextKey": None}
    with (
        patch(
            "perfectmind_fetcher.requests.post",
            side_effect=[
                requests.exceptions.Timeout("read timed out"),
                _make_http_error_response(503),
                _make_response(expected),
            ],
        ) as mock_post,
        patch("perfectmind_fetcher.time.sleep") as mock_sleep,
    ):
        result = perfectmind_fetcher.fetch_page(
            "https://example.com/ClassesV2",
            {},
            {},
            date_string="2026-12-23",
            max_retries=3,
            backoff_base=1.0,
        )

    assert result == expected
    assert mock_post.call_count == 3
    assert [c.args[0] for c in mock_sleep.call_args_list] == [1.0, 2.0]


def test_fetch_page_raises_after_exhausting_retries():
    with (
        patch(
            "perfectmind_fetcher.requests.post",
            side_effect=requests.exceptions.Timeout("timed out"),
        ) as mock_post,
        patch("perfectmind_fetcher.time.sleep") as mock_sleep,
    ):
        with pytest.raises(requests.exceptions.Timeout):
            perfectmind_fetcher.fetch_page(
                "https://example.com/ClassesV2",
                {},
                {},
                date_string="2026-12-23",
                max_retries=3,
                backoff_base=0.5,
            )

    assert mock_post.call_count == 3
    assert [c.args[0] for c in mock_sleep.call_args_list] == [0.5, 1.0]


def test_fetch_page_does_not_retry_non_retryable_4xx():
    with (
        patch(
            "perfectmind_fetcher.requests.post",
            return_value=_make_http_error_response(404),
        ) as mock_post,
        patch("perfectmind_fetcher.time.sleep") as mock_sleep,
    ):
        with pytest.raises(requests.exceptions.HTTPError):
            perfectmind_fetcher.fetch_page(
                "https://example.com/ClassesV2",
                {},
                {},
                date_string="2026-12-23",
                max_retries=3,
            )

    assert mock_post.call_count == 1
    mock_sleep.assert_not_called()


def test_fetch_all_classes_keeps_page_zero_and_uses_next_key():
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

    mock_fetch = MagicMock(side_effect=pages)
    classes = perfectmind_fetcher.fetch_all_classes(
        "https://example.com/ClassesV2",
        {},
        {"calendarId": "cal-1"},
        days_to_fetch=14,
        page_fetcher=mock_fetch,
        start_date=date(2026, 12, 23),
    )

    assert [c["EventName"] for c in classes] == ["Fun Swim", "Length Swim", "Leisure Swim"]
    assert mock_fetch.call_count == 3
    for call in mock_fetch.call_args_list:
        assert call.kwargs.get("page", 0) == 0

    first_args = mock_fetch.call_args_list[0].args
    second_args = mock_fetch.call_args_list[1].args
    third_args = mock_fetch.call_args_list[2].args
    assert first_args[3] == "2026-12-23" and first_args[4] is None
    assert second_args[3] == "2026-12-23" and second_args[4] == "2026-12-24"
    assert third_args[3] == "2026-12-29" and third_args[4] is None


def test_fetch_all_classes_uses_toronto_timezone_after_utc_midnight():
    # 2026-12-24 01:30 UTC is 2026-12-23 20:30 EST in America/Toronto
    utc_instant = datetime(2026, 12, 24, 1, 30, tzinfo=timezone.utc)
    mock_fetch = MagicMock(
        return_value={
            "classes": [{"OccurrenceDate": "20261223", "EventName": "Evening Swim"}],
            "nextKey": None,
        }
    )

    with patch("perfectmind_fetcher.datetime") as mock_dt:
        def _fake_now(tz=None):
            assert tz == TORONTO_TZ
            return utc_instant.astimezone(tz)

        mock_dt.now.side_effect = _fake_now
        mock_dt.strptime.side_effect = datetime.strptime

        # days_to_fetch=0 -> end_date == 2026-12-23 -> stops after 1 page without advancing
        classes = perfectmind_fetcher.fetch_all_classes(
            "https://example.com/ClassesV2",
            {},
            {},
            days_to_fetch=0,
            page_fetcher=mock_fetch,
        )

    assert len(classes) == 1
    assert mock_fetch.call_args_list[0].args[3] == "2026-12-23"
    assert mock_fetch.call_count == 1


def test_fetch_all_classes_stops_at_end_date_and_filters_out_of_window():
    # Window: 2026-12-23 .. 2027-01-06 (inclusive)
    pages = [
        {
            "classes": [
                {"OccurrenceDate": "20261222", "EventName": "Yesterday Swim"},
                {"OccurrenceDate": "20270106", "EventName": "End Date Swim"},
                {"OccurrenceDate": "20270107", "EventName": "Past Window Swim"},
            ],
            "nextKey": "2027-01-08",
        }
    ]
    mock_fetch = MagicMock(side_effect=pages)

    classes = perfectmind_fetcher.fetch_all_classes(
        "https://example.com/ClassesV2",
        {},
        {},
        days_to_fetch=14,
        page_fetcher=mock_fetch,
        start_date=date(2026, 12, 23),
    )

    assert mock_fetch.call_count == 1
    assert [c["EventName"] for c in classes] == ["End Date Swim"]


def test_fetch_all_classes_continues_on_end_date_with_next_key_and_stops_when_exhausted():
    # Window: 2026-12-23 .. 2026-12-25
    pages = [
        {
            "classes": [
                {"OccurrenceDate": "20261225", "EventName": "Morning End Date Swim"},
            ],
            "nextKey": "cursor-end-date",
        },
        {
            "classes": [
                {"OccurrenceDate": "20261225", "EventName": "Evening End Date Swim"},
            ],
            "nextKey": None,
        },
    ]
    mock_fetch = MagicMock(side_effect=pages)

    classes = perfectmind_fetcher.fetch_all_classes(
        "https://example.com/ClassesV2",
        {},
        {},
        days_to_fetch=2,
        page_fetcher=mock_fetch,
        start_date=date(2026, 12, 23),
    )

    assert mock_fetch.call_count == 2
    assert [c["EventName"] for c in classes] == [
        "Morning End Date Swim",
        "Evening End Date Swim",
    ]


def test_fetch_all_classes_propagates_mid_pagination_error():
    mock_fetch = MagicMock(
        side_effect=[
            {
                "classes": [{"OccurrenceDate": "20261223", "EventName": "Fun Swim"}],
                "nextKey": "2026-12-24",
            },
            requests.exceptions.ConnectionError("connection reset"),
        ]
    )

    with pytest.raises(requests.exceptions.ConnectionError):
        perfectmind_fetcher.fetch_all_classes(
            "https://example.com/ClassesV2",
            {},
            {},
            days_to_fetch=14,
            page_fetcher=mock_fetch,
            start_date=date(2026, 12, 23),
        )


def test_normalize_classes_filters_bounds_strips_whitespace_and_deduplicates():
    raw_classes = [
        # Before start_date -> excluded
        {
            "OccurrenceDate": "20261222",
            "FormattedStartTime": "9:00 AM",
            "FormattedEndTime": "10:00 AM",
            "Location": "Glen Abbey Community Centre",
            "EventName": "Fun Swim",
        },
        # On start_date with trailing/leading whitespace + address suffix
        {
            "OccurrenceDate": "20261223",
            "FormattedStartTime": " 8:55 AM ",
            "FormattedEndTime": " 9:55 AM ",
            "Location": " Oakville Trafalgar Community Centre-325 Reynolds ",
            "EventName": " Combo Swim ",
        },
        # Exact duplicate across pagination boundary (without trailing space)
        {
            "OccurrenceDate": "20261223",
            "FormattedStartTime": "8:55 AM",
            "FormattedEndTime": "9:55 AM",
            "Location": "Oakville Trafalgar Community Centre-325 Reynolds",
            "EventName": "Combo Swim",
        },
        # On end_date -> included
        {
            "OccurrenceDate": "20261225",
            "FormattedStartTime": "1:30 PM",
            "FormattedEndTime": "3:00 PM",
            "Location": " Iroquois Ridge Community Centre ",
            "EventName": "Combo Swim ",
        },
        # After end_date -> excluded
        {
            "OccurrenceDate": "20261226",
            "FormattedStartTime": "1:30 PM",
            "FormattedEndTime": "3:00 PM",
            "Location": "Iroquois Ridge Community Centre",
            "EventName": "Combo Swim",
        },
        # Invalid date -> excluded
        {
            "OccurrenceDate": "not-a-date",
            "FormattedStartTime": "1:30 PM",
            "FormattedEndTime": "3:00 PM",
            "Location": "White Oaks Pool",
            "EventName": "Length Swim",
        },
    ]

    events = perfectmind_fetcher.normalize_classes(
        raw_classes,
        city="Oakville",
        strip_address_suffix=True,
        start_date=date(2026, 12, 23),
        end_date=date(2026, 12, 25),
    )

    assert events == [
        {
            "city": "Oakville",
            "center": "Oakville Trafalgar Community Centre",
            "facility": "Oakville Trafalgar Community Centre",
            "activity": "Combo Swim",
            "date": "2026-12-23",
            "start_time": "08:55",
            "end_time": "09:55",
            "source": "perfectmind",
        },
        {
            "city": "Oakville",
            "center": "Iroquois Ridge Community Centre",
            "facility": "Iroquois Ridge Community Centre",
            "activity": "Combo Swim",
            "date": "2026-12-25",
            "start_time": "13:30",
            "end_time": "15:00",
            "source": "perfectmind",
        },
    ]


def test_normalize_classes_preserves_sub_facility_and_separates_concurrent_pools():
    raw_classes = [
        {
            "OccurrenceDate": "20261223",
            "FormattedStartTime": "6:30 PM",
            "FormattedEndTime": "8:00 PM",
            "Location": "Oakville Trafalgar Community Centre-325 Reynolds",
            "Facility": " Leisure Pool ",
            "EventName": "Leisure Swim",
        },
        {
            "OccurrenceDate": "20261223",
            "FormattedStartTime": "6:30 PM",
            "FormattedEndTime": "8:00 PM",
            "Location": "Oakville Trafalgar Community Centre-325 Reynolds",
            "Facility": "Pool",
            "EventName": "Leisure Swim",
        },
        {
            "OccurrenceDate": "20261223",
            "FormattedStartTime": "8:00 PM",
            "FormattedEndTime": "9:00 PM",
            "Location": "White Oaks Pool",
            "Facility": "   ",
            "EventName": "Length Swim",
        },
    ]

    events = perfectmind_fetcher.normalize_classes(
        raw_classes,
        city="Oakville",
        strip_address_suffix=True,
    )

    assert len(events) == 3
    assert events[0]["center"] == "Oakville Trafalgar Community Centre"
    assert events[0]["facility"] == "Leisure Pool"
    assert events[1]["center"] == "Oakville Trafalgar Community Centre"
    assert events[1]["facility"] == "Pool"
    # Blank Facility falls back to center_name
    assert events[2]["facility"] == "White Oaks Pool"


def test_normalize_classes_extracts_spots_is_full_and_booking_url():
    raw_classes = [
        {
            "OccurrenceDate": "20261223",
            "FormattedStartTime": "9:00 AM",
            "FormattedEndTime": "10:00 AM",
            "Location": "Glen Abbey Community Centre",
            "Facility": "Leisure Pool",
            "EventName": "Leisure Swim",
            "Spots": " Full ",
        },
        {
            "OccurrenceDate": "20261223",
            "FormattedStartTime": "10:00 AM",
            "FormattedEndTime": "11:00 AM",
            "Location": "Glen Abbey Community Centre",
            "Facility": "Pool",
            "EventName": "Length Swim",
            "Spots": "0 spots left",
        },
        {
            "OccurrenceDate": "20261223",
            "FormattedStartTime": "11:00 AM",
            "FormattedEndTime": "12:00 PM",
            "Location": "Glen Abbey Community Centre",
            "Facility": "Pool",
            "EventName": "Combo Swim",
            "Spots": "0 spot(s) left",
        },
        {
            "OccurrenceDate": "20261223",
            "FormattedStartTime": "12:00 PM",
            "FormattedEndTime": "1:00 PM",
            "Location": "Glen Abbey Community Centre",
            "Facility": "Pool",
            "EventName": "Waterfit",
            "Spots": "10 spot(s) left",
        },
        {
            "OccurrenceDate": "20261223",
            "FormattedStartTime": "1:00 PM",
            "FormattedEndTime": "2:00 PM",
            "Location": "Glen Abbey Community Centre",
            "Facility": "Pool",
            "EventName": "Fun Swim",
            "Spots": "20 spots left",
        },
        {
            "OccurrenceDate": "20261223",
            "FormattedStartTime": "2:00 PM",
            "FormattedEndTime": "3:00 PM",
            "Location": "Glen Abbey Community Centre",
            "Facility": "Pool",
            "EventName": "Open Swim",
            "Spots": "   ",
        },
    ]

    booking_url = "https://townofoakville.perfectmind.com/24974/Clients/BookMe4?widgetId=test"
    events = perfectmind_fetcher.normalize_classes(
        raw_classes,
        city="Oakville",
        booking_url=booking_url,
    )

    assert len(events) == 6
    assert events[0]["spots"] == "Full"
    assert events[0]["is_full"] is True
    assert events[0]["booking_url"] == booking_url

    assert events[1]["spots"] == "0 spots left"
    assert events[1]["is_full"] is True

    assert events[2]["spots"] == "0 spot(s) left"
    assert events[2]["is_full"] is True

    # "10 spot(s) left" and "20 spots left" must not falsely trigger is_full
    assert events[3]["spots"] == "10 spot(s) left"
    assert "is_full" not in events[3]

    assert events[4]["spots"] == "20 spots left"
    assert "is_full" not in events[4]

    # Blank spots omits both spots and is_full
    assert "spots" not in events[5]
    assert "is_full" not in events[5]
    assert events[5]["booking_url"] == booking_url


def test_normalize_classes_ignores_non_https_booking_url():
    raw_classes = [
        {
            "OccurrenceDate": "20261223",
            "FormattedStartTime": "9:00 AM",
            "FormattedEndTime": "10:00 AM",
            "Location": "Glen Abbey Community Centre",
            "Facility": "Pool",
            "EventName": "Length Swim",
        }
    ]

    events = perfectmind_fetcher.normalize_classes(
        raw_classes,
        city="Oakville",
        booking_url="http://insecure.example.com/book",
    )

    assert len(events) == 1
    assert "booking_url" not in events[0]
