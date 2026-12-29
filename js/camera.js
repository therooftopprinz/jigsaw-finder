// Camera inside the page. Handing over to the phone's camera app can make Android close this page
// to free memory, and the photo is then lost on the way back.
let stream = null;
let opening = 0;
function stopCamera() {
  opening++;
  stream?.getTracks().forEach(t => t.stop());
  stream = viewfinder.srcObject = null;
}
async function takePhoto() {
  stopCamera();
  const id = opening;
  shutter.disabled = true;
  shutter.hidden = false;
  cameraApp.hidden = true;
  shootHint.textContent = 'Starting camera…';
  shoot.showModal();
  try {
    const opened = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 3072 } }
    });
    if (id !== opening) {
      opened.getTracks().forEach(t => t.stop());
      return;
    }
    stream = viewfinder.srcObject = opened;
    const track = opened.getVideoTracks()[0];
    if (track.getCapabilities?.().focusMode?.includes('continuous'))
      track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    await viewfinder.play();
    if (id !== opening) return;
    shutter.disabled = false;
    shootHint.textContent = 'Hold the phone level above the pieces, with gaps between them.';
  } catch (e) {
    if (id !== opening) return;
    console.warn('Camera unavailable:', e);
    stopCamera();
    shutter.hidden = true;
    cameraApp.hidden = false;
    shootHint.textContent =
      'The camera is blocked or unavailable here. Allow it in the site settings, or use a button below.';
  }
}
// A real still where the browser supports it, otherwise the current video frame at full size.
async function still() {
  const frame = canvas(viewfinder.videoWidth, viewfinder.videoHeight);
  ctx(frame).drawImage(viewfinder, 0, 0);
  if (window.ImageCapture)
    try {
      const capture = new ImageCapture(stream.getVideoTracks()[0]);
      const photo = async () => {
        const { imageWidth: w, imageHeight: h } = await capture.getPhotoCapabilities();
        // Photos are reduced to 2400 pixels anyway. The largest sizes only cost time and memory.
        return capture.takePhoto(
          w?.max && h?.max ? { imageWidth: clamp(4000, w.min, w.max), imageHeight: clamp(3000, h.min, h.max) } : {}
        );
      };
      const blob = await Promise.race([photo(), new Promise(r => setTimeout(r, 5000, null))]);
      if (blob?.size) {
        (await createImageBitmap(blob)).close();
        return blob;
      }
    } catch (e) {
      console.warn('Still capture failed, using the video frame:', e);
    }
  return new Promise((resolve, reject) =>
    frame.toBlob(b => (b ? resolve(b) : reject(Error('No image'))), 'image/jpeg', 0.95)
  );
}
async function snap() {
  if (!stream) return;
  const id = opening;
  shutter.disabled = true;
  shootHint.textContent = 'Hold still…';
  try {
    const blob = await still();
    if (id !== opening) return;
    shoot.close();
    load(1, blob);
  } catch (e) {
    console.error(e);
    if (id !== opening) return;
    shutter.disabled = false;
    shootHint.textContent = 'Could not capture. Try again.';
  }
}
function importPhoto() {
  shoot.close();
  pick(1);
}
function cameraFallback() {
  shoot.close();
  choosePhoto(camera, 1);
}
shoot.addEventListener('close', stopCamera);
document.addEventListener('visibilitychange', () => document.hidden && shoot.open && shoot.close());
