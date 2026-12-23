import json
from datetime import datetime, timezone
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
import requests

import aggregator

TORONTO_TZ = ZoneInfo("America/Toronto")


def _make_event(
    city,
    center,
    date_str,
    start_time,
    end_time,
    activity="Fun Swim",
    facility=None,
    source="perfectmind",
):
    return {
        "city": city,
        "center": center,
        "facility": facility if facility is not None else center,
        "activity": activity,
        "date": date_str,
        "start_time": start_time,
        "end_time": end_time,
        "source": source,
    }


def _write_fallback_schedule(tmp_path, events):
    fallback = tmp_path / "dashboard" / "public" / "schedule.json"
    fallback.parent.mkdir(parents=True, exist_ok=True)
    fallback.write_text(
        json.dumps(
            {
                "generated_at": "2026-12-23T10:17:00Z",
                "days_fetched": 14,
                "total_events": len(events),
                "centres": {},
                "events": events,
            }
        )
    )
    return fallback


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
        _make_event("Oakville", "Glen Abbey Community Centre", "2026-12-24", "10:00", "11:30", "Leisure Swim")
    ]
    burlington = [
        _make_event("Burlington", "Aldershot Pool", "2026-12-23", "14:00", "15:30", "Fun Swim")
    ]
    mississauga = [
        _make_event(
            "Mississauga",
            "Clarkson Community Centre",
            "2026-12-23",
            "09:30",
            "10:30",
            "Parent & Tot Swim",
            facility="Clarkson CC Main Pool",
            source="active_communities",
        )
    ]
    ymca = [
        _make_event(
            "YMCA",
            "YMCA Oakville",
            "2026-12-23",
            "19:00",
            "20:30",
            "Family Swim",
            facility="Leisure Pool",
            source="static",
        )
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


def test_main_falls_back_to_upcoming_events_when_one_city_fails(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)

    # Previous schedule has one expired (Dec 22) and two upcoming (Dec 23, Dec 24) Oakville events
    _write_fallback_schedule(
        tmp_path,
        [
            _make_event("Oakville", "Glen Abbey Community Centre", "2026-12-22", "10:00", "11:00", "Old Swim"),
            _make_event("Oakville", "Glen Abbey Community Centre", "2026-12-23", "18:00", "19:00", "Combo Swim "),
            _make_event("Oakville", "Glen Abbey Community Centre", "2026-12-24", "10:00", "11:00", "Leisure Swim"),
        ],
    )

    burlington = [_make_event("Burlington", "Aldershot Pool", "2026-12-23", "14:00", "15:30")]
    mississauga = [
        _make_event(
            "Mississauga",
            "Clarkson Community Centre",
            "2026-12-23",
            "09:30",
            "10:30",
            facility="Clarkson CC Main Pool",
            source="active_communities",
        )
    ]
    ymca = [_make_event("YMCA", "YMCA Oakville", "2026-12-23", "19:00", "20:30", "Family Swim", "Leisure Pool", "static")]

    # Run at 2026-12-24 01:30 UTC == 2026-12-23 20:30 EST -> today in Toronto is still 2026-12-23
    utc_now = datetime(2026, 12, 24, 1, 30, tzinfo=timezone.utc)

    with (
        patch("aggregator.datetime") as mock_dt,
        patch("aggregator.fetch_oakville", side_effect=requests.exceptions.Timeout("oakville down")),
        patch("aggregator.fetch_burlington", return_value=burlington),
        patch("aggregator.fetch_mississauga", return_value=mississauga),
        patch("aggregator.fetch_ymca", return_value=ymca),
    ):
        mock_dt.now.side_effect = lambda tz=None: utc_now.astimezone(tz) if tz else utc_now
        aggregator.main(days=14)

    captured = capsys.readouterr()
    assert "WARNING: Oakville fetch failed" in captured.err

    data = json.loads((tmp_path / "schedule.json").read_text())
    oakville_events = [e for e in data["events"] if e["city"] == "Oakville"]
    assert [(e["date"], e["activity"]) for e in oakville_events] == [
        ("2026-12-23", "Combo Swim"),
        ("2026-12-24", "Leisure Swim"),
    ]
    assert data["total_events"] == 5


def test_main_exits_nonzero_when_city_fails_without_fallback(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)

    with (
        patch("aggregator.fetch_oakville", side_effect=requests.exceptions.ConnectionError("oakville down")),
        patch("aggregator.fetch_burlington", return_value=[_make_event("Burlington", "Aldershot Pool", "2026-12-23", "14:00", "15:30")]),
        patch("aggregator.fetch_mississauga", return_value=[_make_event("Mississauga", "Clarkson Community Centre", "2026-12-23", "09:30", "10:30", source="active_communities")]),
        patch("aggregator.fetch_ymca", return_value=[]),
    ):
        with pytest.raises(SystemExit) as exc_info:
            aggregator.main(days=14)

    assert exc_info.value.code == 1
    assert not (tmp_path / "schedule.json").exists()
    assert "ERROR:" in capsys.readouterr().err


def test_main_exits_nonzero_when_fallback_only_has_expired_events(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)

    _write_fallback_schedule(
        tmp_path,
        [
            _make_event("Oakville", "Glen Abbey Community Centre", "2026-12-20", "10:00", "11:00"),
        ],
    )

    with (
        patch("aggregator.datetime") as mock_dt,
        patch("aggregator.fetch_oakville", side_effect=requests.exceptions.Timeout("timeout")),
        patch("aggregator.fetch_burlington", return_value=[_make_event("Burlington", "Aldershot Pool", "2026-12-23", "14:00", "15:30")]),
        patch("aggregator.fetch_mississauga", return_value=[_make_event("Mississauga", "Clarkson Community Centre", "2026-12-23", "09:30", "10:30", source="active_communities")]),
        patch("aggregator.fetch_ymca", return_value=[]),
    ):
        mock_dt.now.side_effect = lambda tz=None: datetime(2026, 12, 23, 8, 0, tzinfo=TORONTO_TZ).astimezone(tz) if tz else datetime(2026, 12, 23, 8, 0)
        with pytest.raises(SystemExit) as exc_info:
            aggregator.main(days=14)

    assert exc_info.value.code == 1
    assert not (tmp_path / "schedule.json").exists()


def test_main_exits_nonzero_when_all_live_cities_fail_even_with_fallback(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)

    _write_fallback_schedule(
        tmp_path,
        [
            _make_event("Oakville", "Glen Abbey Community Centre", "2026-12-24", "10:00", "11:00"),
            _make_event("Burlington", "Aldershot Pool", "2026-12-24", "10:00", "11:00"),
            _make_event("Mississauga", "Clarkson Community Centre", "2026-12-24", "10:00", "11:00", source="active_communities"),
            _make_event("YMCA", "YMCA Oakville", "2026-12-24", "09:45", "14:00", "Lane Swim", "Main Pool", "ninja_tables"),
        ],
    )

    with (
        patch("aggregator.datetime") as mock_dt,
        patch("aggregator.fetch_oakville", side_effect=requests.exceptions.Timeout("oak down")),
        patch("aggregator.fetch_burlington", side_effect=requests.exceptions.Timeout("burl down")),
        patch("aggregator.fetch_mississauga", side_effect=requests.exceptions.Timeout("miss down")),
        patch("aggregator.fetch_ymca", side_effect=requests.exceptions.Timeout("ymca down")),
    ):
        mock_dt.now.side_effect = lambda tz=None: datetime(2026, 12, 23, 8, 0, tzinfo=TORONTO_TZ).astimezone(tz) if tz else datetime(2026, 12, 23, 8, 0)
        with pytest.raises(SystemExit) as exc_info:
            aggregator.main(days=14)

    assert exc_info.value.code == 1
    assert not (tmp_path / "schedule.json").exists()
    assert "All live city fetchers failed" in capsys.readouterr().err


def test_main_falls_back_to_cached_ymca_events_when_ymca_fails(tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)

    _write_fallback_schedule(
        tmp_path,
        [
            _make_event("YMCA", "YMCA Oakville", "2026-12-22", "19:00", "20:00", "Family Swim", "Leisure Pool", "ninja_tables"),
            _make_event("YMCA", "YMCA Oakville", "2026-12-23", "19:00", "20:00", "Family Swim", "Leisure Pool", "ninja_tables"),
        ],
    )

    with (
        patch("aggregator.datetime") as mock_dt,
        patch("aggregator.fetch_oakville", return_value=[_make_event("Oakville", "Glen Abbey Community Centre", "2026-12-23", "10:00", "11:00")]),
        patch("aggregator.fetch_burlington", return_value=[_make_event("Burlington", "Aldershot Pool", "2026-12-23", "14:00", "15:30")]),
        patch("aggregator.fetch_mississauga", return_value=[_make_event("Mississauga", "Clarkson Community Centre", "2026-12-23", "09:30", "10:30", source="active_communities")]),
        patch("aggregator.fetch_ymca", side_effect=requests.exceptions.Timeout("ymca timeout")),
    ):
        mock_dt.now.side_effect = lambda tz=None: datetime(2026, 12, 23, 8, 0, tzinfo=TORONTO_TZ).astimezone(tz) if tz else datetime(2026, 12, 23, 8, 0)
        aggregator.main(days=14)

    assert "WARNING: YMCA fetch failed" in capsys.readouterr().err
    data = json.loads((tmp_path / "schedule.json").read_text())
    ymca_events = [e for e in data["events"] if e["city"] == "YMCA"]
    assert [(e["date"], e["activity"]) for e in ymca_events] == [("2026-12-23", "Family Swim")]


def test_main_preserves_earlier_today_perfectmind_sessions_on_midday_refresh(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)

    # Refresh happens at 13:00 Toronto time on 2026-12-23
    now_toronto = datetime(2026, 12, 23, 13, 0, tzinfo=TORONTO_TZ)

    _write_fallback_schedule(
        tmp_path,
        [
            # Earlier-today Oakville session omitted by live PerfectMind -> preserve (and strip!)
            _make_event("Oakville", "Glen Abbey Community Centre", "2026-12-23", "09:00", "10:30", "Combo Swim "),
            # Earlier-today Oakville session ALSO in fresh results -> do not duplicate
            _make_event("Oakville", "White Oaks Pool", "2026-12-23", "12:30", "13:30", "Length Swim"),
            # Future-today Oakville session NOT in fresh results (cancelled!) -> do NOT resurrect
            _make_event("Oakville", "Glen Abbey Community Centre", "2026-12-23", "16:00", "17:00", "Cancelled Swim"),
            # Yesterday Oakville session -> do NOT preserve
            _make_event("Oakville", "Glen Abbey Community Centre", "2026-12-22", "09:00", "10:00", "Yesterday Swim"),
            # Earlier-today Burlington session -> preserve
            _make_event("Burlington", "Aldershot Pool", "2026-12-23", "10:00", "11:00", "Fun Swim"),
            # Earlier-today Mississauga session -> NOT a PerfectMind city, do NOT merge
            _make_event("Mississauga", "Clarkson Community Centre", "2026-12-23", "08:00", "09:00", "Old Miss Swim", source="active_communities"),
        ],
    )

    fresh_oakville = [
        _make_event("Oakville", "White Oaks Pool", "2026-12-23", "12:30", "13:30", "Length Swim"),
        _make_event("Oakville", "Glen Abbey Community Centre", "2026-12-23", "18:00", "19:30", "Leisure Swim"),
    ]
    fresh_burlington = [
        _make_event("Burlington", "Aldershot Pool", "2026-12-23", "15:00", "16:00", "Combo Swim"),
    ]
    fresh_mississauga = [
        _make_event("Mississauga", "Clarkson Community Centre", "2026-12-23", "14:00", "15:00", "Fun Swim", source="active_communities"),
    ]
    fresh_ymca = [
        _make_event("YMCA", "YMCA Oakville", "2026-12-23", "19:00", "20:30", "Family Swim", "Leisure Pool", "static"),
    ]

    with (
        patch("aggregator.datetime") as mock_dt,
        patch("aggregator.fetch_oakville", return_value=fresh_oakville),
        patch("aggregator.fetch_burlington", return_value=fresh_burlington),
        patch("aggregator.fetch_mississauga", return_value=fresh_mississauga),
        patch("aggregator.fetch_ymca", return_value=fresh_ymca),
    ):
        mock_dt.now.side_effect = lambda tz=None: now_toronto.astimezone(tz) if tz else now_toronto
        aggregator.main(days=14)

    data = json.loads((tmp_path / "schedule.json").read_text())
    oak = [(e["start_time"], e["activity"]) for e in data["events"] if e["city"] == "Oakville"]
    burl = [(e["start_time"], e["activity"]) for e in data["events"] if e["city"] == "Burlington"]
    miss = [(e["start_time"], e["activity"]) for e in data["events"] if e["city"] == "Mississauga"]

    assert oak == [
        ("09:00", "Combo Swim"),
        ("12:30", "Length Swim"),
        ("18:00", "Leisure Swim"),
    ]
    assert burl == [
        ("10:00", "Fun Swim"),
        ("15:00", "Combo Swim"),
    ]
    assert miss == [
        ("14:00", "Fun Swim"),
    ]
