import { DEGREES, matrix, rings, RING_ORDER, type Quat } from './geometry'

/** One frame. Colours are 0–1; sizes are shares of the canvas height, so every screen gets the same drawing. */
export interface SphereView {
  attitude: Quat
  /** Turns of the sky since the start. */
  day: number
  time: number
  /** Centre in clip space, and the sphere's radius as a share of half the canvas height. */
  x: number
  y: number
  radius: number
  /** How brightly each ring is lit, in RING_ORDER. */
  light: readonly number[]
  tint: readonly (readonly [number, number, number])[]
  /** Pointer in clip space; near (0–1) is how strongly the rings answer it. */
  pointer?: readonly [number, number]
  near?: number
  exposure?: number
  /** Fine noise that hides banding on screen. Stills go without: it would make the files twenty times larger. */
  grain?: number
}

const SEGMENTS = 300

const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec2 a_at;
uniform mat3 u_rot;
uniform vec3 u_e1, u_e2, u_n;
uniform vec2 u_size, u_center;
uniform float u_r, u_half, u_twist, u_face, u_scale;
out float v_u, v_v, v_z, v_gain;
out vec2 v_at;
const float TAU = 6.283185307;
const float CAM = 4.6;
vec3 place(float u, float side) {
  float a = u * TAU;
  vec3 c = u_e1 * cos(a) + u_e2 * sin(a);
  if (u_face > 1.5) return u_e1 * (u * 2. - 1.) * u_r + u_e2 * side * u_half;
  float t = u_twist * u * TAU * .5 + (u_face > .5 ? TAU * .25 : 0.);
  return c * u_r + (c * cos(t) + u_n * sin(t)) * u_half * side;
}
vec2 flat2(vec3 p) { float k = CAM / (CAM - p.z); return (p.xy * k * u_scale * vec2(u_size.y / u_size.x, 1.) + u_center) * u_size * .5; }
void main() {
  float u = a_at.x, side = a_at.y;
  vec3 mid = u_rot * place(u, 0.);
  vec2 at = flat2(mid);
  vec2 off = flat2(u_rot * place(u, side)) - at;
  float l = length(off);
  // Seen edge-on a face is thinner than a pixel. It keeps one pixel and gives up light instead, or it would break into dots.
  float least = 1.15;
  if (l < least) {
    vec2 along = flat2(u_rot * place(u + .002, 0.)) - at;
    vec2 across = normalize(vec2(-along.y, along.x) + 1e-6);
    off = (l > .02 ? off / l : across * sign(side)) * least;
  }
  v_gain = clamp(l / least, .4, 1.);
  v_u = u; v_v = side; v_z = mid.z;
  v_at = (at + off) / (u_size * .5);
  gl_Position = vec4(v_at, 0., 1.);
}`

const FRAGMENT = `#version 300 es
precision highp float;
in float v_u, v_v, v_z, v_gain;
in vec2 v_at;
uniform vec3 u_tint;
uniform vec2 u_size, u_pointer;
uniform float u_light, u_time, u_face, u_near, u_seed;
out vec4 o;
const float TAU = 6.283185307;
float line(float d, float w) { return 1. - smoothstep(w * .5, w * 1.5, d); }
void main() {
  float fv = max(fwidth(v_v), 1e-4);
  float rim = line(abs(abs(v_v) - .94), max(fv, .02));
  float marks = 0.;
  if (u_face < .5) {
    float t = v_u * ${DEGREES.toFixed(2)};
    float ft = max(fwidth(t), 1e-4);
    float k = floor(t + .5);
    float d = abs(t - k);
    float five = step(mod(k, 5.), .5), fifteen = step(mod(k, 15.), .5);
    float inner = mix(mix(.42, -.05, five), -.94, fifteen);
    float shown = step(inner, v_v) * step(v_v, .94);
    float each = line(d, ft) * shown * mix(.55, 1., five);
    // Where the marks are closer than two pixels they would shimmer, so they melt into an even tone.
    float close5 = smoothstep(.35, .7, ft);
    marks = mix(each, .16 * step(.1, v_v), close5);
  }
  // Light runs round each ring at its own pace.
  float walk = pow(.5 + .5 * cos(TAU * (v_u - u_time * .021 - u_seed)), 5.);
  float walk2 = pow(.5 + .5 * cos(TAU * (v_u + u_time * .013 + u_seed * 2.3)), 9.);
  float body = u_face < .5 ? .05 + .2 * walk : .13 + .5 * walk;
  if (u_face > 1.5) body = .5;
  float depth = mix(.26, 1., smoothstep(-.95, .8, v_z));
  vec2 to = (v_at - u_pointer) * vec2(u_size.x / u_size.y, 1.);
  float answer = u_near * exp(-dot(to, to) * 7.);
  float e = (rim * (.5 + 1.5 * walk + walk2) + marks * (.7 + walk) + body) * depth * (1. + 2.6 * answer) * v_gain;
  o = vec4(u_tint * e * u_light, 1.);
}`

const QUAD = `#version 300 es
out vec2 v;
void main() { v = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(v * 2. - 1., 0., 1.); }`

const BLUR = `#version 300 es
precision highp float;
in vec2 v; uniform sampler2D u_from; uniform vec2 u_step; out vec4 o;
void main() {
  vec3 c = texture(u_from, v).rgb * .1964;
  c += (texture(u_from, v + u_step * 1.41).rgb + texture(u_from, v - u_step * 1.41).rgb) * .2969;
  c += (texture(u_from, v + u_step * 3.29).rgb + texture(u_from, v - u_step * 3.29).rgb) * .0945;
  c += (texture(u_from, v + u_step * 5.2).rgb + texture(u_from, v - u_step * 5.2).rgb) * .0104;
  o = vec4(c, 1.);
}`

const DEVELOP = `#version 300 es
precision highp float;
in vec2 v; uniform sampler2D u_scene, u_near1, u_far; uniform float u_exposure, u_grain; out vec4 o;
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - .5; }
void main() {
  vec3 l = texture(u_scene, v).rgb + texture(u_near1, v).rgb * .56 + texture(u_far, v).rgb * .95;
  l *= u_exposure;
  vec3 c = 1. - exp(-l);
  float most = max(c.r, max(c.g, c.b));
  // Compress bright intersections with one gain for all channels so the ring's hue survives.
  float above = max(most - .48, 0.);
  c *= 1. - (above - .38 * (1. - exp(-above / .38))) / max(most, .001);
  c = max(c + grain(gl_FragCoord.xy) * u_grain * step(.01, most), 0.);
  o = vec4(c, max(c.r, max(c.g, c.b)));
}`

function compile(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const program = gl.createProgram()!
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader')
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program) ?? 'program')
  const known = new Map<string, WebGLUniformLocation | null>()
  return { program, at: (name: string) => { if (!known.has(name)) known.set(name, gl.getUniformLocation(program, name)); return known.get(name)! } }
}

export interface SphereRenderer {
  resize(width: number, height: number): void
  draw(view: SphereView): void
  dispose(): void
}

/** Returns null when this browser cannot draw it; the caller keeps the still picture. */
export function createSphereRenderer(canvas: HTMLCanvasElement, keep = false): SphereRenderer | null {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, depth: false, powerPreference: 'low-power', preserveDrawingBuffer: keep })
  if (!gl) return null
  // Overlapping light goes past 1.0. Without a float buffer it is clipped, which is only a little flatter.
  const float = Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))
  type Program = ReturnType<typeof compile>
  let band: Program
  let blur: Program
  let develop: Program
  try {
    band = compile(gl, VERTEX, FRAGMENT)
    blur = compile(gl, QUAD, BLUR)
    develop = compile(gl, QUAD, DEVELOP)
  } catch {
    return null
  }
  const strip = new Float32Array((SEGMENTS + 1) * 4)
  for (let i = 0; i <= SEGMENTS; i++) strip.set([i / SEGMENTS, -1, i / SEGMENTS, 1], i * 4)
  const vao = gl.createVertexArray()
  const buffer = gl.createBuffer()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, strip, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  const empty = gl.createVertexArray()

  interface Target { texture: WebGLTexture; frame: WebGLFramebuffer; w: number; h: number }
  const target = (): Target => ({ texture: gl.createTexture()!, frame: gl.createFramebuffer()!, w: 0, h: 0 })
  const scene = target()
  const glow = [target(), target(), target(), target()]
  const fit = (t: Target, width: number, height: number) => {
    t.w = Math.max(1, Math.round(width))
    t.h = Math.max(1, Math.round(height))
    gl.bindTexture(gl.TEXTURE_2D, t.texture)
    if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, t.w, t.h, 0, gl.RGBA, gl.HALF_FLOAT, null)
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, t.w, t.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    for (const [key, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const) gl.texParameteri(gl.TEXTURE_2D, key, value)
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.texture, 0)
  }
  let w = 0
  let h = 0
  const pass = (from: Target, to: Target, dx: number, dy: number) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.frame)
    gl.viewport(0, 0, to.w, to.h)
    gl.bindTexture(gl.TEXTURE_2D, from.texture)
    gl.uniform2f(blur.at('u_step'), dx / to.w, dy / to.h)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  return {
    resize(width, height) {
      if (width === w && height === h) return
      w = Math.max(1, width)
      h = Math.max(1, height)
      canvas.width = w
      canvas.height = h
      fit(scene, w, h)
      fit(glow[0], w / 4, h / 4)
      fit(glow[1], w / 4, h / 4)
      fit(glow[2], w / 14, h / 14)
      fit(glow[3], w / 14, h / 14)
    },
    draw(view) {
      if (!w || gl.isContextLost()) return
      gl.activeTexture(gl.TEXTURE0)
      gl.bindFramebuffer(gl.FRAMEBUFFER, scene.frame)
      gl.viewport(0, 0, w, h)
      gl.clearColor(0, 0, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.useProgram(band.program)
      gl.uniformMatrix3fv(band.at('u_rot'), false, matrix(view.attitude))
      gl.uniform2f(band.at('u_size'), w, h)
      gl.uniform2f(band.at('u_center'), view.x, view.y)
      gl.uniform1f(band.at('u_scale'), view.radius)
      gl.uniform2f(band.at('u_pointer'), view.pointer?.[0] ?? 9, view.pointer?.[1] ?? 9)
      gl.uniform1f(band.at('u_near'), view.near ?? 0)
      gl.uniform1f(band.at('u_time'), view.time)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE)
      gl.bindVertexArray(vao)
      const list = rings(view.day)
      list.forEach((ring, i) => {
        const light = view.light[i]
        if (light <= 0.001) return
        gl.uniform3fv(band.at('u_e1'), ring.e1)
        gl.uniform3fv(band.at('u_e2'), ring.e2)
        gl.uniform3fv(band.at('u_n'), ring.n)
        gl.uniform1f(band.at('u_r'), ring.radius)
        gl.uniform1f(band.at('u_twist'), ring.twist)
        gl.uniform1f(band.at('u_seed'), (i * 0.37) % 1)
        gl.uniform1f(band.at('u_light'), light)
        gl.uniform3fv(band.at('u_tint'), view.tint[i])
        // The broad face carries the marks; the narrow one gives the ring its thickness. The Möbius ring is one face only.
        for (const face of ring.twist ? [0] : [0, 1]) {
          gl.uniform1f(band.at('u_face'), face)
          gl.uniform1f(band.at('u_half'), face ? ring.half * 0.42 : ring.half)
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2)
        }
        if (RING_ORDER[i] === 'ailab') {
          gl.uniform1f(band.at('u_face'), 2)
          gl.uniform1f(band.at('u_half'), 0.026)
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, (SEGMENTS + 1) * 2)
        }
      })
      gl.disable(gl.BLEND)
      gl.bindVertexArray(empty)
      gl.useProgram(blur.program)
      pass(scene, glow[0], 1, 0)
      pass(glow[0], glow[1], 0, 1)
      pass(glow[1], glow[2], 1.4, 0)
      pass(glow[2], glow[3], 0, 1.4)
      pass(glow[3], glow[2], 2.4, 0)
      pass(glow[2], glow[3], 0, 2.4)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, w, h)
      gl.useProgram(develop.program)
      ;[scene, glow[1], glow[3]].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t.texture) })
      gl.uniform1i(develop.at('u_scene'), 0)
      gl.uniform1i(develop.at('u_near1'), 1)
      gl.uniform1i(develop.at('u_far'), 2)
      gl.uniform1f(develop.at('u_exposure'), view.exposure ?? 1)
      gl.uniform1f(develop.at('u_grain'), view.grain ?? 0.012)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose() {
      for (const t of [scene, ...glow]) { gl.deleteTexture(t.texture); gl.deleteFramebuffer(t.frame) }
      gl.deleteBuffer(buffer)
      gl.deleteVertexArray(vao)
      gl.deleteVertexArray(empty)
      for (const p of [band, blur, develop]) gl.deleteProgram(p.program)
    },
  }
}
