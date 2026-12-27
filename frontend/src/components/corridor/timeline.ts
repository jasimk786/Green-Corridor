export const duration = 20;
const speedMps = 10;
const startDistance = 140;
const priorityDistance = 100;
const activation = (startDistance - priorityDistance) / speedMps;
const crossing = startDistance / speedMps;

export const chapters = [
  { time: 0, title: 'Approach' },
  { time: activation, title: '100 m priority' },
  { time: crossing, title: 'Smooth crossing' },
];

// Ramp up to cruising speed, then keep moving beyond the intersection.
function carPosition(start: number, elapsed: number) {
  const seconds = Math.max(0, elapsed);
  const ramp = Math.min(seconds, 1.2);
  return start - 7.2 * (ramp * ramp / 2.4 + seconds - ramp);
}

export function junctionAt(t: number) {
  const distance = startDistance - speedMps * t;
  // Compress the approach on the diorama so all four signals stay visible.
  // The front bumper reaches the stop line (z=7) at zero metres.
  const through = Math.max(0, t - crossing);
  const z = 9.2 + distance * .22 - .9 * through * through;
  const cleared = z + 2.2 < -7;
  const priority = distance <= priorityDistance && !cleared;
  const chapter = distance > priorityDistance ? 0 : distance > 0 ? 1 : 2;
  const carZ = [carPosition(11.6, t - activation), carPosition(16.2, t - activation - .45)];
  const carsClear = carZ[1] + 1.725 < -7;
  const caption = cleared ? 'Ambulance clear · signals resetting'
    : through > 0 || distance === 0 ? 'Ambulance crosses without stopping'
    : priority && !carsClear ? 'Green light - cars accelerate ahead'
    : priority ? 'Lane clear · ambulance moving through'
    : t < activation - 2 ? 'Ambulance approaching from the south'
    : 'Cross traffic clears the junction';
  return {
    priority, chapter, caption, z, cleared,
    distance: Math.max(0, Math.ceil(distance)),
    signals: ['South', 'West', 'North', 'East'].map((direction, i) => ({
      direction, blue: priority,
      lamp: priority && i === 0 ? 'green' : i === 3 && t < activation - 2 ? 'green'
        : i === 3 && t < activation - 1 ? 'amber' : 'red',
    })),
    carZ, carsClear,
  };
}
