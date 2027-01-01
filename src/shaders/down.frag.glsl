in vec2 vUv;
out vec4 color;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uFirst;

vec3 tap(vec2 o) { return textureLod(uTex, vUv + o * uTexel, 0.0).rgb; }

/** Weighs down single very bright pixels so they do not flicker in the bloom. */
vec4 calm(vec3 c) {
  float w = 1.0 / (1.0 + max(c.r, max(c.g, c.b)));
  return vec4(c * w, w);
}

void main() {
  vec3 a = tap(vec2(-1.0, -1.0));
  vec3 b = tap(vec2(1.0, -1.0));
  vec3 c = tap(vec2(-1.0, 1.0));
  vec3 d = tap(vec2(1.0, 1.0));
  vec3 e = tap(vec2(0.0));
  if (uFirst > 0.5) {
    vec4 s = calm(a) + calm(b) + calm(c) + calm(d) + calm(e) * 4.0;
    vec3 m = s.rgb / s.a;
    float top = max(m.r, max(m.g, m.b));
    color = vec4(m * smoothstep(0.25, 1.4, top), 1.0);
  } else {
    color = vec4((a + b + c + d) * 0.125 + e * 0.5, 1.0);
  }
}
