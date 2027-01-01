// Edge smoothing after the FXAA idea (Lottes 2009), and the stretch to the size of the canvas.
in vec2 vUv;
out vec4 color;
uniform sampler2D uTex;
uniform vec2 uTexel;

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 tap(vec2 o) { return textureLod(uTex, vUv + o * uTexel, 0.0).rgb; }

void main() {
  vec3 m = tap(vec2(0.0));
  float nw = luma(tap(vec2(-1.0, -1.0)));
  float ne = luma(tap(vec2(1.0, -1.0)));
  float sw = luma(tap(vec2(-1.0, 1.0)));
  float se = luma(tap(vec2(1.0, 1.0)));
  float lm = luma(m);
  float lo = min(lm, min(min(nw, ne), min(sw, se)));
  float hi = max(lm, max(max(nw, ne), max(sw, se)));
  // A star is a lone bright pixel, not an edge.
  bool star = lm > 1.6 * max(max(nw, ne), max(sw, se));
  if (star || hi - lo < max(0.04, hi * 0.125)) {
    color = vec4(m, 1.0);
    return;
  }
  vec2 dir = vec2((sw + se) - (nw + ne), (nw + sw) - (ne + se));
  float reduce = max((nw + ne + sw + se) * 0.03125, 0.0078125);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -6.0, 6.0);
  vec3 a = 0.5 * (tap(dir * -0.16667) + tap(dir * 0.16667));
  vec3 b = a * 0.5 + 0.25 * (tap(dir * -0.5) + tap(dir * 0.5));
  float lb = luma(b);
  color = vec4(lb < lo || lb > hi ? a : b, 1.0);
}
