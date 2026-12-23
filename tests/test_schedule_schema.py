import json
import re
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CENTRES_PATH = ROOT / "centres.json"
SCHEDULE_PATH = ROOT / "dashboard" / "public" / "schedule.json"

REQUIRED_EVENT_KEYS = {
    "city",
    "center",
    "facility",
    "activity",
    "date",
    "start_time",
    "end_time",
    "source",
}
VALID_CITIES = {"Oakville", "Burlington", "Mississauga", "YMCA"}
TIME_RE = re.compile(r"^\d{2}:\d{2}$")


def test_centres_json_is_valid():
    data = json.loads(CENTRES_PATH.read_text())
    assert isinstance(data, dict)
    assert len(data) >= 15

    for centre_name, info in data.items():
        assert isinstance(centre_name, str) and centre_name.strip()
        assert info["city"] in VALID_CITIES, f"Unexpected city for {centre_name}: {info['city']}"
        assert isinstance(info["address"], str) and info["address"].strip()


def test_committed_schedule_json_matches_contract():
    data = json.loads(SCHEDULE_PATH.read_text())

    # Top-level structure
    for key in ("generated_at", "total_events", "centres", "events"):
        assert key in data, f"Missing top-level key: {key}"

    datetime.strptime(data["generated_at"], "%Y-%m-%dT%H:%M:%SZ")
    events = data["events"]
    assert isinstance(events, list) and len(events) > 0
    assert data["total_events"] == len(events)

    # Validate each event and verify chronological sorting
    prev_sort_key = None
    for idx, event in enumerate(events):
        missing = REQUIRED_EVENT_KEYS - set(event.keys())
        assert not missing, f"Event {idx} missing keys: {missing}"
        assert event["city"] in VALID_CITIES
        assert event["center"], f"Event {idx} has empty center"
        assert event["activity"], f"Event {idx} has empty activity"

        datetime.strptime(event["date"], "%Y-%m-%d")
        assert TIME_RE.match(event["start_time"]), f"Invalid start_time: {event['start_time']}"
        assert TIME_RE.match(event["end_time"]), f"Invalid end_time: {event['end_time']}"
        assert event["start_time"] < event["end_time"], (
            f"Event {idx} start_time >= end_time: {event}"
        )

        sort_key = (event["date"], event["start_time"])
        if prev_sort_key is not None:
            assert sort_key >= prev_sort_key, (
                f"Events out of order at index {idx}: {prev_sort_key} > {sort_key}"
            )
        prev_sort_key = sort_key


def test_every_schedule_center_exists_in_centres_json_with_address():
    centres = json.loads(CENTRES_PATH.read_text())
    schedule = json.loads(SCHEDULE_PATH.read_text())

    schedule_centers = sorted({event["center"] for event in schedule["events"]})
    assert schedule_centers, "Expected at least one center in schedule.json"

    missing = [center for center in schedule_centers if center not in centres]
    assert not missing, (
        f"Centres present in dashboard/public/schedule.json missing from centres.json: {missing}"
    )

    missing_address = [
        center
        for center in schedule_centers
        if not isinstance(centres[center].get("address"), str)
        or not centres[center]["address"].strip()
    ]
    assert not missing_address, (
        f"Centres in centres.json missing a non-empty address: {missing_address}"
    )
