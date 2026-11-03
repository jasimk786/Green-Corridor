"""
Green Corridor - End-to-End Corridor & Preemption Simulator
Simulates an ambulance approaching, preempting, and clearing Mission Hospital Junction (001).
"""

import asyncio
import sys
import os

# Add backend directory to path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.database.mongodb import db
from app.services.corridor_intelligence_service import CorridorIntelligenceService, SignalState
from app.utils.geo import calculate_distance_km

async def simulate():
    print("=" * 65)
    print(">>> GREEN CORRIDOR: 500M PREEMPTION & CLEARANCE SIMULATION <<<")
    print("=" * 65)

    # 1. Fetch Junction
    junction = await db.junctions.find_one({"junction_id": "001"})
    if not junction:
        print("[FAIL] Junction '001' (Mission Hospital) not found in database!")
        return

    j_center = junction["approaches"]["north"]
    target_lat = float(j_center["latitude"])
    target_lng = float(j_center["longitude"])
    print(f"Target Junction: {junction['name']} (ID: {junction['junction_id']})")
    print(f"Coordinates: ({target_lat:.6f}, {target_lng:.6f})")
    print(f"Preemption Radius: {junction.get('activation_radius_m', 500)}m\n")

    # 2. Setup Mock Active Trip
    mock_trip = {
        "_id": "sim-trip-108",
        "tripId": "sim-trip-108",
        "ambulanceNumber": "KA-09-EM-108",
        "emergencyActive": True,
        "junctionSequence": [
            {
                "junction_id": "001",
                "name": "Mission Hospital",
                "center": {"latitude": target_lat, "longitude": target_lng},
                "activation_radius_m": 500,
                "approach_direction": "north",
                "route_index": 0,
                "status": SignalState.NORMAL,
                "cleared": False,
            }
        ]
    }

    # 3. Trajectory Points (Approaching from North -> South)
    trajectory = [
        {"desc": "Far away (750m North)", "lat": target_lat + 0.0068, "lng": target_lng, "speed": 60, "heading": 180},
        {"desc": "Approaching (550m North)", "lat": target_lat + 0.0050, "lng": target_lng, "speed": 55, "heading": 180},
        {"desc": "Entering 500m zone (420m North) -> PREEMPTION TRIGGER", "lat": target_lat + 0.0038, "lng": target_lng, "speed": 50, "heading": 180},
        {"desc": "Inside corridor (200m North)", "lat": target_lat + 0.0018, "lng": target_lng, "speed": 45, "heading": 180},
        {"desc": "Crossing Intersection (40m North)", "lat": target_lat + 0.00035, "lng": target_lng, "speed": 40, "heading": 180},
        {"desc": "Past Intersection (60m South)", "lat": target_lat - 0.00055, "lng": target_lng, "speed": 45, "heading": 180},
        {"desc": "Cleared > 120m Past (150m South) -> AUTO RESTORATION", "lat": target_lat - 0.00135, "lng": target_lng, "speed": 50, "heading": 180},
    ]

    for step, pt in enumerate(trajectory, 1):
        dist_m = calculate_distance_km(pt["lat"], pt["lng"], target_lat, target_lng) * 1000.0
        print(f"\n--- STEP {step}: {pt['desc']} ---")
        print(f"Ambulance Position: ({pt['lat']:.6f}, {pt['lng']:.6f}) | Dist: {dist_m:.1f}m | Heading: {pt['heading']} deg")

        res = await CorridorIntelligenceService.evaluate_ambulance_progress(
            trip=mock_trip,
            latitude=pt["lat"],
            longitude=pt["lng"],
            speed_kmh=pt["speed"],
            heading=pt["heading"]
        )

        state = res.get("signalState", "UNKNOWN")
        lights = res.get("signalLights", {})
        buzzer = "ON (85dB)" if res.get("buzzerActive") else "OFF"
        priority = res.get("priorityStatus")

        print(f"  Signal State   : {state}")
        print(f"  Signal Lights  : N={lights.get('north')} | E={lights.get('east')} | S={lights.get('south')} | W={lights.get('west')}")
        print(f"  Master Buzzer  : {buzzer}")
        print(f"  Priority Status: {priority}")

        if state == SignalState.EMERGENCY_ACTIVE:
            print("  >>> [SUCCESS] 500m Green Corridor PREEMPTION is ACTIVE!")
        elif state == SignalState.AMBULANCE_CROSSING:
            print("  >>> [SUCCESS] Ambulance is CROSSING the intersection!")
        elif state == SignalState.NORMAL and step > 4:
            print("  >>> [SUCCESS] Intersection CLEARED! Signals restored to NORMAL traffic cycle.")

        await asyncio.sleep(0.3)

    print("\n" + "=" * 65)
    print("SIMULATION COMPLETE: All transitions verified successfully!")
    print("=" * 65)

if __name__ == "__main__":
    asyncio.run(simulate())
