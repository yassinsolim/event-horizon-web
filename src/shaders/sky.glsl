uniform float uStars;
uniform vec3 uStarTint;
uniform float uSkyTexel;
uniform vec4 uOrbiters[16];
uniform int uOrbiterCount;

vec3 starColor(float t) {
  return t < 0.5 ? mix(vec3(1.0, 0.55, 0.28), vec3(1.0, 0.94, 0.86), t * 2.0) : mix(vec3(1.0, 0.94, 0.86), vec3(0.55, 0.72, 1.0), t * 2.0 - 1.0);
}

/** One star per cell of a grid on the cube. `fp` is the angle that a pixel covers after lensing. */
vec3 starLayer(vec3 d, float cells, float fp, int seed, float chance) {
  vec3 a = abs(d);
  int axis = a.x > a.y && a.x > a.z ? 0 : a.y > a.z ? 1 : 2;
  float major = axis == 0 ? d.x : axis == 1 ? d.y : d.z;
  vec2 p = (axis == 0 ? d.yz : axis == 1 ? d.zx : d.xy) / abs(major);
  vec2 g = p * cells;
  ivec2 cell = ivec2(floor(g));
  vec4 h = hash4(ivec3(cell, axis * 2 + int(major > 0.0)), seed);
  if (h.w > chance) return vec3(0.0);
  vec2 offset = (g - vec2(cell) - 0.2 - 0.6 * h.xy) / cells;
  float size = 0.00075;
  float drawn = max(size, fp * 0.8);
  // A star smaller than a pixel keeps its total light, and a cell smaller than a pixel fades out.
  float share = size * size / (drawn * drawn);
  float light = 0.10 + 0.5 * pow(h.z, 4.0) + 11.0 * pow(h.z, 30.0);
  float keep = 1.0 - smoothstep(0.15, 0.4, fp * cells);
  return starColor(fract(h.z * 57.0)) * light * share * keep * exp(-dot(offset, offset) / (drawn * drawn));
}

vec3 sky(vec3 d, float fp, samplerCube cube) {
  vec3 c = textureLod(cube, d, max(0.0, log2(fp / uSkyTexel))).rgb;
  c *= c;
  vec3 stars = starLayer(d, 24.0, fp, 1, 0.35) * 2.2 + starLayer(d, 60.0, fp, 2, 0.3) + starLayer(d, 130.0, fp, 3, 0.35) * 0.5;
  c += stars * uStars * uStarTint * 2.2;
  for (int i = 0; i < uOrbiterCount; i++) {
    vec3 off = d - uOrbiters[i].xyz;
    float q = dot(off, off) / (uOrbiters[i].w * uOrbiters[i].w);
    if (q > 400.0) continue;
    vec3 tint = starColor(fract(float(i) * 0.618 + 0.35));
    c += tint * (7.0 * smoothstep(1.25, 0.75, q) + 0.5 * exp(-sqrt(q) * 0.9));
  }
  return c;
}
