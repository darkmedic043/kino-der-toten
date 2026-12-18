// MSAA only where geometry is drawn (2026-12-17, user: "frames are extremely low"). The composer's two HDR targets used
// to be 4x multisampled, so every full-screen pass (haze, reflections, AO blend, motion blur, smoke, depth of field,
// bloom's input, the grade) wrote four samples a pixel and three.js resolved colour and depth after each of them: at
// 2560x1369 that was 3.2-3.7 ms of an Ultra frame on a GTX 1660 Ti (Gorod Krovi). Now the composer's targets are
// single-sample; the world (RenderPass) and the held weapon (ViewmodelPass) are drawn into one 4x target and copied
// into the composer's read buffer with their depth, so every pass after them reads the same colour and depth as before.
import * as THREE from 'three';

export function createMsaa(renderer, samples = 4) {
  const gl = renderer.getContext();   // renderer.properties/state are read on each use: three replaces both after a lost context is restored
  const ms = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples });   // depth: a multisampled DEPTH_COMPONENT24 renderbuffer, the format of the composer's DepthTexture
  ms.resolveDepthBuffer = false;   // three resolves only the colour (into ms.texture) after a draw; the depth is blitted straight to the target below
  const fit = rb => { if (ms.width !== rb.width || ms.height !== rb.height) ms.setSize(rb.width, rb.height); };
  const fbo = rt => { let p = renderer.properties.get(rt); if (p.__webglFramebuffer === undefined) { renderer.initRenderTarget(rt); p = renderer.properties.get(rt); } return p; };
  const copy = rb => {   // ms -> rb: colour from ms's resolved texture, depth straight from the multisampled buffer
    const src = fbo(ms), dst = fbo(rb), w = rb.width, h = rb.height, state = renderer.state;
    if (!src.__webglMultisampledFramebuffer) { self.enabled = false; console.warn('[msaa] no multisampled framebuffer: off from now on (no anti-aliasing until the next graphics change)'); }   // safety net: the depth would come from nowhere
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, src.__webglFramebuffer); state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst.__webglFramebuffer);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    if (rb.depthBuffer && src.__webglMultisampledFramebuffer) { state.bindFramebuffer(gl.READ_FRAMEBUFFER, src.__webglMultisampledFramebuffer); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.DEPTH_BUFFER_BIT, gl.NEAREST); }
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, null); state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  };
  // the scene pass: draws into ms in place of the read buffer, then copies (innermost wrapper: the others see rb filled on return)
  const wrapScene = pass => { const f = pass.render.bind(pass);
    pass.render = (r, wb, rb, ...a) => { if (!self.enabled || pass.renderToScreen || !rb) return f(r, wb, rb, ...a); fit(rb); const out = f(r, wb, ms, ...a); copy(rb); r.setRenderTarget(rb); return out; }; };
  // the held weapon: the frame so far goes into ms as a full-screen copy (a single-sample buffer can't be blitted into a
  // multisampled one), the gun is drawn over it with clean edges, and the result comes back with the gun's depth (depth of field reads it)
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ name: 'msaa-copy', depthTest: false, depthWrite: false, uniforms: { t: { value: null } },
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'uniform sampler2D t;varying vec2 vUv;void main(){gl_FragColor=texture2D(t,vUv);}' }));
  quad.frustumCulled = false; const qScene = new THREE.Scene(); qScene.add(quad); const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const wrapView = pass => { const f = pass.render.bind(pass);
    pass.render = (r, wb, rb, ...a) => { if (!self.enabled || !rb) return f(r, wb, rb, ...a); fit(rb); const old = r.getRenderTarget();
      const ac = r.autoClear; quad.material.uniforms.t.value = rb.texture; r.setRenderTarget(ms); r.autoClear = false; r.render(qScene, qCam); r.autoClear = ac;
      const out = f(r, wb, ms, ...a); copy(rb); r.setRenderTarget(old); return out; }; };
  const warm = () => { const old = renderer.getRenderTarget(); ms.setSize(4, 4); quad.material.uniforms.t.value = null; renderer.setRenderTarget(ms); renderer.render(qScene, qCam); renderer.setRenderTarget(old); };   // the copy's program, at load
  const dispose = () => { ms.dispose(); quad.geometry.dispose(); quad.material.dispose(); };
  // Off (the old multisampled composer) where three multisamples differently: with WEBGL_multisampled_render_to_texture
  // there is no separate multisampled framebuffer to blit depth from, and Oculus Browser invalidates the multisampled
  // depth and colour right after three's resolve (supportsInvalidateFramebuffer), before this copy could read them.
  const odd = renderer.extensions?.has?.('WEBGL_multisampled_render_to_texture') || /OculusBrowser/.test(navigator.userAgent);
  const self = { enabled: !odd && !/[?&]oldMsaa/.test(location.search), samples, wrapScene, wrapView, dispose, target: ms, warm };   // ?oldMsaa: the old multisampled composer, for an A/B
  return self;
}
