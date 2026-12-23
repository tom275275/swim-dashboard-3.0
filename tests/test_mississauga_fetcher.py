from datetime import datetime, timezone
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

import pytest
import requests

import mississauga_fetcher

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


def test_fetch_schedule_filters_pool_facilities_date_window_and_strips_whitespace():
    api_payload = {
        "body": {
            "center_events": [
                {
                    "center_name": " Clarkson Community Centre ",
                    "events": [
                        {
                            "title": " Fun Swim ",
                            "start_time": "2026-12-23 13:00:00",
                            "end_time": "2026-12-23 14:30:00",
                            "facilities": [{"facility_name": " Clarkson CC Main Pool "}],
                        },
                        {
                            "title": "Drop In Basketball",
                            "start_time": "2026-12-23 15:00:00",
                            "end_time": "2026-12-23 16:30:00",
                            "facilities": [{"facility_name": "Clarkson CC Gymnasium"}],
                        },
                        {
                            "title": "Past Swim",
                            "start_time": "2026-12-22 10:00:00",
                            "end_time": "2026-12-22 11:00:00",
                            "facilities": [{"facility_name": "Clarkson CC Main Pool"}],
                        },
                        {
                            "title": "Out Of Window Swim",
                            "start_time": "2027-01-20 10:00:00",
                            "end_time": "2027-01-20 11:00:00",
                            "facilities": [{"facility_name": "Clarkson CC Main Pool"}],
                        },
                        {
                            "title": "Bad Time Swim",
                            "start_time": "invalid",
                            "end_time": "2026-12-23 12:00:00",
                            "facilities": [{"facility_name": "Clarkson CC Main Pool"}],
                        },
                    ],
                },
                {
                    "center_name": "Carmen Corbasson Community Centre",
                    "events": [
                        {
                            "title": "Parent & Tot Swim",
                            "start_time": "2026-12-24 09:30:00",
                            "end_time": "2026-12-24 10:30:00",
                            "facilities": [{"facility_name": "Carmen Corbasson CC Therapeutic Pool"}],
                        }
                    ],
                },
            ]
        }
    }

    with (
        patch("mississauga_fetcher.datetime") as mock_dt,
        patch("mississauga_fetcher.requests.post", return_value=_make_response(api_payload)) as mock_post,
    ):
        mock_dt.now.return_value = datetime(2026, 12, 23, 8, 0, tzinfo=TORONTO_TZ)
        mock_dt.strptime.side_effect = datetime.strptime

        events = mississauga_fetcher.fetch_schedule(days=14)

    _, kwargs = mock_post.call_args
    assert kwargs["json"]["calendar_id"] == 1
    assert kwargs["json"]["center_ids"] == mississauga_fetcher.ALL_CENTER_IDS

    assert events == [
        {
            "city": "Mississauga",
            "center": "Clarkson Community Centre",
            "facility": "Clarkson CC Main Pool",
            "activity": "Fun Swim",
            "date": "2026-12-23",
            "start_time": "13:00",
            "end_time": "14:30",
            "source": "active_communities",
        },
        {
            "city": "Mississauga",
            "center": "Carmen Corbasson Community Centre",
            "facility": "Carmen Corbasson CC Therapeutic Pool",
            "activity": "Parent & Tot Swim",
            "date": "2026-12-24",
            "start_time": "09:30",
            "end_time": "10:30",
            "source": "active_communities",
        },
    ]


def test_fetch_schedule_uses_toronto_timezone_after_utc_midnight():
    # 2026-12-24 01:30 UTC == 2026-12-23 20:30 EST -> today must still be 2026-12-23
    utc_time = datetime(2026, 12, 24, 1, 30, tzinfo=timezone.utc)
    api_payload = {
        "body": {
            "center_events": [
                {
                    "center_name": "Clarkson Community Centre",
                    "events": [
                        {
                            "title": "Evening Swim",
                            "start_time": "2026-12-23 21:00:00",
                            "end_time": "2026-12-23 22:00:00",
                            "facilities": [{"facility_name": "Clarkson CC Main Pool"}],
                        }
                    ],
                }
            ]
        }
    }

    with (
        patch("mississauga_fetcher.datetime") as mock_dt,
        patch("mississauga_fetcher.requests.post", return_value=_make_response(api_payload)) as mock_post,
    ):
        def _fake_now(tz=None):
            assert tz == TORONTO_TZ
            return utc_time.astimezone(tz)

        mock_dt.now.side_effect = _fake_now
        mock_dt.strptime.side_effect = datetime.strptime

        events = mississauga_fetcher.fetch_schedule(days=7)

    _, kwargs = mock_post.call_args
    assert kwargs["json"]["search_start_time"] == "2026-12-23 00:00:00"
    assert kwargs["json"]["search_end_time"] == "2026-12-30 23:59:59"
    assert len(events) == 1
    assert events[0]["date"] == "2026-12-23"


