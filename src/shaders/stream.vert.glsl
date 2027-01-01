// The debris of a torn star, as thick lines in the polar plasma map. Azimuth and log radius have the same scale
// there, so a round brush stays round.
uniform vec4 uPoint[96];    // azimuth, log radius, half width / radius
uniform vec2 uGas[96];      // density, heat
uniform vec2 uDisk;

out vec2 vAt;
flat out vec4 vEnds;
flat out vec2 vWidth;
flat out vec4 vGas;
flat out float vIndex;

void main() {
  // Azimuth wraps, so each piece is drawn a turn to either side as well.
  int quad = gl_VertexID / 6;
  int i = quad / 3;
  vec4 a = uPoint[i];
  vec4 b = uPoint[i + 1];
  float turn = TAU * (float(quad % 3 - 1) - floor(a.x / TAU));
  a.x += turn;
  b.x += turn;
  int corner = gl_VertexID % 6;
  vec2 side = vec2(corner == 1 || corner == 2 || corner == 4, corner == 2 || corner == 4 || corner == 5);
  float brush = 2.2 * max(a.z, b.z);
  vAt = mix(min(a.xy, b.xy) - brush, max(a.xy, b.xy) + brush, side);
  vEnds = vec4(a.xy, b.xy);
  vWidth = vec2(a.z, b.z);
  vGas = vec4(uGas[i], uGas[i + 1]);
  vIndex = float(i);
  gl_Position = vec4(vAt.x / PI - 1.0, 2.0 * (vAt.y - log(uDisk.x)) / log(uDisk.y / uDisk.x) - 1.0, 0.0, 1.0);
}
