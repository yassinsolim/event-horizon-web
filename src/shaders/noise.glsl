const float PI = 3.14159265359;
const float TAU = 6.28318530718;

uint mixBits(uint h) {
  h ^= h >> 16; h *= 0x7feb352du;
  h ^= h >> 15; h *= 0x846ca68bu;
  return h ^ (h >> 16);
}

float unit(uint h) { return float(h >> 8) / 16777216.0; }

float hash2(ivec2 p, int seed) { return unit(mixBits(uint(p.x) * 0x9e3779b9u ^ mixBits(uint(p.y) + uint(seed) * 0x85ebca6bu))); }

vec4 hash4(ivec3 p, int seed) {
  uint h = mixBits(uint(p.x) * 0x9e3779b9u ^ mixBits(uint(p.y) * 0xc2b2ae35u ^ mixBits(uint(p.z) + uint(seed) * 0x85ebca6bu)));
  uint h2 = mixBits(h + 0x9e3779b9u);
  return vec4(unit(h), unit(h2), unit(mixBits(h ^ 0x5bd1e995u)), unit(mixBits(h2 ^ 0x1b873593u)));
}

float hash3(ivec3 p, int seed) { return hash4(p, seed).x; }

vec2 quintic(vec2 f) { return f * f * f * (f * (f * 6.0 - 15.0) + 10.0); }

/** Value noise that repeats every `period` cells in x. */
float noiseX(vec2 p, int period, int seed) {
  vec2 i = floor(p);
  vec2 f = quintic(p - i);
  int x0 = int(mod(i.x, float(period)));
  int x1 = (x0 + 1) % period;
  int y = int(i.y);
  return mix(mix(hash2(ivec2(x0, y), seed), hash2(ivec2(x1, y), seed), f.x),
             mix(hash2(ivec2(x0, y + 1), seed), hash2(ivec2(x1, y + 1), seed), f.x), f.y);
}

float noise2(vec2 p, int seed) {
  ivec2 i = ivec2(floor(p));
  vec2 f = quintic(fract(p));
  return mix(mix(hash2(i, seed), hash2(i + ivec2(1, 0), seed), f.x),
             mix(hash2(i + ivec2(0, 1), seed), hash2(i + ivec2(1, 1), seed), f.x), f.y);
}

float noise3(vec3 p, int seed) {
  ivec3 i = ivec3(floor(p));
  vec3 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec4 near = vec4(hash3(i, seed), hash3(i + ivec3(1, 0, 0), seed), hash3(i + ivec3(0, 1, 0), seed), hash3(i + ivec3(1, 1, 0), seed));
  vec4 far = vec4(hash3(i + ivec3(0, 0, 1), seed), hash3(i + ivec3(1, 0, 1), seed), hash3(i + ivec3(0, 1, 1), seed), hash3(i + ivec3(1, 1, 1), seed));
  vec4 m = mix(near, far, f.z);
  vec2 n = mix(m.xz, m.yw, f.x);
  return mix(n.x, n.y, f.y);
}

float fbm3(vec3 p, int octaves, int seed) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < octaves; i++) {
    sum += amp * noise3(p, seed + i);
    p = p * 2.03 + 17.1;
    amp *= 0.5;
  }
  return sum;
}
