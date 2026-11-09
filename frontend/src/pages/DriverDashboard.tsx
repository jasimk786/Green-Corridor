import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { tripApi, driverApi, mapApi } from '@/services/api';
import { junctionApi, DEFAULT_FALLBACK_JUNCTIONS } from '@/services/junctionService';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import { Ambulance, MapPin, Clock, AlertTriangle, X, LogOut, Loader2, RefreshCw, Building2, Stethoscope, CheckCircle2, Radio, Activity, ShieldCheck, Siren, Star, Copy, Check, ChevronDown, ChevronUp, Navigation, Volume2, VolumeX, Search, Zap, Split, Crosshair, Info, ShieldAlert } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { ListSkeleton } from '@/components/loading/SkeletonLoader';
import { realtimeService } from '@/services/realtimeService';
import { CornerUpRight, CornerUpLeft, ArrowUp, Flag, Milestone, RotateCcw, Play, Pause, Square } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { GreenCorridorMap } from '@/components/map/GreenCorridorMap';
import { discoverNearbyHospitals } from '@/services/hospitalDiscoveryService';
import { REGISTERED_HOSPITALS } from '@/data/registeredHospitals';
import { MapCompass } from '@/components/MapCompass';
import { useCurrentLocation, isValidCoordinate } from '@/hooks/useCurrentLocation';

const DEFAULT_CENTER: [number, number] = [12.2958, 76.6394];

export interface CorridorJunction {
	junction_id: string;
	name: string;
	cleared: boolean;
	approach_direction: string;
}

export interface CorridorProgress {
	tripId: string;
	ambulanceId: string;
	currentJunctionId: string;
	currentJunctionName: string;
	distanceToNextJunctionM: number;
	preemptionThresholdM: number;
	approachDirection: string;
	signalState: string;
	signalLights: { north: string; east: string; south: string; west: string };
	buzzerActive: boolean;
	priorityStatus: 'PRIORITY_ACTIVE' | 'WAITING' | 'NORMAL';
	conflictStatus: string;
	isRerouteRecommended: boolean;
	conflictMessage?: string;
	junctionSequence?: CorridorJunction[];
}

export interface ConflictAlert {
	junctionId: string;
	controllingAmbulanceId: string;
	waitingAmbulanceId: string;
	waitTimeSeconds: number;
	rerouteRecommended: boolean;
	message: string;
}

interface NearbyHospital {
	id: string;
	name: string;
	address: string;
	latitude: number;
	longitude: number;
	distance: number; // Straight-line distance in km (Haversine)
	straightLineDistanceKm?: number;
	roadDistanceKm?: number; // Actual driving distance via OSRM
	roadDurationMin?: number; // Actual travel duration in minutes
	isVerified?: boolean;
	phone?: string;
	type?: string;
	traumaLevel?: string;
	icuAvailable?: boolean;
	source?: 'REGISTERED' | 'EXTERNAL_OSM';
}

interface DriverProfile {
	id: string;
	name: string;
	address: string;
	latitude: number;
	longitude: number;
	distance: number;
}

interface OverpassElement {
	id: number;
	lat?: number;
	lon?: number;
	center?: { lat: number; lon: number };
	tags?: {
		name?: string;
		['addr:street']?: string;
		['addr:housenumber']?: string;
	};
}

export interface NavigationStep {
	instruction: string;
	type: string;
	modifier: string;
	name: string;
	distanceMeters: number;
	durationSeconds: number;
	location: [number, number];
}

interface RouteResult {
	coordinates: [number, number][];
	distanceKm: number;
	durationMin: number;
	steps?: NavigationStep[];
}

interface RouteTrafficMetrics {
	nearbySignals: number;
	redSignals: number;
	greenSignals: number;
	redDensityPerKm: number;
	score: number;
	level: 'low' | 'moderate' | 'high';
	hotspots: TrafficSignal[];
}

interface RouteCandidate extends RouteResult {
	label: string;
	traffic: RouteTrafficMetrics;
}

interface RouteSwitchMeta {
	count: number;
	lastReason?: string;
	lastFrom?: string;
	lastTo?: string;
	lastSwitchedAt?: string;
}

interface TrafficSignal {
	id: string;
	name: string;
	latitude: number;
	longitude: number;
	distance: number;
	status: 'red' | 'green';
	junctionName?: string;
	area?: string;
	approach?: string;
	signalName?: string;
}

interface TripHistoryItem {
	id: string;
	hospitalName: string;
	startedAt: string;
	endedAt?: string;
	status: 'active' | 'completed';
	distanceKm?: number;
	etaMin?: number;
}


interface BatteryManagerLike {
	level: number;
	addEventListener: (event: 'levelchange', listener: () => void) => void;
	removeEventListener: (event: 'levelchange', listener: () => void) => void;
}

function calculateBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
	const toRad = (d: number) => (d * Math.PI) / 180;
	const toDeg = (r: number) => (r * 180) / Math.PI;
	const dLon = toRad(lon2 - lon1);
	const y = Math.sin(dLon) * Math.cos(toRad(lat2));
	const x =
		Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
		Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
	const brng = toDeg(Math.atan2(y, x));
	return (brng + 360) % 360;
}

function pointToSegmentDistanceMeters(p: [number, number], a: [number, number], b: [number, number]): number {
	const latRad = ((a[0] + b[0]) / 2) * (Math.PI / 180);
	const dx = (b[1] - a[1]) * Math.cos(latRad) * 111320;
	const dy = (b[0] - a[0]) * 110540;
	const px = (p[1] - a[1]) * Math.cos(latRad) * 111320;
	const py = (p[0] - a[0]) * 110540;

	const l2 = dx * dx + dy * dy;
	if (l2 === 0) return Math.hypot(px, py);
	const t = Math.max(0, Math.min(1, (px * dx + py * dy) / l2));
	const projX = t * dx;
	const projY = t * dy;
	return Math.hypot(px - projX, py - projY);
}

function calculateCrossTrackDistanceMeters(p: [number, number], route: [number, number][]): number {
	if (!route || route.length < 2) return 0;
	let minDist = Infinity;
	for (let i = 0; i < route.length - 1; i++) {
		const dist = pointToSegmentDistanceMeters(p, route[i], route[i + 1]);
		if (dist < minDist) minDist = dist;
	}
	return minDist;
}

function toRad(deg: number): number {
	return deg * (Math.PI / 180);
}

function roundTo1(n: number): number {
	return Math.round(n * 10) / 10;
}

function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
	const earthRadiusKm = 6371;
	const dLat = toRad(lat2 - lat1);
	const dLon = toRad(lon2 - lon1);
	const a =
		Math.sin(dLat / 2) * Math.sin(dLat / 2) +
		Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
	const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
	return earthRadiusKm * c;
}

function getFallbackHospitals(lat: number, lng: number): NearbyHospital[] {
	return REGISTERED_HOSPITALS.map((h) => {
		const straightDist = calculateDistanceKm(lat, lng, h.latitude, h.longitude);
		const roadDist = roundTo1(straightDist * 1.25);
		return {
			id: h.id,
			name: h.name,
			address: h.address,
			latitude: h.latitude,
			longitude: h.longitude,
			distance: straightDist,
			straightLineDistanceKm: straightDist,
			roadDistanceKm: roadDist,
			roadDurationMin: Math.max(1, Math.round((roadDist / 35.0) * 60.0)),
			isVerified: h.isVerified,
			phone: h.phone,
			type: h.type,
			traumaLevel: h.traumaLevel,
			icuAvailable: h.icuAvailable,
			source: 'REGISTERED' as const,
		};
	}).sort((a, b) => a.distance - b.distance);
}

async function fetchNearbyHospitals(lat: number, lng: number): Promise<NearbyHospital[]> {
	try {
		const dynamicList = await discoverNearbyHospitals(lat, lng, { radiusKm: 30.0, limit: 500 });
		if (Array.isArray(dynamicList) && dynamicList.length > 0) {
			return dynamicList as any;
		}
	} catch (err) {
		console.warn('Dynamic hospital discovery error, falling back to cached seed:', err);
	}
	return getFallbackHospitals(lat, lng);
}
let cachedJunctions: any[] | null = DEFAULT_FALLBACK_JUNCTIONS;
let lastJunctionsFetchMs = 0;
let inFlightJunctionsPromise: Promise<any[]> | null = null;
const JUNCTIONS_CACHE_TTL_MS = 10 * 60 * 1000;

async function fetchNearbyTrafficSignals(lat: number, lng: number): Promise<TrafficSignal[]> {
	try {
		const now = Date.now();
		let junctionsData = cachedJunctions;

		if (!junctionsData || now - lastJunctionsFetchMs > JUNCTIONS_CACHE_TTL_MS) {
			if (!inFlightJunctionsPromise) {
				inFlightJunctionsPromise = junctionApi.list().finally(() => {
					inFlightJunctionsPromise = null;
				});
			}
			junctionsData = await inFlightJunctionsPromise;
			cachedJunctions = Array.isArray(junctionsData) ? junctionsData : [];
			lastJunctionsFetchMs = now;
		}
		const items: TrafficSignal[] = [];

		junctionsData.forEach((j) => {
			Object.entries(j.approaches || {}).forEach(([key, appr]: [string, any]) => {
				const aLat = Number(appr.latitude);
				const aLng = Number(appr.longitude);
				if (Number.isFinite(aLat) && Number.isFinite(aLng)) {
					items.push({
						id: `${(j as any)._id || j.id || j.junction_id}-${key}`,
						name: appr.signal_name || appr.signal_id || 'Traffic Signal',
						latitude: aLat,
						longitude: aLng,
						distance: calculateDistanceKm(lat, lng, aLat, aLng),
						status: 'red', // Default status unless we have real-time state
						junctionName: j.name || j.junction_id,
						area: j.area,
						approach: key.toUpperCase(),
						signalName: appr.signal_name || appr.signal_id,
					});
				}
			});
		});

		return items.sort((a, b) => a.distance - b.distance);
	} catch (error) {
		console.error("Failed to fetch junctions", error);
		return [];
	}
}

async function fetchEasiestRoute(
	originLat: number,
	originLng: number,
	destLat: number,
	destLng: number
): Promise<RouteResult | null> {
	try {
		const url = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson&steps=true`;
		const response = await fetch(url);
		if (response.ok) {
			const data = await response.json();
			const route = data?.routes?.[0];
			if (route && Array.isArray(route.geometry?.coordinates) && route.geometry.coordinates.length > 0) {
				const coordinates: [number, number][] = route.geometry.coordinates.map(
					(point: [number, number]) => [point[1], point[0]]
				);
				const steps: NavigationStep[] = [];
				if (route.legs && route.legs[0]?.steps) {
					route.legs[0].steps.forEach((s: any) => {
						const m = s.maneuver || {};
						const loc = m.location || [0, 0];
						const mType = m.type || 'turn';
						const mMod = m.modifier || '';
						const roadName = s.name || 'Main Road';
						let instruction = `Continue on ${roadName}`;
						if (mType === 'depart') instruction = `Depart on ${roadName}`;
						else if (mType === 'arrive') instruction = `Arrive at destination on ${roadName}`;
						else if (mMod) instruction = `Turn ${mMod} onto ${roadName}`;

						steps.push({
							instruction,
							type: mType,
							modifier: mMod,
							name: roadName,
							distanceMeters: Math.round(s.distance || 0),
							durationSeconds: Math.round(s.duration || 0),
							location: [loc[1], loc[0]],
						});
					});
				}

				return {
					coordinates,
					distanceKm: route.distance / 1000,
					durationMin: route.duration / 60,
					steps,
				};
			}
		}
	} catch (err) {
		console.error('[Route Fetch Error]', err);
	}

	const fallbackDistance = calculateDistanceKm(originLat, originLng, destLat, destLng);
	return {
		coordinates: [
			[originLat, originLng],
			[destLat, destLng],
		],
		distanceKm: Number(fallbackDistance.toFixed(2)),
		durationMin: Math.max(1, Math.round((fallbackDistance / 35) * 60)),
		steps: [],
	};
}

async function fetchRouteAlternatives(
	originLat: number,
	originLng: number,
	destLat: number,
	destLng: number
): Promise<RouteResult[]> {
	const collectedRoutes: RouteResult[] = [];

	// 1. Try Backend Intelligent Multi-Engine Routing (OSRM + TomTom evaluated concurrently)
	try {
		const res: any = await mapApi.getRoute(originLat, originLng, destLat, destLng);
		if (res && Array.isArray(res.coordinates) && res.coordinates.length > 1) {
			collectedRoutes.push({
				coordinates: res.coordinates as [number, number][],
				distanceKm: res.distanceKm,
				durationMin: res.durationMin,
				steps: res.steps || [],
			});

			// If backend returned alternative routes, include them
			if (Array.isArray(res.alternatives)) {
				for (const alt of res.alternatives) {
					if (Array.isArray(alt.coordinates) && alt.coordinates.length > 1) {
						collectedRoutes.push({
							coordinates: alt.coordinates as [number, number][],
							distanceKm: alt.distanceKm,
							durationMin: alt.durationMin,
							steps: alt.steps || [],
						});
					}
				}
			}
		}
	} catch (err) {
		console.warn('[Backend Route Fetch Error]:', err);
	}

	// 2. Query OSRM direct alternatives to ensure all local street connections are captured
	try {
		const url = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson&steps=true&alternatives=true`;
		const response = await fetch(url);

		if (response.ok) {
			const data = await response.json();
			const routes = Array.isArray(data?.routes) ? data.routes : [];
			for (const route of routes) {
				if (Array.isArray(route?.geometry?.coordinates) && route.geometry.coordinates.length > 1) {
					const distKm = Number((route.distance / 1000).toFixed(2));
					const isDuplicate = collectedRoutes.some((r) => Math.abs(r.distanceKm - distKm) < 0.05);
					if (!isDuplicate) {
						const coordinates: [number, number][] = route.geometry.coordinates.map(
							(point: [number, number]) => [point[1], point[0]]
						);
						const parsedSteps: NavigationStep[] = [];
						if (Array.isArray(route.legs)) {
							for (const leg of route.legs) {
								if (Array.isArray(leg.steps)) {
									for (const s of leg.steps) {
										const m = s.maneuver || {};
										const loc = m.location || [0, 0];
										const mType = m.type || 'turn';
										const mMod = m.modifier || '';
										const roadName = s.name || 'Road';
										let instruction = `Continue on ${roadName}`;
										if (mType === 'depart') instruction = `Depart on ${roadName}`;
										else if (mType === 'arrive') instruction = `Arrive at destination on ${roadName}`;
										else if (mMod) instruction = `Turn ${mMod} onto ${roadName}`;

										parsedSteps.push({
											instruction,
											type: mType,
											modifier: mMod,
											name: roadName,
											distanceMeters: Math.round(s.distance || 0),
											durationSeconds: Math.round(s.duration || 0),
											location: [loc[1], loc[0]],
										});
									}
								}
							}
						}
						collectedRoutes.push({
							coordinates,
							distanceKm: distKm,
							durationMin: Number((route.duration / 60).toFixed(1)),
							steps: parsedSteps,
						});
					}
				}
			}
		}
	} catch (err) {
		console.warn('[OSRM Direct Alternatives Warning]:', err);
	}

	if (collectedRoutes.length > 0) {
		// 3. CRITICAL: Strictly sort all candidate routes by SHORTEST physical road distance
		// This guarantees that Route 0 is always the absolute NEAREST PATH
		collectedRoutes.sort((a, b) => a.distanceKm - b.distanceKm);
		return collectedRoutes.slice(0, 3);
	}

	const fallback = await fetchEasiestRoute(originLat, originLng, destLat, destLng);
	return fallback ? [fallback] : [];
}

function calculateRouteTrafficMetrics(route: RouteResult, signals: TrafficSignal[]): RouteTrafficMetrics {
	if (route.coordinates.length === 0 || signals.length === 0) {
		return {
			nearbySignals: 0,
			redSignals: 0,
			greenSignals: 0,
			redDensityPerKm: 0,
			score: 0,
			level: 'low',
			hotspots: [],
		};
	}

	const sampleStep = Math.max(1, Math.floor(route.coordinates.length / 120));
	const sampledPath = route.coordinates.filter((_, idx) => idx % sampleStep === 0 || idx === route.coordinates.length - 1);

	let nearbySignals = 0;
	let redSignals = 0;
	let greenSignals = 0;
	const hotspotCandidates: Array<TrafficSignal & { routeDistanceKm: number }> = [];

	for (const signal of signals) {
		let minDistanceKm = Number.POSITIVE_INFINITY;
		for (const [lat, lng] of sampledPath) {
			const pointDistanceKm = calculateDistanceKm(signal.latitude, signal.longitude, lat, lng);
			if (pointDistanceKm < minDistanceKm) {
				minDistanceKm = pointDistanceKm;
			}
		}

		if (minDistanceKm <= 0.2) {
			nearbySignals += 1;
			if (signal.status === 'red') {
				redSignals += 1;
				hotspotCandidates.push({
					...signal,
					routeDistanceKm: minDistanceKm,
				});
			} else {
				greenSignals += 1;
			}
		}
	}

	const redDensityPerKm = redSignals / Math.max(0.5, route.distanceKm);
	const score = redSignals * 1.5 + greenSignals * 0.4 + redDensityPerKm * 2.5;

	let level: RouteTrafficMetrics['level'] = 'low';
	if (redSignals >= 7 || redDensityPerKm >= 1.2 || score >= 11) {
		level = 'high';
	} else if (redSignals >= 4 || redDensityPerKm >= 0.7 || score >= 6) {
		level = 'moderate';
	}

	const hotspots = hotspotCandidates
		.sort((a, b) => a.routeDistanceKm - b.routeDistanceKm)
		.slice(0, 8)
		.map((item) => ({
			id: item.id,
			name: item.name,
			latitude: item.latitude,
			longitude: item.longitude,
			distance: item.distance,
			status: item.status,
		}));

	return {
		nearbySignals,
		redSignals,
		greenSignals,
		redDensityPerKm,
		score,
		level,
		hotspots,
	};
}

