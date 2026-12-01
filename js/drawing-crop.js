// A crop is a rectangle in fractions of the oriented original. Every output uses the
// same source rectangle, so a sheet thumbnail and an issued PDF keep the same framing.
const fullImage = [0, 0, 1, 1];

export function cropPicture(source, crop, px, py, type = 'image/jpeg') {
  const [x, y, w, h] = crop || fullImage;
  const sw = w * source.width, sh = h * source.height;
  const scale = Math.min(1, px / sw, py / sh);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, x * source.width, y * source.height, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(type, 0.92);
}

// Keep the draft inside the dialog until Apply. The four insets also allow a keyboard-only crop.
export async function chooseCrop(host, current, load, apply) {
  const box = document.createElement('dialog');
  box.className = 'file-dialog dc-crop';
  box.setAttribute('aria-label', 'Crop image');
  box.innerHTML = `<h2>Crop image</h2><p data-instruction role="status">Loading original view…</p>
    <div class="dc-crop-stage" hidden><img alt="Full image to crop" draggable="false"><div class="dc-crop-selection"></div></div>
    <fieldset disabled><legend>Trim from each edge (%)</legend>
    ${['Left', 'Top', 'Right', 'Bottom'].map((name, i) => `<label>${name}<input data-inset="${i}" type="number" min="0" max="99.9" step="0.1"></label>`).join('')}</fieldset>
    <div class="dc-btn-row"><button class="btn small" data-reset disabled>Reset crop</button>
    <button class="btn small" data-cancel>Cancel</button><button class="btn small primary" data-apply disabled>Apply crop</button></div>`;
  host.append(box);
  box.onclose = () => box.remove();
  box.querySelector('[data-cancel]').onclick = () => box.close();
  box.showModal();
  const stage = box.querySelector('.dc-crop-stage'), frame = stage.lastElementChild;
  const img = stage.querySelector('img'), inputs = [...box.querySelectorAll('input')];
  const submit = box.querySelector('[data-apply]'), reset = box.querySelector('[data-reset]');
  let crop = current || fullImage;
  function showFrame() {
    const [x, y, w, h] = crop;
    Object.assign(frame.style, { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%', height: h * 100 + '%' });
  }
  function show() {
    showFrame();
    const [x, y, w, h] = crop;
    const edges = [x, y, 1 - x - w, 1 - y - h];
    inputs.forEach((input, i) => { input.value = String(Math.round(edges[i] * 1000) / 10); });
    submit.disabled = false;
  }
  try {
    const href = await load();
    if (!href) throw new Error('Image unavailable.');
    img.src = href;
    await img.decode();
  } catch {
    box.querySelector('[data-instruction]').textContent = 'Could not open the image for cropping.';
    return;
  }
  if (!box.isConnected || !box.open) return;
  box.querySelector('[data-instruction]').textContent = 'Drag across the image to select the area to keep.';
  stage.hidden = false;
  box.querySelector('fieldset').disabled = reset.disabled = false;
  show();
  const point = e => {
    const rect = stage.getBoundingClientRect();
    const clamp = value => Math.max(0, Math.min(1, value));
    return [clamp((e.clientX - rect.left) / rect.width), clamp((e.clientY - rect.top) / rect.height)];
  };
  let drag;
  stage.onpointerdown = e => {
    if (drag || e.button !== 0) return;
    drag = { start: point(e), before: crop, id: e.pointerId };
    stage.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  stage.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    const [x, y] = point(e), [sx, sy] = drag.start;
    const w = Math.abs(x - sx), h = Math.abs(y - sy);
    if (w * img.clientWidth < 2 || h * img.clientHeight < 2) return;
    crop = [Math.min(x, sx), Math.min(y, sy), w, h];
    show();
  };
  stage.onpointerup = e => { if (drag?.id === e.pointerId) drag = null; };
  stage.onpointercancel = e => { if (drag?.id === e.pointerId) { crop = drag.before; drag = null; show(); } };
  for (const input of inputs) input.oninput = () => {
    const [left, top, right, bottom] = inputs.map(i => i.valueAsNumber / 100);
    submit.disabled = inputs.some(i => !Number.isFinite(i.valueAsNumber) || !i.validity.valid) || left + right >= 1 || top + bottom >= 1;
    if (submit.disabled) return;
    crop = [left, top, 1 - left - right, 1 - top - bottom];
    showFrame();
  };
  reset.onclick = () => { crop = fullImage; show(); };
  submit.onclick = () => { apply(crop.every((n, i) => n === fullImage[i]) ? null : crop); box.close(); };
}
