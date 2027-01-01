// Two black holes. No closed metric exists, so each bends light as if alone: acceleration -3/2 r_s h² x / |x|⁵,
// exact for one hole, summed for two.
uniform vec4 uHole[2];      // position and Schwarzschild radius
uniform float uSpan;        // half width of the plasma map, in r_s
uniform vec2 uTurn;         // cosine and sine of the orbital phase
uniform float uOmega;
uniform float uThick;
uniform float uStrain;
uniform float uPhase;

vec3 accel(vec3 x, vec3 v) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    vec3 p = x - uHole[i].xyz;
    vec3 h = cross(p, v);
    float r2 = dot(p, p);
    sum -= 1.5 * uHole[i].w * dot(h, h) / (r2 * r2 * sqrt(r2)) * p;
  }
  return sum;
}

void main() {
  vec3 d = viewRay();
  float s = max(sqrt(1.0 - uCamN.z * uCamN.z), 1e-4);
  vec3 v = normalize(d.x * uCamN + d.y * vec3(uCamN.z * uCamN.xy / s, -s) + d.z * vec3(-uCamN.y, uCamN.x, 0.0) / s);
  vec3 x = uCamN * uCamR;
  vec3 light = vec3(0.0);
  float clear = 1.0;
  bool escaped = false;
  float jitter = dither();
  float eta = 20.0 / float(uSteps);

  for (int i = 0; i < uSteps * 2; i++) {
    vec3 a = x - uHole[0].xyz;
    vec3 b = x - uHole[1].xyz;
    float near = min(length(a), length(b));
    float h = eta * max(near * 0.8, 0.12);
    vec3 v1 = v;
    vec3 a1 = accel(x, v1);
    vec3 v2 = v + 0.5 * h * a1;
    vec3 a2 = accel(x + 0.5 * h * v1, v2);
    vec3 v3 = v + 0.5 * h * a2;
    vec3 a3 = accel(x + 0.5 * h * v2, v3);
    vec3 v4 = v + h * a3;
    vec3 a4 = accel(x + h * v3, v4);
    vec3 x1 = x + h / 6.0 * (v1 + 2.0 * v2 + 2.0 * v3 + v4);
    v += h / 6.0 * (a1 + 2.0 * a2 + 2.0 * a3 + a4);

    float slab = uThick * 2.5;
    if (uDensity > 0.0 && min(x.z, x1.z) < slab && max(x.z, x1.z) > -slab) {
      float dz = x1.z - x.z;
      float inv = 1.0 / (abs(dz) < 1e-5 ? 1e-5 : dz);
      float ta = (-slab - x.z) * inv;
      float tb = (slab - x.z) * inv;
      float lo = clamp(min(ta, tb), 0.0, 1.0);
      float hi = clamp(max(ta, tb), 0.0, 1.0);
      float part = (hi - lo) / float(uSamples);
      for (int j = 0; j < uSamples && hi > lo; j++) {
        vec3 p = mix(x, x1, lo + part * (float(j) + jitter));
        vec2 q = vec2(uTurn.x * p.x + uTurn.y * p.y, -uTurn.y * p.x + uTurn.x * p.y) / uSpan;
        if (max(abs(q.x), abs(q.y)) > 0.99) continue;
        vec4 gas = textureLod(uMap, q * 0.5 + 0.5, 0.0);
        if (gas.r < 0.004) continue;
        // Gas near a hole circles it; farther out it turns with the pair.
        vec3 flow = vec3(-p.y, p.x, 0.0) * uOmega;
        float depth = 0.0;
        for (int m = 0; m < 2; m++) {
          vec3 o = p - uHole[m].xyz;
          float dist = length(o.xy);
          float mine = smoothstep(4.0, 2.0, dist / uHole[m].w);
          flow += mine * vec3(-o.y, o.x, 0.0) * sqrt(0.5 * uHole[m].w / (dist * dist * dist + 0.1));
          depth += uHole[m].w / max(dist, uHole[m].w);
        }
        float beta2 = min(dot(flow, flow), 0.8);
        float g = sqrt(max(1.0 - min(depth, 0.85) - beta2, 0.03)) / (1.0 + dot(flow, v) / length(v));
        g = pow(g, uDoppler) * boost;
        float y = p.z / (uThick * (0.5 + gas.g));
        float seen = 1.0 - exp(-gas.r * exp(-y * y) * uDensity * part * h * 1.5 / uThick);
        float heat = 0.35 + 0.8 * gas.b;
        light += clear * seen * blackbody(uTemp * heat * g) * heat * heat * g * g * g * g * 2.0;
        clear *= 1.0 - seen;
      }
    }

    x = x1;
    vec3 p0 = x - uHole[0].xyz;
    vec3 p1 = x - uHole[1].xyz;
    if (dot(p0, p0) < uHole[0].w * uHole[0].w * 1.02 || dot(p1, p1) < uHole[1].w * uHole[1].w * 1.02 || clear < 0.004) break;
    if (dot(x, x) > 1600.0 && dot(x, v) > 0.0) {
      escaped = true;
      break;
    }
  }

  // Gravitational waves stretch the sky along one axis and squeeze the other, in a spiral. Hugely exaggerated.
  vec3 dir = normalize(v);
  float wave = 2.0 * (uPhase + atan(dir.y, dir.x)) + 9.0 * (1.0 - abs(dir.z));
  dir = normalize(dir + uStrain * 0.022 * vec3(cos(wave), sin(wave), 0.5 * sin(wave)));
  float fp = footprint(dir);
  if (escaped) light += clear * shifted(sky(dir, fp, uSky), boost);
  color = vec4(min(light, 200.0), 1.0);
}
