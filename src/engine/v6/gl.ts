/** Petit socle WebGL2 partagé par le compositeur et les fluides. */
export interface Target { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }
const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv=p*.5+.5; gl_Position=vec4(p,0.,1.); }`;

export class GLKit {
  gl: WebGL2RenderingContext;
  private progs = new Map<string, { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null> }>();
  private vao: WebGLVertexArrayObject;
  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
    if (!gl) throw new Error('WebGL2 indisponible sur cette machine');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Rendu flottant GPU (EXT_color_buffer_float) indisponible');
    gl.getExtension('OES_texture_float_linear');
    this.gl = gl;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }
  target(w: number, h: number, full = false): Target {
    const gl = this.gl, tex = gl.createTexture()!, fbo = gl.createFramebuffer()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, full ? gl.RGBA32F : gl.RGBA16F, w, h, 0, gl.RGBA, full ? gl.FLOAT : gl.HALF_FLOAT, null);
    this.params(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, w, h };
  }
  free(t: Target) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fbo); }
  private params(k: number, wrap = this.gl.CLAMP_TO_EDGE) {
    const gl = this.gl;
    gl.texParameteri(k, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(k, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(k, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(k, gl.TEXTURE_WRAP_T, wrap);
    if (k === gl.TEXTURE_3D) gl.texParameteri(k, gl.TEXTURE_WRAP_R, wrap);
  }
  upload(src: TexImageSource | ImageData, tex: WebGLTexture | null = null, premul = true): WebGLTexture {
    const gl = this.gl, t = tex || gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premul);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.params(gl.TEXTURE_2D);
    return t;
  }
  tex3d(size: number, rgb: Float32Array): WebGLTexture {
    const gl = this.gl, t = gl.createTexture()!, d = new Float32Array(size ** 3 * 4);
    for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) { d[j] = rgb[i]; d[j + 1] = rgb[i + 1]; d[j + 2] = rgb[i + 2]; d[j + 3] = 1; }
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, size, size, size, 0, gl.RGBA, gl.FLOAT, d);
    this.params(gl.TEXTURE_3D);
    return t;
  }
  /** Exécute un fragment shader plein cadre vers `out` (null = canvas). */
  pass(frag: string, out: Target | null, uniforms: Record<string, number | number[] | WebGLTexture | { tex3d: WebGLTexture }>) {
    const gl = this.gl;
    let e = this.progs.get(frag);
    if (!e) {
      const p = gl.createProgram()!;
      for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, `#version 300 es\nprecision highp float; precision highp sampler3D;\nin vec2 uv; out vec4 o;\n${frag}`]] as const) {
        const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader : ${gl.getShaderInfoLog(s)}`);
        gl.attachShader(p, s);
      }
      gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Link : ${gl.getProgramInfoLog(p)}`);
      e = { p, u: new Map() }; this.progs.set(frag, e);
    }
    gl.useProgram(e.p); gl.bindVertexArray(this.vao);
    let unit = 0;
    for (const [k, v] of Object.entries(uniforms)) {
      if (!e.u.has(k)) e.u.set(k, gl.getUniformLocation(e.p, k));
      const l = e.u.get(k)!;
      if (typeof v === 'number') gl.uniform1f(l, v);
      else if (Array.isArray(v)) v.length === 2 ? gl.uniform2fv(l, v) : v.length === 3 ? gl.uniform3fv(l, v) : gl.uniform4fv(l, v);
      else { gl.activeTexture(gl.TEXTURE0 + unit); if ('tex3d' in v) gl.bindTexture(gl.TEXTURE_3D, v.tex3d); else gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(l, unit++); }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.fbo : null);
    gl.viewport(0, 0, out ? out.w : this.canvas.width, out ? out.h : this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  /** Lit le canvas en ImageData (alpha non prémultiplié, origine en haut). */
  read(): ImageData {
    const gl = this.gl, w = this.canvas.width, h = this.canvas.height, b = new Uint8Array(w * h * 4), im = new ImageData(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = ((h - 1 - y) * w + x) * 4, d = (y * w + x) * 4, a = b[s + 3];
      if (a) { im.data[d] = Math.min(255, (b[s] * 255) / a); im.data[d + 1] = Math.min(255, (b[s + 1] * 255) / a); im.data[d + 2] = Math.min(255, (b[s + 2] * 255) / a); im.data[d + 3] = a; }
    }
    return im;
  }
  /** Libère le contexte GPU, sauf si le canvas est encore affiché : il peut être réutilisé (montage double de React). */
  dispose() { if (!this.canvas.isConnected) this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
