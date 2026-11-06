import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { tripApi, driverApi, mapApi } from '@/services/api';
import { junctionApi } from '@/services/junctionService';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import { Ambulance, MapPin, Clock, AlertTriangle, X, LogOut, Loader2, RefreshCw, Building2, Stethoscope, CheckCircle2, Radio, Activity, ShieldCheck, Siren, Star, Copy, Check, ChevronDown, ChevronUp, Navigation, Volume2, VolumeX, Search, Zap, Split } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { ListSkeleton } from '@/components/loading/SkeletonLoader';
import { realtimeService } from '@/services/realtimeService';
import { CornerUpRight, CornerUpLeft, ArrowUp, Flag, Milestone } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap, Circle } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapCompass } from '@/components/MapCompass';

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

function createAmbulanceIcon(bearing: number = 0, isNavigating: boolean = false) {
	return new L.DivIcon({
		className: 'driver-ambulance-icon',
		html: `
			<div style="
				position: relative;
				width: 50px;
				height: 50px;
				display: flex;
				align-items: center;
				justify-content: center;
			">
				${isNavigating ? `
				<div style="
					position: absolute;
					top: -16px;
					width: 0;
					height: 0;
					border-left: 10px solid transparent;
					border-right: 10px solid transparent;
					border-bottom: 20px solid #2563eb;
					transform-origin: center 41px;
					transform: rotate(${bearing}deg);
					filter: drop-shadow(0 2px 5px rgba(37,99,235,0.6));
					z-index: 1;
				"></div>
				` : ''}

				<div style="
					width: 44px;
					height: 44px;
					border-radius: 50%;
					background: linear-gradient(135deg, #ef4444 0%, #b91c1c 100%);
					display: flex;
					align-items: center;
					justify-content: center;
					border: 3px solid #ffffff;
					box-shadow: 0 4px 14px rgba(220, 38, 38, 0.6), 0 0 0 4px rgba(239, 68, 68, 0.25);
					transform: rotate(${bearing}deg);
					transition: transform 0.4s ease-out;
					z-index: 2;
				">
					<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
						<path d="M10 10H6"/>
						<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/>
						<path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/>
						<path d="M8 8v4"/>
						<circle cx="17" cy="18" r="2"/>
						<circle cx="7" cy="18" r="2"/>
					</svg>
				</div>
			</div>
		`,
		iconSize: [50, 50],
		iconAnchor: [25, 25],
	});
}

