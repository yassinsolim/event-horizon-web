// Paints the plasma of a disk in polar form: x is azimuth, y is log radius. Red is density, green height, blue heat.
in vec2 vUv;
out vec4 color;

uniform float uTime;
uniform float uSpin;
uniform vec2 uDisk;
uniform float uSpiral;
uniform vec2 uRing;         // a young ring instead of a whole disk: radius, or 0 for none, and amount

// Each layer shears with the orbits for one life, unseen at both ends of it. Two layers overlap.
const float LIFE = 46.0;

vec3 layer(float shift) {
  float clock = uTime / LIFE + shift;
  float age = fract(clock);
  int seed = int(floor(clock)) * 7 + int(shift * 200.0);
  float span = log(uDisk.y / uDisk.x);
  float r = uDisk.x * exp(vUv.y * span);
  float root = sqrt(0.5);
  float omega = root / (r * sqrt(r) + uSpin * 0.5 * root);
  float turn = vUv.x - omega * (age * LIFE + 6.0) / TAU;
  float y = vUv.y * span;

  float gas = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    int cells = 3 << i;
    float n = noiseX(vec2(turn * float(cells), y * 5.5 * float(1 << i)), cells, seed + i * 31);
    gas += amp * n;
    amp *= 0.56;
  }
  float streaks = 0.6 * noiseX(vec2(turn * 4.0, y * 38.0), 4, seed + 300) + 0.4 * noiseX(vec2(turn * 6.0, y * 90.0), 6, seed + 320);
  float lumps = noiseX(vec2(turn * 7.0, y * 3.0), 7, seed + 400);
  return vec3(gas, streaks, lumps) * (1.0 - abs(2.0 * age - 1.0));
}

void main() {
  vec3 n = layer(0.0) + layer(0.5);
  float r = uDisk.x * pow(uDisk.y / uDisk.x, vUv.y);
  float arms = 0.5 + 0.5 * cos(TAU * vUv.x * 2.0 - uTime * 0.05 + 5.0 * log(r));
  float gas = smoothstep(0.28, 0.82, n.x + 0.34 * (n.y - 0.5) + uSpiral * 0.16 * (arms - 0.5));
  float edge = smoothstep(0.0, 0.05, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y + 0.22 * (n.z - 0.5)));
  float density = (0.07 + 1.15 * gas * gas + 0.10 * n.y) * edge;
  if (uRing.x > 0.0) {
    float off = log(r / uRing.x) / 0.3;
    density *= uRing.y * exp(-off * off);
  }
  color = vec4(density, n.z, clamp(gas * 0.72 + n.y * 0.5 - 0.08, 0.0, 1.0), 1.0);
}
