// Light through an Ellis wormhole, ds² = -dt² + dl² + (b² + l²) dΩ². l > 0 is one universe, l < 0 the other.
uniform float uThroat;
uniform samplerCube uSkyFar;
uniform vec3 uRim;
uniform vec3 uRimFar;

void main() {
  vec3 d = viewRay();
  float s = max(sqrt(1.0 - uCamN.z * uCamN.z), 1e-4);
  // A ray stays in the plane of the centre line and its first direction, so one angle is enough.
  vec3 side = d.y * vec3(uCamN.z * uCamN.xy / s, -s) + d.z * vec3(-uCamN.y, uCamN.x, 0.0) / s;
  float sine = length(side);
  side /= max(sine, 1e-6);

  float b2 = uThroat * uThroat;
  float l = uCamR;
  float dl = d.x;
  float h = sine * sqrt(b2 + l * l);
  float h2 = h * h;
  float phi = 0.0;
  float eta = 14.0 / float(uSteps);
  vec3 light = vec3(0.0);

  for (int i = 0; i < uSteps * 2; i++) {
    float r2 = b2 + l * l;
    float ds = eta * sqrt(r2);
    float k1 = h2 * l / (r2 * r2);
    float lm = l + 0.5 * ds * dl + 0.125 * ds * ds * k1;
    float m2 = b2 + lm * lm;
    float k2 = h2 * lm / (m2 * m2);
    float le = l + ds * dl + 0.5 * ds * ds * k2;
    float e2 = b2 + le * le;
    phi += ds / 6.0 * h * (1.0 / r2 + 4.0 / m2 + 1.0 / e2);
    l += ds * dl + ds * ds / 6.0 * (k1 + 2.0 * k2);
    dl += ds / 6.0 * (k1 + 4.0 * k2 + h2 * le / (e2 * e2));
    // Thin glowing gas held in the throat marks where space narrows.
    float q = lm * lm / b2;
    light += mix(uRimFar, uRim, smoothstep(-0.6, 0.6, lm / uThroat)) * exp(-q * 5.0) * ds;
    if (abs(l) > 60.0 * uThroat && l * dl > 0.0) break;
  }

  // Out here space is flat: add the radial and the sideways part of the direction.
  float r = sqrt(b2 + l * l);
  vec3 radial = cos(phi) * uCamN + sin(phi) * side;
  vec3 around = cos(phi) * side - sin(phi) * uCamN;
  vec3 dir = normalize(abs(dl) * radial + h / r * around);
  float fp = footprint(dir);
  light += l > 0.0 ? sky(dir, fp, uSky) : sky(dir, fp, uSkyFar);
  color = vec4(min(shifted(light, boost), 200.0), 1.0);
}
