/**
 * Pure Simulation & Real-GPS Reliability Engine for Green Corridor.
 * Supports:
 * 1. Continuous road-polyline simulation with exact Pause / Resume / Stop / Restart,
 *    speed-accurate elapsed-time progression, and dynamic mid-drive route recalculation.
 * 2. Real GPS fix validation: rejects out-of-order timestamps, duplicate static jitter,
 *    unrealistic teleports, and low-accuracy fixes without ever fabricating coordinates.
 * 3. Independent session state per ambulance (never mixes Simulation and Real GPS).
 */

export type MovementMode = 'REAL_GPS' | 'SIMULATION';
export type SimulationStatus = 'IDLE' | 'RUNNING' | 'PAUSED' | 'STOPPED' | 'COMPLETED';

export interface RouteSegment {
  start: [number, number];
  end: [number, number];
  lengthM: number;
  bearingDeg: number;
  cumulativeStartM: number;
  cumulativeEndM: number;
}

export interface RouteProfile {
  coordinates: [number, number][];
  segments: RouteSegment[];
  totalMeters: number;
}

export interface InterpolatedRoutePoint {
  lat: number;
  lng: number;
  bearing: number;
  traveledMeters: number;
  remainingMeters: number;
  progressRatio: number;
  arrived: boolean;
}

export interface SimulationSession {
  ambulanceId: string;
  mode: 'SIMULATION';
  status: SimulationStatus;
  speedKmh: number;
  profile: RouteProfile | null;
  traveledMeters: number;
  lastTickMs: number | null;
  currentLat: number | null;
  currentLng: number | null;
  bearing: number;
}

export interface IncomingGpsFix {
  latitude: number;
  longitude: number;
  timestamp: number;
  accuracyM?: number | null;
  speedMps?: number | null;
  heading?: number | null;
}

export interface RealGpsState {
  ambulanceId: string;
  lastConfirmedPosition: [number, number] | null;
  lastTimestamp: number | null;
  lastReceivedWallMs: number | null;
  lastBearing: number;
  lastSpeedKmh: number;
  lastAccuracyM: number | null;
  cumulativeTravelledM: number;
  status: 'WAITING' | 'CONNECTED' | 'LOW_ACCURACY' | 'DISCONNECTED';
}

export interface EvaluatedGpsResult {
  accepted: boolean;
  reason:
    | 'ACCEPTED'
    | 'INVALID_COORDINATE'
    | 'STALE_TIMESTAMP'
    | 'POOR_ACCURACY'
    | 'UNREALISTIC_JUMP'
    | 'DUPLICATE_STATIC';
  nextState: RealGpsState;
  position: [number, number] | null;
  bearing: number;
  speedKmh: number;
  deltaDistanceM: number;
  isLowAccuracy: boolean;
}

const EARTH_RADIUS_M = 6371000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function isValidGeoCoord(lat: unknown, lng: unknown): lat is number {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return false;
  return true;
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_M * c;
}

