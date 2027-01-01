// Paints one face of a sky cube map: nebula, dust and the glow of the Milky Way. Stars are added live, so they stay sharp.
in vec2 vUv;
out vec4 color;

uniform int uFace;
uniform int uSeed;
uniform vec3 uHaze;
uniform vec3 uGlow;
uniform vec3 uAccent;
uniform float uBand;

vec3 faceDirection(vec2 p, int face) {
  if (face == 0) return vec3(1.0, -p.y, -p.x);
  if (face == 1) return vec3(-1.0, -p.y, p.x);
  if (face == 2) return vec3(p.x, 1.0, p.y);
  if (face == 3) return vec3(p.x, -1.0, -p.y);
  if (face == 4) return vec3(p.x, -p.y, 1.0);
  return vec3(-p.x, -p.y, -1.0);
}

void main() {
  vec3 d = normalize(faceDirection(vUv * 2.0 - 1.0, uFace));
  vec3 warp = vec3(fbm3(d * 2.1, 4, uSeed), fbm3(d * 2.1 + 9.0, 4, uSeed + 20), fbm3(d * 2.1 - 7.0, 4, uSeed + 40)) - 0.47;
  float cloud = fbm3(d * 2.4 + warp * 2.6, 7, uSeed + 60);
  float wisps = fbm3(d * 5.0 + warp * 4.0, 6, uSeed + 80);

  // The galactic plane, tilted against the disk so the two never line up.
  vec3 pole = normalize(vec3(0.35, -0.5, 0.79));
  float height = dot(d, pole) + (warp.x + warp.y) * 0.22;
  float band = exp(-height * height * 16.0);
  float core = pow(max(0.0, dot(d, normalize(cross(pole, vec3(0.2, 0.9, 0.1))))), 5.0);
  float dust = smoothstep(0.44, 0.66, fbm3(d * 6.5 + warp * 3.0, 7, uSeed + 100)) * exp(-height * height * 70.0);

  vec3 sky = uHaze * (0.05 + 0.5 * cloud * cloud);
  sky += uGlow * uBand * band * (0.10 + 0.42 * wisps) * (0.4 + 1.5 * core);
  sky += uAccent * pow(smoothstep(0.42, 0.85, cloud), 1.5) * 1.1;
  sky += uGlow * pow(smoothstep(0.5, 0.9, wisps), 2.0) * 0.55;
  sky *= 1.0 - 0.8 * dust;
  // Square root coding keeps the dark end of 8 bits smooth; a little dither hides the rest.
  float grain = hash2(ivec2(gl_FragCoord.xy), uFace) - 0.5;
  color = vec4(sqrt(max(sky, 0.0)) + grain / 255.0, 1.0);
}
