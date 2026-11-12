import { useState, useEffect, useRef, useCallback } from 'react';

export interface LocationError {
  code?: number;
  message: string;
  type: 'PERMISSION_DENIED' | 'POSITION_UNAVAILABLE' | 'TIMEOUT' | 'UNSUPPORTED' | 'INSECURE_CONTEXT' | 'UNKNOWN';
}

export interface CurrentLocationState {
  /** [latitude, longitude] or null if not yet acquired or permission denied */
  location: [number, number] | null;
  /** Accuracy in meters */
  accuracyM: number | null;
  /** Heading in degrees (0-360) or null */
  heading: number | null;
  /** Speed in km/h or null */
  speedKmh: number | null;
  /** Timestamp of the last verified fix in milliseconds */
  timestamp: number | null;
  /** Whether the browser is actively detecting initial GPS location */
  isLoading: boolean;
  /** Specific error details if GPS cannot be acquired */
  error: LocationError | null;
  /** Permission state */
  permissionState: PermissionState | 'unsupported';
  /** True if GPS accuracy is poor (> 100 meters) */
  isAccuracyLow: boolean;
  /** Manual trigger to retry or refresh high-accuracy GPS */
  refresh: () => Promise<[number, number] | null>;
}

/**
 * Validates that coordinates are valid finite numbers within legal geographical limits.
 */
export function isValidCoordinate(lat: unknown, lng: unknown): lat is number {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90) return false;
  if (lng < -180 || lng > 180) return false;
  // Reject Null Island (0,0) as an invalid hardware/browser default
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return false;
  return true;
}

/**
 * Production-grade React hook for accurate browser Geolocation API tracking.
 * - Enforces enableHighAccuracy: true
 * - Performs strict geographical validation
 * - Handles permissions, HTTPS secure context, and timeouts
 * - Never returns hardcoded or IP mock coordinates as true GPS
 * - Automatically cleans up watchers on unmount
 */
