import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { tripApi, driverApi } from '@/services/api';
import { junctionApi } from '@/services/junctionService';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { Ambulance, MapPin, Clock, AlertTriangle, X, LogOut, Loader2, RefreshCw, Building2 } from 'lucide-react';
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap, Circle } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapCompass } from '@/components/MapCompass';

const DEFAULT_CENTER: [number, number] = [28.6139, 77.2090];

interface NearbyHospital {
	id: string;
	name: string;
	address: string;
	latitude: number;
	longitude: number;
	distance: number;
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

interface RouteResult {
	coordinates: [number, number][];
	distanceKm: number;
	durationMin: number;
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

interface FitRouteBoundsProps {
	routeCoordinates: [number, number][];
}

interface FollowCurrentLocationProps {
	position: [number, number];
}

interface BatteryManagerLike {
	level: number;
	addEventListener: (event: 'levelchange', listener: () => void) => void;
	removeEventListener: (event: 'levelchange', listener: () => void) => void;
}

const ambulanceIcon = new L.DivIcon({
	className: 'driver-ambulance-icon',
	html: `
		<div style="
			width: 42px;
			height: 42px;
			border-radius: 50%;
			background: #dc2626;
			display: flex;
			align-items: center;
			justify-content: center;
			border: 3px solid white;
			box-shadow: 0 4px 14px rgba(220, 38, 38, 0.5);
		">
			<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
				<path d="M10 10H6"/>
				<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/>
				<path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/>
				<path d="M8 8v4"/>
				<circle cx="17" cy="18" r="2"/>
				<circle cx="7" cy="18" r="2"/>
			</svg>
		</div>
	`,
	iconSize: [42, 42],
	iconAnchor: [21, 21],
});

const hospitalIcon = new L.DivIcon({
	className: 'driver-hospital-icon',
	html: `
		<div style="
			width: 34px;
			height: 34px;
			border-radius: 50%;
			background: #2563eb;
			display: flex;
			align-items: center;
			justify-content: center;
			border: 2px solid white;
			box-shadow: 0 3px 10px rgba(37, 99, 235, 0.45);
		">
			<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
				<path d="M12 6v12"/>
				<path d="M6 12h12"/>
				<rect x="3" y="3" width="18" height="18" rx="2"/>
			</svg>
		</div>
	`,
	iconSize: [34, 34],
	iconAnchor: [17, 17],
});

const nearestHospitalIcon = new L.DivIcon({
	className: 'driver-nearest-hospital-icon',
	html: `
		<div style="
			width: 44px;
			height: 44px;
			border-radius: 50%;
			background: #10b981;
			display: flex;
			align-items: center;
			justify-content: center;
			border: 3px solid white;
			box-shadow: 0 4px 14px rgba(16, 185, 129, 0.55);
			animation: pulse-ring 2s cubic-bezier(0.215, 0.61, 0.355, 1) infinite;
		">
			<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
				<path d="M12 6v12"/>
				<path d="M6 12h12"/>
				<rect x="3" y="3" width="18" height="18" rx="2"/>
			</svg>
		</div>
		<style>
			@keyframes pulse-ring {
				0% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.7); }
				70% { box-shadow: 0 0 0 10px rgba(16, 185, 129, 0); }
				100% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0); }
			}
		</style>
	`,
	iconSize: [44, 44],
	iconAnchor: [22, 22],
});

const trafficSignalRedIcon = new L.DivIcon({
	className: 'driver-traffic-signal-icon',
	html: `
		<div style="
			width: 24px;
			height: 24px;
			border-radius: 50%;
			background: #dc2626;
			border: 2px solid #ffffff;
			box-shadow: 0 2px 8px rgba(220, 38, 38, 0.55);
		"></div>
	`,
	iconSize: [24, 24],
	iconAnchor: [12, 12],
});

const trafficSignalGreenIcon = new L.DivIcon({
	className: 'driver-traffic-signal-icon',
	html: `
		<div style="
			width: 24px;
			height: 24px;
			border-radius: 50%;
			background: #16a34a;
			border: 2px solid #ffffff;
			box-shadow: 0 2px 8px rgba(22, 163, 74, 0.55);
		"></div>
	`,
	iconSize: [24, 24],
	iconAnchor: [12, 12],
});

function toRad(deg: number): number {
	return deg * (Math.PI / 180);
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
	return [
		{
			id: 'fallback-1',
			name: 'City General Hospital',
			address: '123 Main Road',
			latitude: lat + 0.014,
			longitude: lng + 0.009,
			distance: calculateDistanceKm(lat, lng, lat + 0.014, lng + 0.009),
		},
		{
			id: 'fallback-2',
			name: 'Metro Medical Center',
			address: '456 Health Avenue',
			latitude: lat - 0.011,
			longitude: lng + 0.013,
			distance: calculateDistanceKm(lat, lng, lat - 0.011, lng + 0.013),
		},
		{
			id: 'fallback-3',
			name: 'Emergency Care Hospital',
			address: '789 Care Street',
			latitude: lat + 0.018,
			longitude: lng - 0.015,
			distance: calculateDistanceKm(lat, lng, lat + 0.018, lng - 0.015),
		},
	].sort((a, b) => a.distance - b.distance);
}

async function fetchNearbyHospitals(lat: number, lng: number): Promise<NearbyHospital[]> {
	const query = `
		[out:json][timeout:25];
		(
			node["amenity"="hospital"](around:10000,${lat},${lng});
			way["amenity"="hospital"](around:10000,${lat},${lng});
		);
		out center;
	`;

	let data: any = null;
	try {
		const response = await fetch('https://overpass-api.de/api/interpreter', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
			},
			body: `data=${encodeURIComponent(query)}`,
		});

