// Enter VR button and immersive-vr session lifecycle with clear failure messages.

export async function setupVRButton(button, renderer, { onStart, onEnd, onMessage }) {
  let session = null;

  const disable = (text, msg) => {
    button.disabled = true;
    button.textContent = text;
    if (msg) onMessage(msg);
  };

  if (!window.isSecureContext) {
    disable('VR için HTTPS gerekli', 'WebXR yalnızca HTTPS sayfalarda çalışır. Yerel dosya yerine github.io linkini aç.');
    return;
  }
  if (!('xr' in navigator)) {
    disable('VR yok', 'Bu tarayıcıda WebXR yok. Masaüstünde kamera ve klavye çalışır. Quest 3’te linki Meta Quest Browser’da aç.');
    return;
  }
  let supported = false;
  try { supported = await navigator.xr.isSessionSupported('immersive-vr'); } catch { supported = false; }
  if (!supported) {
    disable('VR desteklenmiyor', 'VR gözlüğü bulunamadı; masaüstünde bu normal. Quest 3’te linki Meta Quest Browser’da aç.');
    return;
  }

  button.disabled = false;
  button.textContent = 'VR’a gir · Quest 3';

  async function start() {
    button.disabled = true;
    onMessage('VR başlatılıyor…');
    let s;
    try {
      s = await navigator.xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking']
      });
    } catch (e) {
      button.disabled = false;
      onMessage(`Could not start VR: ${e.message || e.name}. Make sure no other VR app is running and try again.`);
      return;
    }
    // Quest Browser reports granted features; if local-floor is missing we fall back
    // to 'local' and lift the rig by the reference eye height instead.
    const ef = s.enabledFeatures;
    const hasFloor = !ef || ef.includes('local-floor');
    const handTrackingGranted = !ef || ef.includes('hand-tracking');
    renderer.xr.setReferenceSpaceType(hasFloor ? 'local-floor' : 'local');
    try {
      await renderer.xr.setSession(s);
    } catch (e) {
      onMessage(`VR started but the reference space failed: ${e.message || e.name}`);
      try { await s.end(); } catch { /* already ended */ }
      button.disabled = false;
      return;
    }
    session = s;
    s.addEventListener('end', ended);
    button.textContent = 'VR’dan çık';
    button.disabled = false;
    onStart({ hasFloor, handTrackingGranted });
  }

  function ended() {
    if (session) session.removeEventListener('end', ended);
    session = null;
    button.textContent = 'VR’a gir · Quest 3';
    button.disabled = false;
    onEnd();
  }

  button.addEventListener('click', () => {
    if (session) session.end().catch(() => ended());
    else start();
  });
}
