import json
from unittest.mock import patch

import aggregator


def test_load_centres_returns_mapping_with_city_and_address():
    centres = aggregator.load_centres()
    assert isinstance(centres, dict)
    assert len(centres) > 0
    for name, info in centres.items():
        assert isinstance(name, str) and name.strip()
        assert isinstance(info.get("city"), str) and info["city"].strip()
        assert isinstance(info.get("address"), str) and info["address"].strip()


def test_main_combines_sorts_and_writes_schedule_json(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)

    oakville = [
        {
            "city": "Oakville",
            "center": "Glen Abbey Community Centre",
            "facility": "Glen Abbey Community Centre",
            "activity": "Leisure Swim",
            "date": "2026-12-24",
            "start_time": "10:00",
            "end_time": "11:30",
            "source": "perfectmind",
        }
    ]
    burlington = [
        {
            "city": "Burlington",
            "center": "Aldershot Pool",
            "facility": "Aldershot Pool",
            "activity": "Fun Swim",
            "date": "2026-12-23",
            "start_time": "14:00",
            "end_time": "15:30",
            "source": "perfectmind",
        }
    ]
    mississauga = [
        {
            "city": "Mississauga",
            "center": "Clarkson Community Centre",
            "facility": "Clarkson CC Main Pool",
            "activity": "Parent & Tot Swim",
            "date": "2026-12-23",
            "start_time": "09:30",
            "end_time": "10:30",
            "source": "active_communities",
        }
    ]
    ymca = [
        {
            "city": "YMCA",
            "center": "YMCA Oakville",
            "facility": "Leisure Pool",
            "activity": "Family Swim",
            "date": "2026-12-23",
            "start_time": "19:00",
            "end_time": "20:30",
            "source": "static",
        }
    ]

    with (
        patch("aggregator.fetch_oakville", return_value=oakville) as mock_oak,
        patch("aggregator.fetch_burlington", return_value=burlington) as mock_burl,
        patch("aggregator.fetch_mississauga", return_value=mississauga) as mock_miss,
        patch("aggregator.fetch_ymca", return_value=ymca) as mock_ymca,
    ):
        aggregator.main(days=7)

    mock_oak.assert_called_once_with(7)
    mock_burl.assert_called_once_with(7)
    mock_miss.assert_called_once_with(7)
    mock_ymca.assert_called_once_with(7)

    output_file = tmp_path / "schedule.json"
    assert output_file.exists()

    data = json.loads(output_file.read_text())
    assert data["days_fetched"] == 7
    assert data["total_events"] == 4
    assert data["generated_at"].endswith("Z")
    assert "YMCA Oakville" in data["centres"]

    # Events must be sorted by (date, start_time)
    keys = [(e["date"], e["start_time"]) for e in data["events"]]
    assert keys == sorted(keys)
    assert [e["city"] for e in data["events"]] == [
        "Mississauga",
        "Burlington",
        "YMCA",
        "Oakville",
    ]
