in vec2 vUv;
out vec4 color;

uniform vec2 uTan;          // tangent of half the field of view, x and y
uniform mat3 uView;         // right, up, forward in the local frame of the camera
uniform vec3 uCamN;         // direction from the centre to the camera
uniform float uCamR;        // distance; the wormhole's l, negative on the far side
uniform int uSteps;
uniform float uTime;
uniform float uFrame;
uniform float uTemp;
uniform float uDensity;
uniform float uDoppler;
uniform samplerCube uSky;
uniform sampler2D uMap;     // plasma of the disk, painted by diskMap or binaryMap
uniform int uSamples;

vec3 viewRay() {
  vec2 p = (vUv * 2.0 - 1.0) * uTan;
  return normalize(uView * vec3(p, 1.0));
}

/** Evenly spread per-pixel noise (Jimenez 2014), moved every frame. */
float dither() {
  return fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * uFrame, vec2(0.06711056, 0.00583715))));
}

/** Planck's law at 610, 550 and 465 nm relative to 6500 K, scaled so the strongest
    channel is 1. The film curve washes colour out, so some saturation is added back. */
vec3 blackbody(float t) {
  const vec3 k = vec3(23587.0, 26160.0, 30942.0);
  vec3 c = (exp(k / 6500.0) - 1.0) / (exp(k / clamp(t, 800.0, 40000.0)) - 1.0);
  return pow(c / max(c.r, max(c.g, c.b)), vec3(1.55));
}

/** Angle between neighbouring pixels' final directions. Call outside of branches. */
float footprint(vec3 d) {
  return clamp(0.5 * (length(dFdx(d)) + length(dFdy(d))), 1e-4, 0.5);
}
