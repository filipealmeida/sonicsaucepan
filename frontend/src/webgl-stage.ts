import type { AppState } from "./app-state";
import type { SceneGeometry, StageLayout } from "./graph-geometry";
import { graphSequence } from "./loop-graph";

export class WebGlStage {
  private canvas: HTMLCanvasElement;

  private gl: WebGLRenderingContext;

  private program: WebGLProgram;

  private frame = 0;

  private currentLayout: StageLayout;

  private currentGeometry: SceneGeometry = {
    chordSegments: [],
    familySegments: [],
    familyIndices: [],
    selectedFamilySegmentIndex: 0,
    majorBand: { start: 0, end: 0, inner: 0, outer: 0 },
  };

  private chordActive = 0;

  private familyActive = 0;

  private removeDisabled = 1;

  private uniforms: {
    resolution: WebGLUniformLocation;
    time: WebGLUniformLocation;
    center: WebGLUniformLocation;
    centerRadius: WebGLUniformLocation;
    majorBand: WebGLUniformLocation;
    chordCount: WebGLUniformLocation;
    chordSegments: WebGLUniformLocation;
    chordActive: WebGLUniformLocation;
    familyCount: WebGLUniformLocation;
    familySegments: WebGLUniformLocation;
    familyActive: WebGLUniformLocation;
    addCircle: WebGLUniformLocation;
    removeCircle: WebGLUniformLocation;
    removeDisabled: WebGLUniformLocation;
  };

  constructor(canvas: HTMLCanvasElement, initialLayout: StageLayout, private maxSegments: number) {
    this.currentLayout = initialLayout;
    const gl =
      (canvas.getContext("webgl2", { antialias: true, alpha: false }) as unknown as WebGLRenderingContext | null) ??
      (canvas.getContext("webgl", { antialias: true, alpha: false }) as WebGLRenderingContext | null);
    if (!gl) {
      throw new Error("WebGL is not supported in this browser");
    }

    this.canvas = canvas;
    this.gl = gl;
    this.program = this.createProgram();

    this.uniforms = {
      resolution: this.getUniform("u_resolution"),
      time: this.getUniform("u_time"),
      center: this.getUniform("u_center"),
      centerRadius: this.getUniform("u_centerRadius"),
      majorBand: this.getUniform("u_majorBand"),
      chordCount: this.getUniform("u_chordCount"),
      chordSegments: this.getUniform("u_chordSegments"),
      chordActive: this.getUniform("u_chordActive"),
      familyCount: this.getUniform("u_familyCount"),
      familySegments: this.getUniform("u_familySegments"),
      familyActive: this.getUniform("u_familyActive"),
      addCircle: this.getUniform("u_addCircle"),
      removeCircle: this.getUniform("u_removeCircle"),
      removeDisabled: this.getUniform("u_removeDisabled"),
    };

    const vertices = new Float32Array([
      -1, -1,
      1, -1,
      -1, 1,
      -1, 1,
      1, -1,
      1, 1,
    ]);

    const vertexBuffer = gl.createBuffer();
    if (!vertexBuffer) {
      throw new Error("Failed to allocate vertex buffer");
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

    const positionLoc = gl.getAttribLocation(this.program, "a_position");
    gl.enableVertexAttribArray(positionLoc);
    gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);
  }

  private getUniform(name: string): WebGLUniformLocation {
    const location = this.gl.getUniformLocation(this.program, name);
    if (!location) {
      throw new Error(`Missing uniform ${name}`);
    }
    return location;
  }

