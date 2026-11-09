import { mapApi } from '@/services/api';
import { DynamicHospital } from '@/types';

export interface HospitalDiscoveryOptions {
  radiusKm?: number;
  search?: string;
  limit?: number;
  offset?: number;
  minLat?: number;
  minLng?: number;
  maxLat?: number;
  maxLng?: number;
  hospitalType?: string;
  forceRefresh?: boolean;
}

// In-memory cache to prevent continuous redundant network queries when vehicle moves minor distances
interface CacheEntry {
  center: [number, number];
  radiusKm: number;
  timestamp: number;
  hospitals: DynamicHospital[];
}

const discoveryCache: Map<string, CacheEntry> = new Map();
const inFlightRequests: Map<string, Promise<DynamicHospital[]>> = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes cache per locality
const REUSE_RADIUS_KM = 3.0; // Reuse cached regional hospitals if ambulance is within 3 km of previous query center

/**
 * Calculates straight-line distance in kilometers using the Haversine formula
 */
export function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0;
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Dynamically discover ALL hospitals in the vicinity of the ambulance's live GPS coordinates or map bounds.
 * Queries OpenStreetMap data via the backend proxy with client-side distance recalculation and sorting.
 * Fully coalesces in-flight queries and caches regional hospital data to stop network storming.
 * Never restricts to an arbitrary 25-hospital or 40-hospital limit.
 */
export async function discoverNearbyHospitals(
  ambulanceLatitude: number,
  ambulanceLongitude: number,
  options: HospitalDiscoveryOptions = {}
): Promise<DynamicHospital[]> {
  const radiusKm = options.radiusKm || 25.0;
  const limit = options.limit || 500;
  const offset = options.offset || 0;
  const search = (options.search || '').trim().toLowerCase();
  const hospitalType = options.hospitalType || undefined;
  const forceRefresh = options.forceRefresh || false;

  // Quantize coordinates to ~1.1km grid to prevent micro-fluctuation cache misses
  const gridLat = Math.round(ambulanceLatitude * 100) / 100;
  const gridLng = Math.round(ambulanceLongitude * 100) / 100;
  const bboxKey = options.minLat !== undefined ? `${options.minLat}:${options.minLng}:${options.maxLat}:${options.maxLng}` : 'none';
  const cacheKey = `${gridLat}:${gridLng}:${radiusKm}:${bboxKey}:${hospitalType || 'ALL'}`;
  const now = Date.now();

  let rawHospitals: DynamicHospital[] = [];

  // 1. Direct grid cache hit (unless forceRefresh)
  if (!forceRefresh) {
    const existingCache = discoveryCache.get(cacheKey);
    if (existingCache && now - existingCache.timestamp < CACHE_TTL_MS && existingCache.hospitals.length > 0) {
      rawHospitals = existingCache.hospitals;
    } else if (bboxKey === 'none') {
      // 2. Spatial proximity cache hit (within REUSE_RADIUS_KM of any valid cached regional dataset)
      for (const entry of discoveryCache.values()) {
        if (now - entry.timestamp < CACHE_TTL_MS && entry.hospitals.length > 0) {
          const distKm = calculateDistanceKm(ambulanceLatitude, ambulanceLongitude, entry.center[0], entry.center[1]);
          if (distKm <= REUSE_RADIUS_KM) {
            rawHospitals = entry.hospitals;
            break;
          }
        }
      }
    }
  }

  // 3. Fetch from backend if not satisfied from cache
  if (rawHospitals.length === 0) {
    // Coalesce concurrent requests for the same region
    let pending = inFlightRequests.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        try {
          const res = await mapApi.getDynamicHospitals(ambulanceLatitude, ambulanceLongitude, {
            radiusKm,
            limit,
            offset: 0,
            minLat: options.minLat,
            minLng: options.minLng,
            maxLat: options.maxLat,
            maxLng: options.maxLng,
            hospitalType,
            forceRefresh,
          });
          const list = Array.isArray(res) ? res : [];
          if (list.length > 0) {
            discoveryCache.set(cacheKey, {
              center: [ambulanceLatitude, ambulanceLongitude],
              radiusKm,
              timestamp: Date.now(),
              hospitals: list,
            });
          }
          return list;
        } finally {
          inFlightRequests.delete(cacheKey);
        }
      })();
      inFlightRequests.set(cacheKey, pending);
    }

    try {
      rawHospitals = await pending;
    } catch (err) {
      console.warn('Dynamic hospital discovery network fallback:', err);
      // Fallback to any available cached entry
      for (const entry of discoveryCache.values()) {
        if (entry.hospitals.length > 0) {
          rawHospitals = entry.hospitals;
          break;
        }
      }
    }
  }

  // Always re-calculate accurate distances using the live ambulance coordinates
  const updatedList = rawHospitals.map((h) => {
    const dist = calculateDistanceKm(ambulanceLatitude, ambulanceLongitude, h.latitude, h.longitude);
    const roadDist = typeof h.roadDistanceKm === 'number' ? h.roadDistanceKm : Math.round(dist * 1.25 * 10) / 10;
    const estMin = Math.max(1, Math.round((roadDist / 35.0) * 60.0));
    return {
      ...h,
      distance: dist,
      straightLineDistanceKm: dist,
      distance_km: dist,
      roadDistanceKm: roadDist,
      duration: `${estMin} mins`,
      estimated_duration: `${estMin} mins`,
      estimatedDurationMin: estMin,
    };
  });

  // Filter by search query if provided
  let filtered = updatedList;
  if (search) {
    filtered = updatedList.filter(
      (h) => h.name.toLowerCase().includes(search) || (h.address && h.address.toLowerCase().includes(search))
    );
  }

  // Filter by hospital category
  if (hospitalType && hospitalType !== 'ALL') {
    const t = hospitalType.toLowerCase();
    filtered = filtered.filter((h) => {
      const hType = (h.type || '').toLowerCase();
      if (t === 'govt') return hType.includes('govt') || hType.includes('government');
      if (t === 'private') return hType.includes('private');
      if (t === 'multi_specialty') return hType.includes('multi') || hType.includes('special');
      if (t === 'clinic') return hType.includes('clinic') || hType.includes('practice');
      return true;
    });
  }

  // Sort from nearest to farthest
  filtered.sort((a, b) => (a.distance || 0) - (b.distance || 0));

  // If offset or limit requested, slice accordingly, otherwise return all
  if (offset > 0 || limit < filtered.length) {
    return filtered.slice(offset, offset + limit);
  }

  return filtered;
}