def test_fetch_schedule_retries_transient_errors_and_succeeds():
    api_payload = {"body": {"center_events": []}}
    with (
        patch("mississauga_fetcher.datetime") as mock_dt,
        patch(
            "mississauga_fetcher.requests.post",
            side_effect=[
                requests.exceptions.Timeout("timeout"),
                _make_http_error_response(502),
                _make_response(api_payload),
            ],
        ) as mock_post,
        patch("mississauga_fetcher.time.sleep") as mock_sleep,
    ):
        mock_dt.now.return_value = datetime(2026, 12, 23, 8, 0, tzinfo=TORONTO_TZ)
        events = mississauga_fetcher.fetch_schedule(days=7)

    assert events == []
    assert mock_post.call_count == 3
    assert [c.args[0] for c in mock_sleep.call_args_list] == [1.0, 2.0]


def test_fetch_schedule_raises_on_persistent_request_error():
    with (
        patch(
            "mississauga_fetcher.requests.post",
            side_effect=requests.exceptions.ConnectionError("network down"),
        ) as mock_post,
        patch("mississauga_fetcher.time.sleep") as mock_sleep,
    ):
        with pytest.raises(requests.exceptions.ConnectionError):
            mississauga_fetcher.fetch_schedule(days=7)

    assert mock_post.call_count == 3
    assert [c.args[0] for c in mock_sleep.call_args_list] == [1.0, 2.0]


def test_fetch_schedule_does_not_retry_http_404():
    with (
        patch(
            "mississauga_fetcher.requests.post",
            return_value=_make_http_error_response(404),
        ) as mock_post,
        patch("mississauga_fetcher.time.sleep") as mock_sleep,
    ):
        with pytest.raises(requests.exceptions.HTTPError):
            mississauga_fetcher.fetch_schedule(days=7)

    assert mock_post.call_count == 1
    mock_sleep.assert_not_called()


def test_fetch_schedule_captures_https_booking_url_and_ignores_invalid_urls():
    api_payload = {
        "body": {
            "center_events": [
                {
                    "center_name": "Clarkson Community Centre",
                    "events": [
                        {
                            "title": "Fun Swim",
                            "start_time": "2026-12-23 13:00:00",
                            "end_time": "2026-12-23 14:30:00",
                            "facilities": [{"facility_name": "Clarkson CC Main Pool"}],
                            "activity_detail_url": " https://anc.ca.apm.activecommunities.com/activemississauga/activity/search/detail/12345 ",
                        },
                        {
                            "title": "Leisure Swim",
                            "start_time": "2026-12-23 15:00:00",
                            "end_time": "2026-12-23 16:00:00",
                            "facilities": [{"facility_name": "Clarkson CC Warm Water Pool"}],
                            "activity_detail_url": "http://insecure.example.com/12345",
                        },
                        {
                            "title": "Parent & Tot Swim",
                            "start_time": "2026-12-23 16:30:00",
                            "end_time": "2026-12-23 17:30:00",
                            "facilities": [{"facility_name": "Clarkson CC Warm Water Pool"}],
                            "activity_detail_url": "   ",
                        },
                    ],
                }
            ]
        }
    }

    with (
        patch("mississauga_fetcher.datetime") as mock_dt,
        patch("mississauga_fetcher.requests.post", return_value=_make_response(api_payload)),
    ):
        mock_dt.now.return_value = datetime(2026, 12, 23, 8, 0, tzinfo=TORONTO_TZ)
        mock_dt.strptime.side_effect = datetime.strptime
        events = mississauga_fetcher.fetch_schedule(days=7)

    assert len(events) == 3
    assert events[0]["booking_url"] == (
        "https://anc.ca.apm.activecommunities.com/activemississauga/activity/search/detail/12345"
    )
    assert "booking_url" not in events[1]
    assert "booking_url" not in events[2]
