import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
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
import {
	MovementMode,
	SimulationSession,
	buildRouteProfile,
	createSimulationSession,
	startOrResumeSimulation,
	pauseSimulation,
	stopSimulation,
	advanceSimulation,
	interpolatePositionAlongRoute,
	rerouteSimulationSession,
	createInitialRealGpsState,
	evaluateIncomingGpsFix,
	isRealGpsStale,
} from '@/services/simulationEngine';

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
						else if (mMod.toLowerCase().includes('uturn')) instruction = `Make a U-turn onto ${roadName}`;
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
										else if (mMod.toLowerCase().includes('uturn')) instruction = `Make a U-turn onto ${roadName}`;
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

export interface DriverDashboardProps {
	isTabletMode?: boolean;
	onLockCockpit?: () => void;
	pairedVehicleNumber?: string;
	pairedAmbulanceId?: string;
	pairedDriverName?: string;
	pairedDriverId?: string;
}

const DriverDashboard: React.FC<DriverDashboardProps> = ({
	isTabletMode = false,
	onLockCockpit,
	pairedVehicleNumber,
	pairedAmbulanceId,
	pairedDriverName,
	pairedDriverId,
}) => {
	const { t } = useTranslation();
	const navigate = useNavigate();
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
	const [isSimPaused, setIsSimPaused] = useState<boolean>(false);
	const simIntervalRef = useRef<NodeJS.Timeout | null>(null);
	const simRafIdRef = useRef<number | null>(null);
	const simSessionRef = useRef<SimulationSession | null>(null);
	const simSpeedKmhRef = useRef<number>(44);
	const movementModeRef = useRef<MovementMode>('REAL_GPS');
	const realGpsStateRef = useRef(createInitialRealGpsState('driver-session'));
	const [cumulativeTravelledKm, setCumulativeTravelledKm] = useState<number>(0);
	const bearingRef = useRef<number>(0);
	const speedKmhRef = useRef<number>(0);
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

	useEffect(() => {
		if (pairedVehicleNumber || pairedAmbulanceId) {
			setAmbulanceInfo((prev) => ({
				...(prev || {}),
				vehicleNumber: pairedVehicleNumber || prev?.vehicleNumber,
				ambulanceId: pairedAmbulanceId || prev?.ambulanceId,
			}));
		}
	}, [pairedVehicleNumber, pairedAmbulanceId]);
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
	const approvedDestination = useRef<(hospital: NearbyHospital) => void>();
	const activeTripIdRef = useRef<string | null>(null);
	const sessionTabIdRef = useRef<string>(
		(() => {
			if (typeof window === 'undefined') return `sess-${Date.now()}`;
			let existing = window.sessionStorage.getItem('gc_session_id');
			if (!existing) {
				existing = `sess-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
				window.sessionStorage.setItem('gc_session_id', existing);
			}
			return existing;
		})()
	);
	const selectedHospitalRef = useRef<NearbyHospital | null>(null);
	const triggerDestinationArrivalRef = useRef<((hospital: NearbyHospital, overrideDistanceKm?: number) => Promise<void>) | null>(null);
	const triggerAutomaticRerouteRef = useRef<((currPos: [number, number], hospital: NearbyHospital) => Promise<void>) | null>(null);
	const trafficSignalsRef = useRef<TrafficSignal[]>([]);
	const lastRerouteFailedTimeRef = useRef<number>(0);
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


	// Real-time Event Hub Subscription (Strictly isolated per activeTripId)
	useEffect(() => {
		const isMyTrip = (data: any) => {
			const curTripId = activeTripIdRef.current;
			return Boolean(data && curTripId && data.tripId === curTripId);
		};

		const unsubArrival = realtimeService.subscribe('ambulance:destination_reached', (data: any) => {
			if (isMyTrip(data)) {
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
			if (isMyTrip(data)) {
				toast({
					title: 'Green Corridor Active',
					description: `Signal priority cleared at ${data.junctionName || 'approaching intersection'}.`,
				});
				speakDriverAlert(`Green corridor priority cleared at junction.`);
			}
		});

		const unsubCorridorPriority = realtimeService.subscribe('corridor:priority_updated', (data: any) => {
			if (isMyTrip(data)) {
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
			if (isMyTrip(data)) {
				toast({
					title: 'Junction Cleared',
					description: `${data.clearedJunctionName || 'Intersection'} passed. Normal traffic cycle restored.`,
				});
				speakDriverAlert(`${data.clearedJunctionName || 'Intersection'} cleared. Moving to next corridor target.`);
			}
		});

		const unsubAutoReroute = realtimeService.subscribe('automatic_route_changed', (data: any) => {
			if (isMyTrip(data)) {
				if (data.newRouteCoordinates && data.newRouteCoordinates.length > 1) {
					setRouteCoordinates(data.newRouteCoordinates);
					routeCoordinatesRef.current = data.newRouteCoordinates;
				}
				if (data.originalRouteCoordinates && data.originalRouteCoordinates.length > 1) {
					setOriginalRouteCoordinates(data.originalRouteCoordinates);
				}
				setAutoRerouteNotification(data);
				speakDriverAlert(`Automatic route change activated. Conflicting movement at ${data.conflictJunctionName || 'intersection'}. Alternative route active.`);
			}
		});

		const unsubRouteAltActivated = realtimeService.subscribe('route:alternative_activated', (data: any) => {
			if (isMyTrip(data)) {
				if (Array.isArray(data.newRouteCoordinates) && data.newRouteCoordinates.length > 1) {
					setRouteCoordinates(data.newRouteCoordinates);
					routeCoordinatesRef.current = data.newRouteCoordinates;
				}
				if (Array.isArray(data.originalRouteCoordinates) && data.originalRouteCoordinates.length > 1) {
					setOriginalRouteCoordinates(data.originalRouteCoordinates);
				}
				if (data.newDistanceKm != null || data.newEtaMin != null) {
					setRouteInfo((prev) => ({
						distanceKm: Number(data.newDistanceKm ?? prev?.distanceKm ?? 0),
						durationMin: Number(data.newEtaMin ?? prev?.durationMin ?? 0),
					}));
				}
				setAutoRerouteNotification(data);
				toast({
					title: 'Alternative Route Activated',
					description: `Avoiding road overlap while preserving destination ${data.hospitalName || selectedHospitalRef.current?.name || 'Hospital'}.`,
				});
			}
		});

		const unsubConflict = realtimeService.subscribe('corridor:conflict_detected', (data: any) => {
			const curTripId = activeTripIdRef.current;
			if (
				data &&
				curTripId &&
				(data.tripId === curTripId || data.winnerTripId === curTripId || data.yieldTripId === curTripId || data.tripAId === curTripId || data.tripBId === curTripId)
			) {
				setConflictAlert(data);
				speakDriverAlert(`Traffic conflict detected at intersection. Coordinating priority.`);
			}
		});

		const unsubRoadConflict = realtimeService.subscribe('route:road_conflict_detected', (data: any) => {
			const curTripId = activeTripIdRef.current;
			if (data && curTripId && (data.tripAId === curTripId || data.tripBId === curTripId)) {
				setConflictAlert(data);
			}
		});

		const unsubRouteRecalc = realtimeService.subscribe('corridor:route_recalculated', (data: any) => {
			if (isMyTrip(data)) {
				toast({
					title: 'Corridor Route Updated',
					description: `Junction sequence refreshed with ${data.newJunctionsCount} intersections.`,
				});
			}
		});

		const unsubDeviation = realtimeService.subscribe('ambulance:route_deviation', (data: any) => {
			if (isMyTrip(data)) {
				setDeviationWarning(data);
				speakDriverAlert(`Caution: Route deviation detected. ${data.message || ''}`);
			}
		});

		const unsubDiversion = realtimeService.subscribe('ambulance:unauthorized_destination', (data: any) => {
			if (isMyTrip(data)) {
				setDeviationWarning(data);
				speakDriverAlert(`Warning: Approaching unauthorized destination.`);
			}
		});

		const unsubStop = realtimeService.subscribe('ambulance:unexpected_stop', (data: any) => {
			if (isMyTrip(data)) {
				setDeviationWarning(data);
			}
		});

		const unsubChangeApprove = realtimeService.subscribe('ambulance:destination_change_approved', (data: any) => {
			if (isMyTrip(data) && data.hospitalId && Number.isFinite(data.destinationLat) && Number.isFinite(data.destinationLng)) {
				approvedDestination.current?.({ id: data.hospitalId, name: data.hospitalName, address: data.hospitalAddress ?? '',
					latitude: data.destinationLat, longitude: data.destinationLng, distance: 0 });
				setDeviationWarning(null);
				toast({
					title: 'Destination Change Approved',
					description: `Authorized routing to ${data.hospitalName || 'new hospital'}.`,
				});
				speakDriverAlert(`Destination change updated.`);
			}
		});

		const unsubChangeReject = realtimeService.subscribe('ambulance:destination_change_rejected', (data: any) => {
			if (isMyTrip(data)) {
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
			unsubRouteAltActivated();
			unsubConflict();
			unsubRoadConflict();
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

	// Resolve exact turn icon across OSRM strings, TomTom maneuver enums, angles, and text instructions
	const renderManeuverIcon = (maneuver: NavigationStep | null | undefined, className = 'h-4 w-4 stroke-[2.5]') => {
		const mod = String(maneuver?.modifier || '').toLowerCase();
		const mType = String(maneuver?.type || '').toLowerCase();
		const text = String(maneuver?.instruction || '').toLowerCase();
		const numericAngle = /^-?\d+(\.\d+)?$/.test(mod.trim()) ? parseFloat(mod.trim()) : null;

		if (mType.includes('arrive') || text.includes('arrived') || text.includes('destination')) {
			return <Flag className={className} />;
		}
		if (
			mod.includes('uturn') ||
			mType.includes('uturn') ||
			text.includes('u-turn') ||
			text.includes('uturn') ||
			(numericAngle !== null && Math.abs(numericAngle) >= 150)
		) {
			return <RotateCcw className={className} />;
		}
		if (
			mod.includes('left') ||
			mType.includes('left') ||
			text.includes('turn left') ||
			text.includes('bear left') ||
			text.includes('keep left') ||
			text.includes('sharp left') ||
			(numericAngle !== null && numericAngle < -20)
		) {
			return <CornerUpLeft className={className} />;
		}
		if (
			mod.includes('right') ||
			mType.includes('right') ||
			text.includes('turn right') ||
			text.includes('bear right') ||
			text.includes('keep right') ||
			text.includes('sharp right') ||
			(numericAngle !== null && numericAngle > 20)
		) {
			return <CornerUpRight className={className} />;
		}
		return <ArrowUp className={className} />;
	};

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

	// Calculate real-time distance travelled (actual cumulative road/GPS progress with straight-line fallback)
	const distanceTravelledKm = useMemo(() => {
		if (cumulativeTravelledKm > 0) return Number(cumulativeTravelledKm.toFixed(1));
		if (!tripStartPos || !currentPosition) return 0;
		return Number(calculateDistanceKm(tripStartPos[0], tripStartPos[1], currentPosition[0], currentPosition[1]).toFixed(1));
	}, [cumulativeTravelledKm, tripStartPos, currentPosition]);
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
				sessionStorage.removeItem('activeTripId');
			} catch (err) {
				console.warn('[DriverDashboard] Could not fetch driver profile:', err);
			}
		};
		void loadDriverDetails();
		return () => { mounted = false; };
	}, []);

	// Senior Geospatial Geolocation Engine (Strict Mode Isolation + Real GPS Reliability)
	const handleProcessGpsFix = useCallback((
		lat: number,
		lng: number,
		accuracyM: number | null,
		speedMps: number | null,
		sourceLabel: string,
		fixMode: MovementMode = 'REAL_GPS',
		headingDeg: number | null = null,
		fixTimestampMs: number = Date.now(),
	) => {
		if (!isValidCoordinate(lat, lng)) {
			console.warn('[Geolocation Error] Rejected invalid coordinates:', lat, lng);
			return;
		}

		// STRICT MODE ISOLATION: Real GPS never overwrites Simulation Mode;
		// conversely manual reset only updates Real GPS if switching back explicitly.
		if (fixMode === 'REAL_GPS' && movementModeRef.current === 'SIMULATION') {
			return;
		}

		let nextPosition: [number, number] = [lat, lng];
		const now = Date.now();

		if (fixMode === 'REAL_GPS') {
			const evaluated = evaluateIncomingGpsFix(
				realGpsStateRef.current,
				{
					latitude: lat,
					longitude: lng,
					timestamp: fixTimestampMs,
					accuracyM,
					speedMps,
					heading: headingDeg,
				},
				now,
			);
			realGpsStateRef.current = evaluated.nextState;

			if (!evaluated.accepted) {
				if (evaluated.reason === 'DUPLICATE_STATIC') {
					lastGpsUpdateMsRef.current = now;
					setLastGpsUpdateMs(now);
					setCurrentSpeedKmh(0);
					speedKmhRef.current = 0;
				} else if (evaluated.reason === 'POOR_ACCURACY' && accuracyM !== null) {
					setGpsAccuracyM(accuracyM);
					setLocationMessage(`Weak GPS (±${Math.round(accuracyM)}m) — holding last confirmed fix`);
				}
				return;
			}

			nextPosition = evaluated.position || nextPosition;
			bearingRef.current = evaluated.bearing;
			speedKmhRef.current = evaluated.speedKmh;
			setBearing(evaluated.bearing);
			setCurrentSpeedKmh(evaluated.speedKmh);
			if (activeTripIdRef.current) {
				setCumulativeTravelledKm(Number((evaluated.nextState.cumulativeTravelledM / 1000).toFixed(2)));
			}
		} else {
			// SIMULATION mode update
			if (headingDeg !== null && Number.isFinite(headingDeg)) {
				bearingRef.current = Math.round(headingDeg);
				setBearing(bearingRef.current);
			}
			if (typeof speedMps === 'number' && speedMps >= 0) {
				speedKmhRef.current = Math.round(speedMps * 3.6);
				setCurrentSpeedKmh(speedKmhRef.current);
			}
		}

		latestPositionRef.current = nextPosition;
		lastGpsUpdateMsRef.current = now;
		setCurrentPosition(nextPosition);

		// ONLY update nearbyCenter when moving > 10km (Stops hospital API re-query storm!)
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
			if (distFromLastCenterKm >= 10.0) {
				lastNearbyCenterRef.current = nextPosition;
				setNearbyCenter(nextPosition);
			}
		}

		if (accuracyM !== null) setGpsAccuracyM(accuracyM);
		setLastGpsUpdateMs(now);
		setLocationMessage(fixMode === 'SIMULATION' ? `Simulation (${sourceLabel})` : `Connected (${sourceLabel})`);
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
					void triggerDestinationArrivalRef.current?.(currentHospital);
					return;
				}
			} else {
				arrivalChecksRef.current = 0;
			}

			// When in REAL_GPS mode, compute live remaining distance & ETA dynamically
			if (fixMode === 'REAL_GPS') {
				const updatedDistKm = Number((distToHospitalM / 1000).toFixed(2));
				const refSpeed = Math.max(20, speedKmhRef.current || 35);
				const updatedEtaMin = Math.max(1, Math.round((updatedDistKm / refSpeed) * 60));
				setRouteInfo({ distanceKm: updatedDistKm, durationMin: updatedEtaMin });
			}

			if (fixMode === 'REAL_GPS' && currentRoute && currentRoute.length > 1) {
				// Ignore inaccurate GPS readings so signal spikes never trigger false route recalculation
				const isReliableFix = accuracyM === null || accuracyM <= 65;
				if (isReliableFix) {
					const crossTrackM = calculateCrossTrackDistanceMeters(nextPosition, currentRoute);
					const deviationThresholdM = Math.max(70, (accuracyM || 20) + 35);
					const requiredConsecutive = crossTrackM > Math.max(120, deviationThresholdM * 1.5) ? 2 : 3;

					if (crossTrackM > deviationThresholdM) {
						consecutiveDeviationsRef.current += 1;
						if (consecutiveDeviationsRef.current >= requiredConsecutive) {
							consecutiveDeviationsRef.current = 0;
							const cooldownOk = (now - lastRerouteTimeRef.current) > 12000;
							const failureBackoffOk = (now - lastRerouteFailedTimeRef.current) > 15000;
							if (!isReroutingRef.current && cooldownOk && failureBackoffOk) {
								void triggerAutomaticRerouteRef.current?.(nextPosition, currentHospital);
							}
						}
					} else {
						consecutiveDeviationsRef.current = 0;
					}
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
		timestamp: hookGpsTimestamp,
		isLoading: isGpsLoading,
		error: gpsError,
		isAccuracyLow,
		refresh: refreshGpsLocation,
	} = useCurrentLocation({ autoWatch: true, lowAccuracyThresholdM: 100 });

	// Sync verified GPS fixes to the navigation engine ONLY when in REAL_GPS mode
	useEffect(() => {
		if (movementModeRef.current === 'SIMULATION') {
			return;
		}
		if (gpsLocation && isValidCoordinate(gpsLocation[0], gpsLocation[1])) {
			handleProcessGpsFix(
				gpsLocation[0],
				gpsLocation[1],
				hookAccuracyM,
				hookSpeedKmh !== null ? hookSpeedKmh / 3.6 : null,
				isAccuracyLow ? `GPS (±${Math.round(hookAccuracyM || 0)}m)` : 'High-Accuracy GPS',
				'REAL_GPS',
				hookHeading,
				hookGpsTimestamp || Date.now(),
			);
		}
	}, [gpsLocation, hookAccuracyM, hookSpeedKmh, hookHeading, hookGpsTimestamp, isAccuracyLow, handleProcessGpsFix]);

	// Watchdog for real GPS disconnection / stale telemetry (never generates fake coordinates)
	useEffect(() => {
		const watchdogId = window.setInterval(() => {
			if (movementModeRef.current !== 'REAL_GPS') return;
			if (isRealGpsStale(realGpsStateRef.current, Date.now(), 25000)) {
				setCurrentSpeedKmh(0);
				speedKmhRef.current = 0;
				setLocationMessage('GPS Disconnected — Last confirmed position held');
			}
		}, 5000);
		return () => window.clearInterval(watchdogId);
	}, []);

	// Synchronize location status messages and loading state (strictly respect active movement mode)
	useEffect(() => {
		if (movementModeRef.current === 'SIMULATION') {
			return;
		}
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
	// Constant total road distance of current active route (does not shrink as remaining km decreases)
	const totalRouteKm = useMemo(() => {
		if (activeRouteCandidate?.distanceKm && activeRouteCandidate.distanceKm > 0) {
			return activeRouteCandidate.distanceKm;
		}
		const profile = buildRouteProfile(routeCoordinates);
		if (profile && profile.totalMeters > 0) {
			return Number((profile.totalMeters / 1000).toFixed(2));
		}
		return routeInfo?.distanceKm ?? null;
	}, [activeRouteCandidate, routeCoordinates, routeInfo?.distanceKm]);
	const recommendedRouteIndex = useMemo(
		() => getRecommendedRouteIndex(routeCandidates, activeRouteIndex),
		[routeCandidates, activeRouteIndex]
	);
	const recommendedRouteCandidate = recommendedRouteIndex !== null ? routeCandidates[recommendedRouteIndex] : null;
	const trafficHotspots = activeRouteCandidate?.traffic.hotspots || [];

	const triggerDestinationArrival = async (hospital: NearbyHospital, overrideDistanceKm?: number) => {
		const tId = activeTripIdRef.current || activeTripId;
		if (!tId) return;
		activeTripIdRef.current = null;
		console.log('[Destination Reached] Ambulance arrived at hospital:', hospital.name);

		const finalDistKm =
			overrideDistanceKm && overrideDistanceKm > 0
				? overrideDistanceKm
				: cumulativeTravelledKm > 0
					? cumulativeTravelledKm
					: routeInfo?.distanceKm;

		setHasArrived(true);
		setArrivalModalData({
			hospitalName: hospital.name,
			hospitalAddress: hospital.address,
			completedAt: new Date().toLocaleTimeString(),
			distanceKm: finalDistKm,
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
			activeTripIdRef.current = null;
			setStartedHospitalId(null);
			setSelectedHospitalId(null);
			setRouteCoordinates([]);
			setRouteCandidates([]);
			setRouteInfo(null);
			setRouteMessage('Click a hospital to show easiest path.');
			setCumulativeTravelledKm(0);
			setIsSimulatingDrive(false);
			setIsSimPaused(false);
			simSessionRef.current = null;
			movementModeRef.current = 'REAL_GPS';
			setCorridorProgress(null);
			setConflictAlert(null);
			lastPreemptJunctionRef.current = null;
			sessionStorage.removeItem('activeTripId');
			setTripMonitorState((prev) => ({
				...prev,
				dbStatus: 'COMPLETED',
			}));
			toast({
				title: 'Trip Completed — Destination Reached',
				description: `Ambulance has arrived at ${hospital.name}. Emergency team alerted.`,
			});
		}
	};
	triggerDestinationArrivalRef.current = triggerDestinationArrival;

	trafficSignalsRef.current = trafficSignals;

	const triggerAutomaticReroute = async (currPos: [number, number], hospital: NearbyHospital) => {
		if (isReroutingRef.current) return;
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
			const candidates = buildRouteCandidates(routes, trafficSignalsRef.current);
			const bestRoute = candidates[0];
			const isValidNewRoute = Boolean(
				bestRoute &&
				Array.isArray(bestRoute.coordinates) &&
				bestRoute.coordinates.length >= 2 &&
				Number.isFinite(bestRoute.distanceKm) &&
				bestRoute.distanceKm > 0 &&
				bestRoute.coordinates.every(
					(pt) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])
				)
			);

			if (isValidNewRoute && bestRoute) {
				// Replace outdated route ONLY after valid new route is confirmed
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

				const liveTripId = activeTripIdRef.current;
				if (liveTripId) {
					setRouteSwitchMeta((prev) => ({ count: prev.count + 1, lastReason: 'Automatic GPS route recalculation' }));
					void tripApi.reportRouteSwitch(liveTripId, {
						reason: 'Automatic GPS route deviation recalculation',
						fromRouteLabel: 'Previous Route',
						toRouteLabel: bestRoute.label,
						toEtaMin: bestRoute.durationMin,
						distanceKm: bestRoute.distanceKm,
						newRouteCoordinates: bestRoute.coordinates,
						trafficLevel: bestRoute.traffic.level,
						redSignals: bestRoute.traffic.redSignals,
					}).catch(() => { });
				}
			} else {
				// Retain previous valid route when recalculation returns empty/invalid data
				lastRerouteFailedTimeRef.current = Date.now();
				setRerouteMessage('Retaining current route; retrying shortly.');
			}
		} catch (err) {
			console.warn('[Automatic Reroute Warning]', err);
			lastRerouteFailedTimeRef.current = Date.now();
			setRerouteMessage('Unable to calculate new road path. Retaining current route.');
		} finally {
			setIsRerouting(false);
			isReroutingRef.current = false;
			setTimeout(() => {
				setRerouteMessage(null);
			}, 4000);
		}
	};
	triggerAutomaticRerouteRef.current = triggerAutomaticReroute;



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

		let lastSentLat: number | null = null;
		let lastSentLng: number | null = null;
		let lastSentAt = 0;

		const sendLatestLocation = () => {
			const pos = latestPositionRef.current;
			if (!pos) {
				return;
			}
			const nowMs = Date.now();
			const sameSpot = lastSentLat === pos[0] && lastSentLng === pos[1];
			// Avoid unnecessary DB writes when completely stationary (<8s heartbeat gap),
			// while sending brisk 2.5s updates whenever moving smoothly.
			if (sameSpot && (nowMs - lastSentAt) < 8000) {
				return;
			}
			lastSentLat = pos[0];
			lastSentLng = pos[1];
			lastSentAt = nowMs;

			const activeSim = movementModeRef.current === 'SIMULATION' ? simSessionRef.current : null;
			tripApi
				.updateLocation(activeTripId, {
					latitude: pos[0],
					longitude: pos[1],
					timestamp: movementModeRef.current === 'REAL_GPS'
						? (realGpsStateRef.current.lastTimestamp || nowMs)
						: nowMs,
					heading: bearingRef.current,
					speedKmh: speedKmhRef.current,
					movementMode: movementModeRef.current,
					routeDistanceTravelledKm: cumulativeTravelledKm > 0 ? cumulativeTravelledKm : undefined,
					gpsAccuracyM: gpsAccuracyM ?? undefined,
					batteryLevel: batteryLevel ?? undefined,
					signalType,
					...(activeSim
						? {
							simulationStatus: activeSim.status,
							simulationSpeedKmh: activeSim.speedKmh,
							simulationTraveledMeters: activeSim.traveledMeters,
						}
						: {}),
				})
				.then((response) => {
					if (response?.autoEnded) {
						const endedAt = new Date().toISOString();
						setActiveTripId(null);
						activeTripIdRef.current = null;
						sessionStorage.removeItem('activeTripId');
						setStartedHospitalId(null);
						setCorridorProgress(null);
						setHasArrived(true);
						setArrivalModalData({
							hospitalName: response.arrivalSummary?.hospitalName || selectedHospitalRef.current?.name || 'Destination Hospital',
							hospitalAddress: selectedHospitalRef.current?.address,
							completedAt: response.arrivalSummary?.arrivedAt
								? new Date(response.arrivalSummary.arrivedAt).toLocaleTimeString()
								: new Date().toLocaleTimeString(),
							distanceKm: response.arrivalSummary?.totalDistanceKm || cumulativeTravelledKm || routeInfo?.distanceKm,
							durationMin: response.arrivalSummary?.totalDurationMin || routeInfo?.durationMin,
						});
						setTripMonitorState((prev) => ({
							...prev,
							dbStatus: 'COMPLETED',
						}));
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
							title: 'Trip Completed — Destination Reached',
							description: response.message || 'Hospital geofence reached. Trip completed automatically.',
						});
					}
				})
				.catch(() => { });
		};

		sendLatestLocation();
		const intervalId = window.setInterval(sendLatestLocation, 2500);

		return () => {
			window.clearInterval(intervalId);
		};
	}, [activeTripId, batteryLevel, gpsAccuracyM, signalType, cumulativeTravelledKm, toast]);

	// Continuous 60fps Polyline-Interpolated Simulation Engine (Start / Pause / Resume / Stop / Restart)
	const stopSimRafLoop = useCallback(() => {
		if (simRafIdRef.current !== null) {
			cancelAnimationFrame(simRafIdRef.current);
			simRafIdRef.current = null;
		}
		if (simIntervalRef.current) {
			clearInterval(simIntervalRef.current);
			simIntervalRef.current = null;
		}
	}, []);

	const startSimRafLoop = useCallback(() => {
		stopSimRafLoop();
		let lastUiRouteUpdateMs = 0;

		const tick = (rafNowMs: number) => {
			const session = simSessionRef.current;
			if (!session || session.status !== 'RUNNING') {
				simRafIdRef.current = null;
				return;
			}

			const { session: nextSession, point } = advanceSimulation(session, Date.now());
			simSessionRef.current = nextSession;

			if (!point) {
				simRafIdRef.current = null;
				return;
			}

			bearingRef.current = point.bearing;
			speedKmhRef.current = point.arrived ? 0 : Math.round(nextSession.speedKmh);
			latestPositionRef.current = [point.lat, point.lng];
			setCurrentPosition([point.lat, point.lng]);
			setBearing(point.bearing);
			setCurrentSpeedKmh(speedKmhRef.current);

			// Update ETA/distance HUD smoothly (~4x/sec) without re-rendering heavy React lists every frame
			if ((rafNowMs - lastUiRouteUpdateMs) >= 240 || point.arrived) {
				lastUiRouteUpdateMs = rafNowMs;
				const traveledKm = Number((point.traveledMeters / 1000).toFixed(2));
				const remainingKm = Number((point.remainingMeters / 1000).toFixed(2));
				const etaMin = point.arrived
					? 0
					: Math.max(1, Math.round((remainingKm / Math.max(15, nextSession.speedKmh)) * 60));

				setCumulativeTravelledKm(traveledKm);
				setRouteInfo({ distanceKm: remainingKm, durationMin: etaMin });
				setLastGpsUpdateMs(Date.now());
				setLocationMessage('Simulation (Corridor Drive)');
			}

			if (point.arrived) {
				stopSimRafLoop();
				setIsSimulatingDrive(false);
				setIsSimPaused(false);
				setCurrentSpeedKmh(0);
				handleProcessGpsFix(point.lat, point.lng, 2, 0, 'Arrival', 'SIMULATION', point.bearing, Date.now());
				const hosp = selectedHospitalRef.current;
				const traveledKm = Number((point.traveledMeters / 1000).toFixed(2));
				if (hosp) {
					if (activeTripIdRef.current && triggerDestinationArrivalRef.current) {
						void triggerDestinationArrivalRef.current(hosp, traveledKm);
					} else {
						setHasArrived(true);
						setArrivalModalData({
							hospitalName: hosp.name,
							hospitalAddress: hosp.address,
							completedAt: new Date().toLocaleTimeString(),
							distanceKm: traveledKm || routeInfo?.distanceKm,
							durationMin: routeInfo?.durationMin,
						});
						toast({
							title: 'Destination Reached',
							description: `Simulation arrived at ${hosp.name}.`,
						});
					}
				}
				return;
			}

			simRafIdRef.current = requestAnimationFrame(tick);
		};

		simRafIdRef.current = requestAnimationFrame(tick);
	}, [stopSimRafLoop, handleProcessGpsFix]);

	useEffect(() => {
		return () => stopSimRafLoop();
	}, [stopSimRafLoop]);

	// Best-effort Screen Wake Lock while an active trip or simulation is running
	useEffect(() => {
		if (!isSimulatingDrive && !activeTripId) {
			return;
		}
		let wakeLockSentinel: any = null;
		let disposed = false;

		const acquireWakeLock = async () => {
			if (disposed || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
			if (document.visibilityState !== 'visible') return;
			try {
				wakeLockSentinel = await (navigator as any).wakeLock.request('screen');
			} catch {
				// Ignore unsupported/battery-saver rejections
			}
		};

		const handleVis = () => {
			if (document.visibilityState === 'visible') {
				void acquireWakeLock();
			}
		};

		void acquireWakeLock();
		document.addEventListener('visibilitychange', handleVis);
		return () => {
			disposed = true;
			document.removeEventListener('visibilitychange', handleVis);
			try {
				void wakeLockSentinel?.release?.();
			} catch {
				// Ignore release errors
			}
		};
	}, [isSimulatingDrive, activeTripId]);

	// Foreground resync on unlock / tab return: reconnect SSE, catch up Simulation by elapsed time, or refresh Real GPS
	useEffect(() => {
		const syncOnForeground = async () => {
			if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
				return;
			}

			const tripId = activeTripIdRef.current;
			realtimeService.connect(tripId || undefined);

			if (movementModeRef.current === 'SIMULATION' && simSessionRef.current?.status === 'RUNNING') {
				const nowMs = Date.now();
				let { session: caughtUp, point } = advanceSimulation(
					simSessionRef.current,
					nowMs,
					Number.POSITIVE_INFINITY
				);

				if (tripId) {
					try {
						const remoteTrip = await tripApi.getStatus(tripId);
						if (remoteTrip?.status === 'COMPLETED') {
							stopSimRafLoop();
							simSessionRef.current = { ...caughtUp, status: 'COMPLETED', lastTickMs: null };
							setIsSimulatingDrive(false);
							setIsSimPaused(false);
							setCurrentSpeedKmh(0);
							setActiveTripId(null);
							activeTripIdRef.current = null;
							sessionStorage.removeItem('activeTripId');
							setStartedHospitalId(null);
							setCorridorProgress(null);
							setHasArrived(true);
							const hosp = selectedHospitalRef.current;
							setArrivalModalData({
								hospitalName: remoteTrip.hospitalName || hosp?.name || 'Destination Hospital',
								hospitalAddress: hosp?.address,
								completedAt: remoteTrip.completedAt
									? new Date(remoteTrip.completedAt).toLocaleTimeString()
									: new Date().toLocaleTimeString(),
								distanceKm: remoteTrip.totalDistanceKm ?? Number(((caughtUp.traveledMeters || 0) / 1000).toFixed(2)),
								durationMin: remoteTrip.totalDurationMin,
							});
							return;
						}

						const remoteMeters = Number(remoteTrip?.simulationState?.traveledMeters ?? 0);
						if (caughtUp.profile && remoteMeters > caughtUp.traveledMeters) {
							const remotePt = interpolatePositionAlongRoute(caughtUp.profile, remoteMeters);
							caughtUp = {
								...caughtUp,
								traveledMeters: remotePt.traveledMeters,
								lastTickMs: nowMs,
								currentLat: remotePt.lat,
								currentLng: remotePt.lng,
								bearing: remotePt.bearing,
								status: remotePt.arrived ? 'COMPLETED' : 'RUNNING',
							};
							point = remotePt;
						}
					} catch {
						// Continue with local elapsed-time catch-up if offline
					}
				}

				simSessionRef.current = caughtUp;
				if (point) {
					bearingRef.current = point.bearing;
					speedKmhRef.current = point.arrived ? 0 : Math.round(caughtUp.speedKmh);
					latestPositionRef.current = [point.lat, point.lng];
					setCurrentPosition([point.lat, point.lng]);
					setBearing(point.bearing);
					setCurrentSpeedKmh(speedKmhRef.current);

					const traveledKm = Number((point.traveledMeters / 1000).toFixed(2));
					const remainingKm = Number((point.remainingMeters / 1000).toFixed(2));
					const etaMin = point.arrived
						? 0
						: Math.max(1, Math.round((remainingKm / Math.max(15, caughtUp.speedKmh)) * 60));
					setCumulativeTravelledKm(traveledKm);
					setRouteInfo({ distanceKm: remainingKm, durationMin: etaMin });
					setLastGpsUpdateMs(nowMs);
					setLocationMessage('Simulation (Corridor Drive)');

					if (point.arrived) {
						stopSimRafLoop();
						setIsSimulatingDrive(false);
						setIsSimPaused(false);
						setCurrentSpeedKmh(0);
						handleProcessGpsFix(point.lat, point.lng, 2, 0, 'Arrival', 'SIMULATION', point.bearing, nowMs);
						const hosp = selectedHospitalRef.current;
						if (hosp && activeTripIdRef.current && triggerDestinationArrivalRef.current) {
							void triggerDestinationArrivalRef.current(hosp, traveledKm);
						}
						return;
					}
				}
				startSimRafLoop();
				return;
			}

			if (movementModeRef.current === 'REAL_GPS') {
				void refreshGpsLocation();
				if (tripId) {
					try {
						const remoteTrip = await tripApi.getStatus(tripId);
						if (remoteTrip?.status === 'COMPLETED') {
							setActiveTripId(null);
							activeTripIdRef.current = null;
							sessionStorage.removeItem('activeTripId');
							setStartedHospitalId(null);
							setCorridorProgress(null);
							setHasArrived(true);
							const hosp = selectedHospitalRef.current;
							setArrivalModalData({
								hospitalName: remoteTrip.hospitalName || hosp?.name || 'Destination Hospital',
								hospitalAddress: hosp?.address,
								completedAt: remoteTrip.completedAt
									? new Date(remoteTrip.completedAt).toLocaleTimeString()
									: new Date().toLocaleTimeString(),
								distanceKm: remoteTrip.totalDistanceKm,
								durationMin: remoteTrip.totalDurationMin,
							});
						}
					} catch {
						// Ignore transient network errors on resume
					}
				}
			}
		};

		const handleVisibility = () => {
			if (document.visibilityState === 'visible') {
				void syncOnForeground();
			}
		};
		const handlePageShow = () => void syncOnForeground();

		document.addEventListener('visibilitychange', handleVisibility);
		window.addEventListener('pageshow', handlePageShow);
		window.addEventListener('focus', handlePageShow);
		return () => {
			document.removeEventListener('visibilitychange', handleVisibility);
			window.removeEventListener('pageshow', handlePageShow);
			window.removeEventListener('focus', handlePageShow);
		};
	}, [stopSimRafLoop, startSimRafLoop, handleProcessGpsFix, refreshGpsLocation]);

	// Keep active/paused simulation smoothly projected if corridor route is recalculated mid-drive
	useEffect(() => {
		if ((isSimulatingDrive || isSimPaused) && simSessionRef.current && routeCoordinates.length >= 2) {
			if (simSessionRef.current.profile?.coordinates !== routeCoordinates) {
				simSessionRef.current = rerouteSimulationSession(simSessionRef.current, routeCoordinates);
			}
		}
	}, [routeCoordinates, isSimulatingDrive, isSimPaused]);

	const handleStartSimulationDrive = () => {
		const activeRoute = routeCoordinatesRef.current.length >= 2 ? routeCoordinatesRef.current : routeCoordinates;
		if (!activeRoute || activeRoute.length < 2) {
			toast({ title: 'No active route to simulate' });
			return;
		}

		const unitId = ambulanceInfo?.vehicleNumber || sessionTabIdRef.current;
		const wasPaused = simSessionRef.current?.status === 'PAUSED';
		const baseSession =
			simSessionRef.current && simSessionRef.current.ambulanceId === unitId
				? simSessionRef.current
				: createSimulationSession(unitId, activeRoute, simSpeedKmhRef.current);

		const nowMs = Date.now();
		const nextSession = startOrResumeSimulation(baseSession, activeRoute, nowMs, simSpeedKmhRef.current);
		simSessionRef.current = nextSession;
		movementModeRef.current = 'SIMULATION';

		if (activeTripIdRef.current && nextSession.currentLat !== null && nextSession.currentLng !== null) {
			void tripApi.updateLocation(activeTripIdRef.current, {
				latitude: nextSession.currentLat,
				longitude: nextSession.currentLng,
				timestamp: nowMs,
				heading: nextSession.bearing,
				speedKmh: Math.round(nextSession.speedKmh),
				movementMode: 'SIMULATION',
				simulationStatus: nextSession.status,
				simulationSpeedKmh: nextSession.speedKmh,
				simulationTraveledMeters: nextSession.traveledMeters,
			}).catch(() => {});
		}

		if (!wasPaused) {
			setActiveManeuverIndex(0);
			spokenManeuverMilestonesRef.current.clear();
			setCumulativeTravelledKm(0);
		}

		setIsSimulatingDrive(true);
		setIsSimPaused(false);
		setFollowMode(true);
		setLocationMessage('Simulation (Corridor Drive)');

		speakDriverAlert(wasPaused ? 'Resuming corridor drive simulation.' : 'Corridor navigation active. Starting smooth drive.');
		toast({
			title: wasPaused ? 'Simulation Resumed' : 'Smooth Drive Navigation Active',
			description: wasPaused
				? 'Continuing smoothly from paused road position.'
				: 'Vehicle is gliding along the calculated road route.',
		});

		startSimRafLoop();
	};

	const handlePauseSimulationDrive = () => {
		stopSimRafLoop();
		if (simSessionRef.current) {
			simSessionRef.current = pauseSimulation(simSessionRef.current);
			if (
				activeTripIdRef.current &&
				simSessionRef.current.currentLat !== null &&
				simSessionRef.current.currentLng !== null
			) {
				void tripApi.updateLocation(activeTripIdRef.current, {
					latitude: simSessionRef.current.currentLat,
					longitude: simSessionRef.current.currentLng,
					timestamp: Date.now(),
					heading: simSessionRef.current.bearing,
					speedKmh: 0,
					movementMode: 'SIMULATION',
					simulationStatus: 'PAUSED',
					simulationSpeedKmh: simSessionRef.current.speedKmh,
					simulationTraveledMeters: simSessionRef.current.traveledMeters,
				}).catch(() => {});
			}
		}
		setIsSimulatingDrive(false);
		setIsSimPaused(true);
		setCurrentSpeedKmh(0);
		speedKmhRef.current = 0;
		setLocationMessage('Simulation Paused');
		toast({ title: 'Simulation Paused' });
	};

	const handleStopSimulationDrive = () => {
		stopSimRafLoop();
		const activeRoute = routeCoordinatesRef.current.length >= 2 ? routeCoordinatesRef.current : routeCoordinates;
		if (simSessionRef.current) {
			simSessionRef.current = stopSimulation(simSessionRef.current);
			if (
				activeTripIdRef.current &&
				simSessionRef.current.currentLat !== null &&
				simSessionRef.current.currentLng !== null
			) {
				void tripApi.updateLocation(activeTripIdRef.current, {
					latitude: simSessionRef.current.currentLat,
					longitude: simSessionRef.current.currentLng,
					timestamp: Date.now(),
					heading: simSessionRef.current.bearing,
					speedKmh: 0,
					movementMode: 'SIMULATION',
					simulationStatus: 'STOPPED',
					simulationSpeedKmh: simSessionRef.current.speedKmh,
					simulationTraveledMeters: 0,
				}).catch(() => {});
			}
		}
		setIsSimulatingDrive(false);
		setIsSimPaused(false);
		setCumulativeTravelledKm(0);
		setCurrentSpeedKmh(0);
		speedKmhRef.current = 0;

		if (activeRoute && activeRoute.length > 0) {
			const startPt = activeRoute[0];
			handleProcessGpsFix(startPt[0], startPt[1], 5, 0, 'Reset Position', 'SIMULATION', 0, Date.now());
		}

		// Release SIMULATION lock back to REAL_GPS when stopped cleanly
		movementModeRef.current = 'REAL_GPS';
		toast({ title: 'Simulation Stopped & Reset to Origin' });
	};

	const routeRequest = useRef(0);
	const handleHospitalSelect = async (hospital: NearbyHospital) => {
		const requestId = ++routeRequest.current;
		const tripAtSelection = activeTripIdRef.current;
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
			if (requestId !== routeRequest.current || tripAtSelection !== activeTripIdRef.current) return;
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

				if (activeTripIdRef.current) {
					setStartedHospitalId(hospital.id);
					void tripApi.changeHospital(activeTripIdRef.current, {
						hospitalId: hospital.id,
						hospitalName: hospital.name,
						hospitalAddress: hospital.address,
						destination: { latitude: hospital.latitude, longitude: hospital.longitude },
						route: { distanceKm: primaryRoute.distanceKm, etaMin: primaryRoute.durationMin },
						routeCoordinates: primaryRoute.coordinates,
					}).catch(() => toast({ title: "Route synchronization failed", description: "Check the destination and retry.", variant: "destructive" }));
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
			if (requestId === routeRequest.current) setIsLoadingRoute(false);
		}
	};

	approvedDestination.current = (hospital) => {
		hospital.distance = calculateDistanceKm(mapCenter[0], mapCenter[1], hospital.latitude, hospital.longitude);
		setHospitals(prev => [hospital, ...prev.filter(h => h.id !== hospital.id)]);
		setRouteCoordinates([]);
		setActiveSteps([]);
		setRouteInfo(null);
		void handleHospitalSelect(hospital);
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
				distanceKm: recommendedRouteCandidate.distanceKm,
				newRouteCoordinates: recommendedRouteCandidate.coordinates,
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

			const resolvedPolyline =
				(routeCoordinatesRef.current && routeCoordinatesRef.current.length > 1)
					? routeCoordinatesRef.current
					: (activeRouteCandidate?.coordinates && activeRouteCandidate.coordinates.length > 1)
						? activeRouteCandidate.coordinates
						: routeCoordinates;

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
				routeCoordinates: resolvedPolyline || [],
				sessionId: sessionTabIdRef.current,
				replaceTripId: activeTripIdRef.current || undefined,
			};

			console.log('[Trip Start] Request: POST /api/trip/start | Payload:', payloadDetails);

			const trip: any = await tripApi.startTrip(selectedHospital.id, {
				latitude: mapCenter[0],
				longitude: mapCenter[1],
				timestamp: Date.now(),
			}, payloadDetails);

			console.log('[Trip Start] Response:', trip);

			const resolvedTripId = String(trip?.id || trip?._id || `trip-${Date.now()}`);

			activeTripIdRef.current = resolvedTripId;
			setActiveTripId(resolvedTripId);
			if (trip?.ambulanceNumber) {
				setAmbulanceInfo((prev) => ({ ...(prev || {}), vehicleNumber: trip.ambulanceNumber }));
			}
			if (currentPosition) setTripStartPos(currentPosition);
			setTripStartedAtMs(Date.now());
			if (routeCandidates[activeRouteIndex]?.steps) {
				setActiveSteps(routeCandidates[activeRouteIndex].steps || []);
			}
			sessionStorage.setItem('activeTripId', resolvedTripId);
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
			activeTripIdRef.current = null;
			setStartedHospitalId(null);
			setSelectedHospitalId(null);
			setRouteCoordinates([]);
			setRouteCandidates([]);
			setRouteInfo(null);
			setRouteMessage('Click a hospital to show easiest path.');
			setCumulativeTravelledKm(0);
			setIsSimulatingDrive(false);
			setIsSimPaused(false);
			simSessionRef.current = null;
			movementModeRef.current = 'REAL_GPS';
			setCorridorProgress(null);
			setConflictAlert(null);
			lastPreemptJunctionRef.current = null;
			sessionStorage.removeItem('activeTripId');
			setTripMonitorState((prev) => ({
				...prev,
				dbStatus: 'COMPLETED',
			}));
			window.setTimeout(() => {
				window.location.reload();
			}, 400);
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

			<div className={`space-y-6 animate-in fade-in duration-300 ${isTabletMode ? 'space-y-3 p-1 sm:p-2' : ''}`}>
				<Card className={`overflow-hidden border-slate-200 dark:border-slate-800 shadow-md ${isTabletMode ? 'rounded-2xl bg-white dark:bg-card border' : 'shadow-lg'}`}>
					<CardContent className={`p-4 sm:p-6 ${isTabletMode ? 'p-3 sm:p-5' : ''}`}>
						<div className={`flex flex-col lg:flex-row gap-6 ${isTabletMode ? 'lg:flex-row gap-4' : ''}`}>
							<div className="flex-1 flex flex-col space-y-4 p-4 sm:p-0">
								<div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl border border-slate-100 dark:border-slate-800/60">
									<div>
										<h2 className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
											<MapPin className="h-5 w-5 text-blue-500" /> Live Navigation
										</h2>
										<p className="text-sm font-medium text-slate-500 dark:text-slate-400 mt-1">Real-time emergency routing and traffic avoidance.</p>
									</div>
									<div className="text-left sm:text-right space-y-2 w-full sm:w-auto">
										<div className="flex flex-col items-start sm:items-end gap-1.5">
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
											{!isTabletMode && (
												<Button
													size="sm"
													variant="outline"
													className="bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 h-8 text-xs font-bold shadow-sm"
													onClick={() => navigate('/ambulance')}
													title="Switch to dedicated In-Vehicle Ambulance Tablet HUD"
												>
													<Siren className="h-3.5 w-3.5 mr-1 text-emerald-600 dark:text-emerald-400" />
													Vehicle Tablet
												</Button>
											)}
										</div>
										<div className="flex flex-wrap items-center gap-1.5 pt-0.5 justify-start sm:justify-end text-[11px] font-medium text-slate-500">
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

								<div className="relative">
									{/* Responsive Top Navigation HUD: full-width above map on mobile (<sm), floating top-left overlay on desktop/tablet (sm+) */}
									{activeTripId && selectedHospital && (
										<div className="relative w-full mb-2.5 sm:mb-0 sm:absolute sm:top-3 sm:left-3 sm:w-[295px] md:w-[320px] sm:max-w-[calc(100%-5.5rem)] z-[60] pointer-events-auto animate-in fade-in slide-in-from-top-2 duration-300 space-y-1.5">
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
													className="bg-slate-950/95 hover:bg-slate-900 text-white backdrop-blur-md rounded-xl sm:rounded-full px-3 py-2 sm:px-2.5 sm:py-1 shadow-lg border border-slate-700/80 flex items-center justify-between gap-2 cursor-pointer select-none transition-all w-full"
													title="Click to expand navigation details"
												>
													<div className="flex items-center gap-1.5 min-w-0 flex-1">
														<div className="w-5 h-5 sm:w-4 sm:h-4 rounded-full bg-emerald-500 flex items-center justify-center text-white shrink-0 shadow-sm">
															{renderManeuverIcon(currentManeuver, 'h-3 w-3 sm:h-2.5 sm:w-2.5 stroke-[2.5]')}
														</div>
														<span className="text-xs sm:text-[11px] font-bold text-white truncate">
															{currentManeuver ? `In ${currentManeuver.distanceMeters}m: ${currentManeuver.instruction}` : `To ${selectedHospital.name}`}
														</span>
													</div>
													<div className="flex items-center gap-1.5 shrink-0">
														<span className="text-[10px] sm:text-[9px] font-mono font-bold bg-slate-900 px-1.5 py-0.5 rounded border border-slate-700 text-slate-200">
															{currentSpeedKmh} km/h
														</span>
														<span className="text-[10px] sm:text-[9px] font-mono font-bold text-amber-400">
															{routeInfo ? `${Math.round(routeInfo.durationMin)}m` : ''}
														</span>
														<ChevronDown className="h-3.5 w-3.5 sm:h-3 sm:w-3 text-slate-400" />
													</div>
												</div>
											) : (
												/* Compact Sleek Navigation Card */
												<div className="bg-slate-950/95 text-white backdrop-blur-md rounded-xl p-2.5 sm:p-2 shadow-xl border border-slate-700/80 space-y-2 sm:space-y-1.5 w-full">
													
													{/* 1. Turn-by-Turn Instruction Banner with Smooth Guidance */}
													<div className="flex flex-col gap-1 bg-emerald-950/40 border border-emerald-500/30 p-2 rounded-lg shadow-inner">
														<div className="flex items-center gap-2">
															<div className="w-7 h-7 rounded-lg bg-emerald-500 flex items-center justify-center text-white shadow-md shadow-emerald-500/20 shrink-0">
																{renderManeuverIcon(currentManeuver, 'h-4 w-4 stroke-[2.5]')}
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
																{totalRouteKm !== null ? `${totalRouteKm.toFixed(1)}k` : '--'}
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
													<div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 sm:pt-0.5 border-t border-slate-800/80 text-[10px] sm:text-[9px]">
														<span className="text-slate-400 font-medium truncate">
															{isSimulatingDrive ? 'Simulating Corridor Drive...' : 'Smooth Drive Simulator:'}
														</span>
														<div className="flex items-center gap-1.5 sm:gap-1 ml-auto">
															<Button
																size="sm"
																variant="outline"
																className={`h-7 sm:h-5 px-2.5 sm:px-1.5 text-[10px] sm:text-[9px] font-black rounded-md shadow-sm ${
																	isSimulatingDrive
																		? 'bg-amber-500 hover:bg-amber-600 text-slate-950 border-amber-400'
																		: 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-500'
																}`}
																onClick={isSimulatingDrive ? handlePauseSimulationDrive : handleStartSimulationDrive}
																title={isSimulatingDrive ? 'Pause ambulance drive simulation' : 'Start smooth ambulance drive simulation along corridor'}
															>
																{isSimulatingDrive ? (
																	<>
																		<Pause className="h-3 w-3 sm:h-2.5 sm:w-2.5 mr-1 sm:mr-0.5" />
																		Pause
																	</>
																) : (
																	<>
																		<Play className="h-3 w-3 sm:h-2.5 sm:w-2.5 mr-1 sm:mr-0.5" />
																		Test Drive
																	</>
																)}
															</Button>
															{(isSimulatingDrive || isSimPaused) && (
																<Button
																	size="sm"
																	variant="ghost"
																	className="h-7 sm:h-5 px-2 sm:px-1 text-[10px] sm:text-[9px] text-slate-300 hover:text-white"
																	onClick={handleStopSimulationDrive}
																	title="Reset simulation to origin"
																>
																	<Square className="h-3 w-3 sm:h-2.5 sm:w-2.5 mr-1 sm:mr-0.5" />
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
										</div>
									)}

								<div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-inner z-0 isolate">
									<MapCompass />

									{/* Floating Map Navigation Controls (Google Maps Style) */}
									<div className="absolute bottom-3 right-3 sm:bottom-4 sm:right-4 z-30 flex flex-col gap-2 pointer-events-auto">
										<Button
											size="sm"
											variant={followMode ? "default" : "secondary"}
											className={`h-9 px-3 rounded-full shadow-lg font-semibold text-xs flex items-center gap-1.5 transition-all ${followMode
													? 'bg-blue-600 hover:bg-blue-700 text-white ring-2 ring-blue-400/50'
													: 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50'
												}`}
											onClick={() => {
												setFollowMode(true);
												setMapRecenterNonce((prev) => prev + 1);
												toast({ title: 'Navigation centered on ambulance' });
											}}
										>
											<Navigation className={`h-3.5 w-3.5 ${followMode ? 'text-white' : 'text-blue-600 dark:text-blue-400'}`} />
											{followMode ? 'Following' : t('driver.recenterMap', 'Recenter')}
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
										onFollowModeChange={(following) => setFollowMode(following)}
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
														{t('driver.endTrip', 'COMPLETE TRIP')}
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
															{t('driver.startEmergency', 'Starting Emergency Trip...')}
														</>
													) : isLoadingRoute ? (
														t('driver.routeDeviationAlert', 'Calculating Navigation Route...')
													) : selectedHospital ? (
														`${t('driver.startEmergency', 'START TRIP TO')} ${selectedHospital.name.toUpperCase()}`
													) : (
														t('driver.selectHospital', 'Select Destination Hospital Below')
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
															{ambulanceInfo?.vehicleNumber || pairedVehicleNumber || user?.ambulanceNumber || '---'}
														</span>
													</div>
													<div>
														<span className="text-slate-400 block text-[10px] uppercase font-semibold">Driver Code</span>
														<span className="font-bold text-slate-900 dark:text-slate-100 font-mono">
															{driverProfile?.driverId || pairedDriverId || (user as any)?.driverId || '---'}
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
													{h.name} ({h.distance} km)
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
				<Dialog
					open={hasArrived}
					onOpenChange={(open) => {
						setHasArrived(open);
						if (!open) {
							setArrivalModalData(null);
							window.location.reload();
						}
					}}
				>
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
							onClick={() => {
								setHasArrived(false);
								setArrivalModalData(null);
								window.location.reload();
							}}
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