export function computeBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rLat1 = lat1 * DEG_TO_RAD;
  const rLat2 = lat2 * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const y = Math.sin(dLon) * Math.cos(rLat2);
  const x =
    Math.cos(rLat1) * Math.sin(rLat2) -
    Math.sin(rLat1) * Math.cos(rLat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

export function shortestAngleDeltaDeg(fromDeg: number, toDeg: number): number {
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

export function buildRouteProfile(coordinates: [number, number][]): RouteProfile | null {
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    return null;
  }

  const segments: RouteSegment[] = [];
  let cumulative = 0;

  for (let i = 0; i < coordinates.length - 1; i++) {
    const start = coordinates[i];
    const end = coordinates[i + 1];
    if (!isValidGeoCoord(start[0], start[1]) || !isValidGeoCoord(end[0], end[1])) continue;
    const lengthM = haversineMeters(start[0], start[1], end[0], end[1]);
    if (lengthM < 0.05) continue;

    segments.push({
      start,
      end,
      lengthM,
      bearingDeg: computeBearingDeg(start[0], start[1], end[0], end[1]),
      cumulativeStartM: cumulative,
      cumulativeEndM: cumulative + lengthM,
    });
    cumulative += lengthM;
  }

  if (segments.length === 0) return null;

  return {
    coordinates,
    segments,
    totalMeters: cumulative,
  };
}

export function interpolatePositionAlongRoute(
  profile: RouteProfile,
  distanceMeters: number
): InterpolatedRoutePoint {
  if (profile.totalMeters <= 0 || profile.segments.length === 0) {
    const first = profile.coordinates[0];
    return {
      lat: first[0],
      lng: first[1],
      bearing: 0,
      traveledMeters: 0,
      remainingMeters: 0,
      progressRatio: 1,
      arrived: true,
    };
  }

  const clamped = Math.max(0, Math.min(distanceMeters, profile.totalMeters));
  const arrived = clamped >= profile.totalMeters - 0.5;

  let seg = profile.segments[profile.segments.length - 1];
  for (let i = 0; i < profile.segments.length; i++) {
    if (clamped <= profile.segments[i].cumulativeEndM || i === profile.segments.length - 1) {
      seg = profile.segments[i];
      break;
    }
  }

  const withinSegM = clamped - seg.cumulativeStartM;
  const frac = seg.lengthM > 0 ? Math.max(0, Math.min(1, withinSegM / seg.lengthM)) : 0;

  const lat = seg.start[0] + (seg.end[0] - seg.start[0]) * frac;
  const lng = seg.start[1] + (seg.end[1] - seg.start[1]) * frac;

  return {
    lat,
    lng,
    bearing: Math.round(seg.bearingDeg),
    traveledMeters: clamped,
    remainingMeters: Math.max(0, profile.totalMeters - clamped),
    progressRatio: clamped / profile.totalMeters,
    arrived,
  };
}

export function projectPointOntoRouteMeters(profile: RouteProfile, lat: number, lng: number): number {
  let bestDistM = Infinity;
  let bestRouteMeters = 0;

  for (const seg of profile.segments) {
    const midLat = (seg.start[0] + seg.end[0]) / 2;
    const cosLat = Math.cos(midLat * DEG_TO_RAD);
    const sx = seg.start[1] * cosLat;
    const sy = seg.start[0];
    const ex = seg.end[1] * cosLat;
    const ey = seg.end[0];
    const px = lng * cosLat;
    const py = lat;

    const dx = ex - sx;
    const dy = ey - sy;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - sx) * dx + (py - sy) * dy) / lenSq)) : 0;

    const projLat = seg.start[0] + (seg.end[0] - seg.start[0]) * t;
    const projLng = seg.start[1] + (seg.end[1] - seg.start[1]) * t;
    const dM = haversineMeters(lat, lng, projLat, projLng);
    if (dM < bestDistM) {
      bestDistM = dM;
      bestRouteMeters = seg.cumulativeStartM + seg.lengthM * t;
    }
  }

  return bestRouteMeters;
}

export function createSimulationSession(
  ambulanceId: string,
  coordinates: [number, number][],
  speedKmh = 44
): SimulationSession {
  const profile = buildRouteProfile(coordinates);
  const startPt = profile?.coordinates[0] || null;
  const initBearing = profile?.segments[0] ? Math.round(profile.segments[0].bearingDeg) : 0;

  return {
    ambulanceId,
    mode: 'SIMULATION',
    status: 'IDLE',
    speedKmh: Math.max(5, Math.min(130, speedKmh)),
    profile,
    traveledMeters: 0,
    lastTickMs: null,
    currentLat: startPt ? startPt[0] : null,
    currentLng: startPt ? startPt[1] : null,
    bearing: initBearing,
  };
}

export function startOrResumeSimulation(
  session: SimulationSession,
  coordinates: [number, number][],
  nowMs: number,
  speedKmh?: number
): SimulationSession {
  const targetSpeed = speedKmh !== undefined ? Math.max(5, Math.min(130, speedKmh)) : session.speedKmh;

  // Resume from exact paused position if paused and route matches
  if (session.status === 'PAUSED' && session.profile && session.traveledMeters < session.profile.totalMeters) {
    return {
      ...session,
      status: 'RUNNING',
      speedKmh: targetSpeed,
      lastTickMs: nowMs,
    };
  }

  // Otherwise start fresh from route origin
  const fresh = createSimulationSession(session.ambulanceId, coordinates, targetSpeed);
  return {
    ...fresh,
    status: fresh.profile ? 'RUNNING' : 'IDLE',
    lastTickMs: nowMs,
  };
}

export function pauseSimulation(session: SimulationSession): SimulationSession {
  if (session.status !== 'RUNNING') return session;
  return {
    ...session,
    status: 'PAUSED',
    lastTickMs: null,
  };
}

export function stopSimulation(session: SimulationSession): SimulationSession {
  const startPt = session.profile?.coordinates[0] || null;
  const initBearing = session.profile?.segments[0] ? Math.round(session.profile.segments[0].bearingDeg) : 0;
  return {
    ...session,
    status: 'STOPPED',
    traveledMeters: 0,
    lastTickMs: null,
    currentLat: startPt ? startPt[0] : null,
    currentLng: startPt ? startPt[1] : null,
    bearing: initBearing,
  };
}

