// See stream.vert.glsl. Written over the map with MAX blending, so neighbouring pieces join without a seam.
in vec2 vAt;
flat in vec4 vEnds;
flat in vec2 vWidth;
flat in vec4 vGas;
flat in float vIndex;
out vec4 color;
uniform float uThick;
uniform float uTime;

void main() {
  vec2 along = vEnds.zw - vEnds.xy;
  float t = clamp(dot(vAt - vEnds.xy, along) / max(dot(along, along), 1e-9), 0.0, 1.0);
  vec2 off = vAt - vEnds.xy - along * t;
  float side = sign(along.x * off.y - along.y * off.x);
  float width = mix(vWidth.x, vWidth.y, t);
  float q = length(off) / width;
  vec2 gas = mix(vGas.xy, vGas.zw, t);
  float body = exp(-q * q * 1.6) * smoothstep(2.2, 1.4, q);
  float strand = noise2(vec2((vIndex + t) * 0.35 - uTime * 0.05, side * q * 3.5 + 40.0), 7);
  // The map's height channel sets the thickness: (0.55 + 0.9 h) uThick r. Make the stream as thick as it is wide.
  float height = clamp((width / uThick - 0.55) / 0.9, 0.0, 1.0);
  color = vec4(gas.x * body * (0.55 + 0.6 * strand), height * body, gas.y * smoothstep(0.0, 0.5, body) * (0.7 + 0.4 * strand), 1.0);
}
