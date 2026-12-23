from datetime import datetime
from unittest.mock import patch

import ymca_fetcher


def test_fetch_schedule_generates_expected_weekly_times():
    # 2026-12-21 is a Monday (weekday=0)
    with patch("ymca_fetcher.datetime") as mock_dt:
        mock_dt.now.return_value = datetime(2026, 12, 21, 9, 0)
        events = ymca_fetcher.fetch_schedule(days=7)

    assert len(events) == 7
    expected_times = [
        ("2026-12-21", "19:00", "20:30"),  # Mon
        ("2026-12-22", "16:00", "20:30"),  # Tue
        ("2026-12-23", "19:00", "20:30"),  # Wed
        ("2026-12-24", "16:00", "20:30"),  # Thu
        ("2026-12-25", "19:00", "20:30"),  # Fri
        ("2026-12-26", "12:15", "15:00"),  # Sat
        ("2026-12-27", "09:00", "15:00"),  # Sun
    ]

    for event, (date_str, start, end) in zip(events, expected_times):
        assert event == {
            "city": "YMCA",
            "center": "YMCA Oakville",
            "facility": "Leisure Pool",
            "activity": "Family Swim",
            "date": date_str,
            "start_time": start,
            "end_time": end,
            "source": "static",
        }


def test_fetch_schedule_respects_days_argument():
    events = ymca_fetcher.fetch_schedule(days=14)
    assert len(events) == 14
    assert len({e["date"] for e in events}) == 14
