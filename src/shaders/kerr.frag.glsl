// Light around a Kerr black hole, traced backwards from the camera. r_s = 1.
// See physics/rays.ts for the equations; the unit tests there check them against exact results.
uniform float uSpin;
uniform vec2 uDisk;         // inner and outer radius
uniform float uThick;
uniform float uJet;
uniform float uFlare;       // extra light of a tidal flare, 0 to 1
uniform float uOwnHeat;     // least share of the peak temperature: gas that falls in hot, and is not heated by a disk
uniform vec4 uStar;         // a star being torn: x, y, radius, stretch
uniform vec4 uStarMotion;   // its 4-velocity (t, azimuth, r), and how much of it is left
uniform float uStarKelvin;

vec3 jets(vec3 x, vec3 ray, float ds) {
  float z = abs(x.z);
  if (z > 34.0 || z < 0.5) return vec3(0.0);
  float rho = length(x.xy);
  float w = 0.16 + 0.11 * pow(z, 0.78);
  if (rho > 3.0 * w) return vec3(0.0);
  float side = sign(x.z);
  float q = rho / w;
  float flow = z - 0.55 * uTime;
  float angle = atan(x.y, x.x);
  float knots = 0.55 + 0.45 * sin(flow * 1.15 + 1.3 * sin(flow * 0.37));
  float helix = 0.6 + 0.4 * sin(2.0 * angle * side + flow * 2.1);
  float body = exp(-q * q * 2.2) * (0.35 + knots) + 0.7 * exp(-(q - 0.85) * (q - 0.85) * 9.0) * helix;
  float fade = smoothstep(0.5, 2.2, z) * exp(-z / 11.0) * smoothstep(34.0, 24.0, z) / (w * 2.2);
  // Plasma moving outward at 0.8 c: the side coming toward the camera is beamed.
  float doppler = pow(0.6 / (1.0 + 0.8 * side * ray.z), 2.2 * uDoppler);
  vec3 tint = mix(vec3(0.42, 0.55, 1.0), vec3(1.0, 0.5, 0.22), smoothstep(0.0, 14.0, z));
  return tint * body * fade * doppler * ds * uJet * 1.15;
}

vec3 accelN(vec3 n, float k, float a2) {
  return -(k + 2.0 * a2 * n.z * n.z) * n + vec3(0.0, 0.0, a2 * n.z);
}

/** A point of the ray in units of the star: a sphere of radius 1 at the origin, after undoing the tidal stretch. */
vec3 starSpace(vec3 n, float u, float psi) {
  float c = cos(psi);
  float s = sin(psi);
  vec3 p = vec3(c * n.x - s * n.y, s * n.x + c * n.y, n.z) / u - vec3(uStar.xy, 0.0);
  vec2 out2 = normalize(uStar.xy);
  // Stretched along the line to the hole and squeezed across it, with the same volume.
  float across = sqrt(uStar.w);
  return vec3(dot(p.xy, out2) / uStar.w, dot(p.xy, vec2(-out2.y, out2.x)) * across, p.z * across) / uStar.z;
}

