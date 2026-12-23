// Direction of the Kaaba from al-Haram al-Sharif in Jerusalem, as a great-circle bearing.
//
//   bearing = atan2( sin(dLon) * cos(lat2),
//                    cos(lat1) * sin(lat2) - sin(lat1) * cos(lat2) * cos(dLon) )
//
// from (lat1, lon1) = Jerusalem to (lat2, lon2) = the Kaaba, clockwise from true north.
// The result is 157.3 degrees (south-south-east). Prayer rows and carpets always use it.
//
// The Qibli mosque itself stands on the axis of the compound: its long walls measure 170.3
// degrees on OpenStreetMap, 13 degrees from the bearing above. The building and its mihrab keep
// that real axis; only what people pray on is turned to the Kaaba.
export const JERUSALEM = { lat: 31.778, lon: 35.2354 };
export const KAABA = { lat: 21.422487, lon: 39.826206 };

const RAD = Math.PI / 180;

export function greatCircleBearing(from, to) {
  const dLon = (to.lon - from.lon) * RAD;
  const lat1 = from.lat * RAD;
  const lat2 = to.lat * RAD;
  const east = Math.sin(dLon) * Math.cos(lat2);
  const north = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (Math.atan2(east, north) / RAD + 360) % 360;
}

export const QIBLA_BEARING = greatCircleBearing(JERUSALEM, KAABA);
export const QIBLI_BUILDING_BEARING = 170.3;

/** Scene axes: +x is east and -z is north, so a camera at yaw 0 looks north. */
export function bearingToYaw(bearing) {
  return -bearing * RAD;
}

/** Unit [x, z] on the ground for a compass bearing. */
export function bearingToDirection(bearing) {
  return [Math.sin(bearing * RAD), -Math.cos(bearing * RAD)];
}
