import math
from typing import List, Tuple

EARTH_RADIUS_KM = 6371.0

def haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Return great‑circle distance between two points in kilometers."""
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return EARTH_RADIUS_KM * c

def point_to_segment_distance(lat: float, lon: float, lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Approximate shortest distance (km) from point (lat,lon) to line segment (lat1,lon1)-(lat2,lon2).
    Uses projection onto the segment in Cartesian space after converting to radians.
    """
    # Convert to radians for simple Euclidean projection
    phi = math.radians(lat)
    lambda_ = math.radians(lon)
    phi1 = math.radians(lat1)
    lambda1 = math.radians(lon1)
    phi2 = math.radians(lat2)
    lambda2 = math.radians(lon2)

    # vectors
    v = (phi2 - phi1, lambda2 - lambda1)
    w = (phi - phi1, lambda_ - lambda1)
    c1 = v[0] * w[0] + v[1] * w[1]
    c2 = v[0] * v[0] + v[1] * v[1]
    if c2 == 0:
        # segment is a point
        return haversine(lat, lon, lat1, lon1)
    t = max(0, min(1, c1 / c2))
    proj_phi = phi1 + t * v[0]
    proj_lambda = lambda1 + t * v[1]
    # Convert back to degrees for haversine
    proj_lat = math.degrees(proj_phi)
    proj_lon = math.degrees(proj_lambda)
    return haversine(lat, lon, proj_lat, proj_lon)

def nearest_distance_to_route(point: Tuple[float, float], route_coords: List[Tuple[float, float]]) -> float:
    """Return the smallest distance (km) from *point* to any segment of *route_coords* polyline."""
    lat, lon = point
    min_dist = float("inf")
    for i in range(len(route_coords) - 1):
        lat1, lon1 = route_coords[i]
        lat2, lon2 = route_coords[i + 1]
        d = point_to_segment_distance(lat, lon, lat1, lon1, lat2, lon2)
        if d < min_dist:
            min_dist = d
    return min_dist


calculate_distance_km = haversine
