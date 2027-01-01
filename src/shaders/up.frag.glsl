in vec2 vUv;
out vec4 color;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uGain;

vec3 tap(float x, float y) { return textureLod(uTex, vUv + vec2(x, y) * uTexel, 0.0).rgb; }

void main() {
  vec3 c = tap(0.0, 0.0) * 4.0;
  c += (tap(-1.0, 0.0) + tap(1.0, 0.0) + tap(0.0, -1.0) + tap(0.0, 1.0)) * 2.0;
  c += tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0);
  color = vec4(c / 16.0 * uGain, 1.0);
}