function buildRouteCandidates(routes: RouteResult[], signals: TrafficSignal[]): RouteCandidate[] {
	return routes.map((route, idx) => ({
		...route,
		label: idx === 0 
			? `Nearest path (${route.distanceKm.toFixed(1)} km)` 
			: `Alternative route ${idx} (${route.distanceKm.toFixed(1)} km)`,
		traffic: calculateRouteTrafficMetrics(route, signals),
	}));
}

function getRecommendedRouteIndex(candidates: RouteCandidate[], activeIndex: number): number | null {
	if (candidates.length < 2) {
		return null;
	}

	const active = candidates[activeIndex];
	if (!active) {
		return null;
	}

	let bestIndex: number | null = null;
	let bestScore = Number.POSITIVE_INFINITY;

	candidates.forEach((candidate, idx) => {
		if (idx === activeIndex) {
			return;
		}

		const isSafer = candidate.traffic.score <= active.traffic.score - 1.8;
		const extraMinutes = candidate.durationMin - active.durationMin;
		const timeAcceptable = extraMinutes <= 7;

		if (!isSafer || !timeAcceptable) {
			return;
		}

		const candidateScore = candidate.traffic.score + Math.max(0, extraMinutes) * 0.35;
		if (candidateScore < bestScore) {
			bestScore = candidateScore;
			bestIndex = idx;
		}
	});

	return bestIndex;
}

