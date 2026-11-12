import { describe, it, expect } from 'vitest';
import {
  buildRouteProfile,
  interpolatePositionAlongRoute,
  createSimulationSession,
  startOrResumeSimulation,
  pauseSimulation,
  stopSimulation,
  restartSimulation,
  advanceSimulation,
  rerouteSimulationSession,
  createInitialRealGpsState,
  evaluateIncomingGpsFix,
  isRealGpsStale,
  shortestAngleDeltaDeg,
} from '@/services/simulationEngine';

const CURVED_L_ROUTE: [number, number][] = [
  [12.2900, 76.6300], // South leg heading North
  [12.2950, 76.6300],
  [12.3000, 76.6300], // Intersection bend -> turns East
  [12.3000, 76.6350],
  [12.3000, 76.6400],
];

describe('Simulation & Real GPS Movement Engine', () => {
  it('Scenario 1, 7, 8: glides smoothly along curved/turning road polyline without straight-line shortcutting', () => {
    const profile = buildRouteProfile(CURVED_L_ROUTE)!;
    expect(profile).not.toBeNull();
    // Should follow Manhattan L legs (~1112m North + ~1085m East > straight diagonal ~1553m)
    expect(profile.totalMeters).toBeGreaterThan(2000);

    let session = createSimulationSession('AMB-01', CURVED_L_ROUTE, 36); // 36 km/h = 10 m/s
    session = startOrResumeSimulation(session, CURVED_L_ROUTE, 1000);

    // Advance in smooth 100ms increments for 50s (500m North -> strictly along lng ~76.6300)
    let t = 1000;
    for (let i = 0; i < 500; i++) {
      t += 100;
      const step = advanceSimulation(session, t);
      session = step.session;
    }
    expect(Math.round(session.traveledMeters)).toBe(500);
    expect(session.currentLng!).toBeCloseTo(76.6300, 4);
    expect(session.bearing).toBe(0); // Heading straight North

    // Continue past the corner (~1112m) so vehicle turns East cleanly
    for (let i = 0; i < 900; i++) {
      t += 100;
      const step = advanceSimulation(session, t);
      session = step.session;
    }
    expect(session.currentLat!).toBeCloseTo(12.3000, 3);
    expect(session.bearing).toBeGreaterThanOrEqual(85);
    expect(session.bearing).toBeLessThanOrEqual(95); // Turned East at intersection!

    // Verify shortest unwrapped rotation across 355 -> 5 North boundary
    expect(shortestAngleDeltaDeg(355, 5)).toBe(10);
    expect(shortestAngleDeltaDeg(5, 355)).toBe(-10);
  });

  it('Scenario 5 & 6: supports exact Pause / Resume without resetting and clean Stop / Restart', () => {
    let session = createSimulationSession('AMB-01', CURVED_L_ROUTE, 72); // 20 m/s
    session = startOrResumeSimulation(session, CURVED_L_ROUTE, 0);

    // Run for 20s -> 400m
    let t = 0;
    for (let i = 0; i < 200; i++) {
      t += 100;
      session = advanceSimulation(session, t).session;
    }
    const pausedMeters = session.traveledMeters;
    const pausedLat = session.currentLat;
    expect(Math.round(pausedMeters)).toBe(400);

    // Pause preserves exact progress & coordinates
    session = pauseSimulation(session);
    expect(session.status).toBe('PAUSED');
    expect(session.traveledMeters).toBe(pausedMeters);
    expect(session.currentLat).toBe(pausedLat);

    // Advance while paused -> no movement!
    const whilePaused = advanceSimulation(session, 999999);
    expect(whilePaused.point).toBeNull();
    expect(whilePaused.session.traveledMeters).toBe(pausedMeters);

    // Resume continues smoothly from exact 400m mark (does NOT reset to 0!)
    session = startOrResumeSimulation(session, CURVED_L_ROUTE, 5000);
    expect(session.status).toBe('RUNNING');
    expect(session.traveledMeters).toBe(pausedMeters);
    const nextStep = advanceSimulation(session, 5100);
    session = nextStep.session;
    expect(session.traveledMeters).toBeGreaterThan(pausedMeters);

    // Stop resets to origin; Restart starts cleanly from 0m again
    session = stopSimulation(session);
    expect(session.status).toBe('STOPPED');
    expect(session.traveledMeters).toBe(0);
    expect(session.currentLat).toBe(CURVED_L_ROUTE[0][0]);

    session = restartSimulation(session, CURVED_L_ROUTE, 10000);
    expect(session.status).toBe('RUNNING');
    expect(session.traveledMeters).toBe(0);
    expect(advanceSimulation(session, 10100).session.traveledMeters).toBeCloseTo(2.0, 1);
  });

  it('Scenario 2 & 14: isolates two concurrent simulated ambulances and projects mid-drive reroutes cleanly', () => {
    let simA = startOrResumeSimulation(createSimulationSession('AMB-A', CURVED_L_ROUTE, 54), CURVED_L_ROUTE, 0);
    let simB = startOrResumeSimulation(
      createSimulationSession('AMB-B', [[12.31, 76.66], [12.32, 76.67]], 36),
      [[12.31, 76.66], [12.32, 76.67]],
      0
    );

    simA = advanceSimulation(simA, 200).session;
    simB = advanceSimulation(simB, 200).session;
    simA = pauseSimulation(simA);

    // Pausing simA never freezes simB!
    const bAfter = advanceSimulation(simB, 400).session;
    expect(bAfter.status).toBe('RUNNING');
    expect(bAfter.traveledMeters).toBeGreaterThan(simB.traveledMeters);
    expect(simA.status).toBe('PAUSED');

    // Mid-drive route recalculation keeps current progress along updated route
    const altRoute: [number, number][] = [
      [12.2900, 76.6300],
      [12.2901, 76.6300],
      [12.2960, 76.6330],
      [12.3000, 76.6400],
    ];
    const rerouted = rerouteSimulationSession(simA, altRoute);
    expect(rerouted.profile?.coordinates).toEqual(altRoute);
    expect(rerouted.currentLat).not.toBeNull();
  });

  it('Scenario 3 & 9: validates Real GPS fixes, rejects stale/duplicate/poor/jump fixes & detects disconnection', () => {
    let gps = createInitialRealGpsState('AMB-REAL-1');

    // Valid fix 1
    const r1 = evaluateIncomingGpsFix(gps, { latitude: 12.2950, longitude: 76.6390, timestamp: 10000, accuracyM: 8 }, 10000);
    expect(r1.accepted).toBe(true);
    gps = r1.nextState;

    // Out-of-order older timestamp rejected cleanly
    const stale = evaluateIncomingGpsFix(gps, { latitude: 12.2900, longitude: 76.6300, timestamp: 9000, accuracyM: 8 }, 10500);
    expect(stale.accepted).toBe(false);
    expect(stale.reason).toBe('STALE_TIMESTAMP');
    expect(gps.lastConfirmedPosition).toEqual([12.2950, 76.6390]);

    // Poor accuracy (>250m) rejected without overwriting confirmed location
    const poor = evaluateIncomingGpsFix(gps, { latitude: 12.3500, longitude: 76.7000, timestamp: 11000, accuracyM: 400 }, 11000);
    expect(poor.accepted).toBe(false);
    expect(poor.reason).toBe('POOR_ACCURACY');
    expect(poor.nextState.lastConfirmedPosition).toEqual([12.2950, 76.6390]);
    gps = poor.nextState;

    // Unrealistic sudden teleport jump (>220 km/h in 2s) rejected
    const jump = evaluateIncomingGpsFix(gps, { latitude: 12.4000, longitude: 76.6390, timestamp: 12000, accuracyM: 10 }, 12000);
    expect(jump.accepted).toBe(false);
    expect(jump.reason).toBe('UNREALISTIC_JUMP');

    // Duplicate static point (<2m within 8s) preserves heading and avoids movement noise
    const dup = evaluateIncomingGpsFix(gps, { latitude: 12.295002, longitude: 76.639002, timestamp: 13000, accuracyM: 6 }, 13000);
    expect(dup.accepted).toBe(false);
    expect(dup.reason).toBe('DUPLICATE_STATIC');

    // Genuine movement 200m North in 18s accepted (~40 km/h)
    const r2 = evaluateIncomingGpsFix(dup.nextState, { latitude: 12.2968, longitude: 76.6390, timestamp: 31000, accuracyM: 6 }, 31000);
    expect(r2.accepted).toBe(true);
    expect(r2.bearing).toBe(0);
    expect(r2.speedKmh).toBeGreaterThanOrEqual(35);
    expect(r2.nextState.cumulativeTravelledM).toBeGreaterThan(180);

    // Temporary GPS disconnection (>25s silence) marks stale without fabricating fake coords
    expect(isRealGpsStale(r2.nextState, 32000, 25000)).toBe(false);
    expect(isRealGpsStale(r2.nextState, 60000, 25000)).toBe(true);

    // Reconnection resumes cleanly from last confirmed point
    const reconn = evaluateIncomingGpsFix(r2.nextState, { latitude: 12.2980, longitude: 76.6390, timestamp: 62000, accuracyM: 7 }, 62000);
    expect(reconn.accepted).toBe(true);
    expect(reconn.nextState.status).toBe('CONNECTED');
  });

  it('catches up running simulation accurately across long background/screen-lock gaps without resetting', () => {
    let session = createSimulationSession('AMB-BG', CURVED_L_ROUTE, 36); // 10 m/s
    session = startOrResumeSimulation(session, CURVED_L_ROUTE, 1_000_000);

    // Simulate 120s screen lock / background suspension
    const caughtUp = advanceSimulation(session, 1_120_000, Number.POSITIVE_INFINITY);
    expect(caughtUp.point).not.toBeNull();
    expect(Math.round(caughtUp.session.traveledMeters)).toBe(1200);
    expect(caughtUp.session.status).toBe('RUNNING');

    // Paused simulation must not advance during background catch-up
    const paused = pauseSimulation(caughtUp.session);
    const pausedCatchup = advanceSimulation(paused, 1_300_000, Number.POSITIVE_INFINITY);
    expect(pausedCatchup.point).toBeNull();
    expect(Math.round(pausedCatchup.session.traveledMeters)).toBe(1200);
  });
});