		if (!response.ok) {
			throw new Error(`Overpass API error: ${response.status}`);
		}
		data = await response.json();
	} catch (e) {
		const response = await fetch('https://overpass.kumi.systems/api/interpreter', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
			},
			body: `data=${encodeURIComponent(query)}`,
		});

		if (!response.ok) {
			throw new Error(`Overpass secondary API error: ${response.status}`);
		}
		data = await response.json();
	}

	const elements: OverpassElement[] = Array.isArray(data?.elements) ? data.elements : [];

	const hospitals = elements
		.map((element) => {
			const latitude = element.lat ?? element.center?.lat;
			const longitude = element.lon ?? element.center?.lon;

			if (latitude === undefined || longitude === undefined) {
				return null;
			}

			const distance = calculateDistanceKm(lat, lng, latitude, longitude);
			const street = element.tags?.['addr:street'] || 'Address not available';
			const houseNumber = element.tags?.['addr:housenumber'] || '';
			const address = `${street} ${houseNumber}`.trim();

			return {
				id: `hospital-${element.id}`,
				name: element.tags?.name || 'Hospital',
				address,
				latitude,
				longitude,
				distance,
			} as NearbyHospital;
		})
		.filter((item): item is NearbyHospital => item !== null)
		.sort((a, b) => a.distance - b.distance);

	return hospitals;
}