  private createShader(type: number, source: string): WebGLShader {
    const shader = this.gl.createShader(type);
    if (!shader) {
      throw new Error("Failed to create shader");
    }
    this.gl.shaderSource(shader, source);
    this.gl.compileShader(shader);
    if (!this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS)) {
      const info = this.gl.getShaderInfoLog(shader) ?? "";
      this.gl.deleteShader(shader);
      throw new Error(`Shader compilation error: ${info}`);
    }
    return shader;
  }

  private createProgram(): WebGLProgram {
    const vertexSource = `
      attribute vec2 a_position;
      void main() {
        gl_Position = vec4(a_position, 0.0, 1.0);
      }
    `;

    const fragmentSource = `
      precision mediump float;

      const int MAX_SEGMENTS = ${this.maxSegments};

      uniform vec2 u_resolution;
      uniform float u_time;
      uniform vec2 u_center;
      uniform float u_centerRadius;
      uniform vec4 u_majorBand;
      uniform int u_chordCount;
      uniform vec4 u_chordSegments[MAX_SEGMENTS];
      uniform int u_chordActive;
      uniform int u_familyCount;
      uniform vec4 u_familySegments[MAX_SEGMENTS];
      uniform int u_familyActive;
      uniform vec3 u_addCircle;
      uniform vec3 u_removeCircle;
      uniform float u_removeDisabled;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float softCircle(vec2 p, vec2 center, float radius, float blur) {
        float d = distance(p, center) - radius;
        return 1.0 - smoothstep(-blur, blur, d);
      }

      bool angleInRange(float a, float s, float e) {
        float twoPi = 6.28318530718;
        float angle = mod(a + twoPi, twoPi);
        float start = mod(s + twoPi, twoPi);
        float end = mod(e + twoPi, twoPi);
        if (start <= end) {
          return angle >= start && angle <= end;
        }
        return angle >= start || angle <= end;
      }

      float ringSegment(vec2 p, vec2 center, vec4 seg) {
        vec2 d = p - center;
        float r = length(d);
        float a = atan(d.y, d.x);
        if (!angleInRange(a, seg.x, seg.y)) {
          return 0.0;
        }

        float radial = max(seg.z - r, r - seg.w);
        float fill = 1.0 - smoothstep(-1.2, 1.8, radial);
        return fill;
      }

      float ringBorder(vec2 p, vec2 center, vec4 seg, float thickness) {
        vec2 d = p - center;
        float r = length(d);
        float a = atan(d.y, d.x);
        if (!angleInRange(a, seg.x, seg.y)) {
          return 0.0;
        }
        float edge = min(abs(r - seg.z), abs(r - seg.w));
        return 1.0 - smoothstep(thickness, thickness + 2.2, edge);
      }

      void main() {
        vec2 uv = gl_FragCoord.xy;

        vec3 bg = vec3(0.04, 0.06, 0.11);
        float vignette = smoothstep(1.22, 0.22, length((uv - u_center) / vec2(u_resolution.x * 0.52, u_resolution.y * 0.65)));
        bg += vec3(0.03, 0.07, 0.16) * vignette;
        bg += vec3(0.04, 0.07, 0.12) * (hash(uv * 0.012 + u_time * 0.03) - 0.5) * 0.09;

        vec3 color = bg;

        float centerGlow = softCircle(uv, u_center, u_centerRadius + 28.0, 95.0);
        color += vec3(0.02, 0.1, 0.21) * centerGlow;

        float core = softCircle(uv, u_center, u_centerRadius, 2.0);
        color = mix(color, vec3(0.03, 0.06, 0.14), core * 0.92);

        float coreBorder = abs(distance(uv, u_center) - u_centerRadius);
        float coreStroke = 1.0 - smoothstep(0.8, 3.0, coreBorder);
        color += vec3(0.28, 0.48, 0.95) * coreStroke;

        float majorFill = ringSegment(uv, u_center, u_majorBand);
        float majorBorder = ringBorder(uv, u_center, u_majorBand, 0.9);
        color = mix(color, vec3(0.23, 0.13, 0.03), majorFill * 0.96);
        color += vec3(1.0, 0.72, 0.22) * majorBorder;

        for (int i = 0; i < MAX_SEGMENTS; i += 1) {
          if (i < u_chordCount) {
            vec4 seg = u_chordSegments[i];
            float fill = ringSegment(uv, u_center, seg);
            float border = ringBorder(uv, u_center, seg, 0.9);
            float active = float(i == u_chordActive);
            vec3 base = mix(vec3(0.03, 0.06, 0.14), vec3(0.07, 0.19, 0.28), active);
            vec3 line = mix(vec3(0.26, 0.43, 0.86), vec3(0.45, 0.87, 1.0), active);
            color = mix(color, base, fill * 0.94);
            color += line * border;
          }

          if (i < u_familyCount) {
            vec4 seg2 = u_familySegments[i];
            float fill2 = ringSegment(uv, u_center, seg2);
            float border2 = ringBorder(uv, u_center, seg2, 0.9);
            float active2 = float(i == u_familyActive);
            vec3 base2 = mix(vec3(0.03, 0.05, 0.12), vec3(0.08, 0.15, 0.26), active2);
            vec3 line2 = mix(vec3(0.24, 0.41, 0.84), vec3(0.53, 0.85, 1.0), active2);
            color = mix(color, base2, fill2 * 0.92);
            color += line2 * border2;
          }
        }

        float addFill = softCircle(uv, u_addCircle.xy, u_addCircle.z, 2.0);
        float addBorder = 1.0 - smoothstep(0.8, 3.0, abs(distance(uv, u_addCircle.xy) - u_addCircle.z));
        color = mix(color, vec3(0.04, 0.08, 0.16), addFill * 0.93);
        color += vec3(0.44, 0.78, 1.0) * addBorder;

        float remFill = softCircle(uv, u_removeCircle.xy, u_removeCircle.z, 2.0);
        float remBorder = 1.0 - smoothstep(0.8, 3.0, abs(distance(uv, u_removeCircle.xy) - u_removeCircle.z));
        vec3 remLine = mix(vec3(0.42, 0.47, 0.72), vec3(0.95, 0.82, 0.52), 1.0 - u_removeDisabled);
        color = mix(color, vec3(0.04, 0.08, 0.16), remFill * 0.93);
        color += remLine * remBorder;

        float spark = hash(uv * 0.032 + vec2(10.3, -6.2));
        color += vec3(0.35, 0.72, 1.0) * smoothstep(0.997, 1.0, spark) * 0.5;

        gl_FragColor = vec4(color, 1.0);
      }
    `;

    const vertexShader = this.createShader(this.gl.VERTEX_SHADER, vertexSource);
    const fragmentShader = this.createShader(this.gl.FRAGMENT_SHADER, fragmentSource);

    const program = this.gl.createProgram();
    if (!program) {
      throw new Error("Failed to create program");
    }

    this.gl.attachShader(program, vertexShader);
    this.gl.attachShader(program, fragmentShader);
    this.gl.linkProgram(program);

    if (!this.gl.getProgramParameter(program, this.gl.LINK_STATUS)) {
      const info = this.gl.getProgramInfoLog(program) ?? "";
      throw new Error(`Program link error: ${info}`);
    }

    this.gl.useProgram(program);
    return program;
  }

  setScene(state: AppState, layout: StageLayout, geometry: SceneGeometry): void {
    this.currentLayout = layout;
    this.currentGeometry = geometry;
    this.chordActive = Math.min(geometry.chordSegments.length - 1, Math.max(0, state.selectedChordIndex));
    this.familyActive = geometry.selectedFamilySegmentIndex;
    this.removeDisabled = graphSequence(state.graph).length <= 1 ? 1 : 0;
  }

  private resizeViewport(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.floor(rect.width * dpr));
    const height = Math.max(1, Math.floor(rect.height * dpr));

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    this.gl.viewport(0, 0, width, height);
  }

  draw(nowMs: number): void {
    this.frame = nowMs * 0.001;
    this.resizeViewport();

    const gl = this.gl;
    gl.useProgram(this.program);

    const dpr = window.devicePixelRatio || 1;
    const resX = this.currentLayout.width * dpr;
    const resY = this.currentLayout.height * dpr;

    gl.uniform2f(this.uniforms.resolution, resX, resY);
    gl.uniform1f(this.uniforms.time, this.frame);
    gl.uniform2f(this.uniforms.center, this.currentLayout.centerX * dpr, this.currentLayout.centerY * dpr);
    gl.uniform1f(this.uniforms.centerRadius, this.currentLayout.centerRadius * dpr);

    const major = this.currentGeometry.majorBand;
    gl.uniform4f(
      this.uniforms.majorBand,
      major.start,
      major.end,
      major.inner * dpr,
      major.outer * dpr,
    );

    const chordData = new Float32Array(this.maxSegments * 4);
    for (let index = 0; index < this.currentGeometry.chordSegments.length; index += 1) {
      const seg = this.currentGeometry.chordSegments[index];
      const offset = index * 4;
      chordData[offset] = seg.start;
      chordData[offset + 1] = seg.end;
      chordData[offset + 2] = seg.inner * dpr;
      chordData[offset + 3] = seg.outer * dpr;
    }

    const familyData = new Float32Array(this.maxSegments * 4);
    for (let index = 0; index < this.currentGeometry.familySegments.length; index += 1) {
      const seg = this.currentGeometry.familySegments[index];
      const offset = index * 4;
      familyData[offset] = seg.start;
      familyData[offset + 1] = seg.end;
      familyData[offset + 2] = seg.inner * dpr;
      familyData[offset + 3] = seg.outer * dpr;
    }

    gl.uniform1i(this.uniforms.chordCount, this.currentGeometry.chordSegments.length);
    gl.uniform4fv(this.uniforms.chordSegments, chordData);
    gl.uniform1i(this.uniforms.chordActive, this.chordActive);

    gl.uniform1i(this.uniforms.familyCount, this.currentGeometry.familySegments.length);
    gl.uniform4fv(this.uniforms.familySegments, familyData);
    gl.uniform1i(this.uniforms.familyActive, this.familyActive);

    gl.uniform3f(
      this.uniforms.addCircle,
      this.currentLayout.addX * dpr,
      this.currentLayout.addY * dpr,
      this.currentLayout.actionRadius * dpr,
    );

    gl.uniform3f(
      this.uniforms.removeCircle,
      this.currentLayout.removeX * dpr,
      this.currentLayout.removeY * dpr,
      this.currentLayout.actionRadius * 0.88 * dpr,
    );

    gl.uniform1f(this.uniforms.removeDisabled, this.removeDisabled);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
