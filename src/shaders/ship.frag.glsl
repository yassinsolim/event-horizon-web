// The probe: a small distance field marched in flat space near the camera. Drawn over the traced picture.
in vec2 vUv;
out vec4 color;

uniform vec2 uTan;
uniform vec3 uShip;         // position from the camera: right, up, forward
uniform mat3 uAxes;         // the ship's nose, left and top, same axes
uniform vec3 uSun;          // direction of the glow that lights it
uniform vec3 uSunColor;
uniform vec3 uThrust;       // burn: forward, outward, up
uniform float uScale;
uniform float uTime;

float box(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

float tube(vec3 p, float r, float h) {
  vec2 q = vec2(length(p.yz) - r, abs(p.x) - h);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

/** x: distance, y: material (0 gold foil, 1 solar cell, 2 white paint, 3 dark metal). */
vec2 scene(vec3 p) {
  vec2 best = vec2(box(p, vec3(0.34, 0.17, 0.17), 0.05), 0.0);
  float side = abs(p.y);
  float panel = box(vec3(p.x + 0.02, side - 0.78, p.z), vec3(0.2, 0.46, 0.008), 0.004);
  if (panel < best.x) best = vec2(panel, 1.0);
  float arm = box(vec3(p.x + 0.02, side - 0.25, p.z), vec3(0.018, 0.12, 0.018), 0.004);
  // A dish at the front, a cone for the engine at the back.
  float bowl = max(abs(length(p - vec3(0.66, 0.0, 0.0)) - 0.26) - 0.01, p.x - 0.52);
  float mast = tube(p - vec3(0.5, 0.0, 0.0), 0.014, 0.14);
  float white = min(bowl, mast);
  if (white < best.x) best = vec2(white, 2.0);
  float bell = tube(p + vec3(0.42, 0.0, 0.0), 0.07 + 0.35 * clamp(-p.x - 0.36, 0.0, 0.14), 0.09);
  float metal = min(arm, bell);
  if (metal < best.x) best = vec2(metal, 3.0);
  return best;
}

vec3 normalAt(vec3 p) {
  const vec2 e = vec2(1.0, -1.0) * 0.0015;
  return normalize(e.xyy * scene(p + e.xyy).x + e.yyx * scene(p + e.yyx).x + e.yxy * scene(p + e.yxy).x + e.xxx * scene(p + e.xxx).x);
}

void main() {
  vec3 dir = normalize(vec3((vUv * 2.0 - 1.0) * uTan, 1.0));
  vec3 ro = -uShip * uAxes / uScale;
  vec3 rd = dir * uAxes;

  float mid = -dot(ro, rd);
  float miss = length(ro + rd * mid);
  if (miss > 2.4) discard;
  float t = max(0.0, mid - 2.4);
  float end = mid + 2.4;
  bool hit = false;
  vec2 m = vec2(0.0);
  for (int i = 0; i < 70 && t < end; i++) {
    m = scene(ro + rd * t);
    if (m.x < 0.0007 * t) {
      hit = true;
      break;
    }
    t += m.x * 0.9;
  }

  vec3 c = vec3(0.0);
  if (hit) {
    vec3 p = ro + rd * t;
    vec3 n = normalAt(p);
    vec3 sun = uSun * uAxes;
    vec3 base = m.y < 0.5 ? vec3(0.85, 0.56, 0.2) : m.y < 1.5 ? vec3(0.03, 0.05, 0.14) : m.y < 2.5 ? vec3(0.75) : vec3(0.18);
    float rough = m.y < 0.5 ? 30.0 : 60.0;
    if (m.y < 0.5) n = normalize(n + 0.10 * sin(p.yzx * 61.0 + p.zxy * 37.0));
    if (m.y > 0.5 && m.y < 1.5) {
      vec2 grid = abs(fract(vec2(p.x * 10.0, p.y * 10.0)) - 0.5);
      base = mix(base, vec3(0.45, 0.47, 0.5), smoothstep(0.44, 0.48, max(grid.x, grid.y)));
    }
    float lit = max(dot(n, sun), 0.0);
    float wrap = 0.5 + 0.5 * dot(n, sun);
    float shine = pow(max(dot(reflect(rd, n), sun), 0.0), rough);
    float rim = pow(1.0 - max(dot(-rd, n), 0.0), 4.0);
    c = base * (uSunColor * (1.3 * lit + 0.12 * wrap) + vec3(0.05, 0.065, 0.09)) + uSunColor * shine * 0.7 + rim * uSunColor * 0.22;
    // Navigation lights: red to port, green to starboard.
    float blink = step(0.85, fract(uTime * 0.7));
    vec3 tip = vec3(p.x + 0.02, abs(p.y) - 1.22, p.z);
    c += (p.y > 0.0 ? vec3(3.0, 0.1, 0.1) : vec3(0.1, 2.5, 0.3)) * blink * exp(-dot(tip, tip) * 900.0);
  }

  // Ion exhaust: blue main plume behind, small puffs for the other axes.
  float stop = hit ? t : end;
  float start = max(0.0, mid - 2.4);
  float stepSize = (stop - start) / 24.0;
  vec3 plume = vec3(0.0);
  for (int i = 0; i < 24; i++) {
    vec3 p = ro + rd * (start + (float(i) + 0.5) * stepSize);
    float inside = smoothstep(2.35, 1.5, length(p)); // fades out before the edge of the marched ball
    float back = -p.x - 0.5;
    if (uThrust.x > 0.0 && back > 0.0) {
      float w = 0.05 + 0.10 * back;
      plume += inside * vec3(0.25, 0.6, 1.0) * uThrust.x * exp(-dot(p.yz, p.yz) / (w * w) - back * 2.3) * 9.0 * (0.85 + 0.15 * sin(back * 40.0 - uTime * 60.0));
    }
    float ahead = p.x - 0.3;
    if (uThrust.x < 0.0 && ahead > 0.0) {
      vec2 q = vec2(abs(p.y) - 0.2 - ahead * 0.35, p.z);
      plume += vec3(0.3, 0.65, 1.0) * -uThrust.x * exp(-dot(q, q) / 0.003 - ahead * 4.0) * 7.0;
    }
    vec2 j = vec2(p.y * uThrust.y, p.z * uThrust.z);
    float away = -(j.x + j.y) - 0.17;
    if (away > 0.0) {
      float off = abs(uThrust.y) > 0.0 ? p.z : p.y;
      plume += vec3(0.4, 0.7, 1.0) * exp(-(p.x * p.x + off * off) / 0.004 - away * 5.0) * 6.0;
    }
  }
  c += plume * stepSize;
  color = vec4(c, hit ? 1.0 : 0.0);
}
