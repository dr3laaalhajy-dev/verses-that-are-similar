import { WMM, WMM_END, WMM_EPOCH } from './wmm2025';

const RAD = Math.PI / 180;
const N = 12;
/** WGS84 ellipsoid and the reference radius of the model, in km. */
const A = 6378.137;
const E2 = 0.00669437999014;
const RE = 6371.2;

export const decimalYear = (date: Date): number => {
  const y = date.getUTCFullYear();
  const start = Date.UTC(y, 0, 1);
  return y + (date.getTime() - start) / (Date.UTC(y + 1, 0, 1) - start);
};

/** After its last year the model is no longer sure, and the numbers need replacing (wmm2025.ts). */
export const modelIsOld = (date: Date): boolean => decimalYear(date) >= WMM_END;

/**
 * How far the compass north lies from the true north at a place, in degrees; east is positive.
 * true heading = compass heading + declination.
 */
export function declination(lat: number, lng: number, year: number, heightKm = 0): number {
  // The poles have no east: stay a hair away from them.
  const phi = Math.max(-89.999, Math.min(89.999, lat)) * RAD;
  const lam = lng * RAD;
  const dt = year - WMM_EPOCH;

  const rc = A / Math.sqrt(1 - E2 * Math.sin(phi) ** 2);
  const p = (rc + heightKm) * Math.cos(phi);
  const z = (rc * (1 - E2) + heightKm) * Math.sin(phi);
  const r = Math.hypot(p, z);
  const phiC = Math.asin(z / r);
  const s = Math.sin(phiC);
  const c = Math.cos(phiC);

  // Schmidt semi-normalised Legendre functions of sin(latitude), and their change with latitude.
  const P: number[][] = [[1]];
  const D: number[][] = [[0]];
  for (let n = 1; n <= N; n++) {
    P[n] = [];
    D[n] = [];
    for (let m = 0; m <= n; m++) {
      if (m === n) {
        const k = n === 1 ? 1 : Math.sqrt(1 - 1 / (2 * n));
        P[n][n] = k * c * P[n - 1][n - 1];
        D[n][n] = k * (c * D[n - 1][n - 1] - s * P[n - 1][n - 1]);
        continue;
      }
      const down = Math.sqrt(n * n - m * m);
      const back = Math.sqrt((n - 1) ** 2 - m * m);
      const P2 = m <= n - 2 ? P[n - 2][m] : 0;
      const D2 = m <= n - 2 ? D[n - 2][m] : 0;
      P[n][m] = ((2 * n - 1) * s * P[n - 1][m] - (P2 ? back * P2 : 0)) / down;
      D[n][m] = ((2 * n - 1) * (c * P[n - 1][m] + s * D[n - 1][m]) - (D2 ? back * D2 : 0)) / down;
    }
  }

  let x = 0;
  let y = 0;
  let down = 0;
  for (const [n, m, g0, h0, gd, hd] of WMM) {
    const g = g0 + gd * dt;
    const h = h0 + hd * dt;
    const scale = (RE / r) ** (n + 2);
    const cosM = Math.cos(m * lam);
    const sinM = Math.sin(m * lam);
    x -= scale * (g * cosM + h * sinM) * D[n][m];
    y += (scale * m * (g * sinM - h * cosM) * P[n][m]) / c;
    down -= (n + 1) * scale * (g * cosM + h * sinM) * P[n][m];
  }
  // From the centre of the earth to the ground under the feet.
  const turn = phiC - phi;
  const north = x * Math.cos(turn) - down * Math.sin(turn);
  return Math.atan2(y, north) / RAD;
}
