import pytest
from app.services.corridor_intelligence_service import CorridorIntelligenceService, SignalState


def test_bearing_calculation():
    # North direction: moving from (12.0, 76.0) to (13.0, 76.0)
    b_north = CorridorIntelligenceService.calculate_bearing(12.0, 76.0, 13.0, 76.0)
    assert 350 <= b_north or b_north <= 10
    assert CorridorIntelligenceService.bearing_to_direction(b_north) == "north"

    # East direction: moving from (12.0, 76.0) to (12.0, 77.0)
    b_east = CorridorIntelligenceService.calculate_bearing(12.0, 76.0, 12.0, 77.0)
    assert 80 <= b_east <= 100
    assert CorridorIntelligenceService.bearing_to_direction(b_east) == "east"

    # South direction: moving from (13.0, 76.0) to (12.0, 76.0)
    b_south = CorridorIntelligenceService.calculate_bearing(13.0, 76.0, 12.0, 76.0)
    assert 170 <= b_south <= 190
    assert CorridorIntelligenceService.bearing_to_direction(b_south) == "south"

    # West direction: moving from (12.0, 77.0) to (12.0, 76.0)
    b_west = CorridorIntelligenceService.calculate_bearing(12.0, 77.0, 12.0, 76.0)
    assert 260 <= b_west <= 280
    assert CorridorIntelligenceService.bearing_to_direction(b_west) == "west"


@pytest.mark.asyncio
async def test_signal_state_transitions():
    j_id = "TEST-JUNC-01"
    trip_id = "test-trip-123"
    ambulance_id = "AMB-001"

    # Initially NORMAL
    state = CorridorIntelligenceService.get_junction_state(j_id)
    assert state["state"] == SignalState.NORMAL

    # Transition to EMERGENCY_ACTIVE (Northbound approach)
    await CorridorIntelligenceService._transition_junction_state(
        junction_id=j_id,
        new_state=SignalState.EMERGENCY_ACTIVE,
        trip_id=trip_id,
        ambulance_id=ambulance_id,
        approach_dir="north"
    )

    state = CorridorIntelligenceService.get_junction_state(j_id)
    assert state["state"] == SignalState.EMERGENCY_ACTIVE
    assert state["lights"]["north"] == "GREEN_BLUE"
    assert state["lights"]["east"] == "RED"
    assert state["lights"]["south"] == "RED"
    assert state["lights"]["west"] == "RED"
    assert state["buzzer"] is True

    # Transition to AMBULANCE_CROSSING
    await CorridorIntelligenceService._transition_junction_state(
        junction_id=j_id,
        new_state=SignalState.AMBULANCE_CROSSING,
        trip_id=trip_id,
        ambulance_id=ambulance_id,
        approach_dir="north"
    )
    assert state["state"] == SignalState.AMBULANCE_CROSSING
    assert state["lights"]["north"] == "GREEN_BLUE"

    # Transition back to NORMAL
    await CorridorIntelligenceService._transition_junction_state(
        junction_id=j_id,
        new_state=SignalState.NORMAL,
        trip_id=trip_id,
        ambulance_id=ambulance_id,
        approach_dir="north"
    )
    assert state["state"] == SignalState.NORMAL
    assert state["buzzer"] is False


@pytest.mark.asyncio
async def test_multi_ambulance_conflict_resolution():
    j_id = "TEST-JUNC-02"
    amb1_trip = "trip-amb-001"
    amb2_trip = "trip-amb-002"

    # AMB1 approaches junction (distance 300m, speed 40km/h) -> Should get priority
    res1 = await CorridorIntelligenceService.arbitrate_junction_access(
        junction_id=j_id,
        trip_id=amb1_trip,
        ambulance_id="AMB001",
        distance_m=300.0,
        speed_kmh=40.0,
        is_emergency=True
    )
    assert res1["priority_granted"] is True
    assert res1["is_waiting"] is False

    # AMB2 approaches the SAME junction while AMB1 has priority -> Should WAIT (no immediate reroute)
    res2 = await CorridorIntelligenceService.arbitrate_junction_access(
        junction_id=j_id,
        trip_id=amb2_trip,
        ambulance_id="AMB002",
        distance_m=450.0,
        speed_kmh=35.0,
        is_emergency=True
    )
    assert res2["priority_granted"] is False
    assert res2["is_waiting"] is True
    assert res2["conflict_status"] == "WAITING_BEHIND_EMERGENCY"
    assert res2["reroute_recommended"] is False  # Safe wait; do not reroute unnecessarily

    # Release junction from AMB1 -> AMB2 is promoted
    await CorridorIntelligenceService._release_junction(j_id, amb1_trip)
    j_state = CorridorIntelligenceService.get_junction_state(j_id)
    assert j_state["controlling_trip_id"] == amb2_trip

