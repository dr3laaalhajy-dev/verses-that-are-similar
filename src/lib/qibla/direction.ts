/** Where the qibla is from a place, where the sun is now, and where the phone points. All angles are degrees from the true north, clockwise. */
const RAD = Math.PI / 180;
const EARTH_KM = 6371.0088;

export const KAABA = { lat: 21.422487, lng: 39.826206 };

export interface Place { lat: number; lng: number }

export const norm = (deg: number): number => ((deg % 360) + 360) % 360;
/** The shortest way from one angle to another: -180..180, right is positive. */
export const turnTo = (from: number, to: number): number => norm(to - from + 180) - 180;

/** The great circle to the Kaaba. */
export function qiblaBearing({ lat, lng }: Place): number {
  const d = (KAABA.lng - lng) * RAD;
  return norm(Math.atan2(Math.sin(d), Math.cos(lat * RAD) * Math.tan(KAABA.lat * RAD) - Math.sin(lat * RAD) * Math.cos(d)) / RAD);
}

export function kmToKaaba({ lat, lng }: Place): number {
  const a = Math.sin(((KAABA.lat - lat) * RAD) / 2) ** 2
    + Math.cos(lat * RAD) * Math.cos(KAABA.lat * RAD) * Math.sin(((KAABA.lng - lng) * RAD) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** How many degrees the qibla may be off when the place itself is known only within so many metres. 180: no direction can be given. */
export function placeDoubt(place: Place, metres: number): number {
  const km = kmToKaaba(place);
  return metres / 1000 >= km ? 180 : Math.asin(metres / 1000 / km) / RAD;
}

/** The sun in the sky (NOAA solar equations). up: degrees over the horizon, without the bending of the air. */
export function sunAt(date: Date, { lat, lng }: Place): { bearing: number; up: number } {
  const t = (date.getTime() / 86400000 + 2440587.5 - 2451545) / 36525;
  const L = norm(280.46646 + t * (36000.76983 + t * 0.0003032));
  const M = (357.52911 + t * (35999.05029 - 0.0001537 * t)) * RAD;
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const centre = Math.sin(M) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * M) * (0.019993 - 0.000101 * t) + Math.sin(3 * M) * 0.000289;
  const omega = (125.04 - 1934.136 * t) * RAD;
  const seen = (L + centre - 0.00569 - 0.00478 * Math.sin(omega)) * RAD;
  const tilt = (23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(omega)) * RAD;
  const dec = Math.asin(Math.sin(tilt) * Math.sin(seen));
  const k = Math.tan(tilt / 2) ** 2;
  const L2 = L * RAD;
  const equation = (4 / RAD) * (k * Math.sin(2 * L2) - 2 * e * Math.sin(M) + 4 * e * k * Math.sin(M) * Math.cos(2 * L2)
    - 0.5 * k * k * Math.sin(4 * L2) - 1.25 * e * e * Math.sin(2 * M));
  const minutes = (date.getTime() / 60000) % 1440;
  const hour = ((minutes + equation + 4 * lng) / 4 - 180) * RAD;
  const phi = lat * RAD;
  const up = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(hour));
  const bearing = Math.atan2(-Math.sin(hour) * Math.cos(dec), Math.sin(dec) * Math.cos(phi) - Math.cos(dec) * Math.sin(phi) * Math.cos(hour));
  return { bearing: norm(bearing / RAD), up: up / RAD };
}

/**
 * Where the top of the screen points, from the compass north, by the angles of a deviceorientationabsolute event.
 * screen: screen.orientation.angle. flat: 0 lying on its back, 90 standing up; over 45 a needle means little.
 */
export function phoneHeading(alpha: number, beta: number, gamma: number, screen = 0): { heading: number; flat: number } {
  const [a, b, g, s] = [alpha * RAD, beta * RAD, gamma * RAD, screen * RAD];
  // The sides of the phone in the world: x east, y north (W3C rotation Z-X'-Y'').
  const right = [Math.cos(a) * Math.cos(g) - Math.sin(a) * Math.sin(b) * Math.sin(g), Math.sin(a) * Math.cos(g) + Math.cos(a) * Math.sin(b) * Math.sin(g)];
  const top = [-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b)];
  const east = Math.sin(s) * right[0] + Math.cos(s) * top[0];
  const north = Math.sin(s) * right[1] + Math.cos(s) * top[1];
  return {
    heading: norm(Math.atan2(east, north) / RAD),
    flat: Math.acos(Math.max(-1, Math.min(1, Math.cos(b) * Math.cos(g)))) / RAD,
  };
}