export function restartSimulation(
  session: SimulationSession,
  coordinates: [number, number][],
  nowMs: number
): SimulationSession {
  const fresh = createSimulationSession(session.ambulanceId, coordinates, session.speedKmh);
  return {
    ...fresh,
    status: fresh.profile ? 'RUNNING' : 'IDLE',
    lastTickMs: nowMs,
  };
}

export function advanceSimulation(
  session: SimulationSession,
  nowMs: number,
  maxDeltaSec = 0.25
): { session: SimulationSession; point: InterpolatedRoutePoint | null } {
  if (session.status !== 'RUNNING' || !session.profile) {
    return { session, point: null };
  }

  // Clamp frame delta to maxDeltaSec (default 0.25s for smooth RAF frames; Infinity on background catch-up)
  const rawDtSec = session.lastTickMs !== null ? Math.max(0, (nowMs - session.lastTickMs) / 1000) : 0;
  const dtSec = Number.isFinite(maxDeltaSec) ? Math.min(maxDeltaSec, rawDtSec) : rawDtSec;
  const metersPerSec = (session.speedKmh * 1000) / 3600;
  const nextTraveled = Math.min(session.profile.totalMeters, session.traveledMeters + dtSec * metersPerSec);
  const point = interpolatePositionAlongRoute(session.profile, nextTraveled);

  const nextStatus: SimulationStatus = point.arrived ? 'COMPLETED' : 'RUNNING';
  return {
    session: {
      ...session,
      status: nextStatus,
      traveledMeters: point.traveledMeters,
      lastTickMs: nextStatus === 'COMPLETED' ? null : nowMs,
      currentLat: point.lat,
      currentLng: point.lng,
      bearing: point.bearing,
    },
    point,
  };
}

export function rerouteSimulationSession(
  session: SimulationSession,
  newCoordinates: [number, number][]
): SimulationSession {
  const nextProfile = buildRouteProfile(newCoordinates);
  if (!nextProfile) return session;
  const anchorLat = session.currentLat ?? nextProfile.coordinates[0][0];
  const anchorLng = session.currentLng ?? nextProfile.coordinates[0][1];
  const projectedMeters = projectPointOntoRouteMeters(nextProfile, anchorLat, anchorLng);
  const pt = interpolatePositionAlongRoute(nextProfile, projectedMeters);
  return {
    ...session,
    profile: nextProfile,
    traveledMeters: pt.traveledMeters,
    currentLat: pt.lat,
    currentLng: pt.lng,
    bearing: pt.bearing,
  };
}

export function createInitialRealGpsState(ambulanceId: string): RealGpsState {
  return {
    ambulanceId,
    lastConfirmedPosition: null,
    lastTimestamp: null,
    lastReceivedWallMs: null,
    lastBearing: 0,
    lastSpeedKmh: 0,
    lastAccuracyM: null,
    cumulativeTravelledM: 0,
    status: 'WAITING',
  };
}

