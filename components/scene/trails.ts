import { FRAGMENT_HEADER, ribbonVertex, type SceneSpec } from "~/components/scene/gl";

/**
 * TaskFiber's background, after the look of the Spline "motion trails" scene of the team's template (our own code,
 * not a copy): a slowly waving loop of thin crimson lines seen from above and in front, with red and blue light trails
 * running along them, on the page's near-black navy.
 */

// The loop lies below the camera, which looks 30 degrees down: the near side runs along the bottom of the screen, the far
// side across the upper third, the two sides past the left and right edges.
const CURVE = `
const float PI2 = 6.2831853;
vec3 curve(float u, float s) {
  float th = u * PI2;
  float t = u_time;
  float wob = 0.5 * sin(2.0 * th + 0.13 * t) + 0.3 * sin(3.0 * th - 0.07 * t + 1.3);
  float rx = 8.6 + wob;
  float rz = 5.3 + wob * 0.5;
  float y = -0.75 + s * 0.05
    + 0.45 * sin(2.0 * th + 0.11 * t)
    + 0.3 * sin(5.0 * th - 0.09 * t + s * 0.05)
    + 0.12 * sin(9.0 * th + 0.2 * t + s * 0.11);
  float spread = 1.09 - s * 0.007;
  return vec3(cos(th) * rx * spread, y, -7.9 + sin(th) * rz * spread);
}
vec4 project(vec3 p) {
  vec3 eye = vec3(0.0, 3.0, 0.0);
  vec3 fw = vec3(0.0, -0.5, -0.8660254);
  vec3 rt = vec3(1.0, 0.0, 0.0);
  vec3 up = vec3(0.0, 0.8660254, -0.5);
  vec3 q = p - eye;
  float aspect = u_res.x / u_res.y;
  float f = 1.45;
  // On a portrait phone, widen the view so the loop still frames the page instead of leaving it empty.
  float fy = f * min(1.0, aspect / 0.9 + 0.35);
  float fx = fy / max(aspect, 0.55);
  return vec4(dot(q, rt) * fx, dot(q, up) * fy, 0.0, dot(q, fw));
}`;

const FRAGMENT = `${FRAGMENT_HEADER}uniform float u_time;
varying float v_u;
varying float v_side;
varying float v_strand;
varying float v_depth;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  float core = exp(-pow(abs(v_side) * 2.6, 2.0));
  float fade = clamp(1.5 - v_depth * 0.07, 0.22, 1.0);
  float speed = 0.03 + 0.05 * hash(v_strand + 7.0);
  float head = fract(u_time * speed + hash(v_strand + 1.0));
  float d = fract(head - v_u);
  float trail = exp(-d * 16.0);
  vec3 tint = mod(v_strand, 5.0) < 0.5 ? vec3(0.29, 0.64, 1.0) : vec3(1.0, 0.16, 0.24);
  vec3 base = vec3(0.85, 0.08, 0.2);
  vec3 col = base + tint * trail * 1.4;
  float alpha = core * fade * (0.75 + trail * 0.9);
  gl_FragColor = vec4(col, alpha);
}`;

export const TRAILS: SceneSpec = {
  vertex: ribbonVertex(CURVE),
  fragment: FRAGMENT,
  strands: 26,
  segments: 360,
  width: 2.2,
  stillTime: 40,
};
