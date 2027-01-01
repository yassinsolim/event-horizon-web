// Paints the plasma of the binary, seen from above in the frame that turns with the pair: a small disk around each
// hole, the stream between them and the ring of gas outside. Hole 0 is at +x.
in vec2 vUv;
out vec4 color;

uniform float uTime;
uniform float uSpan;
uniform float uSeparation;
uniform vec2 uRs;

float cloud(vec2 p, int seed) {
  float sum = 0.0;
  float amp = 0.55;
  for (int i = 0; i < 5; i++) {
    sum += amp * noise2(p, seed + i);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.7;
    amp *= 0.52;
  }
  return sum;
}

vec3 around(vec2 p, float rs, float reach, int seed) {
  float r = length(p);
  float inner = 1.9 * rs;
  float body = smoothstep(inner * 0.85, inner * 1.2, r) * (1.0 - smoothstep(0.45 * reach, reach, r));
  if (body <= 0.0) return vec3(0.0);
  float swirl = 5.0 * log(r / rs) - uTime * 0.25 / max(rs, 0.2);
  vec2 q = mat2(cos(swirl), sin(swirl), -sin(swirl), cos(swirl)) * p;
  float n = cloud(q * 2.6 / rs * 0.5 + 9.0, seed);
  return vec3(body * (0.3 + 1.5 * smoothstep(0.3, 0.8, n)), n, clamp(inner / r * (0.6 + 0.6 * n), 0.0, 1.0));
}

void main() {
  vec2 p = (vUv * 2.0 - 1.0) * uSpan;
  float a = uSeparation;
  vec3 gas = vec3(0.0);
  if (a > 0.0) {
    vec3 one = around(p - vec2(a * uRs.y, 0.0), uRs.x, a * 0.36, 3);
    vec3 two = around(p + vec2(a * uRs.x, 0.0), uRs.y, a * 0.31, 13);
    gas = one.x > two.x ? one : two;

    // Tidal stream: an S between the holes, and an arm trailing from each.
    float t = (p.x + a * uRs.x) / a;
    float bend = 0.17 * a * sin(TAU * t);
    float n = cloud(vec2(t * 9.0 - uTime * 0.35, p.y * 5.0 / a) + 4.0, 23);
    float width = a * 0.045 * (0.6 + 0.9 * n);
    float stream = exp(-pow((p.y - bend) / width, 2.0)) * smoothstep(0.02, 0.18, t) * smoothstep(0.98, 0.82, t);
    gas = max(gas, vec3(stream * (0.5 + n), n, 0.5 + 0.35 * n) * step(0.001, stream));
  } else {
    gas = around(p, 1.0, 5.5, 3);
  }

  float r = length(p);
  float scaleR = max(a, 2.6);
  float ring = smoothstep(1.15, 1.45, r / scaleR) * (1.0 - smoothstep(1.45, 2.1, r / scaleR));
  float angle = atan(p.y, p.x);
  float arm = 0.5 + 0.5 * cos(2.0 * angle + 6.5 * log(r / scaleR) + 0.9);
  // Gas out here lags the pair, and is drawn out along its orbit.
  float lag = angle / TAU + uTime * 0.004 + 0.55 * log(r / scaleR);
  float y = log(max(r, 0.1) / scaleR);
  float n = 0.45 * noiseX(vec2(lag * 6.0, y * 11.0), 6, 43) + 0.33 * noiseX(vec2(lag * 12.0, y * 26.0), 12, 47) + 0.22 * noiseX(vec2(lag * 20.0, y * 60.0), 20, 53);
  float outer = ring * (0.25 + 0.75 * arm) * smoothstep(0.35, 0.8, n) * 0.35;
  float tail = exp(-pow((arm - 1.0) * 3.2, 2.0)) * smoothstep(0.65, 0.85, r / scaleR) * (1.0 - smoothstep(1.2, 1.7, r / scaleR)) * n * 0.5;
  float loose = outer + tail;
  color = vec4(gas.x + loose, max(gas.y, n * 0.8), clamp((gas.x * gas.z + loose * 0.22 * n) / max(gas.x + loose, 1e-3), 0.0, 1.0), 1.0);
}