async function fetchNearbyTrafficSignals(lat: number, lng: number): Promise<TrafficSignal[]> {
	try {
		const junctionsData = await junctionApi.list();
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
	const url = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson&alternatives=false`;
	const response = await fetch(url);

	if (!response.ok) {
		throw new Error(`OSRM route error: ${response.status}`);
	}

	const data = await response.json();
	const route = data?.routes?.[0];
	if (!route || !Array.isArray(route.geometry?.coordinates)) {
		return null;
	}

	const coordinates: [number, number][] = route.geometry.coordinates.map(
		(point: [number, number]) => [point[1], point[0]]
	);

	return {
		coordinates,
		distanceKm: route.distance / 1000,
		durationMin: route.duration / 60,
	};
}

async function fetchRouteAlternatives(
	originLat: number,
	originLng: number,
	destLat: number,
	destLng: number
): Promise<RouteResult[]> {
	const url = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson&alternatives=true`;
	const response = await fetch(url);

	if (!response.ok) {
		throw new Error(`OSRM route alternatives error: ${response.status}`);
	}

	const data = await response.json();
	const routes = Array.isArray(data?.routes) ? data.routes : [];

	if (routes.length === 0) {
		const easiest = await fetchEasiestRoute(originLat, originLng, destLat, destLng);
		return easiest ? [easiest] : [];
	}

	return routes
		.filter((route) => Array.isArray(route?.geometry?.coordinates))
		.slice(0, 3)
		.map((route) => ({
			coordinates: route.geometry.coordinates.map((point: [number, number]) => [point[1], point[0]]) as [number, number][],
			distanceKm: route.distance / 1000,
			durationMin: route.duration / 60,
		}));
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
		label: idx === 0 ? 'Fastest route' : `Alternative route ${idx}`,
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

const FitRouteBounds: React.FC<FitRouteBoundsProps> = ({ routeCoordinates }) => {
	const map = useMap();

	useEffect(() => {
		if (routeCoordinates.length < 2) {
			return;
		}

		const bounds = L.latLngBounds(routeCoordinates);
		map.fitBounds(bounds, {
			padding: [40, 40],
			maxZoom: 16,
			animate: true,
		});
	}, [map, routeCoordinates]);

	return null;
};

const FollowCurrentLocation: React.FC<FollowCurrentLocationProps> = ({ position }) => {
	const map = useMap();

	useEffect(() => {
		map.setView(position, map.getZoom(), { animate: true });
	}, [map, position]);

	return null;
};

const DriverDashboard: React.FC = () => {
	const { user, logout } = useAuth();
 const { toast } = useToast();
	const [currentPosition, setCurrentPosition] = useState<[number, number] | null>(null);
	const [nearbyCenter, setNearbyCenter] = useState<[number, number] | null>(null);
	const [isLocating, setIsLocating] = useState(true);
	const [locationMessage, setLocationMessage] = useState<string>('Detecting your location...');
	const [hospitals, setHospitals] = useState<NearbyHospital[]>([]);
	const [isLoadingHospitals, setIsLoadingHospitals] = useState(false);
	const [hospitalMessage, setHospitalMessage] = useState<string>('Loading nearest hospitals...');
	const [trafficSignals, setTrafficSignals] = useState<TrafficSignal[]>([]);
	const [isLoadingSignals, setIsLoadingSignals] = useState(false);
	const [isRefreshingMap, setIsRefreshingMap] = useState(false);
	const [refreshNonce, setRefreshNonce] = useState(0);
	const [selectedHospitalId, setSelectedHospitalId] = useState<string | null>(null);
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
	const [routeSwitchMeta, setRouteSwitchMeta] = useState<RouteSwitchMeta>({ count: 0 });
	const [tripHistory, setTripHistory] = useState<TripHistoryItem[]>([]);
	const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
	const [signalType, setSignalType] = useState<string>('unknown');
	const [gpsAccuracyM, setGpsAccuracyM] = useState<number | null>(null);
	const [lastGpsUpdateMs, setLastGpsUpdateMs] = useState<number | null>(null);
	const watchIdRef = useRef<number | null>(null);
	const latestPositionRef = useRef<[number, number] | null>(null);
	const lastSpokenAlertRef = useRef<{ text: string; at: number } | null>(null);

	const speakDriverAlert = (text: string) => {
		if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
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

	useEffect(() => {
		if (!navigator.geolocation) {
			setCurrentPosition(DEFAULT_CENTER);
			setLocationMessage('Geolocation not supported. Showing default location.');
			setIsLocating(false);
			return;
		}

		const onSuccess = (position: GeolocationPosition) => {
			const nextPosition: [number, number] = [position.coords.latitude, position.coords.longitude];
			setCurrentPosition(nextPosition);
			setGpsAccuracyM(position.coords.accuracy);
			setLastGpsUpdateMs(Date.now());
			setLocationMessage('Live GPS location connected.');
			setIsLocating(false);
		};

		const onError = () => {
			setCurrentPosition(DEFAULT_CENTER);
			setLocationMessage('GPS unavailable. Showing default location (Delhi).');
			setIsLocating(false);
		};

		navigator.geolocation.getCurrentPosition(onSuccess, onError, {
			enableHighAccuracy: true,
			timeout: 10000,
		});

		watchIdRef.current = navigator.geolocation.watchPosition(onSuccess, () => {}, {
			enableHighAccuracy: true,
			maximumAge: 2000,
			timeout: 12000,
		});

		return () => {
			if (watchIdRef.current !== null) {
				navigator.geolocation.clearWatch(watchIdRef.current);
			}
		};
	}, []);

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
		if (!nearbyCenter && currentPosition) {
			setNearbyCenter(currentPosition);
		}
	}, [currentPosition, nearbyCenter]);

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

	const handleManualRefreshMap = () => {
		const center = currentPosition ?? DEFAULT_CENTER;
		setIsRefreshingMap(true);
		setNearbyCenter([center[0], center[1]]);
		setRefreshNonce((prev) => prev + 1);
	};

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
	}, [nearbyCenter, refreshNonce]);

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
	}, [nearbyCenter, refreshNonce]);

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
				.catch(() => {});
		};

		sendLatestLocation();
		const intervalId = window.setInterval(sendLatestLocation, 10000);

		return () => {
			window.clearInterval(intervalId);
		};
	}, [activeTripId, batteryLevel, gpsAccuracyM, signalType, toast]);

	const handleHospitalSelect = async (hospital: NearbyHospital) => {
		setSelectedHospitalId(hospital.id);
		setStartedHospitalId(null);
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
		if (!activeTripId || isEmergencyTriggering) {
			return;
		}

		setIsEmergencyTriggering(true);
		try {
			const pos = latestPositionRef.current;
			await tripApi.triggerManualAlert(activeTripId, {
				reason: 'Driver virtual emergency button pressed',
				latitude: pos?.[0],
				longitude: pos?.[1],
			});

			toast({
				title: 'Emergency Trigger Sent',
				description: 'Traffic priority request dispatched. Keep moving safely.',
			});
			speakDriverAlert('Emergency priority requested. Proceed carefully.');
		} catch (_error) {
			toast({
				title: 'Emergency Trigger Failed',
				description: 'Could not send emergency request. Check network and retry.',
				variant: 'destructive',
			});
		} finally {
			setIsEmergencyTriggering(false);
		}
	};

	const handleEmergencyOffButtonPress = async () => {
		if (!activeTripId || isEmergencyClearing) {
			return;
		}

		setIsEmergencyClearing(true);
		try {
			await tripApi.clearManualAlert(activeTripId, {
				reason: 'Driver cleared emergency from dashboard',
			});

			toast({
				title: 'Emergency Cleared',
				description: 'Priority override turned off.',
			});
			speakDriverAlert('Emergency cleared. Continue normal route.');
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

		 const selectedHospital = hospitals.find((hospital) => hospital.id === selectedHospitalId) || null;

		 const handleStartTrip = async () => {
		  if (!selectedHospital || !routeInfo || isLoadingRoute) {
			if (selectedHospital && isLoadingRoute) {
				toast({
					title: 'Route is loading',
					description: 'Please wait until route details are ready.',
				});
			}
		   return;
		  }

		  setIsStartingTrip(true);
		  try {
			const signalCount = activeRouteCandidate?.traffic.nearbySignals ?? trafficSignals.length;
			const signalDensityPerKm = routeInfo.distanceKm > 0 ? signalCount / routeInfo.distanceKm : undefined;
			const routeNote = activeRouteCandidate
				? `${routeMessage} ${activeRouteCandidate.label}; traffic ${activeRouteCandidate.traffic.level}; red signals ${activeRouteCandidate.traffic.redSignals}.`
				: routeMessage;
			const trip = await tripApi.startTrip(selectedHospital.id, {
			latitude: mapCenter[0],
			longitude: mapCenter[1],
			timestamp: Date.now(),
		   }, {
			hospitalName: selectedHospital.name,
			hospitalAddress: selectedHospital.address,
			destinationLatitude: selectedHospital.latitude,
			destinationLongitude: selectedHospital.longitude,
			routeDistanceKm: routeInfo?.distanceKm,
			routeEtaMin: routeInfo?.durationMin,
			routeNote,
			signalCount,
			signalDensityPerKm,
			routeSwitchCount: routeSwitchMeta.count,
			routeLastSwitchReason: routeSwitchMeta.lastReason,
			routeLastSwitchFrom: routeSwitchMeta.lastFrom,
			routeLastSwitchTo: routeSwitchMeta.lastTo,
			routeLastSwitchedAt: routeSwitchMeta.lastSwitchedAt,
		   });

			const resolvedTripId =
				(trip as { id?: string; _id?: string }).id ||
				(trip as { id?: string; _id?: string })._id ||
				`trip-${Date.now()}`;

			setActiveTripId(resolvedTripId);
			localStorage.setItem('activeTripId', resolvedTripId);
			if (routeSwitchMeta.count > 0) {
				void tripApi.reportRouteSwitch(resolvedTripId, {
					reason: routeSwitchMeta.lastReason || 'Huge traffic on current route',
					fromRouteLabel: routeSwitchMeta.lastFrom,
					toRouteLabel: routeSwitchMeta.lastTo,
					toEtaMin: routeInfo?.durationMin,
					trafficLevel: activeRouteCandidate?.traffic.level,
					redSignals: activeRouteCandidate?.traffic.redSignals,
				}).catch(() => {
					// Non-blocking: trip start should not fail if route switch sync fails.
				});
			}
			setTripHistory((prev) => [
				{
					id: resolvedTripId,
					hospitalName: selectedHospital.name,
					startedAt: new Date().toISOString(),
					status: 'active',
					distanceKm: routeInfo?.distanceKm,
					etaMin: routeInfo?.durationMin,
				},
				...prev,
			]);

		   setStartedHospitalId(selectedHospital.id);
		   toast({
			title: 'Trip Started',
			description: `Trip started to ${selectedHospital.name}.`,
		   });
		  } catch (_error) {
			setActiveTripId(null);
			setStartedHospitalId(null);
			toast({
				title: 'Trip Start Failed',
				description: 'Could not start trip on server. Check network and retry.',
				variant: 'destructive',
			});
		  } finally {
		   setIsStartingTrip(false);
		  }
		 };

	const handleEndTrip = async () => {
		if (!activeTripId) {
			return;
		}

		try {
			await tripApi.endTrip(activeTripId);
		} catch (_error) {
			// Keep UI responsive even if backend end-trip fails.
		}

		setActiveTripId(null);
		localStorage.removeItem('activeTripId');
		setStartedHospitalId(null);
		setTripHistory((prev) => {
			const updated = prev.map((item) =>
				item.id === activeTripId
					? { ...item, status: 'completed' as const, endedAt: new Date().toISOString() }
					: item
			);
			localStorage.setItem('driverTripHistory', JSON.stringify(updated));
			return updated;
		});
		toast({
			title: 'Trip Ended',
			description: 'Live tracking stopped for this trip.',
		});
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

			<header className="flex h-16 items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md px-6 shadow-sm sticky top-0 z-50">
				<div className="flex items-center gap-3">
					<div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-400">
						<Ambulance className="h-5 w-5" />
					</div>
					<div>
						<h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">Driver Dashboard</h1>
						<p className="text-xs font-medium text-slate-500 dark:text-slate-400">{user?.name || 'Emergency Driver'}</p>
					</div>
				</div>

				<Button variant="ghost" size="icon" className="text-slate-500 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors" onClick={logout} aria-label="Logout">
					<LogOut className="h-5 w-5" />
				</Button>
			</header>

			<main className="mx-auto max-w-[1600px] p-4 sm:p-6 animate-in fade-in duration-500">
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
											<Button
												size="sm"
												variant="outline"
												className="bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700"
												onClick={handleManualRefreshMap}
												disabled={isRefreshingMap || isLocating}
											>
												{isRefreshingMap ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2 text-slate-500" />}
												Sync Map
											</Button>
										</div>
										<div className="flex items-center justify-start sm:justify-end gap-2 text-sm font-medium text-slate-600 dark:text-slate-300">
											{isLocating ? <Loader2 className="h-4 w-4 animate-spin text-blue-500" /> : <div className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />}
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
								
								<div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-inner">
									<MapCompass />
									<MapContainer center={mapCenter} zoom={14} scrollWheelZoom style={{ height: '65vh', width: '100%', zIndex: 0 }}>
							<TileLayer
								attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
								url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
							/>
							<FollowCurrentLocation position={mapCenter} />
							<Marker position={mapCenter} icon={ambulanceIcon}>
								<Popup>
									<div className="text-center">
										<strong>Ambulance Location</strong>
										<br />
										<span className="text-xs text-gray-500">
											{mapCenter[0].toFixed(5)}, {mapCenter[1].toFixed(5)}
										</span>
									</div>
								</Popup>
							</Marker>

							{hospitals.map((hospital, index) => (
								<Marker
									key={hospital.id}
									position={[hospital.latitude, hospital.longitude]}
									icon={index === 0 ? nearestHospitalIcon : hospitalIcon}
									eventHandlers={{
										click: () => {
											void handleHospitalSelect(hospital);
										},
									}}
								>
									<Popup>
										<div className="min-w-[180px]">
											{index === 0 && (
												<div className="mb-1">
													<Badge className="bg-emerald-500 hover:bg-emerald-600 text-white border-none shadow-sm px-1.5 py-0">Nearest</Badge>
												</div>
											)}
											<strong>{hospital.name}</strong>
											<br />
											<span className="text-xs text-gray-500">{hospital.address}</span>
											<br />
											<span className={`text-sm font-medium ${index === 0 ? 'text-emerald-600' : 'text-blue-600'}`}>{hospital.distance.toFixed(2)} km away</span>
											<div className="mt-2">
												<Button size="sm" className="w-full" onClick={() => void handleHospitalSelect(hospital)}>
													Show Easiest Path
												</Button>
											</div>
										</div>
									</Popup>
								</Marker>
							))}

							{trafficSignals.map((signal) => (
								<Marker
									key={signal.id}
									position={[signal.latitude, signal.longitude]}
									icon={signal.status === 'red' ? trafficSignalRedIcon : trafficSignalGreenIcon}
								>
									<Popup>
										<div className="text-sm">
											{signal.junctionName ? (
												<>
													<p className="font-semibold">Junction: {signal.junctionName}</p>
													<p>Area: {signal.area || 'Unknown'}</p>
													<p>Approach: {signal.approach}</p>
													<p>Signal: {signal.signalName}</p>
													<p className="font-mono text-xs mt-1">Latitude: {signal.latitude.toFixed(6)}</p>
													<p className="font-mono text-xs">Longitude: {signal.longitude.toFixed(6)}</p>
												</>
											) : (
												<p className="font-medium">{signal.name}</p>
											)}
											<p className={signal.status === 'red' ? 'font-medium text-red-600 mt-2' : 'font-medium text-green-600 mt-2'}>
												Status: {signal.status.toUpperCase()}
											</p>
											<p className="text-muted-foreground">{signal.distance.toFixed(2)} km from ambulance</p>
										</div>
									</Popup>
								</Marker>
							))}

							{activeRouteCandidate?.traffic.level === 'high' &&
								trafficHotspots.map((hotspot) => (
									<Circle
										key={`hotspot-${hotspot.id}`}
										center={[hotspot.latitude, hotspot.longitude]}
										radius={90}
										pathOptions={{
											color: '#f97316',
											weight: 2,
											fillColor: '#f97316',
											fillOpacity: 0.2,
										}}
									>
										<Popup>
											<div className="text-sm">
												<p className="font-semibold text-orange-600">Huge Traffic Hotspot</p>
												<p>{hotspot.name}</p>
												<p className="text-muted-foreground">Red signal congestion zone</p>
											</div>
										</Popup>
									</Circle>
								))}

							{routeCoordinates.length > 1 && (
								<Polyline positions={routeCoordinates} color="#dc2626" weight={5} opacity={0.85} />
							)}

							<FitRouteBounds routeCoordinates={routeCoordinates} />
									</MapContainer>
								</div>
							</div>

							<div className="w-full lg:w-[400px] flex flex-col gap-4 p-4 sm:p-0">
								<div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 p-4 shadow-sm flex flex-col h-full max-h-[85vh]">
									
									<div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-200 dark:border-slate-800">
										<h3 className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
											<Building2 className="h-4 w-4 text-blue-500" />
											Nearby Hospitals <span className="bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-1.5 py-0.5 rounded text-xs ml-1">{hospitals.length}</span>
										</h3>
										{isLoadingHospitals && <Loader2 className="h-4 w-4 animate-spin text-blue-500" />}
									</div>
									
									<p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-4">{hospitalMessage}</p>
									
									<div className="mb-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs shadow-sm">
										<div className="flex items-center justify-between gap-2 mb-2 pb-2 border-b border-slate-100 dark:border-slate-800/50">
											<span className="font-medium text-slate-700 dark:text-slate-300">{routeMessage}</span>
											{isLoadingRoute && <Loader2 className="h-3 w-3 animate-spin text-blue-500" />}
										</div>
								{routeInfo && (
									<p className="mt-1 text-primary font-medium">
										Distance: {routeInfo.distanceKm.toFixed(2)} km | ETA: {Math.round(routeInfo.durationMin)} min
									</p>
								)}
								{activeRouteCandidate && (
									<p className={`mt-1 text-xs font-medium ${
										activeRouteCandidate.traffic.level === 'high'
											? 'text-destructive'
											: activeRouteCandidate.traffic.level === 'moderate'
												? 'text-amber-600'
												: 'text-emerald-700'
									}`}>
										Traffic: {activeRouteCandidate.traffic.level.toUpperCase()} | Red signals: {activeRouteCandidate.traffic.redSignals} | Signals on route: {activeRouteCandidate.traffic.nearbySignals}
									</p>
								)}
								{activeRouteCandidate?.traffic.level === 'high' && recommendedRouteCandidate && selectedHospital && (
									<div className="mt-2 rounded-md border border-destructive/30 bg-destructive/5 p-2">
										<div className="flex items-start gap-2">
											<AlertTriangle className="h-4 w-4 text-destructive mt-0.5" />
											<div className="flex-1">
												<p className="text-xs font-medium text-destructive">Huge traffic ahead on current route.</p>
												<p className="text-xs text-muted-foreground">
													Switch to {recommendedRouteCandidate.label} with lower traffic load
													{recommendedRouteCandidate.durationMin > activeRouteCandidate.durationMin
														? ` (+${(recommendedRouteCandidate.durationMin - activeRouteCandidate.durationMin).toFixed(1)} min ETA)`
														: ' (same or faster ETA)'}.
												</p>
													<div className="mt-1 text-xs text-muted-foreground">
														Hotspots: {trafficHotspots.length > 0 ? trafficHotspots.slice(0, 3).map((s) => s.name).join(', ') : 'Highlighted on map'}
													</div>
												<Button
													size="sm"
													variant="outline"
													className="mt-2"
													onClick={handleSwitchToRecommendedRoute}
													disabled={isLoadingRoute}
												>
													Use Next Safer Route
												</Button>
											</div>
										</div>
									</div>
								)}
									{activeRouteCandidate?.traffic.level === 'high' && trafficHotspots.length > 0 && (
										<div className="mt-2 rounded-md border border-orange-300/60 bg-orange-50/60 p-2">
											<p className="text-xs font-medium text-orange-700">Exact huge-traffic points</p>
											<div className="mt-1 space-y-1 max-h-20 overflow-y-auto pr-1">
												{trafficHotspots.slice(0, 5).map((signal) => (
													<p key={`hotspot-list-${signal.id}`} className="text-xs text-orange-800">
														{signal.name} ({signal.latitude.toFixed(4)}, {signal.longitude.toFixed(4)})
													</p>
												))}
											</div>
										</div>
									)}
							</div>
<div className="mb-4">
							 <Button
							  onClick={handleStartTrip}
									disabled={!selectedHospital || !routeInfo || isLoadingRoute || isStartingTrip || !!activeTripId}
							  className="w-full font-bold shadow-md h-12"
							  variant={activeTripId ? "secondary" : "default"}
							 >
							  {isStartingTrip ? (
							   <>
							    <Loader2 className="h-5 w-5 mr-2 animate-spin" />
							    Starting Emergency Trip...
							   </>
							  ) : startedHospitalId && selectedHospital && startedHospitalId === selectedHospital.id ? (
							   `Active Trip to ${selectedHospital.name}`
							  ) : isLoadingRoute ? (
							   'Preparing Navigation...'
							  ) : selectedHospital ? (
							   `START TRIP to ${selectedHospital.name}`
							  ) : (
							   'Select Destination to Start'
							  )}
							 </Button>
							
							{activeTripId && (
								<div className="mt-3 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/20 p-3 shadow-inner">
									<div className="flex items-start gap-2 mb-3">
										<div className="w-2 h-2 mt-1.5 rounded-full bg-emerald-500 animate-pulse"></div>
										<div className="flex flex-col">
											<span className="text-emerald-800 dark:text-emerald-400 font-bold text-sm">LIVE TRACKING ACTIVE</span>
											<span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-500/80">Location updating every 10s</span>
										</div>
									</div>
									<div className="grid grid-cols-2 gap-2">
										<Button
											size="sm"
											variant="destructive"
											className="w-full font-bold shadow-sm h-10 bg-red-600 hover:bg-red-700 text-white"
											onClick={handleEmergencyButtonPress}
											disabled={isEmergencyTriggering || isEmergencyClearing}
										>
											{isEmergencyTriggering ? (
												<Loader2 className="h-4 w-4 animate-spin" />
											) : (
												<>
													<AlertTriangle className="h-4 w-4 mr-1.5" />
													PRIORITY ON
												</>
											)}
										</Button>
										<Button
											size="sm"
											variant="outline"
											className="w-full font-bold h-10 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
											onClick={handleEmergencyOffButtonPress}
											disabled={isEmergencyTriggering || isEmergencyClearing}
										>
											{isEmergencyClearing ? (
												<Loader2 className="h-4 w-4 animate-spin" />
											) : (
												'PRIORITY OFF'
											)}
										</Button>
										<Button size="sm" variant="default" className="col-span-2 w-full font-bold h-10 mt-1" onClick={handleEndTrip}>
											COMPLETE TRIP
										</Button>
									</div>
								</div>
							)}
							</div>
							
							<div className="flex-1 overflow-y-auto pr-1 space-y-4 min-h-0">
								<div className="space-y-2">
									{hospitals.map((hospital) => (
										<div
											key={`${hospital.id}-list`}
											className={`flex items-center justify-between rounded-lg px-3 py-3 border cursor-pointer transition-all duration-200 ${
												selectedHospitalId === hospital.id 
													? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20 shadow-sm ring-1 ring-blue-500/50' 
													: 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-300 dark:hover:border-blue-700'
											}`}
											onClick={() => {
												void handleHospitalSelect(hospital);
											}}
										>
											<div className="flex items-start gap-3 min-w-0 flex-1">
												<div className={`mt-0.5 p-1.5 rounded-md ${selectedHospitalId === hospital.id ? 'bg-blue-100 dark:bg-blue-800/50' : 'bg-slate-100 dark:bg-slate-800'}`}>
													<Building2 className={`h-4 w-4 flex-shrink-0 ${selectedHospitalId === hospital.id ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500'}`} />
												</div>
												<div className="min-w-0 pr-2">
													<p className={`text-sm font-bold truncate ${selectedHospitalId === hospital.id ? 'text-blue-900 dark:text-blue-100' : 'text-slate-700 dark:text-slate-200'}`}>{hospital.name}</p>
													<p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate mt-0.5">{hospital.address}</p>
												</div>
											</div>
											<div className={`text-sm font-black whitespace-nowrap ${selectedHospitalId === hospital.id ? 'text-blue-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-300'}`}>
												{hospital.distance.toFixed(1)} km
											</div>
										</div>
									))}
								</div>
							</div>
						</div>
					</div>
				</div>
				</CardContent>
			</Card>
		</main>
	</div>
);
};

export default DriverDashboard;
