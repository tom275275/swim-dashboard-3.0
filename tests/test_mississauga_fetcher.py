from datetime import datetime
from unittest.mock import MagicMock, patch

import requests

import mississauga_fetcher


def _make_response(payload):
    resp = MagicMock()
    resp.json.return_value = payload
    resp.raise_for_status.return_value = None
    return resp


def test_fetch_schedule_filters_pool_facilities_and_date_window():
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
        mock_dt.now.return_value = datetime(2026, 12, 23, 8, 0)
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


def test_fetch_schedule_returns_empty_list_on_request_error():
    with patch(
        "mississauga_fetcher.requests.post",
        side_effect=requests.exceptions.ConnectionError("network down"),
    ):
        assert mississauga_fetcher.fetch_schedule(days=7) == []