const ambulanceIcon = createAmbulanceIcon(0, false);
/*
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
	iconAnchor: [21, 21], */ const _deadCode = ({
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

const selectedHospitalIcon = new L.DivIcon({
	className: 'driver-selected-hospital-icon',
	html: `
		<div style="
			width: 48px;
			height: 48px;
			border-radius: 50%;
			background: #059669;
			display: flex;
			align-items: center;
			justify-content: center;
			border: 3px solid white;
			box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.45), 0 4px 14px rgba(5, 150, 105, 0.65);
			animation: pulse-ring 1.8s infinite;
		">
			<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
				<path d="M12 6v12"/>
				<path d="M6 12h12"/>
				<rect x="3" y="3" width="18" height="18" rx="2"/>
			</svg>
		</div>
	`,
	iconSize: [48, 48],
	iconAnchor: [24, 24],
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
	const allHospitals: Map<string, NearbyHospital> = new Map();

	// 1. FAST PATH: Instant query to internal Green Corridor backend database
	try {
		const backendHospitals = await mapApi.getNearbyHospitals(lat, lng);
		if (Array.isArray(backendHospitals)) {
			backendHospitals.forEach((h: any) => {
				const hLat = Number(h.latitude);
				const hLng = Number(h.longitude);
				if (Number.isFinite(hLat) && Number.isFinite(hLng) && !(hLat === 0 && hLng === 0)) {
					const id = String(h.id || h._id || h.name);
					const straightDist = typeof h.distance === 'number' ? h.distance : calculateDistanceKm(lat, lng, hLat, hLng);
					allHospitals.set(id, {
						id,
						name: h.name || 'Hospital',
						address: h.address || 'Trauma & Healthcare Center',
						latitude: hLat,
						longitude: hLng,
						distance: straightDist,
						straightLineDistanceKm: straightDist,
						roadDistanceKm: typeof h.roadDistanceKm === 'number' ? h.roadDistanceKm : roundTo1(straightDist * 1.25),
						roadDurationMin: typeof h.estimatedDurationMin === 'number' ? h.estimatedDurationMin : Math.max(1, Math.round((straightDist * 1.25 / 35.0) * 60.0)),
						isVerified: Boolean(h.isVerified !== false),
						phone: h.phone || '+91 821 242 0151',
						type: h.type || 'Super-Specialty Hospital',
						traumaLevel: h.traumaLevel || 'Level 1 Trauma Bay',
						icuAvailable: Boolean(h.icuAvailable !== false),
						source: (h.source as any) || 'REGISTERED',
					});
				}
			});
		}
	} catch (err) {
		console.warn('Backend hospital fetch error:', err);
	}

	// 2. Comprehensive regional hospital discovery so EVERY hospital in the city is fetched
	if (allHospitals.size < 120) {
		try {
			const controller = new AbortController();
			const timeoutId = setTimeout(() => controller.abort(), 4000);
			const delta = 0.22;
			const nomUrl = `https://nominatim.openstreetmap.org/search?q=hospital&format=json&limit=50&viewbox=${lng - delta},${lat + delta},${lng + delta},${lat - delta}&bounded=1&addressdetails=1`;
			const resp = await fetch(nomUrl, {
				headers: { 'Accept': 'application/json' },
				signal: controller.signal,
			});
			clearTimeout(timeoutId);

			if (resp.ok) {
				const data = await resp.json();
				if (Array.isArray(data)) {
					data.forEach((item: any) => {
						const iLat = parseFloat(item.lat);
						const iLng = parseFloat(item.lon);
						if (!Number.isNaN(iLat) && !Number.isNaN(iLng) && !(iLat === 0 && iLng === 0)) {
							const rawName = item.name || (item.display_name ? item.display_name.split(',')[0] : 'Hospital');
							const id = `osm-${item.place_id || item.osm_id || Math.random()}`;
							const clean = rawName.toLowerCase().replace(/[^a-z0-9]/g, '');
							const alreadyExists = Array.from(allHospitals.values()).some((existing) => {
								const existClean = existing.name.toLowerCase().replace(/[^a-z0-9]/g, '');
								return existClean === clean || (clean.length > 5 && existClean.includes(clean)) || (existClean.length > 5 && clean.includes(existClean));
							});
							if (!alreadyExists) {
								allHospitals.set(id, {
									id,
									name: rawName,
									address: item.display_name || 'Local Healthcare Center',
									latitude: iLat,
									longitude: iLng,
									distance: calculateDistanceKm(lat, lng, iLat, iLng),
									isVerified: false,
								});
							}
						}
					});
				}
			}
		} catch (_err) {
			// Ignore network/timeout
		}
	}

	if (allHospitals.size === 0) {
		return getFallbackHospitals(lat, lng);
	}

	return Array.from(allHospitals.values()).sort((a, b) => a.distance - b.distance);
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
	try {
		const url = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson&steps=true&alternatives=false`;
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
						let instruction = '';
						if (mType === 'depart') instruction = `Depart on ${roadName}`;
						else if (mType === 'arrive') instruction = `Arrive at destination on ${roadName}`;
						else if (mMod) instruction = `Turn ${mMod} onto ${roadName}`;
						else instruction = `Continue on ${roadName}`;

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
		console.warn('[OSRM Client Warning] Using fallback road trajectory:', err);
	}

	// Direct interpolated road corridor fallback so navigation route NEVER disappears
	const dist = calculateDistanceKm(originLat, originLng, destLat, destLng);
	const steps = 14;
	const coordinates: [number, number][] = [];
	for (let i = 0; i <= steps; i++) {
		const t = i / steps;
		coordinates.push([
			originLat + (destLat - originLat) * t,
			originLng + (destLng - originLng) * t,
		]);
	}
	return {
		coordinates,
		distanceKm: dist,
		durationMin: Math.max(1, Math.round((dist / 35) * 60)),
	};
}

async function fetchRouteAlternatives(
	originLat: number,
	originLng: number,
	destLat: number,
	destLng: number
): Promise<RouteResult[]> {
	try {
		const url = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson&alternatives=true`;
		const response = await fetch(url);

		if (response.ok) {
			const data = await response.json();
			const routes = Array.isArray(data?.routes) ? data.routes : [];
			if (routes.length > 0) {
				return routes
					.filter((route) => Array.isArray(route?.geometry?.coordinates))
					.slice(0, 3)
					.map((route) => ({
						coordinates: route.geometry.coordinates.map((point: [number, number]) => [point[1], point[0]]) as [number, number][],
						distanceKm: route.distance / 1000,
						durationMin: route.duration / 60,
					}));
			}
		}
	} catch (err) {
		console.warn('[OSRM Alternatives Warning] Falling back to easiest route:', err);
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

const MapNavigationController: React.FC<{
	center: [number, number];
	followMode: boolean;
	onUserDrag: () => void;
}> = ({ center, followMode, onUserDrag }) => {
	const map = useMap();

	useEffect(() => {
		const handleDrag = () => {
			onUserDrag();
		};
		map.on('dragstart', handleDrag);
		return () => {
			map.off('dragstart', handleDrag);
		};
	}, [map, onUserDrag]);

	useEffect(() => {
		if (followMode && center) {
			map.panTo(center, { animate: true, duration: 0.8 });
		}
	}, [map, center, followMode]);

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
	const [hospitalSearch, setHospitalSearch] = useState<string>('');
	const [searchRadiusKm, setSearchRadiusKm] = useState<number | 'all'>('all');
	const [hospitalTypeFilter, setHospitalTypeFilter] = useState<string>('ALL');
	const [sortMode, setSortMode] = useState<'road' | 'straight' | 'name'>('road');
	const [visibleHospitalCount, setVisibleHospitalCount] = useState<number>(15);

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
				if (hospitalTypeFilter === 'SUPER_SPECIALTY') return t.includes('specialty') || t.includes('trauma') || t.includes('cardiac');
				if (hospitalTypeFilter === 'GOVT') return t.includes('govt') || t.includes('district') || t.includes('epidemic');
				if (hospitalTypeFilter === 'MATERNITY') return t.includes('matern') || t.includes('child') || t.includes('pediatric');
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
	const [tripStartPos, setTripStartPos] = useState<[number, number] | null>(null);
	const [tripStartedAtMs, setTripStartedAtMs] = useState<number | null>(null);

	// Misuse & Violation Monitoring States
		const [corridorProgress, setCorridorProgress] = useState<CorridorProgress | null>(null);
	const [conflictAlert, setConflictAlert] = useState<ConflictAlert | null>(null);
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
			unsubConflict();
			unsubRouteRecalc();
			unsubDeviation();
			unsubDiversion();
			unsubStop();
			unsubChangeApprove();
			unsubChangeReject();
		};
	}, [activeTripId]);

	// Calculate upcoming turn maneuver from activeSteps
	const currentManeuver = useMemo(() => {
		if (!activeSteps || activeSteps.length === 0 || !currentPosition) return null;
		for (let i = 0; i < activeSteps.length; i++) {
			const s = activeSteps[i];
			const distM = calculateDistanceKm(currentPosition[0], currentPosition[1], s.location[0], s.location[1]) * 1000;
			if (distM > 30) {
				return { ...s, distanceMeters: Math.round(distM) };
			}
		}
		return activeSteps[activeSteps.length - 1];
	}, [activeSteps, currentPosition]);

	// Calculate real-time distance travelled
	const distanceTravelledKm = useMemo(() => {
		if (!tripStartPos || !currentPosition) return 0;
		return Number(calculateDistanceKm(tripStartPos[0], tripStartPos[1], currentPosition[0], currentPosition[1]).toFixed(1));
	}, [tripStartPos, currentPosition]);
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

	useEffect(() => {
		if (!navigator.geolocation) {
			setCurrentPosition(DEFAULT_CENTER);
			setLocationMessage('Geolocation not supported. Showing default location.');
			setIsLocating(false);
			return;
		}

		const onSuccess = (position: GeolocationPosition) => {
			const nextPosition: [number, number] = [position.coords.latitude, position.coords.longitude];
			const prevPos = latestPositionRef.current;

			// Calculate bearing and speed
			if (prevPos) {
				const distMeters = calculateDistanceKm(prevPos[0], prevPos[1], nextPosition[0], nextPosition[1]) * 1000;
				if (distMeters > 1.8) {
					const newBearing = calculateBearing(prevPos[0], prevPos[1], nextPosition[0], nextPosition[1]);
					setBearing(Math.round(newBearing));
				}

				if (typeof position.coords.speed === 'number' && position.coords.speed > 0) {
					setCurrentSpeedKmh(Math.round(position.coords.speed * 3.6));
				} else if (lastGpsUpdateMs) {
					const deltaHours = (Date.now() - lastGpsUpdateMs) / 3600000;
					if (deltaHours > 0) {
						const distKm = distMeters / 1000;
						const calcSpeed = Math.round(distKm / deltaHours);
						if (calcSpeed < 140) setCurrentSpeedKmh(calcSpeed);
					}
				}
			}

			setCurrentPosition(nextPosition);
			setGpsAccuracyM(position.coords.accuracy);
			setLastGpsUpdateMs(Date.now());
			setLocationMessage('Live GPS location connected.');
			setIsLocating(false);

			// Active Navigation Logic: Arrival Detection & Automatic Rerouting
			if (activeTripId && selectedHospital) {
				// 1. Destination Arrival Check
				const distToHospitalM = calculateDistanceKm(nextPosition[0], nextPosition[1], selectedHospital.latitude, selectedHospital.longitude) * 1000;
				const arrivalThresholdM = Math.max(50, (position.coords.accuracy || 15) + 25);

				if (distToHospitalM <= arrivalThresholdM) {
					arrivalChecksRef.current += 1;
					if (arrivalChecksRef.current >= 2) {
						arrivalChecksRef.current = 0;
						void triggerDestinationArrival(selectedHospital);
						return;
					}
				} else {
					arrivalChecksRef.current = 0;
				}

				// 2. Real-time ETA / Distance refinement
				const updatedDistKm = Number((distToHospitalM / 1000).toFixed(2));
				const updatedEtaMin = Math.max(1, Math.round((updatedDistKm / 35) * 60));
				setRouteInfo({ distanceKm: updatedDistKm, durationMin: updatedEtaMin });

				// 3. Automatic Rerouting when ambulance deviates from planned road route
				if (routeCoordinates && routeCoordinates.length > 1) {
					const crossTrackM = calculateCrossTrackDistanceMeters(nextPosition, routeCoordinates);
					const deviationThresholdM = Math.max(70, (position.coords.accuracy || 20) + 35);

					if (crossTrackM > deviationThresholdM) {
						consecutiveDeviationsRef.current += 1;
						console.log(`[Navigation Monitor] Deviation fix #${consecutiveDeviationsRef.current}: ${Math.round(crossTrackM)}m from route (threshold: ${Math.round(deviationThresholdM)}m)`);
						if (consecutiveDeviationsRef.current >= 2) {
							consecutiveDeviationsRef.current = 0;
							const now = Date.now();
							if (!isReroutingRef.current && (now - lastRerouteTimeRef.current > 8000)) {
								void triggerAutomaticReroute(nextPosition, selectedHospital);
							}
						}
					} else {
						consecutiveDeviationsRef.current = 0;
					}
				}
			}
		};

		const onError = () => {
			setCurrentPosition(DEFAULT_CENTER);
			setLocationMessage('GPS unavailable. Showing default location (Mysuru).');
			setIsLocating(false);
		};

		navigator.geolocation.getCurrentPosition(onSuccess, onError, {
			enableHighAccuracy: true,
			timeout: 10000,
		});

		watchIdRef.current = navigator.geolocation.watchPosition(onSuccess, () => { }, {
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
				.catch(() => { });
		};

		sendLatestLocation();
		const intervalId = window.setInterval(sendLatestLocation, 10000);

		return () => {
			window.clearInterval(intervalId);
		};
	}, [activeTripId, batteryLevel, gpsAccuracyM, signalType, toast]);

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

								<div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-inner z-0 isolate">
									<MapCompass />

									{/* Google Maps Style Top Navigation HUD */}
									{activeTripId && selectedHospital && (
										<div className="absolute top-3 left-3 right-3 sm:left-4 sm:right-auto sm:max-w-lg z-30 pointer-events-auto animate-in fade-in slide-in-from-top-2 duration-300 space-y-2">
											{/* Real-time Misuse & Route Deviation Alert Banner */}
											{deviationWarning && (
												<div className="bg-amber-500/95 text-slate-950 font-medium rounded-xl p-3 shadow-lg border border-amber-400 flex flex-col gap-2 animate-in bounce-in duration-300">
													<div className="flex items-center justify-between">
														<div className="flex items-center gap-2">
															<AlertTriangle className="h-5 w-5 text-amber-950 shrink-0" />
															<span className="text-xs font-bold uppercase tracking-wider">
																{deviationWarning.alertType.replace(/_/g, ' ')}
															</span>
														</div>
														<span className="text-[10px] bg-amber-950 text-white px-2 py-0.5 rounded-full font-bold">
															{deviationWarning.severity || 'WARNING'}
														</span>
													</div>
													<p className="text-xs text-amber-950 font-medium">
														{deviationWarning.message || 'Ambulance moving away from approved hospital route.'}
													</p>
													<div className="flex items-center gap-2 pt-1">
														<button
															type="button"
															onClick={() => setShowExplanationModal(true)}
															className="bg-slate-950 text-white hover:bg-slate-900 text-xs px-3 py-1.5 rounded-lg font-semibold shadow-sm transition-colors"
														>
															Submit Explanation
														</button>
														<button
															type="button"
															onClick={() => setShowChangeHospitalModal(true)}
															className="bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs px-3 py-1.5 rounded-lg font-semibold border border-amber-400/80 transition-colors"
														>
															Change Hospital
														</button>
													</div>
												</div>
											)}

											<div className="bg-slate-950/95 text-white backdrop-blur-md rounded-2xl p-4 shadow-2xl border border-slate-700/80 space-y-3">
												
												{/* 1. Turn-by-Turn Instruction Banner */}
												<div className="flex items-center gap-3 bg-emerald-600/20 border border-emerald-500/40 p-2.5 rounded-xl">
													<div className="w-10 h-10 rounded-lg bg-emerald-500 flex items-center justify-center text-white shadow-md shrink-0">
														{currentManeuver?.modifier?.includes('left') ? (
															<CornerUpLeft className="h-6 w-6 stroke-[2.5]" />
														) : currentManeuver?.modifier?.includes('right') ? (
															<CornerUpRight className="h-6 w-6 stroke-[2.5]" />
														) : (
															<ArrowUp className="h-6 w-6 stroke-[2.5]" />
														)}
													</div>
													<div className="min-w-0 flex-1">
														<div className="text-[10px] uppercase font-bold text-emerald-400 tracking-wider">
															{currentManeuver ? `In ${currentManeuver.distanceMeters}m` : 'Next Maneuver'}
														</div>
														<div className="font-extrabold text-sm text-white truncate">
															{currentManeuver?.instruction || `Continue toward ${selectedHospital.name}`}
														</div>
													</div>
													<div className="text-right shrink-0">
														<span className="text-xs font-mono font-bold bg-slate-900 px-2 py-1 rounded border border-slate-700 text-slate-200">
															{currentSpeedKmh} km/h
														</span>
													</div>
												</div>

												{/* 2. Comprehensive Trip Statistics HUD (Total, Travelled, Remaining, ETA, Status) */}
												<div className="grid grid-cols-4 gap-2 text-center bg-slate-900/90 p-2 rounded-xl border border-slate-800 text-[11px]">
													<div>
														<span className="text-slate-400 block text-[9px] uppercase font-semibold">Total</span>
														<strong className="text-white font-mono">{routeInfo ? `${routeInfo.distanceKm.toFixed(1)} km` : '--'}</strong>
													</div>
													<div>
														<span className="text-slate-400 block text-[9px] uppercase font-semibold">Travelled</span>
														<strong className="text-emerald-400 font-mono">{distanceTravelledKm} km</strong>
													</div>
													<div>
														<span className="text-slate-400 block text-[9px] uppercase font-semibold">Remaining</span>
														<strong className="text-blue-400 font-mono">{routeInfo ? `${routeInfo.distanceKm.toFixed(1)} km` : '--'}</strong>
													</div>
													<div>
														<span className="text-slate-400 block text-[9px] uppercase font-semibold">ETA</span>
														<strong className="text-amber-400 font-mono">{routeInfo ? `${Math.round(routeInfo.durationMin)} min` : '--'}</strong>
													</div>
												</div>

												{/* Rerouting Status Banner */}
												{rerouteMessage && (
													<div className={`p-2.5 rounded-lg text-xs font-semibold flex items-center gap-2 animate-in fade-in duration-200 ${isRerouting
															? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
															: 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
														}`}>
														{isRerouting ? (
															<Loader2 className="h-4 w-4 animate-spin text-amber-400 shrink-0" />
														) : (
															<CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
														)}
														<span className="truncate">{rerouteMessage}</span>
													</div>
												)}
											</div>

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
									<MapContainer center={mapCenter} zoom={14} scrollWheelZoom style={{ height: '65vh', width: '100%', zIndex: 0 }}>
										<TileLayer
											attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
											url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
										/>
										<MapNavigationController
											center={mapCenter}
											followMode={followMode}
											onUserDrag={() => setFollowMode(false)}
										/>
										<Marker position={mapCenter} icon={createAmbulanceIcon(bearing, Boolean(activeTripId))}>
											<Popup>
												<div className="text-center">
													<strong className="text-red-600 font-bold">Live Ambulance</strong>
													<br />
													<span className="text-xs text-gray-500 font-mono">
														{mapCenter[0].toFixed(5)}, {mapCenter[1].toFixed(5)}
													</span>
													<br />
													<span className="text-xs font-semibold text-slate-700">
														Heading: {bearing}° | Speed: {currentSpeedKmh} km/h
													</span>
												</div>
											</Popup>
										</Marker>

										{hospitals.map((hospital, index) => (
											<Marker
												key={hospital.id}
												position={[hospital.latitude, hospital.longitude]}
												icon={hospital.id === selectedHospitalId ? selectedHospitalIcon : index === 0 ? nearestHospitalIcon : hospitalIcon}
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
											<>
												{/* Outer Road Casing */}
												<Polyline positions={routeCoordinates} color="#1e3a8a" weight={8} opacity={0.45} />
												{/* Inner Glowing Corridor Line */}
												<Polyline positions={routeCoordinates} color="#2563eb" weight={5} opacity={0.95} />
											</>
										)}

										<FitRouteBounds routeCoordinates={routeCoordinates} />
									</MapContainer>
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
																setVisibleHospitalCount(15);
															}}
															className="pl-8 h-8 text-xs bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
														/>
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
																		onClick={() => setVisibleHospitalCount((prev) => prev + 15)}
																	>
																		Load More (+15) — Showing {visibleHospitalCount} of {filteredHospitals.length}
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