const DriverDashboard: React.FC = () => {
	const { user, logout } = useAuth();
	const { toast } = useToast();
	const [currentPosition, setCurrentPosition] = useState<[number, number] | null>(null);
	const [nearbyCenter, setNearbyCenter] = useState<[number, number]>(DEFAULT_CENTER);
	const [isLocating, setIsLocating] = useState(false);
	const [isLocatingManual, setIsLocatingManual] = useState(false);
	const [mapRecenterNonce, setMapRecenterNonce] = useState(0);
	const [locationMessage, setLocationMessage] = useState<string>('Detecting your location...');
	const [hospitals, setHospitals] = useState<NearbyHospital[]>(() => getFallbackHospitals(DEFAULT_CENTER[0], DEFAULT_CENTER[1]));
	const [isLoadingHospitals, setIsLoadingHospitals] = useState(false);
	const [hospitalMessage, setHospitalMessage] = useState<string>('Showing all nearest hospitals');
	const [hospitalSearch, setHospitalSearch] = useState<string>('');
	const [searchRadiusKm, setSearchRadiusKm] = useState<number | 'all'>('all');
	const [hospitalTypeFilter, setHospitalTypeFilter] = useState<string>('ALL');
	const [sortMode, setSortMode] = useState<'road' | 'straight' | 'name'>('road');
	const [visibleHospitalCount, setVisibleHospitalCount] = useState<number>(50);
	const [isNavHudMinimized, setIsNavHudMinimized] = useState<boolean>(false);
	const [isSetLocationMode, setIsSetLocationMode] = useState<boolean>(false);
	const [trafficRerouteOffer, setTrafficRerouteOffer] = useState<{
		fromRoute: string;
		toRoute: string;
		timeSavedMin: number;
		congestionDelayMin: number;
		message: string;
		candidateIndex: number;
	} | null>(null);

	const filteredHospitals = useMemo(() => {
		let list = [...hospitals];

		// 1. Keyword search
		if (hospitalSearch.trim()) {
			const q = hospitalSearch.toLowerCase();
			list = list.filter(
				(h) => h.name.toLowerCase().includes(q) || h.address.toLowerCase().includes(q)
			);
		}

		// 2. Radius filter
		if (searchRadiusKm !== 'all') {
			list = list.filter((h) => h.distance <= searchRadiusKm);
		}

		// 3. Hospital type filter
		if (hospitalTypeFilter !== 'ALL') {
			list = list.filter((h) => {
				const t = (h.type || '').toLowerCase();
				if (hospitalTypeFilter === 'MULTI_SPECIALTY' || hospitalTypeFilter === 'SUPER_SPECIALTY') {
					return t.includes('multi') || t.includes('special') || t.includes('trauma') || t.includes('cardiac') || t.includes('apollo') || t.includes('manipal');
				}
				if (hospitalTypeFilter === 'GOVT') {
					return t.includes('govt') || t.includes('government') || t.includes('district') || t.includes('civil') || t.includes('esi') || t.includes('public');
				}
				if (hospitalTypeFilter === 'PRIVATE') {
					return t.includes('private');
				}
				if (hospitalTypeFilter === 'CLINIC') {
					return t.includes('clinic') || t.includes('practice') || t.includes('centre') || t.includes('center') || t.includes('doctor');
				}
				return true;
			});
		}

		// 4. Sort mode
		if (sortMode === 'straight') {
			list.sort((a, b) => a.distance - b.distance);
		} else if (sortMode === 'name') {
			list.sort((a, b) => a.name.localeCompare(b.name));
		} else {
			// Road distance sort
			list.sort((a, b) => {
				const rA = a.roadDistanceKm ?? (a.distance * 1.25);
				const rB = b.roadDistanceKm ?? (b.distance * 1.25);
				return rA - rB;
			});
		}

		return list;
	}, [hospitals, hospitalSearch, searchRadiusKm, hospitalTypeFilter, sortMode]);
	const [trafficSignals, setTrafficSignals] = useState<TrafficSignal[]>([]);
	const [dashboardJunctions, setDashboardJunctions] = useState<any[]>(DEFAULT_FALLBACK_JUNCTIONS);

	useEffect(() => {
		junctionApi.list().then((list) => {
			if (Array.isArray(list) && list.length > 0) {
				setDashboardJunctions(list);
			}
		}).catch((err) => console.debug('Failed to fetch dashboard junctions:', err));
	}, []);
	const [isLoadingSignals, setIsLoadingSignals] = useState(false);
	const [isRefreshingMap, setIsRefreshingMap] = useState(false);
	const [refreshNonce, setRefreshNonce] = useState(0);
	const [selectedHospitalId, setSelectedHospitalId] = useState<string | null>(null);
	const selectedHospital = useMemo(
		() => hospitals.find((hospital) => hospital.id === selectedHospitalId) || null,
		[hospitals, selectedHospitalId]
	);
	const [routeCoordinates, setRouteCoordinates] = useState<[number, number][]>([]);
	const [routeInfo, setRouteInfo] = useState<{ distanceKm: number; durationMin: number } | null>(null);
	const [routeCandidates, setRouteCandidates] = useState<RouteCandidate[]>([]);
	const [activeRouteIndex, setActiveRouteIndex] = useState(0);
	const [isLoadingRoute, setIsLoadingRoute] = useState(false);
	const [routeMessage, setRouteMessage] = useState('Click a hospital to show easiest path.');
	const [isStartingTrip, setIsStartingTrip] = useState(false);
	const [startedHospitalId, setStartedHospitalId] = useState<string | null>(null);
	const [activeTripId, setActiveTripId] = useState<string | null>(null);
	const [isEmergencyTriggering, setIsEmergencyTriggering] = useState(false);
	const [isEmergencyClearing, setIsEmergencyClearing] = useState(false);
	const [emergencyHardwareStatus, setEmergencyHardwareStatus] = useState<'IDLE' | 'WAITING_ACK' | 'PRIORITY_GRANTED' | 'NOT_RESPONDING'>('IDLE');
	const [routeSwitchMeta, setRouteSwitchMeta] = useState<RouteSwitchMeta>({ count: 0 });
	const [tripHistory, setTripHistory] = useState<TripHistoryItem[]>([]);
	const [activeSteps, setActiveSteps] = useState<NavigationStep[]>([]);
	const [activeManeuverIndex, setActiveManeuverIndex] = useState<number>(0);
	const [isSimulatingDrive, setIsSimulatingDrive] = useState<boolean>(false);
	const simIntervalRef = useRef<NodeJS.Timeout | null>(null);
	const simWaypointsRef = useRef<Array<{ lat: number; lng: number; bearing: number }>>([]);
	const simStepIdxRef = useRef<number>(0);
	const spokenManeuverMilestonesRef = useRef<Set<string>>(new Set());
	const [tripStartPos, setTripStartPos] = useState<[number, number] | null>(null);
	const [tripStartedAtMs, setTripStartedAtMs] = useState<number | null>(null);

	// Misuse & Violation Monitoring States
		const [corridorProgress, setCorridorProgress] = useState<CorridorProgress | null>(null);
	const [conflictAlert, setConflictAlert] = useState<ConflictAlert | null>(null);
	const [originalRouteCoordinates, setOriginalRouteCoordinates] = useState<[number, number][]>([]);
	const [autoRerouteNotification, setAutoRerouteNotification] = useState<any>(null);
	const lastPreemptJunctionRef = useRef<string | null>(null);

	const [deviationWarning, setDeviationWarning] = useState<{
		alertType: string;
		severity: string;
		message: string;
		incidentId?: string;
		deviationKm?: number;
	} | null>(null);

	const [showExplanationModal, setShowExplanationModal] = useState(false);
	const [explanationCategory, setExplanationCategory] = useState('ROAD_BLOCKED');
	const [explanationText, setExplanationText] = useState('');
	const [isSubmittingExplanation, setIsSubmittingExplanation] = useState(false);

	const [showChangeHospitalModal, setShowChangeHospitalModal] = useState(false);
	const [newHospitalId, setNewHospitalId] = useState('');
	const [changeHospitalReason, setChangeHospitalReason] = useState('');
	const [isRequestingHospitalChange, setIsRequestingHospitalChange] = useState(false);

	const [driverProfile, setDriverProfile] = useState<{ id?: string; name?: string; driverId?: string; mobileNumber?: string; status?: string } | null>(null);
	const [ambulanceInfo, setAmbulanceInfo] = useState<{ ambulanceId?: string; vehicleNumber?: string; vehicleType?: string; status?: string } | null>(null);
	const [assignedMedicalOfficer, setAssignedMedicalOfficer] = useState<{ id?: string; name?: string; email?: string; phone?: string; hospitalName?: string } | null>(null);
	const [copiedTripId, setCopiedTripId] = useState(false);
	const [isMonitorExpanded, setIsMonitorExpanded] = useState(true);
	const [tripMonitorState, setTripMonitorState] = useState<{
		tripId: string | null;
		requestSent: boolean;
		responseReceived: boolean;
		gpsSynced: boolean;
		hospitalVerified: boolean;
		medicalOfficerLinked: boolean;
		routeVerified: boolean;
		dbStatus: string;
		lastPingTime: string | null;
		pingCount: number;
	}>({
		tripId: null,
		requestSent: false,
		responseReceived: false,
		gpsSynced: false,
		hospitalVerified: false,
		medicalOfficerLinked: false,
		routeVerified: false,
		dbStatus: 'STANDBY',
		lastPingTime: null,
		pingCount: 0,
	});
	const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
	const [bearing, setBearing] = useState<number>(0);
	const [currentSpeedKmh, setCurrentSpeedKmh] = useState<number>(0);
	const [followMode, setFollowMode] = useState<boolean>(true);
	const [voiceMuted, setVoiceMuted] = useState<boolean>(false);
	const [isRerouting, setIsRerouting] = useState<boolean>(false);
	const [rerouteMessage, setRerouteMessage] = useState<string | null>(null);
	const [hasArrived, setHasArrived] = useState<boolean>(false);
	const [arrivalModalData, setArrivalModalData] = useState<any | null>(null);
	const consecutiveDeviationsRef = useRef<number>(0);
	const arrivalChecksRef = useRef<number>(0);
	const lastRerouteTimeRef = useRef<number>(0);
	const isReroutingRef = useRef<boolean>(false);
	const [signalType, setSignalType] = useState<string>('unknown');
	const [gpsAccuracyM, setGpsAccuracyM] = useState<number | null>(null);
	const [lastGpsUpdateMs, setLastGpsUpdateMs] = useState<number | null>(null);
	const lastGpsUpdateMsRef = useRef<number | null>(null);
	const lastNearbyCenterRef = useRef<[number, number] | null>(null);
	const activeTripIdRef = useRef<string | null>(null);
	const selectedHospitalRef = useRef<NearbyHospital | null>(null);
	const routeCoordinatesRef = useRef<[number, number][]>([]);
	const watchIdRef = useRef<number | null>(null);
	const latestPositionRef = useRef<[number, number] | null>(null);
	const lastSpokenAlertRef = useRef<{ text: string; at: number } | null>(null);

	const speakDriverAlert = (text: string) => {
		if (voiceMuted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
			return;
		}

		const now = Date.now();
		if (lastSpokenAlertRef.current && lastSpokenAlertRef.current.text === text && now - lastSpokenAlertRef.current.at < 8000) {
			return;
		}

		const utterance = new SpeechSynthesisUtterance(text);
		utterance.rate = 1.02;
		utterance.pitch = 1.0;
		utterance.volume = 1.0;
		window.speechSynthesis.cancel();
		window.speechSynthesis.speak(utterance);
		lastSpokenAlertRef.current = { text, at: now };
	};


	// Real-time Event Hub Subscription
	useEffect(() => {
		const unsubArrival = realtimeService.subscribe('ambulance:destination_reached', (data: any) => {
			if (data && (!activeTripId || data.tripId === activeTripId)) {
				setHasArrived(true);
				setArrivalModalData({
					hospitalName: data.hospitalName || 'Destination Hospital',
					completedAt: data.arrivedAt ? new Date(data.arrivedAt).toLocaleTimeString() : new Date().toLocaleTimeString(),
					distanceKm: data.totalDistanceKm,
				});
				speakDriverAlert(`Destination reached. Arrived at ${data.hospitalName || 'hospital'}.`);
			}
		});

		const unsubCorridor = realtimeService.subscribe('junction:green_corridor_activated', (data: any) => {
			if (data && (!activeTripId || data.tripId === activeTripId)) {
				toast({
					title: 'Green Corridor Active',
					description: `Signal priority cleared at ${data.junctionName || 'approaching intersection'}.`,
				});
				speakDriverAlert(`Green corridor priority cleared at junction.`);
			}
		});

		const unsubCorridorPriority = realtimeService.subscribe('corridor:priority_updated', (data: any) => {
			if (data && (!activeTripId || data.tripId === activeTripId)) {
				setCorridorProgress(data);
				if (data.priorityStatus === 'PRIORITY_ACTIVE' && data.distanceToNextJunctionM <= (data.preemptionThresholdM || 500)) {
					if (lastPreemptJunctionRef.current !== data.currentJunctionId) {
						lastPreemptJunctionRef.current = data.currentJunctionId;
						speakDriverAlert(`Signal preemption active at ${data.currentJunctionName}. ${data.approachDirection} approach green.`);
					}
				}
			}
		});

		const unsubJunctionCleared = realtimeService.subscribe('corridor:junction_cleared', (data: any) => {
			if (data && (!activeTripId || data.tripId === activeTripId)) {
				toast({
					title: 'Junction Cleared',
					description: `${data.clearedJunctionName || 'Intersection'} passed. Normal traffic cycle restored.`,
				});
				speakDriverAlert(`${data.clearedJunctionName || 'Intersection'} cleared. Moving to next corridor target.`);
			}
		});

		const unsubAutoReroute = realtimeService.subscribe('automatic_route_changed', (data: any) => {
			if (data && (!activeTripId || data.tripId === activeTripId)) {
				if (data.newRouteCoordinates && data.newRouteCoordinates.length > 1) {
					setRouteCoordinates(data.newRouteCoordinates);
				}
				if (data.originalRouteCoordinates && data.originalRouteCoordinates.length > 1) {
					setOriginalRouteCoordinates(data.originalRouteCoordinates);
				}
				setAutoRerouteNotification(data);
				speakDriverAlert(`Automatic route change activated. Conflicting movement at ${data.conflictJunctionName}. Alternative route active: +${data.additionalDistanceKm} kilometers.`);
			}
		});

		const unsubConflict = realtimeService.subscribe('corridor:conflict_detected', (data: any) => {
			if (data) {
				setConflictAlert(data);
				speakDriverAlert(`Traffic conflict detected at intersection.`);
			}
		});

		const unsubRouteRecalc = realtimeService.subscribe('corridor:route_recalculated', (data: any) => {
			if (data && (!activeTripId || data.tripId === activeTripId)) {
				toast({
					title: 'Corridor Route Updated',
					description: `Junction sequence refreshed with ${data.newJunctionsCount} intersections.`,
				});
			}
		});

		const unsubDeviation = realtimeService.subscribe('ambulance:route_deviation', (data: any) => {
			if (data && (!activeTripId || data.tripId === activeTripId)) {
				setDeviationWarning(data);
				speakDriverAlert(`Caution: Route deviation detected. ${data.message || ''}`);
			}
		});

		const unsubDiversion = realtimeService.subscribe('ambulance:unauthorized_destination', (data: any) => {
			if (data && (!activeTripId || data.tripId === activeTripId)) {
				setDeviationWarning(data);
				speakDriverAlert(`Warning: Approaching unauthorized destination.`);
			}
		});

		const unsubStop = realtimeService.subscribe('ambulance:unexpected_stop', (data: any) => {
			if (data && (!activeTripId || data.tripId === activeTripId)) {
				setDeviationWarning(data);
			}
		});

		const unsubChangeApprove = realtimeService.subscribe('ambulance:destination_change_approved', (data: any) => {
			if (data && (!activeTripId || data.tripId === activeTripId)) {
				setDeviationWarning(null);
				toast({
					title: 'Destination Change Approved',
					description: `Medical Officer authorized routing to ${data.hospitalName || 'new hospital'}.`,
				});
				speakDriverAlert(`Destination change approved.`);
			}
		});

		const unsubChangeReject = realtimeService.subscribe('ambulance:destination_change_rejected', (data: any) => {
			if (data && (!activeTripId || data.tripId === activeTripId)) {
				toast({
					title: 'Destination Change Rejected',
					description: data.notes || 'Medical Officer rejected hospital change.',
					variant: 'destructive',
				});
			}
		});

		return () => {
			unsubArrival();
			unsubCorridor();
			unsubCorridorPriority();
			unsubJunctionCleared();
			unsubAutoReroute();
			unsubConflict();
			unsubRouteRecalc();
			unsubDeviation();
			unsubDiversion();
			unsubStop();
			unsubChangeApprove();
			unsubChangeReject();
		};
	}, [activeTripId]);

	// Accurate Turn-by-Turn Maneuver Tracker (Never gets stuck, counts down smoothly)
	const currentManeuver = useMemo(() => {
		if (!activeSteps || activeSteps.length === 0 || !currentPosition) return null;
		const idx = Math.min(activeManeuverIndex, activeSteps.length - 1);
		const s = activeSteps[idx];
		if (!s) return null;

		const distM = Math.round(
			calculateDistanceKm(currentPosition[0], currentPosition[1], s.location[0], s.location[1]) * 1000
		);

		return {
			...s,
			distanceMeters: distM,
			stepIndex: idx,
			totalSteps: activeSteps.length,
		};
	}, [activeSteps, currentPosition, activeManeuverIndex]);

	// Next-after-next maneuver preview for high-confidence driving
	const nextManeuver = useMemo(() => {
		if (!activeSteps || activeManeuverIndex + 1 >= activeSteps.length) return null;
		return activeSteps[activeManeuverIndex + 1];
	}, [activeSteps, activeManeuverIndex]);

	// Automatically advance active maneuver as ambulance makes turns
	useEffect(() => {
		if (!activeSteps || activeSteps.length === 0 || !currentPosition) return;
		const curIdx = activeManeuverIndex;
		if (curIdx >= activeSteps.length - 1) return;

		const curStep = activeSteps[curIdx];
		const distToCurrentM = calculateDistanceKm(currentPosition[0], currentPosition[1], curStep.location[0], curStep.location[1]) * 1000;

		// If within 22 meters of the turn point, or closer to the next step, advance
		const nextStep = activeSteps[curIdx + 1];
		if (nextStep) {
			const distToNextM = calculateDistanceKm(currentPosition[0], currentPosition[1], nextStep.location[0], nextStep.location[1]) * 1000;
			if (distToCurrentM <= 22 || distToNextM < distToCurrentM - 18) {
				setActiveManeuverIndex(curIdx + 1);
			}
		}
	}, [currentPosition, activeSteps, activeManeuverIndex]);

	// Confident & Timely Voice Guidance Prompts (Like Google Maps / Waze)
	useEffect(() => {
		if (!activeTripId || !currentManeuver || voiceMuted) return;

		const stepIdx = currentManeuver.stepIndex;
	const distM = currentManeuver.distanceMeters;
		const isDestination = currentManeuver.type === 'arrive' || stepIdx === (activeSteps?.length || 1) - 1;

		// 1. Destination arrival voice prompt (< 25m)
		if (isDestination && distM <= 25) {
			const key = `arrive_final_${stepIdx}`;
			if (!spokenManeuverMilestonesRef.current.has(key)) {
				spokenManeuverMilestonesRef.current.add(key);
				speakDriverAlert(`You have arrived at your destination: ${selectedHospital?.name || 'hospital'}. Emergency intake alerted.`);
			}
			return;
		}

		// 2. Destination approach prompt (60m - 90m)
		if (isDestination && distM <= 90 && distM > 30) {
			const key = `dest_approach_${stepIdx}`;
			if (!spokenManeuverMilestonesRef.current.has(key)) {
				spokenManeuverMilestonesRef.current.add(key);
				speakDriverAlert(`Approaching destination on your side: ${selectedHospital?.name || 'hospital'}.`);
			}
			return;
		}

		// 3. Turn approach alert (80m - 150m)
		if (!isDestination && distM <= 150 && distM >= 70) {
			const key = `approach_${stepIdx}`;
			if (!spokenManeuverMilestonesRef.current.has(key)) {
				spokenManeuverMilestonesRef.current.add(key);
				const roundedDist = Math.round(distM / 10) * 10;
				speakDriverAlert(`In ${roundedDist} meters, ${currentManeuver.instruction}.`);
			}
		}

		// 4. Immediate turn prompt (15m - 35m)
		if (!isDestination && distM <= 35 && distM >= 10) {
			const key = `turn_${stepIdx}`;
			if (!spokenManeuverMilestonesRef.current.has(key)) {
				spokenManeuverMilestonesRef.current.add(key);
				speakDriverAlert(`${currentManeuver.instruction}.`);
			}
		}
	}, [activeTripId, currentManeuver, voiceMuted, selectedHospital, activeSteps]);

	// Calculate real-time distance travelled
	const distanceTravelledKm = useMemo(() => {
		if (!tripStartPos || !currentPosition) return 0;
		return Number(calculateDistanceKm(tripStartPos[0], tripStartPos[1], currentPosition[0], currentPosition[1]).toFixed(1));
	}, [tripStartPos, currentPosition]);
	useEffect(() => {
		let mounted = true;
		const loadDriverDetails = async () => {
			try {
				const data = await driverApi.getProfile();
				if (!mounted) return;
				if (data?.driver) setDriverProfile(data.driver);
				if (data?.ambulance) setAmbulanceInfo(data.ambulance);
				// Driver dashboard starts with NO hospital automatically selected.
				// Driver explicitly selects hospital from the list.
				localStorage.removeItem('activeTripId');
			} catch (err) {
				console.warn('[DriverDashboard] Could not fetch driver profile:', err);
			}
		};
		void loadDriverDetails();
		return () => { mounted = false; };
	}, []);

	// Senior Geospatial Geolocation Engine (Zero rapid re-fetching, 100% real GPS)
	const handleProcessGpsFix = useCallback((lat: number, lng: number, accuracyM: number | null, speedMps: number | null, sourceLabel: string) => {
		if (!isValidCoordinate(lat, lng)) {
			console.warn('[Geolocation Error] Rejected invalid coordinates:', lat, lng);
			return;
		}

		const nextPosition: [number, number] = [lat, lng];
		const prevPos = latestPositionRef.current;
		const now = Date.now();

		// Calculate bearing and speed
		if (prevPos) {
			const distMeters = calculateDistanceKm(prevPos[0], prevPos[1], nextPosition[0], nextPosition[1]) * 1000;
			if (distMeters > 1.8) {
				const newBearing = calculateBearing(prevPos[0], prevPos[1], nextPosition[0], nextPosition[1]);
				setBearing(Math.round(newBearing));
			}

			if (typeof speedMps === 'number' && speedMps > 0) {
				setCurrentSpeedKmh(Math.round(speedMps * 3.6));
			} else if (lastGpsUpdateMsRef.current) {
				const deltaHours = (now - lastGpsUpdateMsRef.current) / 3600000;
				if (deltaHours > 0) {
					const distKm = distMeters / 1000;
					const calcSpeed = Math.round(distKm / deltaHours);
					if (calcSpeed < 140) setCurrentSpeedKmh(calcSpeed);
				}
			}
		}

		latestPositionRef.current = nextPosition;
		lastGpsUpdateMsRef.current = now;
		setCurrentPosition(nextPosition);

		// ONLY update nearbyCenter when moving > 400m or on first fix (Stops hospital API re-query storm!)
		if (!lastNearbyCenterRef.current) {
			lastNearbyCenterRef.current = nextPosition;
			setNearbyCenter(nextPosition);
		} else {
			const distFromLastCenterKm = calculateDistanceKm(
				lastNearbyCenterRef.current[0],
				lastNearbyCenterRef.current[1],
				nextPosition[0],
				nextPosition[1]
			);
			if (distFromLastCenterKm >= 10.0) { // Only re-query regional hospital list if moved > 10 km
				lastNearbyCenterRef.current = nextPosition;
				setNearbyCenter(nextPosition);
			}
		}

		if (accuracyM !== null) setGpsAccuracyM(accuracyM);
		setLastGpsUpdateMs(now);
		setLocationMessage(`Connected (${sourceLabel})`);
		setIsLocating(false);

		// Active Navigation Logic: Arrival Detection & Automatic Rerouting
		const currentTripId = activeTripIdRef.current;
		const currentHospital = selectedHospitalRef.current;
		const currentRoute = routeCoordinatesRef.current;

		if (currentTripId && currentHospital) {
			const distToHospitalM = calculateDistanceKm(nextPosition[0], nextPosition[1], currentHospital.latitude, currentHospital.longitude) * 1000;
			const arrivalThresholdM = Math.max(50, (accuracyM || 15) + 25);

			if (distToHospitalM <= arrivalThresholdM) {
				arrivalChecksRef.current += 1;
				if (arrivalChecksRef.current >= 2) {
					arrivalChecksRef.current = 0;
					void triggerDestinationArrival(currentHospital);
					return;
				}
			} else {
				arrivalChecksRef.current = 0;
			}

			const updatedDistKm = Number((distToHospitalM / 1000).toFixed(2));
			const updatedEtaMin = Math.max(1, Math.round((updatedDistKm / 35) * 60));
			setRouteInfo({ distanceKm: updatedDistKm, durationMin: updatedEtaMin });

			if (currentRoute && currentRoute.length > 1) {
				const crossTrackM = calculateCrossTrackDistanceMeters(nextPosition, currentRoute);
				const deviationThresholdM = Math.max(70, (accuracyM || 20) + 35);

			if (crossTrackM > deviationThresholdM) {
					consecutiveDeviationsRef.current += 1;
					if (consecutiveDeviationsRef.current >= 2) {
						consecutiveDeviationsRef.current = 0;
						if (!isReroutingRef.current && (now - lastRerouteTimeRef.current > 8000)) {
							void triggerAutomaticReroute(nextPosition, currentHospital);
						}
					}
				} else {
					consecutiveDeviationsRef.current = 0;
				}
			}
		}
	}, []);

	// React Geolocation Hook Subscription
	const {
		location: gpsLocation,
		accuracyM: hookAccuracyM,
		heading: hookHeading,
		speedKmh: hookSpeedKmh,
		isLoading: isGpsLoading,
		error: gpsError,
		isAccuracyLow,
		refresh: refreshGpsLocation,
	} = useCurrentLocation({ autoWatch: true, lowAccuracyThresholdM: 100 });

	// Sync verified GPS fixes to the navigation engine
	useEffect(() => {
		if (gpsLocation && isValidCoordinate(gpsLocation[0], gpsLocation[1])) {
			handleProcessGpsFix(
				gpsLocation[0],
				gpsLocation[1],
				hookAccuracyM,
				hookSpeedKmh ? hookSpeedKmh / 3.6 : null,
				isAccuracyLow ? `GPS (±${Math.round(hookAccuracyM || 0)}m)` : 'High-Accuracy GPS'
			);
		}
	}, [gpsLocation, hookAccuracyM, hookSpeedKmh, isAccuracyLow, handleProcessGpsFix]);

	// Synchronize location status messages and loading state
	useEffect(() => {
		if (currentPosition) {
			setIsLocating(false);
			if (isAccuracyLow) {
				setLocationMessage(`GPS Connected (±${Math.round(hookAccuracyM || gpsAccuracyM || 0)}m)`);
			} else {
				setLocationMessage(`High-Accuracy GPS (±${Math.round(hookAccuracyM || gpsAccuracyM || 5)}m)`);
			}
		} else if (isGpsLoading) {
			setIsLocating(true);
			setLocationMessage('Acquiring high-accuracy satellite GPS fix...');
		} else if (gpsError) {
			setIsLocating(false);
			setLocationMessage(gpsError.message);
		} else {
			setIsLocating(false);
			setLocationMessage('GPS Ready (Searching for signal)');
		}
	}, [currentPosition, isGpsLoading, gpsError, isAccuracyLow, hookAccuracyM, gpsAccuracyM]);

	const detectCurrentLocation = useCallback(async (_forcePrompt = false) => {
		setIsLocatingManual(true);
		// Re-center map immediately to currently known fix or user location
		setMapRecenterNonce((prev) => prev + 1);

		try {
			// Fast path: if live GPS fix or currentPosition is already available, center immediately!
			const knownFix = gpsLocation || currentPosition;
			if (knownFix && isValidCoordinate(knownFix[0], knownFix[1])) {
				handleProcessGpsFix(knownFix[0], knownFix[1], hookAccuracyM, null, 'Direct GPS Fix');
				setMapRecenterNonce((prev) => prev + 1);
				toast({
					title: 'Location Centered',
					description: `Latitude: ${knownFix[0].toFixed(5)}, Longitude: ${knownFix[1].toFixed(5)} (±${Math.round(hookAccuracyM || gpsAccuracyM || 5)}m)`,
				});
				setIsLocatingManual(false);
				return;
			}

			setLocationMessage('Acquiring high-accuracy satellite GPS fix...');
			const coords = await refreshGpsLocation();
			if (coords && isValidCoordinate(coords[0], coords[1])) {
				handleProcessGpsFix(coords[0], coords[1], hookAccuracyM, null, 'Direct GPS Fix');
				setMapRecenterNonce((prev) => prev + 1);
				toast({
					title: 'Location Acquired',
					description: `Latitude: ${coords[0].toFixed(5)}, Longitude: ${coords[1].toFixed(5)} (±${Math.round(hookAccuracyM || 0)}m)`,
				});
			} else if (gpsError) {
				toast({
					title: 'GPS Fix Notice',
					description: gpsError.message,
					variant: 'destructive',
				});
			}
		} finally {
			setTimeout(() => {
				setIsLocatingManual(false);
			}, 300);
		}
	}, [gpsLocation, currentPosition, refreshGpsLocation, hookAccuracyM, gpsAccuracyM, gpsError, handleProcessGpsFix, toast]);
	const handleSetLocationOnMap = (coords: [number, number]) => {
		handleProcessGpsFix(coords[0], coords[1], 5, null, 'Pinned on Map');
		setIsSetLocationMode(false);
		toast({
			title: 'Ambulance Position Set',
			description: `Location set to ${coords[0].toFixed(4)}, ${coords[1].toFixed(4)}`,
		});
		speakDriverAlert('Ambulance location updated.');
	};

	const handleJumpPreset = (coords: [number, number], label: string) => {
		lastNearbyCenterRef.current = coords;
		setNearbyCenter(coords);
		handleProcessGpsFix(coords[0], coords[1], 15, null, label);
		toast({
			title: 'Ambulance Relocated',
			description: `Ambulance moved to ${label}`,
		});
		speakDriverAlert(`Ambulance moved to ${label}`);
	};

	useEffect(() => {
		const nav = navigator as Navigator & {
			connection?: { effectiveType?: string; addEventListener?: (name: string, cb: () => void) => void; removeEventListener?: (name: string, cb: () => void) => void };
		};

		const updateSignal = () => {
			setSignalType(nav.connection?.effectiveType || 'unknown');
		};

		updateSignal();
		nav.connection?.addEventListener?.('change', updateSignal);

		return () => {
			nav.connection?.removeEventListener?.('change', updateSignal);
		};
	}, []);

	useEffect(() => {
		const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
		let mounted = true;
		let batteryManager: BatteryManagerLike | null = null;

		const bindBattery = async () => {
			if (!nav.getBattery) {
				return;
			}

			try {
				batteryManager = await nav.getBattery();
				if (!mounted || !batteryManager) {
					return;
				}

				const updateLevel = () => {
					setBatteryLevel(Math.round(batteryManager!.level * 100));
				};

				updateLevel();
				batteryManager.addEventListener('levelchange', updateLevel);

				return () => {
					batteryManager?.removeEventListener('levelchange', updateLevel);
				};
			} catch {
				// Battery API may be unavailable on some browsers/devices.
			}
		};

		let cleanup: (() => void) | void;
		void bindBattery().then((cb) => {
			cleanup = cb;
		});

		return () => {
			mounted = false;
			if (cleanup) {
				cleanup();
			}
		};
	}, []);

	useEffect(() => {
		latestPositionRef.current = currentPosition;
	}, [currentPosition]);

	useEffect(() => {
		activeTripIdRef.current = activeTripId;
	}, [activeTripId]);

	useEffect(() => {
		selectedHospitalRef.current = selectedHospital;
	}, [selectedHospital]);

	useEffect(() => {
		routeCoordinatesRef.current = routeCoordinates;
	}, [routeCoordinates]);

	useEffect(() => {
		if (currentPosition) {
			setHospitals((prev) =>
				prev.map((h) => {
					const straight = calculateDistanceKm(currentPosition[0], currentPosition[1], h.latitude, h.longitude);
					const road = roundTo1(straight * 1.25);
					return {
						...h,
						distance: straight,
						straightLineDistanceKm: straight,
						roadDistanceKm: road,
						roadDurationMin: Math.max(1, Math.round((road / 35.0) * 60.0)),
					};
				}).sort((a, b) => a.distance - b.distance)
			);
		}
	}, [currentPosition]);

	const mapCenter = currentPosition ?? DEFAULT_CENTER;
	const nearestHospital = hospitals[0];
	const gpsAgeSec = lastGpsUpdateMs ? Math.max(0, Math.round((Date.now() - lastGpsUpdateMs) / 1000)) : null;
	const activeRouteCandidate = routeCandidates[activeRouteIndex] || null;
	const recommendedRouteIndex = useMemo(
		() => getRecommendedRouteIndex(routeCandidates, activeRouteIndex),
		[routeCandidates, activeRouteIndex]
	);
	const recommendedRouteCandidate = recommendedRouteIndex !== null ? routeCandidates[recommendedRouteIndex] : null;
	const trafficHotspots = activeRouteCandidate?.traffic.hotspots || [];

	const triggerDestinationArrival = async (hospital: NearbyHospital) => {
		if (!activeTripId) return;
		const tId = activeTripId;
		console.log('[Destination Reached] Ambulance arrived at hospital:', hospital.name);

		setHasArrived(true);
		setArrivalModalData({
			hospitalName: hospital.name,
			hospitalAddress: hospital.address,
			completedAt: new Date().toLocaleTimeString(),
			distanceKm: routeInfo?.distanceKm,
			durationMin: routeInfo?.durationMin,
		});

		speakDriverAlert(`Destination reached. Ambulance has arrived at ${hospital.name}. Trauma intake ready.`);

		try {
			await tripApi.endTrip(tId);
		} catch (err) {
			console.warn('[Arrival End Trip]', err);
		} finally {
			const endedAt = new Date().toISOString();
			setTripHistory((prev) =>
				prev.map((item) =>
					item.id === tId ? { ...item, status: 'completed' as const, endedAt } : item
				)
			);
			setActiveTripId(null);
			setStartedHospitalId(null);
			setCorridorProgress(null);
			setConflictAlert(null);
			lastPreemptJunctionRef.current = null;
			localStorage.removeItem('activeTripId');
			setTripMonitorState((prev) => ({
				...prev,
				dbStatus: 'COMPLETED',
			}));
			toast({
				title: 'Destination Reached',
				description: `Ambulance has arrived at ${hospital.name}. Emergency team alerted.`,
			});
		}
	};

	const triggerAutomaticReroute = async (currPos: [number, number], hospital: NearbyHospital) => {
		isReroutingRef.current = true;
		lastRerouteTimeRef.current = Date.now();
		setIsRerouting(true);
		setRerouteMessage('Route changed. Finding a new route...');
		toast({
			title: 'Route Changed',
			description: 'Ambulance deviated from corridor. Calculating new road route...',
		});
		speakDriverAlert('Route changed. Recalculating easiest path to hospital.');

		try {
			const routes = await fetchRouteAlternatives(
				currPos[0],
				currPos[1],
				hospital.latitude,
				hospital.longitude
			);
			const candidates = buildRouteCandidates(routes, trafficSignals);
			const bestRoute = candidates[0];

			if (bestRoute && bestRoute.coordinates.length > 1) {
				setRouteCandidates(candidates);
				setActiveRouteIndex(0);
				setRouteCoordinates(bestRoute.coordinates);
				setRouteInfo({
					distanceKm: bestRoute.distanceKm,
					durationMin: bestRoute.durationMin,
				});
				if (bestRoute.steps && bestRoute.steps.length > 0) {
					setActiveSteps(bestRoute.steps);
					setActiveManeuverIndex(0);
					spokenManeuverMilestonesRef.current.clear();
				}

				setRerouteMessage('New route calculated successfully.');
				setRouteMessage(`${bestRoute.label} ready to ${hospital.name} (${bestRoute.distanceKm.toFixed(1)} km, ${Math.round(bestRoute.durationMin)} min).`);

				toast({
					title: 'Route Updated',
					description: 'New route calculated successfully.',
				});
				speakDriverAlert('New route calculated successfully.');

				if (activeTripId) {
					setRouteSwitchMeta((prev) => ({ count: prev.count + 1, lastReason: 'Automatic GPS route recalculation' }));
					void tripApi.reportRouteSwitch(activeTripId, {
						reason: 'Automatic GPS route deviation recalculation',
						fromRouteLabel: 'Previous Route',
						toRouteLabel: bestRoute.label,
						toEtaMin: bestRoute.durationMin,
						trafficLevel: bestRoute.traffic.level,
						redSignals: bestRoute.traffic.redSignals,
					}).catch(() => { });
				}
			}
		} catch (err) {
			console.warn('[Automatic Reroute Warning]', err);
			setRerouteMessage('Unable to calculate new road path. Continuing direct.');
		} finally {
			setIsRerouting(false);
			isReroutingRef.current = false;
			setTimeout(() => {
				setRerouteMessage(null);
			}, 4000);
		}
	};



	const handleManualRefreshMap = () => {
		const center = currentPosition ?? DEFAULT_CENTER;
		setIsRefreshingMap(true);
		lastNearbyCenterRef.current = [center[0], center[1]];
		setNearbyCenter([center[0], center[1]]);
		setRefreshNonce((prev) => prev + 1);
	};

	// Quantize nearby center coordinates to ~1.1km grid to prevent GPS micro-jitter re-fetching loops
	const nearbyCenterKey = useMemo(() => {
		if (!nearbyCenter) return '0:0';
		return `${Math.round(nearbyCenter[0] * 100) / 100}:${Math.round(nearbyCenter[1] * 100) / 100}`;
	}, [nearbyCenter ? Math.round(nearbyCenter[0] * 100) : 0, nearbyCenter ? Math.round(nearbyCenter[1] * 100) : 0]);

	useEffect(() => {
		if (!nearbyCenter) {
			return;
		}

		let cancelled = false;

		const loadHospitals = async () => {
			setIsLoadingHospitals(true);
			setHospitalMessage('Loading nearest hospitals...');

			try {
				const fetchedHospitals = await fetchNearbyHospitals(nearbyCenter[0], nearbyCenter[1]);
				if (cancelled) return;

				if (fetchedHospitals.length > 0) {
					setHospitals(fetchedHospitals);
					setHospitalMessage(`Showing ${fetchedHospitals.length} nearby hospitals.`);
				} else {
					const fallbackHospitals = getFallbackHospitals(nearbyCenter[0], nearbyCenter[1]);
					setHospitals(fallbackHospitals);
					setHospitalMessage('Live hospital data not found. Showing sample nearby hospitals.');
				}
			} catch (_error) {
				if (cancelled) return;
				const fallbackHospitals = getFallbackHospitals(nearbyCenter[0], nearbyCenter[1]);
				setHospitals(fallbackHospitals);
				setHospitalMessage('Hospital API unavailable. Showing sample nearby hospitals.');
			} finally {
				if (!cancelled) {
					setIsLoadingHospitals(false);
				}
			}
		};

		loadHospitals();

		return () => {
			cancelled = true;
		};
	}, [nearbyCenterKey, refreshNonce]);

	useEffect(() => {
		if (!nearbyCenter) {
			return;
		}

		let cancelled = false;

		const loadTrafficSignals = async () => {
			setIsLoadingSignals(true);
			try {
				const signals = await fetchNearbyTrafficSignals(nearbyCenter[0], nearbyCenter[1]);
				if (!cancelled) {
					setTrafficSignals(signals);
				}
			} catch (_error) {
				if (!cancelled) {
					setTrafficSignals([]);
				}
			} finally {
				if (!cancelled) {
					setIsLoadingSignals(false);
				}
			}
		};

		loadTrafficSignals();

		return () => {
			cancelled = true;
		};
	}, [nearbyCenterKey, refreshNonce]);

	useEffect(() => {
		if (isRefreshingMap && !isLoadingHospitals && !isLoadingSignals) {
			setIsRefreshingMap(false);
		}
	}, [isRefreshingMap, isLoadingHospitals, isLoadingSignals]);

	useEffect(() => {
		if (!activeTripId) {
			return;
		}

		const sendLatestLocation = () => {
			const pos = latestPositionRef.current;
			if (!pos) {
				return;
			}

			tripApi
				.updateLocation(activeTripId, {
					latitude: pos[0],
					longitude: pos[1],
					timestamp: Date.now(),
					gpsAccuracyM: gpsAccuracyM ?? undefined,
					batteryLevel: batteryLevel ?? undefined,
					signalType,
				} as any)
				.then((response) => {
					if (response?.autoEnded) {
						const endedAt = new Date().toISOString();
						setActiveTripId(null);
						setStartedHospitalId(null);
						setTripHistory((prev) =>
							prev.map((item) =>
								item.id === activeTripId
									? {
										...item,
										status: 'completed',
										endedAt,
									}
									: item
							)
						);
						toast({
							title: 'Trip Auto-Ended',
							description: response.message || 'Hospital geofence reached. Trip completed automatically.',
						});
					}
				})
				.catch(() => { });
		};

		sendLatestLocation();
		const intervalId = window.setInterval(sendLatestLocation, 10000);

		return () => {
			window.clearInterval(intervalId);
		};
	}, [activeTripId, batteryLevel, gpsAccuracyM, signalType, toast]);

		// Interactive Smooth Navigation Drive Simulation Engine
	const handleStartSimulationDrive = () => {
		if (!routeCoordinates || routeCoordinates.length < 2) {
			toast({ title: 'No active route to simulate' });
			return;
		}

		// Subdivide route into dense 5-meter micro-waypoints for 60fps smooth progression
		const denseWaypoints: Array<{ lat: number; lng: number; bearing: number }> = [];
		for (let i = 0; i < routeCoordinates.length - 1; i++) {
			const p1 = routeCoordinates[i];
			const p2 = routeCoordinates[i + 1];
			const segmentDistM = calculateDistanceKm(p1[0], p1[1], p2[0], p2[1]) * 1000;
			const steps = Math.max(1, Math.round(segmentDistM / 5));
			const segBearing = Math.round(calculateBearing(p1[0], p1[1], p2[0], p2[1]));

			for (let s = 0; s < steps; s++) {
				const frac = s / steps;
				denseWaypoints.push({
					lat: p1[0] + (p2[0] - p1[0]) * frac,
					lng: p1[1] + (p2[1] - p1[1]) * frac,
					bearing: segBearing,
				});
			}
		}
		const lastPt = routeCoordinates[routeCoordinates.length - 1];
		denseWaypoints.push({
			lat: lastPt[0],
			lng: lastPt[1],
			bearing: denseWaypoints[denseWaypoints.length - 1]?.bearing || 0,
		});

		simWaypointsRef.current = denseWaypoints;
		simStepIdxRef.current = 0;
		setIsSimulatingDrive(true);
		setFollowMode(true);
		setActiveManeuverIndex(0);
		spokenManeuverMilestonesRef.current.clear();

		speakDriverAlert(`Corridor navigation active. Starting smooth drive.`);
		toast({
			title: 'Smooth Drive Navigation Active',
			description: 'Vehicle is gliding along the corridor with live turn countdown.',
		});

		if (simIntervalRef.current) clearInterval(simIntervalRef.current);

		simIntervalRef.current = setInterval(() => {
			const idx = simStepIdxRef.current;
			const pts = simWaypointsRef.current;

			if (idx >= pts.length - 1) {
				if (simIntervalRef.current) clearInterval(simIntervalRef.current);
				setIsSimulatingDrive(false);
				const finalPt = pts[pts.length - 1];
				handleProcessGpsFix(finalPt.lat, finalPt.lng, 2, 0, 'Arrival');
				setCurrentSpeedKmh(0);
				if (selectedHospital) {
					void triggerDestinationArrival(selectedHospital);
				}
				return;
			}

			const cur = pts[idx];
			simStepIdxRef.current += 1;

			setCurrentSpeedKmh(44);
			setBearing(cur.bearing);
			handleProcessGpsFix(cur.lat, cur.lng, 3, 12.2, 'Corridor Drive');
		}, 130);
	};

	const handlePauseSimulationDrive = () => {
		if (simIntervalRef.current) clearInterval(simIntervalRef.current);
		setIsSimulatingDrive(false);
		setCurrentSpeedKmh(0);
		toast({ title: 'Simulation Paused' });
	};

	const handleStopSimulationDrive = () => {
		if (simIntervalRef.current) clearInterval(simIntervalRef.current);
		setIsSimulatingDrive(false);
		simStepIdxRef.current = 0;
		setCurrentSpeedKmh(0);
		if (routeCoordinates && routeCoordinates.length > 0) {
			const startPt = routeCoordinates[0];
			handleProcessGpsFix(startPt[0], startPt[1], 5, 0, 'Reset Position');
		}
		toast({ title: 'Simulation Reset to Origin' });
	};

	const handleHospitalSelect = async (hospital: NearbyHospital) => {
		// If clicking already selected hospital without active trip, deselect it
		if (selectedHospitalId === hospital.id && !activeTripId) {
			setSelectedHospitalId(null);
			setStartedHospitalId(null);
			setRouteCoordinates([]);
			setRouteInfo(null);
			setRouteCandidates([]);
			setRouteMessage('Click a hospital to show easiest path.');
			return;
		}

		setSelectedHospitalId(hospital.id);
		if (!activeTripId) {
			setStartedHospitalId(null);
		}
		setRouteSwitchMeta({ count: 0 });
		setRouteCandidates([]);
		setActiveRouteIndex(0);
		setIsLoadingRoute(true);
		setRouteMessage(`Calculating easiest path to ${hospital.name}...`);

		try {
			const routes = await fetchRouteAlternatives(
				mapCenter[0],
				mapCenter[1],
				hospital.latitude,
				hospital.longitude
			);
			const candidates = buildRouteCandidates(routes, trafficSignals);
			const primaryRoute = candidates[0];

			if (primaryRoute && primaryRoute.coordinates.length > 1) {
				setRouteCandidates(candidates);
				setActiveRouteIndex(0);
				setRouteCoordinates(primaryRoute.coordinates);
				setRouteInfo({
					distanceKm: primaryRoute.distanceKm,
					durationMin: primaryRoute.durationMin,
				});
				hospital.roadDistanceKm = primaryRoute.distanceKm;
				hospital.roadDurationMin = primaryRoute.durationMin;
				if (primaryRoute.steps && primaryRoute.steps.length > 0) {
					setActiveSteps(primaryRoute.steps);
					setActiveManeuverIndex(0);
					spokenManeuverMilestonesRef.current.clear();
				}

				const nextRouteIndex = getRecommendedRouteIndex(candidates, 0);
				if (primaryRoute.traffic.level === 'high' && nextRouteIndex !== null) {
					const nextRoute = candidates[nextRouteIndex];
					const extraMin = Math.max(0, nextRoute.durationMin - primaryRoute.durationMin);
					setRouteMessage(
						`Heavy traffic detected near ${primaryRoute.traffic.hotspots.length} red-signal hotspots. ${nextRoute.label} is safer (${extraMin.toFixed(1)} min longer).`
					);
					toast({
						title: 'Huge Traffic Detected',
						description: `Hotspots are highlighted on the map. Try ${nextRoute.label} for smoother movement.`,
					});
					speakDriverAlert('Heavy traffic ahead. Safer alternative route available. Please switch route.');
				} else {
					setRouteMessage(
						`${primaryRoute.label} ready to ${hospital.name}. Traffic: ${primaryRoute.traffic.level.toUpperCase()} (${primaryRoute.traffic.redSignals} red signals).`
					);
				}
			} else {
				setRouteCandidates([]);
				setActiveRouteIndex(0);
				setRouteCoordinates([
					[mapCenter[0], mapCenter[1]],
					[hospital.latitude, hospital.longitude],
				]);
				setRouteInfo({
					distanceKm: hospital.distance,
					durationMin: Math.max(1, (hospital.distance / 35) * 60),
				});
				setRouteMessage(`Using direct path to ${hospital.name}.`);
			}
		} catch (_error) {
			setRouteCandidates([]);
			setActiveRouteIndex(0);
			setRouteCoordinates([
				[mapCenter[0], mapCenter[1]],
				[hospital.latitude, hospital.longitude],
			]);
			setRouteInfo({
				distanceKm: hospital.distance,
				durationMin: Math.max(1, (hospital.distance / 35) * 60),
			});
			setRouteMessage(`Routing service unavailable. Showing direct path to ${hospital.name}.`);
		} finally {
			setIsLoadingRoute(false);
		}
	};

	const handleSimulateTrafficAhead = () => {
		if (!selectedHospital) return;
		const timeSaved = 3;
		const targetLabel = recommendedRouteCandidate?.label || 'Ring Road Bypass';
		setTrafficRerouteOffer({
			fromRoute: activeRouteCandidate?.label || 'Current Corridor',
			toRoute: targetLabel,
			timeSavedMin: timeSaved,
			congestionDelayMin: 4,
			message: `Heavy traffic detected ahead (+4 min delay). Switching to ${targetLabel} saves ~${timeSaved} minutes!`,
			candidateIndex: recommendedRouteIndex ?? 1,
		});
		speakDriverAlert(`Traffic alert. Heavy congestion ahead. Alternate route via ${targetLabel} saves ${timeSaved} minutes.`);
		toast({
			title: 'Traffic Congestion Detected',
			description: `Faster alternative route saves ~${timeSaved} minutes.`,
		});
	};

	const handleAcceptTrafficReroute = () => {
		if (!trafficRerouteOffer) return;
		handleSwitchToRecommendedRoute();
		setTrafficRerouteOffer(null);
		toast({
			title: 'Corridor Rerouted',
			description: `Corridor updated to ${trafficRerouteOffer.toRoute}. Transit time optimized!`,
		});
		speakDriverAlert(`Corridor bypass locked. Proceeding on faster route.`);
	};

	const handleSwitchToRecommendedRoute = () => {
		if (!selectedHospital || recommendedRouteIndex === null || !recommendedRouteCandidate) {
			return;
		}

		const previousRoute = activeRouteCandidate;
		const switchReason = 'Huge traffic on current route';
		const switchedAt = new Date().toISOString();

		setActiveRouteIndex(recommendedRouteIndex);
		setRouteCoordinates(recommendedRouteCandidate.coordinates);
		setRouteInfo({
			distanceKm: recommendedRouteCandidate.distanceKm,
			durationMin: recommendedRouteCandidate.durationMin,
		});
		setRouteMessage(
			`${recommendedRouteCandidate.label} selected to ${selectedHospital.name}. Traffic: ${recommendedRouteCandidate.traffic.level.toUpperCase()} (${recommendedRouteCandidate.traffic.redSignals} red signals).`
		);
		setRouteSwitchMeta((prev) => ({
			count: prev.count + 1,
			lastReason: switchReason,
			lastFrom: previousRoute?.label,
			lastTo: recommendedRouteCandidate.label,
			lastSwitchedAt: switchedAt,
		}));

		if (activeTripId) {
			void tripApi.reportRouteSwitch(activeTripId, {
				reason: switchReason,
				fromRouteLabel: previousRoute?.label,
				toRouteLabel: recommendedRouteCandidate.label,
				fromEtaMin: previousRoute?.durationMin,
				toEtaMin: recommendedRouteCandidate.durationMin,
				trafficLevel: previousRoute?.traffic.level,
				redSignals: previousRoute?.traffic.redSignals,
			}).catch(() => {
				// Keep route switch UX responsive if backend update fails.
			});
		}

		toast({
			title: 'Route Switched',
			description: `${recommendedRouteCandidate.label} applied for lower traffic load.`,
		});
		speakDriverAlert('Route changed. Continue on safer route.');
	};

	const handleEmergencyButtonPress = async () => {
		if (isEmergencyTriggering) {
			return;
		}

		setIsEmergencyTriggering(true);
		setEmergencyHardwareStatus('WAITING_ACK');
		try {
			const ambId = ambulanceInfo?.vehicleNumber || 'AMB001';
			const pos = latestPositionRef.current;

			// Direct Driver Software -> Render -> Traffic Master ESP32 -> Signal Handshake
			const res = await tripApi.sendEmergencyCommand({
				ambulance_id: ambId,
				emergency: true,
				timestamp: Date.now(),
				trip_id: activeTripId || undefined,
			});

			if (res.status === 'ACKNOWLEDGED' || res.priority_granted) {
				setEmergencyHardwareStatus('PRIORITY_GRANTED');
				toast({
					title: 'Emergency Active',
					description: 'Signal Priority Granted by Traffic Master ESP32.',
				});
				speakDriverAlert('Emergency Active. Signal priority granted.');
			} else {
				setEmergencyHardwareStatus('NOT_RESPONDING');
				toast({
					title: 'Traffic Controller Not Responding',
					description: 'Physical Traffic Master did not acknowledge within 5s. Proceed with caution.',
					variant: 'destructive',
				});
				speakDriverAlert('Warning. Traffic controller not responding.');
			}

			// Also log in trip if active
			if (activeTripId) {
				void tripApi.triggerManualAlert(activeTripId, {
					reason: 'Driver hardware emergency handshake triggered',
					latitude: pos?.[0],
					longitude: pos?.[1],
				}).catch(() => {});
			}
		} catch (_error) {
			setEmergencyHardwareStatus('NOT_RESPONDING');
			toast({
				title: 'Traffic Controller Not Responding',
				description: 'Could not contact Traffic Master. Network timeout.',
				variant: 'destructive',
			});
			speakDriverAlert('Warning. Traffic controller not responding.');
		} finally {
			setIsEmergencyTriggering(false);
		}
	};

	const handleEmergencyOffButtonPress = async () => {
		if (isEmergencyClearing) {
			return;
		}

		setIsEmergencyClearing(true);
		try {
			const ambId = ambulanceInfo?.vehicleNumber || 'AMB001';
			await tripApi.sendEmergencyCommand({
				ambulance_id: ambId,
				emergency: false,
				timestamp: Date.now(),
				trip_id: activeTripId || undefined,
			});

			setEmergencyHardwareStatus('IDLE');
			toast({
				title: 'Emergency Cleared',
				description: 'Traffic signals restored to normal cycle.',
			});
			speakDriverAlert('Emergency cleared. Continue normal route.');

			if (activeTripId) {
				void tripApi.clearManualAlert(activeTripId, {
					reason: 'Driver cleared emergency from dashboard',
				}).catch(() => {});
			}
		} catch (_error) {
			toast({
				title: 'Emergency Clear Failed',
				description: 'Could not clear emergency state. Please retry.',
				variant: 'destructive',
			});
		} finally {
			setIsEmergencyClearing(false);
		}
	};

	// selectedHospital declared at top of component via useMemo

	const handleStartTrip = async () => {
		if (!selectedHospital) {
			toast({
				title: 'Select Destination Hospital',
				description: 'Please click on a hospital from the list to set your destination.',
				variant: 'destructive',
			});
			return;
		}

		let currentRoute = routeInfo;
		if (!currentRoute) {
			const dist = selectedHospital.distance || 4.2;
			currentRoute = {
				distanceKm: Number(dist.toFixed(2)),
				durationMin: Math.max(1, Math.round((dist / 35) * 60)),
			};
			setRouteInfo(currentRoute);
		}

		setIsStartingTrip(true);
		console.log('[Trip Start] Initiating emergency trip to:', selectedHospital.name, selectedHospital.id);

		try {
			const signalCount = activeRouteCandidate?.traffic.nearbySignals ?? trafficSignals.length;
			const signalDensityPerKm = currentRoute.distanceKm > 0 ? signalCount / currentRoute.distanceKm : undefined;
			const routeNote = activeRouteCandidate
				? `${routeMessage} ${activeRouteCandidate.label}; traffic ${activeRouteCandidate.traffic.level}; red signals ${activeRouteCandidate.traffic.redSignals}.`
				: (routeMessage || 'Standard Emergency Route');

			const payloadDetails = {
				hospitalName: selectedHospital.name,
				hospitalAddress: selectedHospital.address,
				destinationLatitude: selectedHospital.latitude,
				destinationLongitude: selectedHospital.longitude,
				routeDistanceKm: currentRoute.distanceKm,
				routeEtaMin: currentRoute.durationMin,
				routeNote,
				signalCount,
				signalDensityPerKm,
				routeSwitchCount: routeSwitchMeta.count,
				routeLastSwitchReason: routeSwitchMeta.lastReason,
				routeLastSwitchFrom: routeSwitchMeta.lastFrom,
				routeLastSwitchTo: routeSwitchMeta.lastTo,
				routeLastSwitchedAt: routeSwitchMeta.lastSwitchedAt,
				ambulanceNumber: ambulanceInfo?.vehicleNumber || 'KA-09-EM-108',
				driverId: driverProfile?.driverId || driverProfile?.id || (user as any)?.driverId || user?.id,
				driverName: driverProfile?.name || user?.name || 'Ambulance Driver',
				emergencyReason: 'CRITICAL_MEDICAL_TRANSPORT',
				routeCoordinates: currentRoute?.coordinates || [],
			};

			console.log('[Trip Start] Request: POST /api/trip/start | Payload:', payloadDetails);

			const trip: any = await tripApi.startTrip(selectedHospital.id, {
				latitude: mapCenter[0],
				longitude: mapCenter[1],
				timestamp: Date.now(),
			}, payloadDetails);

			console.log('[Trip Start] Response:', trip);

			const resolvedTripId = String(trip?.id || trip?._id || `trip-${Date.now()}`);

			setActiveTripId(resolvedTripId);
			if (currentPosition) setTripStartPos(currentPosition);
			setTripStartedAtMs(Date.now());
			if (routeCandidates[activeRouteIndex]?.steps) {
				setActiveSteps(routeCandidates[activeRouteIndex].steps || []);
			}
			localStorage.setItem('activeTripId', resolvedTripId);
			setStartedHospitalId(selectedHospital.id);

			if (trip?.medicalOfficerName) {
				setAssignedMedicalOfficer({
					id: trip.medicalOfficerId,
					name: trip.medicalOfficerName,
					phone: trip.medicalOfficerPhone,
					email: trip.medicalOfficerEmail,
					hospitalName: trip.hospitalName || selectedHospital.name,
				});
			}

			setTripMonitorState({
				tripId: resolvedTripId,
				requestSent: true,
				responseReceived: true,
				gpsSynced: true,
				hospitalVerified: true,
				medicalOfficerLinked: Boolean(trip?.medicalOfficerName),
				routeVerified: true,
				dbStatus: 'ACTIVE',
				lastPingTime: new Date().toLocaleTimeString(),
				pingCount: 1,
			});

			if (routeSwitchMeta.count > 0) {
				void tripApi.reportRouteSwitch(resolvedTripId, {
					reason: routeSwitchMeta.lastReason || 'Traffic bypass reroute',
					fromRouteLabel: routeSwitchMeta.lastFrom,
					toRouteLabel: routeSwitchMeta.lastTo,
					toEtaMin: currentRoute.durationMin,
					trafficLevel: activeRouteCandidate?.traffic.level,
					redSignals: activeRouteCandidate?.traffic.redSignals,
				}).catch(() => { });
			}

			setTripHistory((prev) => [
				{
					id: resolvedTripId,
					hospitalName: selectedHospital.name,
					startedAt: new Date().toISOString(),
					status: 'active',
					distanceKm: currentRoute.distanceKm,
					etaMin: currentRoute.durationMin,
				},
				...prev,
			]);

			toast({
				title: 'Green Corridor Active',
				description: `Emergency trip started to ${selectedHospital.name}. Corridor locked!`,
			});

			speakDriverAlert(`Emergency corridor active to ${selectedHospital.name}. Medical Officer notified.`);
		} catch (err: any) {
			console.error('[Trip Start Error]', err);
			const detail =
				err?.response?.data?.detail ||
				err?.message ||
				'Could not start trip on server. Check network connection.';
			toast({
				title: 'Trip Start Failed',
				description: detail,
				variant: 'destructive',
			});
		} finally {
			setIsStartingTrip(false);
		}
	};

	const handleEndTrip = async () => {
		if (!activeTripId) return;

		console.log('[Trip End] Ending trip:', activeTripId);
		try {
			await tripApi.endTrip(activeTripId);
			toast({
				title: 'Trip Completed',
				description: 'Emergency trip finished. All traffic signals returned to normal.',
			});
		} catch (err: any) {
			console.warn('[Trip End Warning]', err);
			toast({
				title: 'Trip Concluded',
				description: 'Trip marked as completed.',
			});
		} finally {
			const endedAt = new Date().toISOString();
			setTripHistory((prev) =>
				prev.map((item) =>
					item.id === activeTripId
						? { ...item, status: 'completed' as const, endedAt }
						: item
				)
			);
			setActiveTripId(null);
			setStartedHospitalId(null);
			setCorridorProgress(null);
			setConflictAlert(null);
			lastPreemptJunctionRef.current = null;
			localStorage.removeItem('activeTripId');
			setTripMonitorState((prev) => ({
				...prev,
				dbStatus: 'COMPLETED',
			}));
		}
	};

	return (
		<div className="min-h-screen bg-background">
			<style>{`
				.driver-ambulance-icon {
					background: transparent !important;
					border: none !important;
				}
				.driver-hospital-icon {
					background: transparent !important;
					border: none !important;
				}
				.driver-traffic-signal-icon {
					background: transparent !important;
					border: none !important;
				}
				.leaflet-container {
					height: 70vh;
					width: 100%;
					border-radius: 0.75rem;
				}
			`}</style>

			<div className="space-y-6 animate-in fade-in duration-300">
				<Card className="overflow-hidden border-slate-200 dark:border-slate-800 shadow-lg">
					<CardContent className="p-0 sm:p-6">
						<div className="flex flex-col lg:flex-row gap-6">
							<div className="flex-1 flex flex-col space-y-4 p-4 sm:p-0">
								<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl border border-slate-100 dark:border-slate-800/60">
									<div>
										<h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
											<MapPin className="h-5 w-5 text-blue-500" /> Live Navigation
										</h2>
										<p className="text-sm font-medium text-slate-500 dark:text-slate-400 mt-1">Real-time emergency routing and traffic avoidance.</p>
									</div>
									<div className="text-left sm:text-right space-y-2">
										<div className="flex justify-start sm:justify-end">
											<div className="flex items-center gap-1.5 flex-wrap justify-start sm:justify-end">
											<Button
												size="sm"
												variant={isSetLocationMode ? "default" : "outline"}
												className={isSetLocationMode ? "bg-amber-600 hover:bg-amber-700 text-white font-bold h-8 text-xs" : "bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 h-8 text-xs"}
												onClick={() => setIsSetLocationMode(!isSetLocationMode)}
												title="Click anywhere on the map to set ambulance coordinates"
											>
												<MapPin className="h-3.5 w-3.5 mr-1 text-amber-500" />
												{isSetLocationMode ? "Click Map..." : "Set on Map"}
											</Button>
											<Button
												size="sm"
												variant="outline"
												className="bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 h-8 text-xs text-blue-600 dark:text-blue-400 font-semibold"
												onClick={() => void detectCurrentLocation(true)}
												disabled={isLocatingManual}
												title="Detect my real device GPS location and center map"
											>
												{isLocatingManual ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Crosshair className="h-3.5 w-3.5 mr-1" />}
												Locate Me
											</Button>
											<Button
												size="sm"
												variant="outline"
												className="bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 h-8 text-xs"
												onClick={handleManualRefreshMap}
												disabled={isRefreshingMap || isLocatingManual}
											>
												{isRefreshingMap ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1 text-slate-500" />}
												Sync Map
											</Button>
										</div>
										<div className="flex items-center gap-1.5 pt-0.5 justify-start sm:justify-end text-[11px] font-medium text-slate-500">
											<span>Presets:</span>
											<button type="button" onClick={() => handleJumpPreset([12.28322, 76.64360], "Ashokapuram")} className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 hover:underline">Ashokapuram</button>
											<button type="button" onClick={() => handleJumpPreset([12.2958, 76.6394], "Mysuru")} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:underline">Mysuru</button>
											<button type="button" onClick={() => handleJumpPreset([12.9753, 77.5910], "Bengaluru")} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:underline">Bengaluru</button>
										</div>
										</div>
										<div className="flex items-center justify-start sm:justify-end gap-2 text-sm font-medium text-slate-600 dark:text-slate-300">
											{isLocatingManual || (isGpsLoading && !currentPosition) ? <Loader2 className="h-4 w-4 animate-spin text-blue-500" /> : <div className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />}
											<span>{locationMessage}</span>
										</div>
										<div className="flex flex-wrap items-center justify-start sm:justify-end gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
											<span className="bg-slate-200/50 dark:bg-slate-800 px-2 py-0.5 rounded">Batt: {batteryLevel !== null ? `${batteryLevel}%` : '--'}</span>
											<span className="bg-slate-200/50 dark:bg-slate-800 px-2 py-0.5 rounded">Sig: {signalType.toUpperCase()}</span>
											<span className="bg-slate-200/50 dark:bg-slate-800 px-2 py-0.5 rounded">GPS: {gpsAccuracyM !== null ? `${Math.round(gpsAccuracyM)}m` : '--'}</span>
											{gpsAgeSec !== null && <span className="bg-slate-200/50 dark:bg-slate-800 px-2 py-0.5 rounded">Updated {gpsAgeSec}s ago</span>}
										</div>
									</div>
								</div>

								{/* Location Permission / Error Banner */}
								{gpsError && !currentPosition && (
									<div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 rounded-xl p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm animate-in fade-in slide-in-from-top-1 duration-200">
										<div className="flex items-center gap-2.5">
											<div className="p-2 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0">
												<ShieldAlert className="h-5 w-5" />
											</div>
											<div>
												<div className="text-xs font-bold text-amber-900 dark:text-amber-200">
													{gpsError.type === 'PERMISSION_DENIED'
														? 'Location Permission Required'
														: gpsError.type === 'TIMEOUT'
														? 'GPS Satellite Lock Timed Out'
														: gpsError.type === 'INSECURE_CONTEXT'
														? 'Secure Connection (HTTPS) Required'
														: 'Device Location Unavailable'}
												</div>
												<p className="text-[11px] text-amber-700 dark:text-amber-300/90 mt-0.5">
													{gpsError.message}
												</p>
											</div>
										</div>
										<div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
											<Button
												size="sm"
												onClick={() => void detectCurrentLocation(true)}
												disabled={isLocating}
												className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs h-7 px-3 shadow-sm"
											>
												{isLocating ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <RefreshCw className="h-3 w-3 mr-1" />}
												Retry Location
											</Button>
											<Button
												size="sm"
												variant="outline"
												onClick={() => setIsSetLocationMode(true)}
												className="border-amber-300 dark:border-amber-700/60 text-amber-900 dark:text-amber-200 text-xs h-7 px-2.5"
											>
												<MapPin className="h-3 w-3 mr-1 text-amber-500" />
												Set on Map
											</Button>
										</div>
									</div>
								)}

								{/* Low Accuracy Warning Banner */}
								{isAccuracyLow && currentPosition && (
									<div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-300 dark:border-blue-700/60 rounded-xl p-2.5 flex items-center justify-between gap-2 shadow-sm text-xs">
										<div className="flex items-center gap-2 text-blue-800 dark:text-blue-200 font-medium">
											<Info className="h-4 w-4 text-blue-500 shrink-0" />
											<span>Location accuracy is low (~{Math.round(gpsAccuracyM || 0)}m). Please move to an open area for high-precision navigation.</span>
										</div>
										<Button
											size="sm"
											variant="ghost"
											onClick={() => void detectCurrentLocation(true)}
											className="text-blue-600 dark:text-blue-400 h-6 px-2 text-[11px] font-semibold"
										>
											Improve Accuracy
										</Button>
									</div>
								)}

								<div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-inner z-0 isolate">
									<MapCompass />

									{/* Google Maps Style Top Navigation HUD (Compact & Minimizable) */}
									{activeTripId && selectedHospital && (
										<div className="absolute top-2.5 left-2.5 right-2.5 sm:left-3 sm:right-auto sm:max-w-xs z-30 pointer-events-auto animate-in fade-in slide-in-from-top-2 duration-300 space-y-1.5">
											{/* Real-time Misuse & Route Deviation Alert Banner */}
											{deviationWarning && (
												<div className="bg-amber-500/95 text-slate-950 font-medium rounded-xl p-2.5 shadow-lg border border-amber-400 flex flex-col gap-1.5 animate-in bounce-in duration-300">
													<div className="flex items-center justify-between">
														<div className="flex items-center gap-1.5">
															<AlertTriangle className="h-4 w-4 text-amber-950 shrink-0" />
															<span className="text-[11px] font-bold uppercase tracking-wider">
																{deviationWarning.alertType.replace(/_/g, ' ')}
															</span>
														</div>
														<span className="text-[9px] bg-amber-950 text-white px-1.5 py-0.5 rounded-full font-bold">
															{deviationWarning.severity || 'WARNING'}
														</span>
													</div>
													<p className="text-[11px] text-amber-950 font-medium">
														{deviationWarning.message || 'Ambulance moving away from approved hospital route.'}
													</p>
													<div className="flex items-center gap-2 pt-0.5">
														<button
															type="button"
															onClick={() => setShowExplanationModal(true)}
															className="bg-slate-950 text-white hover:bg-slate-900 text-[10px] px-2.5 py-1 rounded font-semibold shadow-sm transition-colors"
														>
															Submit Explanation
														</button>
														<button
															type="button"
															onClick={() => setShowChangeHospitalModal(true)}
															className="bg-amber-100 hover:bg-amber-200 text-amber-950 text-[10px] px-2.5 py-1 rounded font-semibold border border-amber-400/80 transition-colors"
														>
															Change Hospital
														</button>
													</div>
												</div>
											)}

											{/* Dynamic Traffic Congestion & Auto-Reroute Offer Banner */}
											{trafficRerouteOffer && (
												<div className="bg-slate-950/95 text-white rounded-xl p-2.5 shadow-2xl border-2 border-amber-500/80 animate-in slide-in-from-top-2 duration-300 space-y-2">
													<div className="flex items-start justify-between gap-2">
														<div className="flex items-center gap-2">
															<div className="p-1 rounded-lg bg-amber-500 text-slate-950 font-black shrink-0 animate-pulse">
																<AlertTriangle className="h-3.5 w-3.5" />
															</div>
															<div>
																<div className="text-[10px] font-black uppercase text-amber-400 tracking-wider">
																	Traffic Congestion Ahead (+{trafficRerouteOffer.congestionDelayMin}m Delay)
																</div>
																<div className="text-[11px] font-bold text-white leading-tight">
																	{trafficRerouteOffer.message}
																</div>
															</div>
														</div>
														<button 
															type="button"
															onClick={() => setTrafficRerouteOffer(null)} 
															className="text-slate-400 hover:text-white p-0.5 rounded"
															title="Dismiss"
														>
															<X className="h-3.5 w-3.5" />
														</button>
													</div>
													<div className="flex items-center gap-1.5 pt-0.5">
														<Button
															size="sm"
															className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] h-7 shadow-sm flex items-center justify-center gap-1"
															onClick={handleAcceptTrafficReroute}
														>
															<Split className="h-3 w-3" />
															Switch Route (Save ~{trafficRerouteOffer.timeSavedMin}m)
														</Button>
														<Button
															size="sm"
															variant="outline"
															className="border-slate-700 text-slate-300 hover:bg-slate-800 text-[11px] h-7 px-2"
															onClick={() => setTrafficRerouteOffer(null)}
														>
															Dismiss
														</Button>
													</div>
												</div>
											)}

											{isNavHudMinimized ? (
												/* Minimized Ultra-Slim Floating Pill */
												<div 
													onClick={() => setIsNavHudMinimized(false)}
													className="bg-slate-950/90 hover:bg-slate-900 text-white backdrop-blur-md rounded-full px-2.5 py-1 shadow-md border border-slate-700/80 flex items-center justify-between gap-2 cursor-pointer select-none transition-all"
													title="Click to expand navigation details"
												>
													<div className="flex items-center gap-1.5 min-w-0">
														<div className="w-4 h-4 rounded-full bg-emerald-500 flex items-center justify-center text-white shrink-0 shadow-sm">
															{currentManeuver?.modifier?.includes('left') ? (
																<CornerUpLeft className="h-2.5 w-2.5 stroke-[2.5]" />
															) : currentManeuver?.modifier?.includes('right') ? (
																<CornerUpRight className="h-2.5 w-2.5 stroke-[2.5]" />
															) : (
																<ArrowUp className="h-2.5 w-2.5 stroke-[2.5]" />
															)}
														</div>
														<span className="text-[11px] font-bold text-white truncate max-w-[170px]">
															{currentManeuver ? `In ${currentManeuver.distanceMeters}m: ${currentManeuver.instruction}` : `To ${selectedHospital.name}`}
														</span>
													</div>
													<div className="flex items-center gap-1.5 shrink-0">
														<span className="text-[9px] font-mono font-bold bg-slate-900 px-1 py-0.5 rounded border border-slate-700 text-slate-300">
															{currentSpeedKmh} km/h
														</span>
														<span className="text-[9px] font-mono font-bold text-amber-400">
															{routeInfo ? `${Math.round(routeInfo.durationMin)}m` : ''}
														</span>
														<ChevronDown className="h-3 w-3 text-slate-400" />
													</div>
												</div>
											) : (
												/* Compact Sleek Navigation Card */
												<div className="bg-slate-950/92 text-white backdrop-blur-md rounded-xl p-2 shadow-xl border border-slate-700/80 space-y-1.5 max-w-[320px]">
													
													{/* 1. Turn-by-Turn Instruction Banner with Smooth Guidance */}
													<div className="flex flex-col gap-1 bg-emerald-950/40 border border-emerald-500/30 p-2 rounded-lg shadow-inner">
														<div className="flex items-center gap-2">
															<div className="w-7 h-7 rounded-lg bg-emerald-500 flex items-center justify-center text-white shadow-md shadow-emerald-500/20 shrink-0">
																{currentManeuver?.modifier?.includes('left') ? (
																	<CornerUpLeft className="h-4 w-4 stroke-[2.5]" />
																) : currentManeuver?.modifier?.includes('right') ? (
																	<CornerUpRight className="h-4 w-4 stroke-[2.5]" />
																) : currentManeuver?.type === 'arrive' ? (
																	<Flag className="h-4 w-4 stroke-[2.5]" />
																) : (
																	<ArrowUp className="h-4 w-4 stroke-[2.5]" />
																)}
															</div>
															<div className="min-w-0 flex-1">
																<div className="flex items-center justify-between">
																	<span className="text-[9px] uppercase font-black text-emerald-400 tracking-wider">
																		{currentManeuver ? `IN ${currentManeuver.distanceMeters}M` : 'CORRIDOR TRACKING'}
																	</span>
																	<span className="text-[9px] font-mono font-bold text-slate-400">
																		Step {(currentManeuver?.stepIndex ?? 0) + 1}/{(activeSteps?.length || 1)}
																	</span>
																</div>
																<div className="font-bold text-xs text-white truncate leading-tight mt-0.5">
																	{currentManeuver?.instruction || `Continue toward ${selectedHospital.name}`}
																</div>
															</div>
															<div className="flex items-center gap-1 shrink-0">
																<span className="text-[10px] font-mono font-bold bg-slate-900 px-1.5 py-0.5 rounded border border-slate-700 text-slate-200">
																	{currentSpeedKmh} km/h
																</span>
																<button
																	type="button"
																	onClick={() => setIsNavHudMinimized(true)}
																	className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800 transition-colors"
																	title="Minimize Navigation Card"
																>
																	<ChevronUp className="h-3.5 w-3.5" />
																</button>
															</div>
														</div>

														{/* Next-After-Next Maneuver Preview for Driver Confidence */}
														{nextManeuver && (
															<div className="flex items-center gap-1.5 text-[9px] text-slate-400 pt-0.5 border-t border-emerald-500/20">
																<span className="font-bold text-emerald-400 uppercase text-[8px]">Then:</span>
																<span className="truncate">{nextManeuver.instruction}</span>
															</div>
														)}
													</div>

													{/* 2. Comprehensive Trip Statistics HUD (Total, Travelled, Remaining, ETA) */}
													<div className="grid grid-cols-4 gap-1 text-center bg-slate-900/80 py-1 px-1 rounded-md border border-slate-800/80 text-[9px]">
														<div>
															<span className="text-slate-400 block text-[8px] uppercase font-semibold leading-none mb-0.5">Total</span>
															<strong className="text-white font-mono text-[10px] font-bold">
																{routeInfo ? `${routeInfo.distanceKm.toFixed(1)}k` : '--'}
															</strong>
														</div>
														<div>
															<span className="text-slate-400 block text-[8px] uppercase font-semibold leading-none mb-0.5">Done</span>
															<strong className="text-emerald-400 font-mono text-[10px] font-bold">
																{distanceTravelledKm}k
															</strong>
														</div>
														<div>
															<span className="text-slate-400 block text-[8px] uppercase font-semibold leading-none mb-0.5">Left</span>
															<strong className="text-sky-400 font-mono text-[10px] font-bold">
																{routeInfo ? `${routeInfo.distanceKm.toFixed(1)}k` : '--'}
															</strong>
														</div>
														<div>
															<span className="text-slate-400 block text-[8px] uppercase font-semibold leading-none mb-0.5">ETA</span>
															<strong className="text-amber-400 font-mono text-[10px] font-bold">
																{routeInfo ? `${Math.round(routeInfo.durationMin)}m` : '--'}
															</strong>
														</div>
													</div>

													{/* Interactive Smooth Drive Simulation Controls */}
													<div className="flex items-center justify-between pt-0.5 border-t border-slate-800/80 text-[9px]">
														<span className="text-slate-400 font-medium truncate max-w-[160px]">
															{isSimulatingDrive ? 'Simulating Corridor Drive...' : 'Smooth Drive Simulator:'}
														</span>
														<div className="flex items-center gap-1">
															<Button
																size="sm"
																variant="outline"
																className={`h-5 px-1.5 text-[9px] font-black rounded-md shadow-sm ${
																	isSimulatingDrive
																		? 'bg-amber-500 hover:bg-amber-600 text-slate-950 border-amber-400'
																		: 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-500'
																}`}
																onClick={isSimulatingDrive ? handlePauseSimulationDrive : handleStartSimulationDrive}
																title={isSimulatingDrive ? 'Pause ambulance drive simulation' : 'Start smooth ambulance drive simulation along corridor'}
															>
																{isSimulatingDrive ? (
																	<>
																		<Pause className="h-2.5 w-2.5 mr-0.5" />
																		Pause
																	</>
																) : (
																	<>
																		<Play className="h-2.5 w-2.5 mr-0.5" />
																		Test Drive
																	</>
																)}
															</Button>
															{isSimulatingDrive && (
																<Button
																	size="sm"
																	variant="ghost"
																	className="h-5 px-1 text-[9px] text-slate-400 hover:text-white"
																	onClick={handleStopSimulationDrive}
																	title="Reset simulation to origin"
																>
																	<Square className="h-2.5 w-2.5 mr-0.5" />
																	Stop
																</Button>
															)}
														</div>
													</div>

													{/* Rerouting Status Banner */}
													{rerouteMessage && (
														<div className={`p-1.5 rounded-lg text-[10px] font-semibold flex items-center gap-1.5 animate-in fade-in duration-200 ${isRerouting
																? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
																: 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
															}`}>
															{isRerouting ? (
																<Loader2 className="h-3 w-3 animate-spin text-amber-400 shrink-0" />
															) : (
																<CheckCircle2 className="h-3 w-3 text-emerald-400 shrink-0" />
															)}
															<span className="truncate">{rerouteMessage}</span>
														</div>
													)}
												</div>
											)}
											{/* 3. Live Intelligent Corridor HUD (500m Preemption & Junction State Machine) */}
											{corridorProgress && corridorProgress.currentJunctionName && (
												<div className="bg-slate-950/95 text-white backdrop-blur-md rounded-2xl p-3.5 shadow-2xl border border-emerald-500/40 space-y-2.5">
													{/* Junction Header & Live Approach */}
													<div className="flex items-center justify-between">
														<div className="flex items-center gap-2">
															<div className={`p-1.5 rounded-lg flex items-center justify-center ${
																corridorProgress.signalState === 'EMERGENCY_ACTIVE'
																	? 'bg-emerald-500 text-white animate-pulse'
																	: corridorProgress.signalState === 'AMBULANCE_CROSSING'
																	? 'bg-cyan-500 text-slate-950'
																	: corridorProgress.priorityStatus === 'WAITING'
																	? 'bg-amber-500 text-slate-950'
																	: 'bg-blue-600 text-white'
															}`}>
																<Zap className="h-4 w-4 stroke-[2.5]" />
															</div>
															<div>
																<div className="text-[10px] uppercase font-bold text-slate-400 tracking-wider flex items-center gap-1.5">
																	<span>Next Junction</span>
																	<Badge variant="outline" className={`text-[9px] px-1.5 py-0 font-bold uppercase border ${
																		corridorProgress.distanceToNextJunctionM <= (corridorProgress.preemptionThresholdM || 500)
																			? 'border-emerald-400 text-emerald-400 bg-emerald-950/50'
																			: 'border-slate-600 text-slate-400'
																	}`}>
																		{corridorProgress.approachDirection} Approach
																	</Badge>
																</div>
																<div className="font-extrabold text-sm text-white truncate max-w-[200px] sm:max-w-[260px]">
																	{corridorProgress.currentJunctionName}
																</div>
															</div>
														</div>

														<div className="text-right">
															<div className={`text-base font-black font-mono ${
																corridorProgress.distanceToNextJunctionM <= (corridorProgress.preemptionThresholdM || 500)
																	? 'text-emerald-400 animate-pulse'
																	: 'text-white'
															}`}>
																{corridorProgress.distanceToNextJunctionM > 1000
																	? `${(corridorProgress.distanceToNextJunctionM / 1000).toFixed(1)} km`
																	: `${Math.round(corridorProgress.distanceToNextJunctionM)} m`}
															</div>
															<div className="text-[9px] text-slate-400 uppercase font-semibold">
																{corridorProgress.distanceToNextJunctionM <= (corridorProgress.preemptionThresholdM || 500)
																	? 'Preempted (<=500m)'
																	: 'To Activation'}
															</div>
														</div>
													</div>

													{/* 4-Direction Signal Heads Live State */}
													<div className="bg-slate-900/90 rounded-xl p-2.5 border border-slate-800">
														<div className="flex items-center justify-between mb-1.5">
															<span className="text-[10px] uppercase font-bold text-slate-400">
																Hardware Signal State ({corridorProgress.signalState.replace(/_/g, ' ')})
															</span>
															<span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
																corridorProgress.buzzerActive
																	? 'bg-red-500/20 text-red-400 border border-red-500/40 animate-pulse'
																	: 'bg-slate-800 text-slate-400'
															}`}>
																Buzzer: {corridorProgress.buzzerActive ? 'ON (85dB)' : 'OFF'}
															</span>
														</div>

														<div className="grid grid-cols-4 gap-1.5 text-center text-[10px]">
															{(['north', 'east', 'south', 'west'] as const).map((dir) => {
																const isApproach = corridorProgress.approachDirection.toLowerCase() === dir;
																const lightVal = (corridorProgress.signalLights as any)?.[dir] || (isApproach && corridorProgress.signalState === 'EMERGENCY_ACTIVE' ? 'GREEN_BLUE' : 'RED');
																const isGreenBlue = lightVal.includes('GREEN');
																return (
																	<div
																		key={dir}
																		className={`p-1.5 rounded-lg border flex flex-col items-center justify-center transition-all ${
																			isApproach
																				? 'border-blue-400 bg-blue-950/40'
																				: 'border-slate-800 bg-slate-950/60'
																		}`}
																	>
																		<span className="text-[9px] uppercase font-extrabold text-slate-300">
																			{dir.slice(0, 1).toUpperCase()} {isApproach ? <Star className="h-2.5 w-2.5 inline text-amber-400 fill-amber-400 ml-0.5" /> : null}
																		</span>
																		<div className="flex items-center gap-1 mt-1">
																			<span
																				className={`h-2.5 w-2.5 rounded-full shadow-sm ${
																					isGreenBlue
																						? 'bg-emerald-400 shadow-emerald-400/80 animate-ping'
																						: 'bg-red-500 shadow-red-500/80'
																				}`}
																			/>
																			<span className={`text-[8px] font-mono font-bold ${
																				isGreenBlue ? 'text-emerald-300' : 'text-red-400'
																			}`}>
																				{isGreenBlue ? 'GRN+BLU' : 'RED'}
																			</span>
																		</div>
																	</div>
																);
															})}
														</div>
													</div>

													{/* Automatic Route Change Alert Banner */}
													{autoRerouteNotification && (
														<div className="bg-amber-950/90 border-2 border-amber-500/70 rounded-xl p-3 shadow-xl mb-2 text-white animate-in zoom-in-95">
															<div className="flex items-start justify-between">
																<div className="flex items-center gap-2">
																	<Split className="h-5 w-5 text-amber-400 animate-pulse" />
																	<span className="font-extrabold text-sm text-amber-300">AUTOMATIC ROUTE CHANGE</span>
																</div>
																<Button size="sm" variant="ghost" onClick={() => setAutoRerouteNotification(null)} className="h-6 w-6 p-0 text-slate-300 hover:text-white">
																	<X className="h-3.5 w-3.5" />
																</Button>
															</div>
															<p className="text-xs mt-1 text-slate-200">
																A conflicting ambulance movement has been detected at <strong>{autoRerouteNotification.conflictJunctionName}</strong>. Green Corridor has calculated and activated an alternative route.
															</p>
															<div className="grid grid-cols-2 gap-2 mt-2 pt-2 border-t border-amber-500/30 text-[11px]">
																<div><span className="text-slate-400">Previous Route:</span> <span className="font-bold">{autoRerouteNotification.previousDistanceKm} km</span></div>
																<div><span className="text-slate-400">New Route:</span> <span className="font-bold text-emerald-400">{autoRerouteNotification.newDistanceKm} km</span></div>
																<div><span className="text-slate-400">Additional Dist:</span> <span className="font-bold text-amber-300">+{autoRerouteNotification.additionalDistanceKm} km</span></div>
																<div><span className="text-slate-400">Additional Time:</span> <span className="font-bold text-amber-300">+{autoRerouteNotification.additionalEtaMin} min</span></div>
															</div>
														</div>
													)}

													{/* Multi-Ambulance Conflict Arbitration Banner */}
													{(corridorProgress.priorityStatus === 'WAITING' || corridorProgress.isRerouteRecommended || conflictAlert) && (
														<div className="bg-amber-950/80 border border-amber-500/60 rounded-xl p-2.5 space-y-1.5 animate-in slide-in-from-top-1">
															<div className="flex items-center justify-between">
																<div className="flex items-center gap-1.5 text-amber-300 font-bold text-xs">
																	<AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
																	<span>Multi-Ambulance Priority Arbitration</span>
																</div>
																<Badge className="bg-amber-500 text-slate-950 text-[9px] font-extrabold">
																	{corridorProgress.priorityStatus === 'WAITING' ? 'IN QUEUE' : 'CONFLICT'}
																</Badge>
															</div>
															<p className="text-[11px] text-amber-200">
																{corridorProgress.conflictMessage || conflictAlert?.message || 'Another emergency vehicle has active priority at this intersection.'}
															</p>
															{corridorProgress.isRerouteRecommended && (
																<Button
																	size="sm"
																	onClick={() => {
																		if (currentPosition && selectedHospital) {
																			void triggerAutomaticReroute(currentPosition, selectedHospital);
																		}
																	}}
																	disabled={isRerouting}
																	className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs h-7 mt-1 shadow"
																>
																	{isRerouting ? <RefreshCw className="h-3 w-3 mr-1.5 animate-spin" /> : <Split className="h-3 w-3 mr-1.5" />}
																	Recalculate Faster Avoidance Route
																</Button>
															)}
														</div>
													)}

													{/* Junction Progression Stepper */}
													{corridorProgress.junctionSequence && corridorProgress.junctionSequence.length > 0 && (
														<div className="flex items-center gap-1.5 overflow-x-auto py-1 scrollbar-none text-[10px]">
															{corridorProgress.junctionSequence.map((seq, sIdx) => {
																const isCurrent = seq.junction_id === corridorProgress.currentJunctionId;
																return (
																	<div
																		key={seq.junction_id || sIdx}
																		className={`flex items-center gap-1 px-2 py-1 rounded-md shrink-0 border ${
																			seq.cleared
																				? 'bg-slate-900 text-slate-400 border-slate-800'
																				: isCurrent
																				? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/60 font-bold ring-1 ring-emerald-500/40'
																				: 'bg-slate-950 text-slate-400 border-slate-800'
																		}`}
																	>
																		{seq.cleared ? (
																			<Check className="h-3 w-3 text-slate-400" />
																		) : (
																			<span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
																		)}
																		<span className="truncate max-w-[80px]">{seq.name}</span>
																	</div>
																);
															})}
														</div>
													)}
												</div>
											)}
										</div>
									)}

									{/* Floating Map Navigation Controls (Google Maps Style) */}
									<div className="absolute bottom-4 right-4 z-30 flex flex-col gap-2 pointer-events-auto">
										<Button
											size="sm"
											variant={followMode ? "default" : "secondary"}
											className={`h-9 px-3 rounded-full shadow-lg font-semibold text-xs flex items-center gap-1.5 transition-all ${followMode
													? 'bg-blue-600 hover:bg-blue-700 text-white ring-2 ring-blue-400/50'
													: 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50'
												}`}
											onClick={() => {
												setFollowMode(true);
												toast({ title: 'Navigation centered on ambulance' });
											}}
										>
											<Navigation className={`h-3.5 w-3.5 ${followMode ? 'text-white' : 'text-blue-600 dark:text-blue-400'}`} />
											{followMode ? 'Following' : 'Recenter'}
										</Button>

										<Button
											size="sm"
											variant="outline"
											className="h-9 w-9 p-0 rounded-full bg-white/95 dark:bg-slate-900/95 shadow-md border-slate-300 dark:border-slate-700"
											onClick={() => setVoiceMuted(!voiceMuted)}
											title={voiceMuted ? "Unmute voice alerts" : "Mute voice alerts"}
										>
											{voiceMuted ? <VolumeX className="h-4 w-4 text-slate-500" /> : <Volume2 className="h-4 w-4 text-blue-600" />}
										</Button>
									</div>
									<GreenCorridorMap
										center={mapCenter}
										zoom={14}
										recenterNonce={mapRecenterNonce}
										ambulancePosition={currentPosition}
										userLocation={currentPosition}
										userLocationAccuracyM={gpsAccuracyM}
										isLocatingUser={isLocatingManual}
										onLocateMe={() => void detectCurrentLocation(true)}
										bearing={bearing}
										speedKmh={currentSpeedKmh}
										isEmergency={Boolean(activeTripId)}
										hospitals={filteredHospitals as any}
										selectedHospitalId={selectedHospitalId}
										onSelectHospital={(hospital) => void handleHospitalSelect(hospital as any)}
										routeCoordinates={routeCoordinates}
										originalRouteCoordinates={originalRouteCoordinates}
										routeColor={activeTripId ? '#10b981' : '#2563eb'}
										trafficSignals={trafficSignals as any}
										junctions={dashboardJunctions.length > 0 ? dashboardJunctions : undefined}
										height="72vh"
										showTrafficControls={true}
										onMapClick={(coords) => {
											if (isSetLocationMode) {
												handleSetLocationOnMap(coords);
											}
										}}
									/>
									{isSetLocationMode && (
										<div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 bg-amber-500 text-slate-950 px-3.5 py-1.5 rounded-full font-black text-xs shadow-xl animate-pulse flex items-center gap-1.5 select-none pointer-events-none">
											<MapPin className="h-4 w-4" />
											Click anywhere on the map to place ambulance
										</div>
									)}
								</div>
							</div>

							<div className="w-full lg:w-[420px] flex flex-col gap-4 p-4 sm:p-0">
								<div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl flex flex-col overflow-hidden">

									{/* Top Emergency / Start Trip Hero Header */}
									<div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60">
										{activeTripId ? (
											<div className="space-y-3">
												<div className="flex items-center justify-between">
													<div className="flex items-center gap-2">
														<span className="relative flex h-3 w-3">
															<span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
															<span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
														</span>
														<span className="font-extrabold text-sm text-slate-900 dark:text-slate-100 uppercase tracking-wider">
															Corridor Active
														</span>
													</div>
													<Badge className="bg-emerald-600 hover:bg-emerald-700 text-white font-mono text-xs shadow-sm">
														{tripMonitorState.dbStatus}
													</Badge>
												</div>

												<div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl">
													<div className="flex items-start justify-between">
														<div className="min-w-0 pr-2">
															<h4 className="font-bold text-sm text-emerald-950 dark:text-emerald-100 truncate">
																To {selectedHospital?.name || 'Destination Hospital'}
															</h4>
															<p className="text-xs text-emerald-800/80 dark:text-emerald-300/80 truncate mt-0.5">
																{selectedHospital?.address || 'Direct Corridor Route'}
															</p>
														</div>
														{routeInfo && (
															<div className="text-right shrink-0">
																<div className="text-sm font-black text-emerald-700 dark:text-emerald-400">
																	{routeInfo.distanceKm.toFixed(1)} km
																</div>
																<div className="text-[11px] font-bold text-slate-500">
																	~{Math.round(routeInfo.durationMin)} min ETA
																</div>
															</div>
														)}
													</div>
												</div>

												{/* Hardware Handshake Real-Time Status */}
												{emergencyHardwareStatus === 'PRIORITY_GRANTED' && (
													<div className="p-3 rounded-xl bg-emerald-500/20 border-2 border-emerald-500 text-emerald-300 font-black text-xs flex items-center justify-between shadow-lg animate-in fade-in slide-in-from-top-1">
														<div className="flex items-center gap-2">
															<span className="h-3 w-3 rounded-full bg-emerald-400 animate-ping shrink-0" />
															<span className="flex items-center gap-1.5"><Siren className="h-3.5 w-3.5 text-emerald-400 shrink-0" /> Emergency Active — Signal Priority Granted</span>
														</div>
														<Badge className="bg-emerald-600 text-white font-mono text-[9px]">ACK RECEIVED</Badge>
													</div>
												)}

												{emergencyHardwareStatus === 'NOT_RESPONDING' && (
													<div className="p-3 rounded-xl bg-red-500/20 border-2 border-red-500 text-red-300 font-black text-xs flex items-center justify-between shadow-lg animate-in shake">
														<div className="flex items-center gap-2">
															<AlertTriangle className="h-4 w-4 text-red-400 shrink-0" />
															<span>Traffic Controller Not Responding</span>
														</div>
														<Badge variant="destructive" className="font-mono text-[9px]">NO ACK (5s)</Badge>
													</div>
												)}

												{emergencyHardwareStatus === 'WAITING_ACK' && (
													<div className="p-2.5 rounded-xl bg-amber-500/20 border border-amber-500 text-amber-300 font-bold text-xs flex items-center gap-2 animate-pulse">
														<Loader2 className="h-4 w-4 animate-spin text-amber-400" />
														<span>Dispatching Emergency to Traffic Master ESP32... Awaiting Physical ACK</span>
													</div>
												)}

												{/* Priority & Complete Trip Controls */}
												<div className="grid grid-cols-2 gap-2 pt-1">
													<Button
														size="sm"
														variant="destructive"
														className="w-full font-bold h-10 shadow-sm bg-red-600 hover:bg-red-700 text-white"
														onClick={handleEmergencyButtonPress}
														disabled={isEmergencyTriggering || isEmergencyClearing}
													>
														{isEmergencyTriggering ? (
															<Loader2 className="h-4 w-4 animate-spin" />
														) : (
															<>
																<AlertTriangle className="h-4 w-4 mr-1.5" />
																EMERGENCY ON
															</>
														)}
													</Button>
													<Button
														size="sm"
														variant="outline"
														className="w-full font-bold h-10 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50"
														onClick={handleEmergencyOffButtonPress}
														disabled={isEmergencyTriggering || isEmergencyClearing}
													>
														{isEmergencyClearing ? (
															<Loader2 className="h-4 w-4 animate-spin" />
														) : (
															'EMERGENCY OFF'
														)}
													</Button>
													<Button
														size="sm"
														variant="outline"
														className="col-span-2 w-full font-bold h-9 border-amber-500/50 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 flex items-center justify-center gap-1.5"
														onClick={handleSimulateTrafficAhead}
														title="Detect or simulate traffic congestion ahead on the corridor"
													>
														<Split className="h-4 w-4 text-amber-500" />
														Scan / Test Live Traffic Bypass
													</Button>
													<Button
														size="sm"
														className="col-span-2 w-full font-bold h-11 bg-slate-900 hover:bg-black text-white shadow-md"
														onClick={handleEndTrip}
													>
														COMPLETE TRIP
													</Button>
												</div>
											</div>
										) : (
											<div>
												<Button
													onClick={handleStartTrip}
													disabled={!selectedHospital || isLoadingRoute || isStartingTrip || !!activeTripId}
													className="w-full font-bold shadow-md h-12 bg-blue-600 hover:bg-blue-700 text-white text-sm"
												>
													{isStartingTrip ? (
														<>
															<Loader2 className="h-5 w-5 mr-2 animate-spin" />
															Starting Emergency Trip...
														</>
													) : isLoadingRoute ? (
														'Calculating Navigation Route...'
													) : selectedHospital ? (
														`START TRIP TO ${selectedHospital.name.toUpperCase()}`
													) : (
														'Select Destination Hospital Below'
													)}
												</Button>
												{selectedHospital && (
													<div className="text-center mt-2 pb-1 space-y-1">
														<p className="text-xs text-slate-700 dark:text-slate-300 font-semibold truncate">
															Target: <strong className="text-blue-600 dark:text-blue-400 font-bold">{selectedHospital.name}</strong>
														</p>
														<div className="flex items-center justify-center gap-2 text-[11px] font-medium flex-wrap">
															<span className="bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 px-2 py-0.5 rounded font-bold">
																Road: {routeInfo ? `${routeInfo.distanceKm.toFixed(1)} km (~${Math.round(routeInfo.durationMin)} min)` : `${(selectedHospital.roadDistanceKm || selectedHospital.distance * 1.25).toFixed(1)} km`}
															</span>
															<span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-2 py-0.5 rounded">
																Straight-line: {selectedHospital.distance.toFixed(1)} km (air)
															</span>
														</div>
													</div>
												)}

												{/* Direct Hardware Handshake Test Buttons (Standby Mode) */}
												<div className="pt-2 mt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
													{emergencyHardwareStatus === 'PRIORITY_GRANTED' && (
														<div className="p-2.5 rounded-xl bg-emerald-500/20 border-2 border-emerald-500 text-emerald-300 font-black text-xs flex items-center justify-between shadow-lg animate-in fade-in">
															<div className="flex items-center gap-2">
																<span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-ping shrink-0" />
																<span className="flex items-center gap-1.5"><Siren className="h-3.5 w-3.5 text-emerald-400 shrink-0" /> Emergency Active — Signal Priority Granted</span>
															</div>
															<Badge className="bg-emerald-600 text-white font-mono text-[9px]">ACK RECEIVED</Badge>
														</div>
													)}

													{emergencyHardwareStatus === 'NOT_RESPONDING' && (
														<div className="p-2.5 rounded-xl bg-red-500/20 border-2 border-red-500 text-red-300 font-black text-xs flex items-center justify-between shadow-lg animate-in shake">
															<div className="flex items-center gap-2">
																<AlertTriangle className="h-4 w-4 text-red-400 shrink-0" />
																<span>Traffic Controller Not Responding</span>
															</div>
															<Badge variant="destructive" className="font-mono text-[9px]">NO ACK (5s)</Badge>
														</div>
													)}

													{emergencyHardwareStatus === 'WAITING_ACK' && (
														<div className="p-2 rounded-xl bg-amber-500/20 border border-amber-500 text-amber-300 font-bold text-xs flex items-center gap-2 animate-pulse">
															<Loader2 className="h-4 w-4 animate-spin text-amber-400" />
															<span>Dispatching to Traffic Master ESP32... Awaiting Physical ACK</span>
														</div>
													)}

													<div className="grid grid-cols-2 gap-2">
														<Button
															size="sm"
															variant="destructive"
															className="w-full font-bold h-9 bg-red-600 hover:bg-red-700 text-white text-xs shadow-sm"
															onClick={handleEmergencyButtonPress}
															disabled={isEmergencyTriggering || isEmergencyClearing}
														>
															{isEmergencyTriggering ? (
																<Loader2 className="h-4 w-4 animate-spin" />
															) : (
																<>
																	<AlertTriangle className="h-3.5 w-3.5 mr-1" />
																	EMERGENCY ON
																</>
															)}
														</Button>
														<Button
															size="sm"
															variant="outline"
															className="w-full font-bold h-9 text-xs border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
															onClick={handleEmergencyOffButtonPress}
															disabled={isEmergencyTriggering || isEmergencyClearing}
														>
															{isEmergencyClearing ? (
																<Loader2 className="h-4 w-4 animate-spin" />
															) : (
																'EMERGENCY OFF'
															)}
														</Button>
													</div>
												</div>
											</div>
										)}
									</div>

									{/* Dedicated Non-Overlapping Tabs */}
									<div className="p-4 flex-1 flex flex-col min-h-0">
										<Tabs defaultValue="hospitals" className="w-full flex-1 flex flex-col min-h-0">
											<TabsList className="grid w-full grid-cols-2 mb-3 bg-slate-100 dark:bg-slate-800 p-1">
												<TabsTrigger value="hospitals" className="text-xs font-bold gap-1.5 data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 shadow-sm">
													<Building2 className="h-3.5 w-3.5 text-blue-500" />
													Hospitals ({filteredHospitals.length}{hospitalSearch ? `/${hospitals.length}` : ''})
												</TabsTrigger>
												<TabsTrigger value="telemetry" className="text-xs font-bold gap-1.5 data-[state=active]:bg-white dark:data-[state=active]:bg-slate-900 shadow-sm">
													<Activity className="h-3.5 w-3.5 text-emerald-500" />
													Trip Telemetry
												</TabsTrigger>
											</TabsList>

											{/* TAB 1: NEARBY HOSPITALS - DIRECTLY VISIBLE, CLEAN SMOOTH SCROLLING */}
											<TabsContent value="hospitals" className="flex-1 flex flex-col min-h-0 mt-0">
												<div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2 px-1">
													<span>{hospitalMessage}</span>
													{isLoadingHospitals && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500" />}
												</div>

												{/* Radius & Type Filter Pills */}
												<div className="space-y-2 mb-2.5">
													<div className="flex items-center justify-between gap-2">
														<div className="flex items-center gap-1 overflow-x-auto py-0.5 no-scrollbar">
															{(['all', 5, 10, 20, 50] as const).map((r) => (
																<button
																	key={String(r)}
																	type="button"
																	onClick={() => {
																		setSearchRadiusKm(r);
																		setVisibleHospitalCount(15);
																	}}
																	className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all shrink-0 ${
																		searchRadiusKm === r
																			? 'bg-blue-600 text-white shadow-xs'
																			: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
																	}`}
																>
																	{r === 'all' ? `All (${hospitals.length})` : `${r} km`}
																</button>
															))}
														</div>

														<select
															value={sortMode}
															onChange={(e) => setSortMode(e.target.value as any)}
															className="h-6 text-[10px] font-bold bg-slate-100 dark:bg-slate-800 border-none rounded px-1.5 text-slate-700 dark:text-slate-300 shrink-0 cursor-pointer"
														>
															<option value="road">Nearest Road</option>
															<option value="straight">Straight-line</option>
															<option value="name">Name (A-Z)</option>
														</select>
													</div>

													<div className="relative">
														<Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
														<Input
															type="text"
															placeholder="Search hospitals by name, locality, or trauma type..."
															value={hospitalSearch}
															onChange={(e) => {
																setHospitalSearch(e.target.value);
																setVisibleHospitalCount(30);
															}}
															className="pl-8 h-8 text-xs bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
														/>
													</div>

													{/* Medical Facility Category Filter Tabs */}
													<div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-0.5">
														{[
															{ id: 'ALL', label: 'All Types' },
															{ id: 'MULTI_SPECIALTY', label: 'Multi-Speciality' },
															{ id: 'GOVT', label: 'Government' },
															{ id: 'PRIVATE', label: 'Private' },
															{ id: 'CLINIC', label: 'Clinics' },
														].map((cat) => (
															<button
																key={cat.id}
																type="button"
																onClick={() => {
																	setHospitalTypeFilter(cat.id);
																	setVisibleHospitalCount(30);
																}}
																className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold transition-all shrink-0 ${
																	hospitalTypeFilter === cat.id
																		? 'bg-blue-600 text-white shadow-xs'
																		: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
																}`}
															>
																{cat.label}
															</button>
														))}
													</div>
												</div>

												<div className="flex-1 overflow-y-auto space-y-2 pr-1 max-h-[460px] rounded-lg">
													{isLoadingHospitals && hospitals.length === 0 ? (
														<ListSkeleton count={4} />
													) : filteredHospitals.length === 0 ? (
														<div className="text-center py-8 text-slate-500 text-xs space-y-2">
															<p>No hospitals found in this radius or search query.</p>
															{searchRadiusKm !== 'all' && (
																<Button
																	type="button"
																	variant="outline"
																	size="sm"
																	onClick={() => setSearchRadiusKm(searchRadiusKm === 5 ? 10 : searchRadiusKm === 10 ? 20 : 'all')}
																	className="text-xs h-7"
																>
																	Expand Radius to {searchRadiusKm === 5 ? '10 km' : searchRadiusKm === 10 ? '20 km' : 'All'}
																</Button>
															)}
														</div>
													) : (
														<>
															{filteredHospitals.slice(0, visibleHospitalCount).map((hospital, index) => {
																const isSelected = selectedHospitalId === hospital.id;
																const roadDist = hospital.roadDistanceKm || (hospital.distance * 1.25);
																const roadEta = hospital.roadDurationMin || Math.max(1, Math.round((roadDist / 35) * 60));
																return (
																	<div
																		key={`${hospital.id}-list`}
																		className={`flex items-start justify-between rounded-xl p-3 border transition-all duration-150 cursor-pointer ${isSelected
																				? 'border-blue-500 bg-blue-50/90 dark:bg-blue-900/40 shadow-sm ring-2 ring-blue-500/50'
																				: 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-300 dark:hover:border-blue-700 hover:shadow-sm'
																			}`}
																		onClick={() => void handleHospitalSelect(hospital)}
																	>
																		<div className="flex items-start gap-3 min-w-0 flex-1">
																			<div className={`mt-0.5 p-2 rounded-lg shrink-0 ${isSelected
																					? 'bg-blue-600 text-white'
																					: index === 0
																						? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
																						: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
																				}`}>
																				<Building2 className="h-4 w-4" />
																			</div>
																			<div className="min-w-0 flex-1">
																				<div className="flex items-center gap-1.5 flex-wrap">
																					<h4 className={`text-sm font-bold truncate ${isSelected ? 'text-blue-900 dark:text-blue-100' : 'text-slate-800 dark:text-slate-200'
																						}`}>
																						{hospital.name}
																					</h4>
																					{index === 0 && (
																						<Badge className="bg-emerald-500 text-white text-[10px] py-0 px-1.5 shrink-0">Nearest</Badge>
																					)}
																					{hospital.isVerified && (
																						<Badge variant="outline" className="text-[9px] py-0 px-1 border-blue-400 text-blue-600 dark:text-blue-400 shrink-0">Verified</Badge>
																					)}
																				</div>
																				<p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
																					{hospital.address}
																				</p>
																				
																				{/* Distinct Distance Labels: Road vs Straight-line */}
																				<div className="flex items-center gap-2 flex-wrap mt-1.5">
																					<span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
																						Road: {roadDist.toFixed(1)} km (~{Math.round(roadEta)} min)
																					</span>
																					<span className="text-[10px] text-slate-500 font-medium">
																						Air: {hospital.distance.toFixed(1)} km
																					</span>
																					{hospital.type && (
																						<span className="text-[10px] text-slate-500 border border-slate-200 dark:border-slate-800 px-1 rounded">
																							{hospital.type}
																						</span>
																					)}
																				</div>
																			</div>
																		</div>

																		<div className="text-right shrink-0 pl-2 self-center">
																			<span className={`text-[11px] font-bold px-2 py-1 rounded-lg block ${
																				isSelected 
																					? 'bg-blue-600 text-white' 
																					: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-950/60'
																			}`}>
																				{isSelected ? 'Selected' : 'Select'}
																			</span>
																		</div>
																	</div>
																);
															})}

															{/* Pagination: Load More */}
															{filteredHospitals.length > visibleHospitalCount && (
																<div className="pt-2 flex items-center justify-between gap-2">
																	<Button
																		type="button"
																		variant="outline"
																		size="sm"
																		className="w-full text-xs font-semibold h-8"
																		onClick={() => setVisibleHospitalCount((prev) => prev + 30)}
																	>
																		Load More (+30) — Showing {visibleHospitalCount} of {filteredHospitals.length}
																	</Button>
																	<Button
																		type="button"
																		variant="ghost"
																		size="sm"
																		className="text-xs h-8 shrink-0 text-blue-600 font-bold"
																		onClick={() => setVisibleHospitalCount(filteredHospitals.length)}
																	>
																		Show All ({filteredHospitals.length})
																	</Button>
																</div>
															)}
														</>
													)}
												</div>
											</TabsContent>

											{/* TAB 2: SYSTEM & TRIP TELEMETRY */}
											<TabsContent value="telemetry" className="flex-1 overflow-y-auto space-y-3 max-h-[460px] pr-1 mt-0">
												{/* Telemetry Grid */}
												<div className="grid grid-cols-2 gap-2 bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
													<div>
														<span className="text-slate-400 block text-[10px] uppercase font-semibold">Ambulance</span>
														<span className="font-bold text-slate-900 dark:text-slate-100 font-mono">
															{ambulanceInfo?.vehicleNumber || 'KA-09-EM-108'}
														</span>
													</div>
													<div>
														<span className="text-slate-400 block text-[10px] uppercase font-semibold">Driver Code</span>
														<span className="font-bold text-slate-900 dark:text-slate-100 font-mono">
															{driverProfile?.driverId || (user as any)?.driverId || 'DRV-001'}
														</span>
													</div>
													<div>
														<span className="text-slate-400 block text-[10px] uppercase font-semibold">GPS Telemetry</span>
														<span className="font-semibold text-emerald-600 dark:text-emerald-400">
															{mapCenter[0].toFixed(4)}, {mapCenter[1].toFixed(4)} {gpsAccuracyM ? `(±${Math.round(gpsAccuracyM)}m)` : ''}
														</span>
													</div>
													<div>
														<span className="text-slate-400 block text-[10px] uppercase font-semibold">Database Status</span>
														<Badge
															variant={tripMonitorState.dbStatus === 'ACTIVE' ? 'default' : 'secondary'}
															className={`text-[10px] py-0 px-1.5 ${tripMonitorState.dbStatus === 'ACTIVE' ? 'bg-emerald-600' : ''}`}
														>
															{tripMonitorState.dbStatus}
														</Badge>
													</div>
												</div>

												{/* Active Trip ID */}
												{activeTripId && (
													<div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 flex items-center justify-between">
														<div className="min-w-0 pr-2">
															<span className="text-[10px] uppercase font-bold text-blue-700 dark:text-blue-400 block">Active MongoDB Trip ID</span>
															<span className="font-mono text-[11px] font-bold text-blue-950 dark:text-blue-200 truncate block">
																{activeTripId}
															</span>
														</div>
														<Button
															size="sm"
															variant="outline"
															className="h-7 text-xs px-2 shrink-0 bg-white dark:bg-slate-900"
															onClick={() => {
																navigator.clipboard.writeText(activeTripId);
																setCopiedTripId(true);
																toast({ title: 'Trip ID copied to clipboard' });
																setTimeout(() => setCopiedTripId(false), 2000);
															}}
														>
															{copiedTripId ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
														</Button>
													</div>
												)}

												{/* Medical Officer */}
												{assignedMedicalOfficer && (
													<div className="flex items-center justify-between p-2.5 rounded-xl bg-teal-50 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-800/50">
														<div className="flex items-center gap-2">
															<Stethoscope className="h-4 w-4 text-teal-600 dark:text-teal-400" />
															<div>
																<p className="font-semibold text-xs text-teal-900 dark:text-teal-200">{assignedMedicalOfficer.name}</p>
																<p className="text-[10px] text-teal-700 dark:text-teal-400">{assignedMedicalOfficer.hospitalName || 'Intake Officer'}</p>
															</div>
														</div>
														{assignedMedicalOfficer.phone && (
															<Badge variant="outline" className="text-[10px] font-mono border-teal-300 dark:border-teal-700">
																{assignedMedicalOfficer.phone}
															</Badge>
														)}
													</div>
												)}

												{/* Verification Checklist */}
												<div className="space-y-1.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 text-xs">
													<div className="flex items-center justify-between text-[11px]">
														<span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
															<CheckCircle2 className={`h-3.5 w-3.5 ${tripMonitorState.requestSent ? 'text-emerald-500' : 'text-slate-300'}`} />
															Trip API Handshake
														</span>
														<span className="font-semibold text-slate-700 dark:text-slate-300">
															{tripMonitorState.requestSent ? 'Verified 200 OK' : 'Ready'}
														</span>
													</div>
													<div className="flex items-center justify-between text-[11px]">
														<span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
															<CheckCircle2 className={`h-3.5 w-3.5 ${tripMonitorState.medicalOfficerLinked ? 'text-emerald-500' : 'text-slate-300'}`} />
															Medical Officer Link
														</span>
														<span className="font-semibold text-slate-700 dark:text-slate-300">
															{tripMonitorState.medicalOfficerLinked ? 'Notified & Assigned' : 'On Selection'}
														</span>
													</div>
													<div className="flex items-center justify-between text-[11px]">
														<span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
															<CheckCircle2 className={`h-3.5 w-3.5 ${activeTripId ? 'text-emerald-500' : 'text-slate-300'}`} />
															Live Telemetry Stream
														</span>
														<span className="font-mono text-slate-700 dark:text-slate-300 text-[10px]">
															{activeTripId ? `${tripMonitorState.pingCount} pings sent` : '10s interval'}
														</span>
													</div>
												</div>

												{/* Traffic Status & Route Details */}
												<div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs space-y-1.5">
													<div className="flex items-center justify-between">
														<span className="font-bold text-slate-800 dark:text-slate-200">Green Corridor Signals</span>
														<span className="font-mono text-[10px] text-muted-foreground">{trafficSignals.length} signals active</span>
													</div>
													<p className="text-slate-500 text-[11px]">{routeMessage}</p>
													{activeRouteCandidate && (
														<p className={`text-[11px] font-semibold ${activeRouteCandidate.traffic.level === 'high' ? 'text-destructive' : 'text-emerald-600'
															}`}>
															Traffic Load: {activeRouteCandidate.traffic.level.toUpperCase()} • Red Signals: {activeRouteCandidate.traffic.redSignals}
														</p>
													)}
												</div>
											</TabsContent>
										</Tabs>
									</div>
								</div>
							</div>
						</div>
					</CardContent>
				</Card>

				{/* Driver Explanation Modal */}
				{showExplanationModal && (
					<div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
						<div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 animate-in zoom-in-95">
							<div className="flex items-center gap-3">
								<div className="p-2.5 rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400">
									<AlertTriangle className="h-6 w-6" />
								</div>
								<div>
									<h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Route Deviation Explanation</h3>
									<p className="text-xs text-slate-500">Provide reason to TMC and Medical Officer</p>
								</div>
							</div>

							<div className="space-y-3">
								<div>
									<label className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
										Reason Category
									</label>
									<select
										value={explanationCategory}
										onChange={(e) => setExplanationCategory(e.target.value)}
										className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-sm font-medium focus:ring-2 focus:ring-blue-500"
									>
										<option value="ROAD_BLOCKED">Road Blocked / Construction Ahead</option>
										<option value="HEAVY_TRAFFIC">Severe Unanticipated Traffic Congestion</option>
										<option value="PATIENT_DETERIORATED">Patient Condition Deteriorated Mid-Transit</option>
										<option value="HOSPITAL_DIVERTED">Destination Hospital Requested Divert</option>
										<option value="GPS_GLITCH">GPS Navigation Signal / Detour</option>
										<option value="OTHER">Other Operational Reason</option>
									</select>
								</div>

								<div>
									<label className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
										Details / Observations
									</label>
									<textarea
										rows={3}
										value={explanationText}
										onChange={(e) => setExplanationText(e.target.value)}
										placeholder="Describe the situation on the ground..."
										className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm focus:ring-2 focus:ring-blue-500"
									/>
								</div>
							</div>

							<div className="flex items-center justify-end gap-3 pt-2">
								<Button
									type="button"
									variant="outline"
									disabled={isSubmittingExplanation}
									onClick={() => setShowExplanationModal(false)}
								>
									Cancel
								</Button>
								<Button
									type="button"
									disabled={isSubmittingExplanation || explanationText.trim().length < 3}
									onClick={async () => {
										if (!activeTripId || explanationText.trim().length < 3) return;
										setIsSubmittingExplanation(true);
										try {
											await tripApi.submitExplanation(activeTripId, {
												reasonCategory: explanationCategory,
												explanationText: explanationText.trim(),
												incidentId: deviationWarning?.incidentId,
											});
											toast({
												title: 'Explanation Dispatched',
												description: 'TMC and Medical Officer have been notified.',
											});
											setShowExplanationModal(false);
											setExplanationText('');
											setDeviationWarning(null);
										} catch (err: any) {
											toast({ title: 'Submission Error', description: err?.message || 'Failed to submit explanation.', variant: 'destructive' });
										} finally {
											setIsSubmittingExplanation(false);
										}
									}}
									className="bg-blue-600 hover:bg-blue-700 text-white font-semibold"
								>
									{isSubmittingExplanation ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
									Submit Explanation
								</Button>
							</div>
						</div>
					</div>
				)}

				{/* Change Destination Hospital Modal */}
				{showChangeHospitalModal && (
					<div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
						<div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 animate-in zoom-in-95">
							<div className="flex items-center gap-3">
								<div className="p-2.5 rounded-xl bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400">
									<Building2 className="h-6 w-6" />
								</div>
								<div>
									<h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Request Destination Change</h3>
									<p className="text-xs text-slate-500">Requires Medical Officer Clinical Approval</p>
								</div>
							</div>

							<div className="space-y-3">
								<div>
									<label className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
										Select Target Hospital
									</label>
									<select
										value={newHospitalId}
										onChange={(e) => setNewHospitalId(e.target.value)}
										className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-sm font-medium focus:ring-2 focus:ring-blue-500"
									>
										<option value="">-- Choose Hospital --</option>
										{hospitals
											.filter((h) => h.id !== selectedHospital?.id)
											.map((h) => (
												<option key={h.id} value={h.id}>
													{h.name} ({h.distance_km || h.distance || '?'} km)
												</option>
											))}
									</select>
								</div>

								<div>
									<label className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
										Reason for Diversion
									</label>
									<textarea
										rows={3}
										value={changeHospitalReason}
										onChange={(e) => setChangeHospitalReason(e.target.value)}
										placeholder="e.g., Patient experiencing acute respiratory distress requiring specialized pulmonary unit..."
										className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm focus:ring-2 focus:ring-blue-500"
									/>
								</div>
							</div>

							<div className="flex items-center justify-end gap-3 pt-2">
								<Button
									type="button"
									variant="outline"
									disabled={isRequestingHospitalChange}
									onClick={() => setShowChangeHospitalModal(false)}
								>
									Cancel
								</Button>
								<Button
									type="button"
									disabled={isRequestingHospitalChange || !newHospitalId || changeHospitalReason.trim().length < 3}
									onClick={async () => {
										if (!activeTripId || !newHospitalId) return;
										setIsRequestingHospitalChange(true);
										const chosen = hospitals.find((h) => h.id === newHospitalId);
										try {
											await tripApi.requestDestinationChange(activeTripId, {
												newHospitalId,
												newHospitalName: chosen?.name,
												reason: changeHospitalReason.trim(),
											});
											toast({
												title: 'Change Request Dispatched',
												description: 'Waiting for Medical Officer approval.',
											});
											setShowChangeHospitalModal(false);
											setChangeHospitalReason('');
										} catch (err: any) {
											toast({ title: 'Request Error', description: err?.message || 'Failed to request destination change.', variant: 'destructive' });
										} finally {
											setIsRequestingHospitalChange(false);
										}
									}}
									className="bg-blue-600 hover:bg-blue-700 text-white font-semibold"
								>
									{isRequestingHospitalChange ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
									Request Approval
								</Button>
							</div>
						</div>
					</div>
				)}

				{/* Destination Reached Modal */}
				<Dialog open={hasArrived} onOpenChange={setHasArrived}>
					<DialogContent className="sm:max-w-md text-center p-6">
						<div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center mb-4 ring-8 ring-emerald-50 dark:ring-emerald-950/20">
							<CheckCircle2 className="h-10 w-10" />
						</div>
						<DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">
							Destination Reached
						</DialogTitle>
						<DialogDescription className="text-sm text-slate-600 dark:text-slate-300 mt-1">
							Ambulance has arrived at <strong className="text-slate-900 dark:text-slate-100">{arrivalModalData?.hospitalName || 'Destination Hospital'}</strong>.
						</DialogDescription>

						<div className="my-4 bg-slate-50 dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-left space-y-2 text-sm">
							<div className="flex justify-between">
								<span className="text-muted-foreground text-xs">Arrival Time</span>
								<span className="font-semibold">{arrivalModalData?.completedAt || 'Now'}</span>
							</div>
							<div className="flex justify-between">
								<span className="text-muted-foreground text-xs">Total Distance</span>
								<span className="font-semibold">{arrivalModalData?.distanceKm ? `${arrivalModalData.distanceKm} km` : 'Completed'}</span>
							</div>
							<div className="flex justify-between">
								<span className="text-muted-foreground text-xs">Emergency Intake</span>
								<span className="text-emerald-600 font-semibold text-xs">Trauma Bay Ready</span>
							</div>
						</div>

						<Button
							className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-11"
							onClick={() => setHasArrived(false)}
						>
							Acknowledge & Close
						</Button>
					</DialogContent>
				</Dialog>
			</div>
		</div>
	);
};

export default DriverDashboard;