void main() {
  vec3 d = viewRay();
  float a = uSpin * 0.5;
  float a2 = a * a;

  // Constants of the motion, from the frame of a camera without angular momentum.
  float r = uCamR;
  float mu = uCamN.z;
  float s = sqrt(1.0 - mu * mu);
  float sigma = r * r + a2 * mu * mu;
  float delta = r * r - r + a2;
  float A = (r * r + a2) * (r * r + a2) - delta * a2 * s * s;
  float ring = sqrt(A / sigma) * s;
  float blue = 1.0 / (sqrt(sigma * delta / A) - a * r / A * ring * d.z); // camera's photon energy / energy far away
  // A camera that hovers keeps the sky as it is far away. One that moves sees the whole shift, gravity's included.
  float shift = uBeta == vec3(0.0) ? 1.0 : pow(blue, uDoppler) * boost;
  vec3 eTheta = vec3(mu * uCamN.xy / s, -s);
  vec3 ePhi = vec3(-uCamN.y, uCamN.x, 0.0) / s;

  // The photon travels along -d, so L takes its sign from that while the path is followed outward along d.
  float L = -d.z * ring * blue;
  vec3 n = uCamN;
  vec3 dn = (d.y * sqrt(sigma) * eTheta + d.z * sqrt(A / sigma) * ePhi) * blue;
  float u = 1.0 / r;
  float du = -d.x * sqrt(sigma * delta) * blue * u * u;
  float k = dot(dn, dn) - a2 * mu * mu;
  float Q = k - L * L;
  float c1 = a2 - k;
  float c2 = 1.5 * (Q + (L - a) * (L - a));
  float c3 = -2.0 * a2 * Q;

  float h = 10.0 / float(uSteps) / sqrt(k + 3.0);
  float horizon = 1.0 / (0.5 + sqrt(0.25 - a2));
  float psi = 0.0;
  float slab = uThick * 2.5;
  float jitter = dither();
  float span = log(uDisk.y / uDisk.x);
  float rootM = sqrt(0.5);

  vec3 light = vec3(0.0);
  float clear = 1.0;
  bool escaped = false;
  vec3 exitDir = n;

  for (int i = 0; i < uSteps * 2; i++) {
    // Runge-Kutta-Nyström, fourth order.
    float ku1 = u * (c1 + u * (c2 + u * c3));
    vec3 kn1 = accelN(n, k, a2);
    float um = u + 0.5 * h * du + 0.125 * h * h * ku1;
    vec3 nm = n + 0.5 * h * dn + 0.125 * h * h * kn1;
    float ku2 = um * (c1 + um * (c2 + um * c3));
    vec3 kn2 = accelN(nm, k, a2);
    float ue = u + h * du + 0.5 * h * h * ku2;
    vec3 ne = n + h * dn + 0.5 * h * h * kn2;
    float u1 = u + h * du + h * h / 6.0 * (ku1 + 2.0 * ku2);
    vec3 n1 = n + h * dn + h * h / 6.0 * (kn1 + 2.0 * kn2);
    vec3 dnMid = dn + 0.5 * h * kn1;
    float duMid = du + 0.5 * h * ku1;
    du += h / 6.0 * (ku1 + 4.0 * ku2 + ue * (c1 + ue * (c2 + ue * c3)));
    dn += h / 6.0 * (kn1 + 4.0 * kn2 + accelN(ne, k, a2));
    float uc = 0.5 * (u + u1);
    float psi1 = psi - h * a * (uc - a * L * uc * uc) / max(1.0 - uc + a2 * uc * uc, 1e-3);

    if (uStarMotion.w > 0.0) {
      vec3 from = starSpace(n, u, psi);
      vec3 way = starSpace(n1, max(u1, 1e-3), psi1) - from;
      float qa = dot(way, way);
      float qb = dot(from, way);
      float root = qb * qb - qa * (dot(from, from) - 1.0);
      float t = (-qb - sqrt(max(root, 0.0))) / qa;
      if (root > 0.0 && t >= 0.0 && t < 1.0) {
        // Energy of the photon for the star, whose 4-velocity has parts along t, azimuth and r.
        float rs = length(uStar.xy);
        float own = uStarMotion.x - uStarMotion.y * L - uStarMotion.z * duMid * rs * rs / (rs * rs - rs + a2);
        float g = pow(blue / max(own, 0.05), uDoppler) * boost;
        float limb = -dot(normalize(from + way * t), normalize(way));
        float g2 = g * g;
        light += clear * uStarMotion.w * blackbody(uStarKelvin * g) * g2 * g2 * (0.35 + 0.65 * limb) * 5.0;
        clear *= 1.0 - uStarMotion.w;
      }
    }

    // The disk fills |cos θ| < slab. Sample only the part of this step that is inside.
    float far = max(u, u1);
    float near = min(u, u1);
    if (uDensity > 0.0 && far * uDisk.y > 1.0 && near * uDisk.x < 1.0) {
      float dz = n1.z - n.z;
      float inv = 1.0 / (abs(dz) < 1e-6 ? 1e-6 : dz);
      float ta = (-slab - n.z) * inv;
      float tb = (slab - n.z) * inv;
      float lo = clamp(min(ta, tb), 0.0, 1.0);
      float hi = clamp(max(ta, tb), 0.0, 1.0);
      if (hi > lo) {
        float part = (hi - lo) / float(uSamples);
        for (int j = 0; j < uSamples; j++) {
          float t = lo + part * (float(j) + jitter);
          float ut = mix(u, u1, t);
          if (ut * uDisk.y < 1.0 || ut * uDisk.x > 1.0) continue;
          float rr = 1.0 / ut;
          vec3 p = mix(n, n1, t);
          float phi = atan(p.y, p.x) + mix(psi, psi1, t);
          vec4 gas = textureLod(uMap, vec2(phi / TAU, log(rr / uDisk.x) / span), 0.0);
          float y = p.z / (uThick * (0.55 + 0.9 * gas.g));
          float rho = gas.r * exp(-y * y);
          float ds = length(vec2(length(dnMid) * rr, duMid * rr * rr)) * h * part;

          // Exact redshift of gas on a circular orbit, as the camera sees it.
          float r32 = rr * sqrt(rr);
          float ut4 = (r32 + a * rootM) / sqrt(max(r32 * r32 - 1.5 * rr * rr + 2.0 * a * rootM * r32, 1e-3));
          float g = blue / (ut4 * (1.0 - rootM / (r32 + a * rootM) * L));
          g = pow(max(g, 0.02), uDoppler) * boost;

          // Novikov-Thorne-like temperature profile, 1 at its peak.
          float x = uDisk.x * ut;
          float heat = max(pow(x, 0.75) * pow(max(1.0 - sqrt(x), 0.0), 0.25) / 0.488, uOwnHeat);
          float kelvin = uTemp * heat * g * (0.86 + 0.28 * gas.b) * (1.0 + 0.4 * uFlare);
          float g2 = g * g;
          vec3 glow = blackbody(kelvin) * pow(heat, 2.1) * g2 * g2 * (0.10 + 1.9 * gas.b * gas.b) * (1.0 + 5.0 * uFlare);
          float tauStep = rho * uDensity * ds * 2.6 / (uThick * rr * 8.0);
          float seen = 1.0 - exp(-tauStep);
          light += clear * seen * glow * 0.95;
          clear *= 1.0 - seen;
        }
      }
    }

    if (uJet > 0.0 && u1 > 0.0) {
      float ds = length(vec2(length(dnMid) / uc, duMid / (uc * uc))) * h;
      if (uc > 0.028) {
        vec3 dir = normalize(dnMid / uc - n * duMid / (uc * uc));
        for (int j = 0; j < 2; j++) {
          float t = (float(j) + jitter) * 0.5;
          light += clear * shifted(jets(mix(n, n1, t) / mix(u, u1, t), dir, ds * 0.5), boost);
        }
      }
    }

    if (u1 <= 0.0) {
      float t = u / (u - u1);
      exitDir = mix(n, n1, t);
      psi = mix(psi, psi1, t);
      escaped = true;
      break;
    }
    if (u1 >= horizon * 0.999 || clear < 0.004) break;
    n = n1;
    u = u1;
    psi = psi1;
  }

  // At infinity a ray points the way it has come from the centre.
  float c = cos(psi);
  float sn = sin(psi);
  vec3 dir = normalize(vec3(c * exitDir.x - sn * exitDir.y, sn * exitDir.x + c * exitDir.y, exitDir.z));
  float fp = footprint(dir);
  if (escaped) light += clear * shifted(sky(dir, fp, uSky), shift);
  color = vec4(min(light, 200.0), 1.0);
}