export function useCurrentLocation(options?: {
  autoWatch?: boolean;
  lowAccuracyThresholdM?: number;
}): CurrentLocationState {
  const autoWatch = options?.autoWatch ?? true;
  const lowAccuracyThresholdM = options?.lowAccuracyThresholdM ?? 100;

  const [location, setLocation] = useState<[number, number] | null>(null);
  const [accuracyM, setAccuracyM] = useState<number | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [speedKmh, setSpeedKmh] = useState<number | null>(null);
  const [timestamp, setTimestamp] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<LocationError | null>(null);
  const [permissionState, setPermissionState] = useState<PermissionState | 'unsupported'>('prompt');

  const watchIdRef = useRef<number | null>(null);
  const mountedRef = useRef<boolean>(true);
  const latestLocationRef = useRef<[number, number] | null>(null);

  // Parse GeolocationPositionError into structured, user-friendly details
  const parseGeoError = useCallback((err: GeolocationPositionError | Error): LocationError => {
    if ('code' in err) {
      switch (err.code) {
        case 1: // PERMISSION_DENIED
          return {
            code: 1,
            type: 'PERMISSION_DENIED',
            message: 'Location permission denied. Please allow location access in your browser settings to track your position.',
          };
        case 2: // POSITION_UNAVAILABLE
          return {
            code: 2,
            type: 'POSITION_UNAVAILABLE',
            message: 'GPS / Location services unavailable. Please turn on device location services and try again.',
          };
        case 3: // TIMEOUT
          return {
            code: 3,
            type: 'TIMEOUT',
            message: 'Location request timed out. Please ensure you have a clear view of the sky or network connectivity and retry.',
          };
        default:
          return {
            code: err.code,
            type: 'UNKNOWN',
            message: err.message || 'Unable to retrieve location.',
          };
      }
    }
    return {
      type: 'UNKNOWN',
      message: err.message || 'An unexpected error occurred while detecting location.',
    };
  }, []);

  // Process a raw GeolocationPosition fix with rigorous validation
  const handlePositionSuccess = useCallback((pos: GeolocationPosition) => {
    if (!mountedRef.current) return;
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const acc = typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null;

    if (!isValidCoordinate(lat, lng)) {
      setError({
        type: 'UNKNOWN',
        message: `Received invalid geographic coordinates (${lat}, ${lng}).`,
      });
      setIsLoading(false);
      return;
    }

    const nextCoord: [number, number] = [lat, lng];
    latestLocationRef.current = nextCoord;
    setLocation(nextCoord);
    setAccuracyM(acc);
    setTimestamp(pos.timestamp || Date.now());
    setError(null);
    setIsLoading(false);

    if (typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading) && pos.coords.heading >= 0) {
      setHeading(Math.round(pos.coords.heading));
    }

    if (typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed) && pos.coords.speed >= 0) {
      setSpeedKmh(Math.round(pos.coords.speed * 3.6));
    }
  }, []);

  // Handle position failure
  const handlePositionError = useCallback((err: GeolocationPositionError) => {
    if (!mountedRef.current) return;
    const parsed = parseGeoError(err);
    setError(parsed);
    setIsLoading(false);
  }, [parseGeoError]);

  // Request high-accuracy GPS fix with hard timeout to prevent hanging
  const refresh = useCallback((): Promise<[number, number] | null> => {
    setIsLoading(true);
    setError(null);

    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('geolocation' in navigator)) {
        const unsupp: LocationError = {
          type: 'UNSUPPORTED',
          message: 'Geolocation is not supported by your browser.',
        };
        setError(unsupp);
        setIsLoading(false);
        resolve(latestLocationRef.current);
        return;
      }

      if (typeof window !== 'undefined' && !window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
        const secErr: LocationError = {
          type: 'INSECURE_CONTEXT',
          message: 'Geolocation requires a secure context (HTTPS) or localhost.',
        };
        setError(secErr);
        setIsLoading(false);
        resolve(latestLocationRef.current);
        return;
      }

      let settled = false;

      // Safety timeout: Never hang beyond 4 seconds
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          setIsLoading(false);
          resolve(latestLocationRef.current);
        }
      }, 4000);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            handlePositionSuccess(pos);
            resolve([pos.coords.latitude, pos.coords.longitude]);
          }
        },
        (err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            handlePositionError(err);
            resolve(latestLocationRef.current);
          }
        },
        {
          enableHighAccuracy: true,
          timeout: 4000,
          maximumAge: 5000,
        }
      );
    });
  }, [handlePositionSuccess, handlePositionError]);

  // Track browser permissions if supported
  useEffect(() => {
    if (typeof navigator !== 'undefined' && 'permissions' in navigator && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          if (!mountedRef.current) return;
          setPermissionState(status.state);
          status.onchange = () => {
            if (mountedRef.current) {
              setPermissionState(status.state);
              if (status.state === 'granted') {
                void refresh();
              }
            }
          };
        })
        .catch(() => {
          if (mountedRef.current) setPermissionState('unsupported');
        });
    } else {
      setPermissionState('unsupported');
    }
  }, [refresh]);

  // Setup continuous watchPosition
  useEffect(() => {
    mountedRef.current = true;

    if (!autoWatch) {
      void refresh();
      return;
    }

    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setError({
        type: 'UNSUPPORTED',
        message: 'Geolocation is not supported by your browser.',
      });
      setIsLoading(false);
      return;
    }

    // Trigger immediate current position
    void refresh();

    // Start continuous watcher for live movement updates
    try {
      // Safety timeout: Ensure loading state is released within 3.5s even if browser GPS is warming up
      const initialTimer = setTimeout(() => {
        if (mountedRef.current) {
          setIsLoading(false);
        }
      }, 3500);

      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          clearTimeout(initialTimer);
          handlePositionSuccess(pos);
        },
        (err) => {
          clearTimeout(initialTimer);
          // If watchPosition fails, only set error if we don't already have a valid position
          if (!location) {
            handlePositionError(err);
          }
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 3000,
        }
      );
    } catch (err: any) {
      setError(parseGeoError(err));
      setIsLoading(false);
    }

    const handleVisibilityResume = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible' && mountedRef.current) {
        void refresh();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityResume);
    }

    return () => {
      mountedRef.current = false;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityResume);
      }
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [autoWatch, refresh, handlePositionSuccess, handlePositionError, parseGeoError]);

  const isAccuracyLow = typeof accuracyM === 'number' && accuracyM > lowAccuracyThresholdM;

  return {
    location,
    accuracyM,
    heading,
    speedKmh,
    timestamp,
    isLoading,
    error,
    permissionState,
    isAccuracyLow,
    refresh,
  };
}

