import { FRAGMENT_HEADER, ribbonVertex, type SceneSpec } from "~/components/scene/gl";

/**
 * The landing page's hero: a bundle of glowing fibers tied in a (2,3) torus knot, red through pink to blue, turning
 * slowly; bright pulses (payments) run along every fiber. Uniform u_pointer (−1..1) tilts it.
 */

const STRANDS = 14;

const CURVE = `
const float PI2 = 6.2831853;
const float STRANDS = ${STRANDS}.0;
vec3 knot(float u) {
  float p = u * PI2;
  float r = 2.0 + cos(3.0 * p);
  return vec3(r * cos(2.0 * p), r * sin(2.0 * p), sin(3.0 * p)) * 0.55;
}
vec3 curve(float u, float s) {
  float p = u * PI2;
  vec3 c = knot(u);
  vec3 t = normalize(knot(u + 0.001) - knot(u - 0.001));
  vec3 radial = vec3(cos(2.0 * p), sin(2.0 * p), 0.0);
  vec3 n = normalize(radial - dot(radial, t) * t);
  vec3 b = cross(t, n);
  float a = s / STRANDS * PI2 + 3.0 * p + 0.25 * u_time;
  float tube = 0.2 + 0.04 * sin(s * 2.7 + p * 3.0);
  vec3 q = c + tube * (cos(a) * n + sin(a) * b);
  // Spin slowly in the picture plane (the trefoil stays readable), sway a little, lean toward the pointer.
  float rz = 0.12 * u_time;
  float ry = 0.28 * sin(0.17 * u_time) + u_pointer.x * 0.6;
  float rx = 0.25 * cos(0.13 * u_time) + u_pointer.y * 0.4;
  q = vec3(cos(rz) * q.x - sin(rz) * q.y, sin(rz) * q.x + cos(rz) * q.y, q.z);
  q = vec3(cos(ry) * q.x + sin(ry) * q.z, q.y, -sin(ry) * q.x + cos(ry) * q.z);
  q = vec3(q.x, cos(rx) * q.y - sin(rx) * q.z, sin(rx) * q.y + cos(rx) * q.z);
  return q;
}
vec4 project(vec3 p) {
  float aspect = u_res.x / u_res.y;
  float f = 1.95;
  float depth = 4.3 - p.z;
  return vec4(p.x * f / max(aspect, 1.0), p.y * f * min(aspect, 1.0), 0.0, depth);
}`;

const FRAGMENT = `${FRAGMENT_HEADER}uniform float u_time;
varying float v_u;
varying float v_side;
varying float v_strand;
varying float v_depth;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  float k = v_strand / ${STRANDS - 1}.0;
  vec3 red = vec3(1.0, 0.18, 0.33);
  vec3 pink = vec3(1.0, 0.42, 0.84);
  vec3 blue = vec3(0.3, 0.49, 1.0);
  vec3 tint = k < 0.5 ? mix(red, pink, k * 2.0) : mix(pink, blue, k * 2.0 - 1.0);
  float core = exp(-pow(abs(v_side) * 2.4, 2.0));
  float near = clamp(1.65 - (v_depth - 3.0) * 0.5, 0.35, 1.0);
  float pulse = 0.0;
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float head = fract(u_time * (0.05 + 0.03 * hash(v_strand + fi * 3.1)) + hash(v_strand * 7.0 + fi) + fi / 2.0);
    pulse += exp(-fract(head - v_u) * 60.0);
  }
  vec3 col = tint + mix(tint, vec3(1.0), 0.6) * pulse * 1.2;
  float alpha = core * near * (0.8 + pulse * 0.8);
  gl_FragColor = vec4(col, alpha);
}`;

export const KNOT: SceneSpec = {
  vertex: ribbonVertex(CURVE),
  fragment: FRAGMENT,
  strands: STRANDS,
  segments: 600,
  width: 3,
  stillTime: 12,
};
