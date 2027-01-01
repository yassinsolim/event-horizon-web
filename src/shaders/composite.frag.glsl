// Bloom, exposure, the fall through the horizon, and the ACES film curve.
in vec2 vUv;
out vec4 color;
uniform sampler2D uTex;
uniform sampler2D uBloomTex;
uniform float uBloom;
uniform float uExposure;
uniform float uFade;
uniform float uFall;        // 0 to 1 during the fall through the horizon
uniform float uAspect;

/** Fit of the ACES reference and output transforms by Stephen Hill. */
vec3 aces(vec3 c) {
  const mat3 inputMat = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 outputMat = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  c = inputMat * c;
  c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
  return clamp(outputMat * c, 0.0, 1.0);
}

void main() {
  vec2 p = vUv - 0.5;
  // Tides pull along the fall and squeeze across it.
  float fall = uFall * uFall;
  vec2 q = vec2(p.x * (1.0 + 5.0 * fall), p.y / (1.0 + 7.0 * fall));
  float swirl = 2.2 * fall * exp(-dot(p, p) * 5.0);
  q = mat2(cos(swirl), sin(swirl), -sin(swirl), cos(swirl)) * q;
  vec2 uv = q + 0.5;
  vec3 c = textureLod(uTex, uv, 0.0).rgb;
  vec3 glow = textureLod(uBloomTex, uv, 0.0).rgb;
  c += glow * uBloom * 0.16;
  c *= mix(vec3(1.0), vec3(2.4, 0.5, 0.16), smoothstep(0.1, 0.8, uFall)) * (1.0 - smoothstep(0.72, 1.0, uFall));
  float edge = dot(p * vec2(uAspect, 1.0) / max(uAspect, 1.0), p * vec2(uAspect, 1.0) / max(uAspect, 1.0));
  c *= 1.0 - 0.75 * edge;
  c = aces(c * uExposure * 1.35) * uFade;
  c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  color = vec4(c + grain / 255.0, 1.0);
}
