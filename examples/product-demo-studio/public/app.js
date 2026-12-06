const $ = id => document.getElementById(id);
let image, quote, signature, job, timer, mode = 'demo', objectURL, sourceVersion = 0;
const api = async (path, body) => {
  const response = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
};
const status = message => { $('status').textContent = message; };
const payload = () => ({ image, preset: $('preset').value, brief: $('brief').value });
function invalidate() { quote = undefined; $('quoteBox').hidden = true; $('approval').checked = false; $('generate').disabled = true; }
function show(current) {
  job = current;
  localStorage.setItem('product-studio-receipt', current.id);
  $('receipt').value = current.id;
  $('receiptInfo').textContent = `Receipt: ${current.id}${current.projectId ? ` · Magic Hour project: ${current.projectId}` : ''}`;
  $('recover').hidden = !current.projectId || current.status === 'running' || current.status === 'complete';
  $('download').hidden = current.status !== 'complete';
  $('generate').disabled = current.status === 'running' || !quote || !$('approval').checked;
  if (current.status === 'complete') {
    $('video').src = current.output;
    $('download').href = current.output;
    $('fixtureLabel').hidden = !current.demo;
    $('outputTitle').textContent = current.demo ? 'Demo workflow complete.' : 'Your product video is ready.';
    status(current.demo ? 'This simulated fixture is independent of your uploaded image. Zero API calls and zero credits. Try live mode to generate your own video.' : `Saved to this studio. Review product details before using it. Charged credits: ${current.actualCredits ?? 'not available'}.`);
    clearTimeout(timer);
  } else if (current.status === 'running') {
    status('Creating your video. You can close this page and reopen the saved receipt. Closing the page does not cancel generation.');
    clearTimeout(timer); timer = setTimeout(() => refresh(current.id), 2000);
  } else { status(current.message || 'Use the saved project to recover this result.'); clearTimeout(timer); }
}
async function refresh(id) { try { show(await api(`/api/jobs/${id}`)); } catch (error) { status(`${error.message} Your receipt is preserved. Open it again to resume checking.`); } }
$('image').addEventListener('change', async () => {
  const version = ++sourceVersion;
  invalidate(); image = undefined;
  if (objectURL) URL.revokeObjectURL(objectURL);
  const file = $('image').files[0];
  if (!file) { $('source').hidden = true; return; }
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) { $('source').hidden = true; status('Choose a PNG, JPEG or WebP image smaller than 8 MB.'); return; }
  objectURL = URL.createObjectURL(file); $('source').src = objectURL; $('source').hidden = false;
  $('uploadLabel').textContent = file.name;
  const reader = new FileReader();
  reader.onload = () => { if (version !== sourceVersion) return; image = reader.result; status('Photo ready. Choose a preset and get an estimate.'); };
  reader.readAsDataURL(file);
});
document.querySelectorAll('[data-preset]').forEach(button => button.addEventListener('click', () => {
  $('preset').value = button.dataset.preset;
  document.querySelectorAll('[data-preset]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  invalidate();
}));
$('brief').addEventListener('input', invalidate);
$('approval').addEventListener('change', () => { $('generate').disabled = !$('approval').checked || !quote; });
$('quote').addEventListener('click', async () => {
  if (!image) return status('Add a product photo first.');
  $('quote').disabled = true; invalidate();
  try { ({ quote, signature } = await api('/api/quote', payload())); $('credits').textContent = quote.credits; $('quoteBox').hidden = false; $('quoteNote').textContent = mode === 'demo' ? 'Demo fixture · no spend' : 'Estimate · valid for 5 min'; status('Review the quote and approve this exact request.'); }
  catch (error) { status(error.message); } finally { $('quote').disabled = false; }
});
$('generate').addEventListener('click', async () => {
  if (!quote || !$('approval').checked) return;
  $('generate').disabled = true;
  try { show(await api('/api/jobs', { ...payload(), quote, signature, approved: true })); }
  catch (error) { status(error.message); $('generate').disabled = false; }
});
$('recover').addEventListener('click', async () => { $('recover').disabled = true; try { show(await api(`/api/jobs/${job.id}/recover`, {})); } catch (error) { status(error.message); } finally { $('recover').disabled = false; } });
$('restore').addEventListener('click', () => { const id = $('receipt').value.trim(); if (/^[a-f0-9]{64}$/.test(id)) refresh(id); else status('Enter a complete studio receipt ID.'); });
try { ({ mode } = await api('/api/config')); $('mode').textContent = mode === 'demo' ? 'Demo · no credits used' : 'Live · your Magic Hour account'; const saved = localStorage.getItem('product-studio-receipt'); if (saved) { $('receipt').value = saved; await refresh(saved); } } catch (error) { status(error.message); }
