/**
 * Whether this GPU can compare against a depth texture as it samples it.
 *
 * Three.js leans on that for soft shadows. Where it is broken, as it is in the
 * WebGL that iOS simulators ship, every comparison answers "in shadow": no
 * error is raised, and everything within a shadow's reach is drawn black. Asking
 * once, with a single texel whose answer is known, is the only way to tell.
 *
 * Call before the renderer draws. It leaves GL state for `resetState` to tidy.
 */
export function comparesDepth(gl: WebGL2RenderingContext): boolean {
  const texture = gl.createTexture()
  const target = gl.createFramebuffer()
  const program = gl.createProgram()
  const shaders = [
    [gl.VERTEX_SHADER, 'void main(){gl_Position=vec4(0.,0.,0.,1.);gl_PointSize=9.;}'],
    [gl.FRAGMENT_SHADER, 'precision highp float;uniform highp sampler2DShadow s;out vec4 c;void main(){c=vec4(texture(s,vec3(.5,.5,.25)),texture(s,vec3(.5,.5,.75)),0.,1.);}'],
  ].map(([kind, source]) => {
    const shader = gl.createShader(kind as number)!
    gl.shaderSource(shader, '#version 300 es\n' + source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    return shader
  })
  gl.linkProgram(program)

  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 1, 1)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL)
  gl.bindFramebuffer(gl.FRAMEBUFFER, target)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0)
  gl.depthMask(true)
  gl.clearDepth(0.5)
  gl.clear(gl.DEPTH_BUFFER_BIT)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)

  const { drawingBufferWidth: w, drawingBufferHeight: h } = gl
  const pixel = new Uint8Array(4)
  gl.viewport(0, 0, w, h)
  gl.disable(gl.DEPTH_TEST)
  gl.useProgram(program)
  gl.drawArrays(gl.POINTS, 0, 1)
  gl.readPixels(w >> 1, h >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)

  for (const shader of shaders) gl.deleteShader(shader)
  gl.deleteProgram(program)
  gl.deleteFramebuffer(target)
  gl.deleteTexture(texture)
  return gl.isContextLost() || (pixel[0] > 200 && pixel[1] < 50)
}