export function evaluateIncomingGpsFix(
  state: RealGpsState,
  fix: IncomingGpsFix,
  wallNowMs = Date.now()
): EvaluatedGpsResult {
  if (!isValidGeoCoord(fix.latitude, fix.longitude)) {
    return {
      accepted: false,
      reason: 'INVALID_COORDINATE',
      nextState: state,
      position: state.lastConfirmedPosition,
      bearing: state.lastBearing,
      speedKmh: 0,
      deltaDistanceM: 0,
      isLowAccuracy: false,
    };
  }

  const accM = typeof fix.accuracyM === 'number' && Number.isFinite(fix.accuracyM) ? fix.accuracyM : null;
  const isLowAccuracy = accM !== null && accM > 100;

  // Reject delayed / out-of-order GPS messages strictly by timestamp
  if (state.lastTimestamp !== null && fix.timestamp < state.lastTimestamp) {
    return {
      accepted: false,
      reason: 'STALE_TIMESTAMP',
      nextState: state,
      position: state.lastConfirmedPosition,
      bearing: state.lastBearing,
      speedKmh: state.lastSpeedKmh,
      deltaDistanceM: 0,
      isLowAccuracy,
    };
  }

  // Reject severely degraded GPS fixes once we already have a confirmed location
  if (state.lastConfirmedPosition !== null && accM !== null && accM > 250) {
    return {
      accepted: false,
      reason: 'POOR_ACCURACY',
      nextState: {
        ...state,
        lastReceivedWallMs: wallNowMs,
        lastAccuracyM: accM,
        status: 'LOW_ACCURACY',
      },
      position: state.lastConfirmedPosition,
      bearing: state.lastBearing,
      speedKmh: state.lastSpeedKmh,
      deltaDistanceM: 0,
      isLowAccuracy: true,
    };
  }

  const nextPos: [number, number] = [fix.latitude, fix.longitude];
  let deltaM = 0;
  let nextBearing = state.lastBearing;
  let nextSpeedKmh = state.lastSpeedKmh;

  if (state.lastConfirmedPosition) {
    deltaM = haversineMeters(
      state.lastConfirmedPosition[0],
      state.lastConfirmedPosition[1],
      nextPos[0],
      nextPos[1]
    );
    const dtSec = state.lastTimestamp !== null ? Math.max(0.05, (fix.timestamp - state.lastTimestamp) / 1000) : 1;

    // Reject impossible GPS teleport / glitch jumps (>220 km/h over <15s and >350m)
    const impliedSpeedKmh = (deltaM / 1000) / (dtSec / 3600);
    if (dtSec < 15 && deltaM > 350 && impliedSpeedKmh > 220) {
      return {
        accepted: false,
        reason: 'UNREALISTIC_JUMP',
        nextState: state,
        position: state.lastConfirmedPosition,
        bearing: state.lastBearing,
        speedKmh: state.lastSpeedKmh,
        deltaDistanceM: 0,
        isLowAccuracy,
      };
    }

    // Duplicate or sub-2m GPS jitter: preserve confirmed position & heading cleanly
    if (deltaM < 2.0 && state.lastTimestamp !== null && (fix.timestamp - state.lastTimestamp) < 8000) {
      return {
        accepted: false,
        reason: 'DUPLICATE_STATIC',
        nextState: {
          ...state,
          lastTimestamp: fix.timestamp,
          lastReceivedWallMs: wallNowMs,
          lastAccuracyM: accM ?? state.lastAccuracyM,
          lastSpeedKmh: typeof fix.speedMps === 'number' && fix.speedMps >= 0 ? Math.round(fix.speedMps * 3.6) : 0,
          status: isLowAccuracy ? 'LOW_ACCURACY' : 'CONNECTED',
        },
        position: state.lastConfirmedPosition,
        bearing: state.lastBearing,
        speedKmh: 0,
        deltaDistanceM: 0,
        isLowAccuracy,
      };
    }

    if (typeof fix.heading === 'number' && Number.isFinite(fix.heading) && fix.heading >= 0) {
      nextBearing = Math.round(((fix.heading % 360) + 360) % 360);
    } else if (deltaM >= 2.0) {
      nextBearing = Math.round(
        computeBearingDeg(state.lastConfirmedPosition[0], state.lastConfirmedPosition[1], nextPos[0], nextPos[1])
      );
    }

    if (typeof fix.speedMps === 'number' && Number.isFinite(fix.speedMps) && fix.speedMps >= 0) {
      nextSpeedKmh = Math.round(fix.speedMps * 3.6);
    } else if (dtSec > 0.1) {
      nextSpeedKmh = impliedSpeedKmh <= 160 ? Math.round(impliedSpeedKmh) : state.lastSpeedKmh;
    }
  } else {
    if (typeof fix.heading === 'number' && Number.isFinite(fix.heading) && fix.heading >= 0) {
      nextBearing = Math.round(((fix.heading % 360) + 360) % 360);
    }
    if (typeof fix.speedMps === 'number' && Number.isFinite(fix.speedMps) && fix.speedMps >= 0) {
      nextSpeedKmh = Math.round(fix.speedMps * 3.6);
    }
  }

  const nextState: RealGpsState = {
    ambulanceId: state.ambulanceId,
    lastConfirmedPosition: nextPos,
    lastTimestamp: fix.timestamp,
    lastReceivedWallMs: wallNowMs,
    lastBearing: nextBearing,
    lastSpeedKmh: nextSpeedKmh,
    lastAccuracyM: accM,
    cumulativeTravelledM: state.cumulativeTravelledM + (deltaM >= 2.0 ? deltaM : 0),
    status: isLowAccuracy ? 'LOW_ACCURACY' : 'CONNECTED',
  };

  return {
    accepted: true,
    reason: 'ACCEPTED',
    nextState,
    position: nextPos,
    bearing: nextBearing,
    speedKmh: nextSpeedKmh,
    deltaDistanceM: deltaM >= 2.0 ? deltaM : 0,
    isLowAccuracy,
  };
}

export function isRealGpsStale(state: RealGpsState, wallNowMs = Date.now(), staleTimeoutMs = 25000): boolean {
  if (!state.lastReceivedWallMs) return false;
  return wallNowMs - state.lastReceivedWallMs > staleTimeoutMs;
}

