/*
 * Whether Mapbox may compile its shader programs ahead of first use
 * (its `precompilePrograms` option).
 *
 * Compiling every program up front freezes the page right after a reload on
 * a software GPU (SwiftShader, measured on this server), where a compile is
 * slow and blocks. Left off everywhere, though, every operator's first trip
 * to lantern level compiles the 3D programs mid-flight; on the VM that took
 * most of a 1.5 s flight.
 *
 * Mapbox only precompiles in idle moments and pauses while the camera moves.
 * With KHR_parallel_shader_compile (a real GPU) the compile does not block
 * at all, so it is switched on there, and stays off on a software renderer.
 */
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render/i;

let answer;

export function canPrecompileShaders() {
  if (answer !== undefined) return answer;
  answer = false;
  if (typeof document === 'undefined') return answer;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return answer;
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(
      (debugInfo && gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) ||
        gl.getParameter(gl.RENDERER) ||
        '',
    );
    const parallel = Boolean(gl.getExtension('KHR_parallel_shader_compile'));
    answer = parallel && !SOFTWARE_RENDERER.test(renderer);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    answer = false;
  }
  return answer;
}
