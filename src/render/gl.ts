export type UniformValue = number | boolean | ArrayLike<number>;

export interface Target {
  texture: WebGLTexture;
  buffer: WebGLFramebuffer;
  width: number;
  height: number;
}

/** A program whose uniforms are set by name; the right call follows from the type in the shader. */
export class Program {
  private uniforms = new Map<string, { type: number; location: WebGLUniformLocation }>();
  private ready = false;

  constructor(private gl: WebGL2RenderingContext, readonly name: string, private handle: WebGLProgram, private shaders: WebGLShader[]) {}

  /** Collects the compile result. Until the driver is done this blocks, so ask `done` first. */
  private finish(): void {
    const { gl } = this;
    if (!gl.getProgramParameter(this.handle, gl.LINK_STATUS)) {
      const logs = this.shaders.map((s) => gl.getShaderInfoLog(s)).filter(Boolean).join('\n');
      throw new Error(`Shader "${this.name}" failed: ${logs || gl.getProgramInfoLog(this.handle)}`);
    }
    const count = gl.getProgramParameter(this.handle, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(this.handle, i)!;
      const name = info.name.replace('[0]', '');
      this.uniforms.set(name, { type: info.type, location: gl.getUniformLocation(this.handle, info.name)! });
    }
    this.ready = true;
  }

  done(parallel: { COMPLETION_STATUS_KHR: number } | null): boolean {
    return this.ready || !parallel || Boolean(this.gl.getProgramParameter(this.handle, parallel.COMPLETION_STATUS_KHR));
  }

  use(values: Record<string, UniformValue>): void {
    const { gl } = this;
    if (!this.ready) this.finish();
    gl.useProgram(this.handle);
    for (const [name, value] of Object.entries(values)) {
      const uniform = this.uniforms.get(name);
      if (!uniform) continue;
      const { type, location } = uniform;
      const list = (typeof value === 'object' ? value : [Number(value)]) as Float32List & Int32List;
      if (type === gl.FLOAT) gl.uniform1fv(location, list);
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(location, list);
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(location, list);
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(location, list);
      else if (type === gl.FLOAT_MAT3) gl.uniformMatrix3fv(location, false, list);
      else gl.uniform1iv(location, list); // int, and samplers, which take a texture unit
    }
  }
}

export function startProgram(gl: WebGL2RenderingContext, name: string, vertex: string, fragment: string): Program {
  const handle = gl.createProgram();
  const shaders = ([[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const).map(([type, source]) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(handle, shader);
    return shader;
  });
  gl.linkProgram(handle);
  return new Program(gl, name, handle, shaders);
}

export interface Format {
  internal: number;
  type: number;
}

export function createTarget(gl: WebGL2RenderingContext, width: number, height: number, format: Format, wrapX: number = gl.CLAMP_TO_EDGE): Target {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, format.internal, width, height, 0, gl.RGBA, format.type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapX);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const buffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  return { texture, buffer, width, height };
}

export function deleteTarget(gl: WebGL2RenderingContext, target: Target): void {
  gl.deleteTexture(target.texture);
  gl.deleteFramebuffer(target.buffer);
}
