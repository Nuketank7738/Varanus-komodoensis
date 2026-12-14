(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const Engine = globalThis.Mp4Optimizer;

  const TXT = {
    id: {
      sub: 'Optimasi struktur MP4 lokal di browser — hemat RAM, bersih jejak, 0% re-encode.',
      install: 'Install Aplikasi',
      lblPreset: 'Identitas Aplikasi / Encoder Output',
      lblAudioTail: 'Patch Ekor Audio (AAC)',
      audioTailDesc: 'Timpa 4 frame terakhir audio (gaya ADJN/HIDZZ)',
      lblCustomTag: 'Nama Identitas / Tag Kustom',
      dropTitle: 'Masukkan Video MP4 / MOV di Sini',
      dropSub: 'Pilih 1 atau banyak video sekaligus. Tidak ada file yang dikirim ke internet.',
      pickBtn: 'Pilih File Video',
      presets: {
        clean: 'Pure Clean — Netral Tanpa Identitas (Disarankan)',
        capcut: 'CapCut — Identitas Editor CapCut',
        premiere: 'Adobe Premiere Pro — Identitas Editor Desktop',
        davinci: 'DaVinci Resolve — Identitas Color/Editor Pro',
        iphone: 'iPhone Camera — Identitas Apple QuickTime',
        ffmpeg: 'FFmpeg Lavf — Identitas Encoder Standar',
        custom: 'Custom — Tulis Nama Identitas Sendiri'
      },
      presetHints: {
        clean: 'Mode terbersih: menghapus seluruh GPS, tanggal, riwayat editor, dan menulis nol tag aplikasi.',
        capcut: 'Menghapus jejak asli (GPS/tanggal/riwayat lama), lalu menanam tag identitas CapCut di container MP4.',
        premiere: 'Menghapus jejak asli, lalu menanam tag identitas Adobe Premiere Pro & AVC Coding di container.',
        davinci: 'Menghapus jejak asli, lalu menanam tag identitas Blackmagic Design DaVinci Resolve di container.',
        iphone: 'Menghapus jejak asli, lalu menanam tag perangkat Apple iPhone / QuickTime di metadata video.',
        ffmpeg: 'Menghapus jejak asli, lalu menanam tag Lavf standar encoder.',
        custom: 'Menghapus jejak asli, lalu menulis teks pilihanmu ke kolom tool (©too) dan compressorname.'
      },
      batchText: (done, total) => `${done} dari ${total} video selesai diproses`,
      downloadAll: 'Download Semua',
      clearAll: 'Bersihkan Daftar',
      statusOk: 'Siap Unggah',
      statusErr: 'Gagal',
      res: 'Resolusi', fps: 'FPS', size: 'Ukuran', bitrate: 'Bitrate', codec: 'Codec', audio: 'Audio', dur: 'Durasi',
      riskTitle: 'Compression Risk Check (Diagnosa Sebelum Upload)',
      diffTitle: 'Bukti Perubahan Teknis (Before vs After)',
      colField: 'Bagian', colBefore: 'Sebelum', colAfter: 'Sesudah',
      moovRow: 'Posisi moov',
      moovBack: 'Di Belakang (Lambat)',
      moovFront: 'Di Depan (FastStart)',
      privacyRow: 'Jejak Privasi / Lama',
      privacyNone: 'Tidak terdeteksi',
      privacyCleared: 'Dihapus Total',
      idRow: 'Identitas Output',
      tsRow: 'Timescale & Tanggal',
      tsAfter: (oldTs) => `${oldTs} → 1000 (Tanggal di-nol-kan)`,
      pixelRow: 'Data Gambar Video',
      pixelOk: '100% Identik (0% Re-encode — Terverifikasi)',
      pixelWarn: 'Tidak diubah (0% Re-encode)',
      audioRow: 'Audio Track',
      audioPatched: (n) => `Ekor ${n} sample AAC di-patch, durasi & volume utuh`,
      audioUntouched: '100% Tidak tersentuh',
      downloadBtn: 'Download MP4 Hasil',
      shareBtn: 'Kirim / Share ke App',
      shareUnsupported: 'Browser ini tidak mendukung Share file langsung. Gunakan tombol Download.'
    },
    en: {
      sub: 'Local in-browser MP4 optimizer — low RAM, privacy clean, 0% video re-encoding.',
      install: 'Install App',
      lblPreset: 'Output App / Encoder Identity',
      lblAudioTail: 'Audio Tail Patch (AAC)',
      audioTailDesc: 'Overwrite last 4 audio frames (ADJN/HIDZZ style)',
      lblCustomTag: 'Custom Identity / Tag Name',
      dropTitle: 'Drop MP4 / MOV Videos Here',
      dropSub: 'Pick 1 or multiple videos at once. Nothing is ever uploaded to any server.',
      pickBtn: 'Select Video Files',
      presets: {
        clean: 'Pure Clean — Neutral, Zero Identity (Recommended)',
        capcut: 'CapCut — CapCut Editor Identity',
        premiere: 'Adobe Premiere Pro — Desktop Editor Identity',
        davinci: 'DaVinci Resolve — Pro NLE Identity',
        iphone: 'iPhone Camera — Apple QuickTime Identity',
        ffmpeg: 'FFmpeg Lavf — Standard Encoder Identity',
        custom: 'Custom — Enter Your Own Identity Tag'
      },
      presetHints: {
        clean: 'Cleanest mode: strips GPS, creation dates, old editor history, and leaves zero app tags.',
        capcut: 'Strips original fingerprints first, then writes CapCut metadata tags into the container.',
        premiere: 'Strips original fingerprints first, then writes Adobe Premiere Pro & AVC Coding tags.',
        davinci: 'Strips original fingerprints first, then writes Blackmagic Design DaVinci Resolve tags.',
        iphone: 'Strips original fingerprints first, then writes Apple iPhone / QuickTime metadata tags.',
        ffmpeg: 'Strips original fingerprints first, then writes standard Lavf encoder tags.',
        custom: 'Strips original fingerprints first, then writes your custom text into tool (©too) & compressorname.'
      },
      batchText: (done, total) => `${done} of ${total} videos processed`,
      downloadAll: 'Download All',
      clearAll: 'Clear List',
      statusOk: 'Ready',
      statusErr: 'Failed',
      res: 'Resolution', fps: 'FPS', size: 'Size', bitrate: 'Bitrate', codec: 'Codec', audio: 'Audio', dur: 'Duration',
      riskTitle: 'Compression Risk Check (Pre-Upload Diagnostic)',
      diffTitle: 'Technical Change Proof (Before vs After)',
      colField: 'Component', colBefore: 'Before', colAfter: 'After',
      moovRow: 'moov Position',
      moovBack: 'At End of File',
      moovFront: 'At Front (FastStart)',
      privacyRow: 'Old Privacy / Traces',
      privacyNone: 'None detected',
      privacyCleared: 'Completely Wiped',
      idRow: 'Output Identity',
      tsRow: 'Timescale & Dates',
      tsAfter: (oldTs) => `${oldTs} → 1000 (Dates zeroed)`,
      pixelRow: 'Video Pixel Stream',
      pixelOk: '100% Identical (0% Re-encode — Verified)',
      pixelWarn: 'Untouched (0% Re-encode)',
      audioRow: 'Audio Track',
      audioPatched: (n) => `Last ${n} AAC samples patched, volume & sync intact`,
      audioUntouched: '100% Untouched',
      downloadBtn: 'Download Patched MP4',
      shareBtn: 'Share to App',
      shareUnsupported: 'This browser does not support direct file sharing. Use Download instead.'
    }
  };

  let lang = localStorage.getItem('mp4opt_lang') || (/^id/i.test(navigator.language || '') ? 'id' : 'en');
  let deferredInstallPrompt = null;
  let jobs = []; // { id, file, result, error, objectUrl, outName }
  let isProcessing = false;

  const T = () => TXT[lang] || TXT.id;

  /* ---------------- UI & Language Rendering ---------------- */
  function renderTexts() {
    const t = T();
    document.documentElement.lang = lang;
    $('uiSub').textContent = t.sub;
    $('installBtn').textContent = t.install;
    $('lblPreset').textContent = t.lblPreset;
    $('lblAudioTail').textContent = t.lblAudioTail;
    $('uiAudioTailDesc').textContent = t.audioTailDesc;
    $('lblCustomTag').textContent = t.lblCustomTag;
    $('uiDropTitle').textContent = t.dropTitle;
    $('uiDropSub').textContent = t.dropSub;
    $('pickBtn').textContent = t.pickBtn;
    $('downloadAllBtn').textContent = t.downloadAll;
    $('clearAllBtn').textContent = t.clearAll;

    const sel = $('presetSelect');
    Array.from(sel.options).forEach(opt => {
      if (t.presets[opt.value]) opt.textContent = t.presets[opt.value];
    });
    updatePresetHint();

    $('langId').classList.toggle('active', lang === 'id');
    $('langEn').classList.toggle('active', lang === 'en');
    renderResults();
  }

  function updatePresetHint() {
    const key = $('presetSelect').value;
    const t = T();
    $('presetHint').textContent = t.presetHints[key] || '';
    $('customTagWrap').classList.toggle('hidden', key !== 'custom');
  }

  /* ---------------- Safe DOM Builders ---------------- */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function makeOutputName(origName, preset) {
    const base = origName.replace(/\.(mp4|mov|m4v)$/i, '');
    const suffix = preset === 'clean' ? 'opt' : preset;
    return `${base}_${suffix}.mp4`;
  }

  function triggerDownload(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function sharePatchedFile(job) {
    const fileToShare = new File([job.result.blob], job.outName, { type: job.result.blob.type || 'video/mp4' });
    if (navigator.canShare && navigator.canShare({ files: [fileToShare] })) {
      try {
        await navigator.share({
          files: [fileToShare],
          title: job.outName
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return; // user closed share sheet
      }
    }
    alert(T().shareUnsupported);
  }

  /* ---------------- Results Renderer ---------------- */
  function renderResults() {
    const list = $('resultsList');
    list.innerHTML = '';
    const t = T();

    if (jobs.length > 1) {
      const doneCount = jobs.filter(j => j.result).length;
      $('batchBar').classList.remove('hidden');
      $('batchSummary').textContent = t.batchText(doneCount, jobs.length);
      $('downloadAllBtn').disabled = doneCount === 0;
    } else {
      $('batchBar').classList.add('hidden');
    }

    for (const job of jobs) {
      const card = el('article', 'card' + (job.error ? ' error' : ''));

      // Header
      const head = el('div', 'card-head');
      const titleBox = el('div');
      titleBox.appendChild(el('h3', 'card-name', job.file.name));
      titleBox.appendChild(el('div', 'card-meta-line',
        Engine.fmt.size(job.file.size) + (job.result ? ' • ' + job.elapsedMs + ' ms' : '')
      ));

      let badge;
      if (job.error) badge = el('span', 'badge bad', t.statusErr);
      else if (job.result) badge = el('span', 'badge ok', t.statusOk);
      else badge = el('span', 'badge info', '...');

      head.appendChild(titleBox);
      head.appendChild(badge);
      card.appendChild(head);

      if (job.error) {
        card.appendChild(el('div', 'err-msg', job.error));
        list.appendChild(card);
        continue;
      }
      if (!job.result) {
        list.appendChild(card);
        continue;
      }

      const { meta, report } = job.result;
      const v = meta.video;
      const a = meta.audio;

      // Specs Grid
      const grid = el('div', 'specs-grid');
      const specs = [
        [t.res, Engine.fmt.res(v)],
        [t.fps, Engine.fmt.fps(v)],
        [t.bitrate, Engine.fmt.bitrate(v)],
        [t.dur, Engine.fmt.duration(v.durationSec)],
        [t.codec, v.codec],
        [t.audio, a.found ? `${a.codecLabel} ${a.channels}ch ${Math.round(a.sampleRate / 1000)}kHz` : a.codecLabel]
      ];
      for (const [k, val] of specs) {
        const box = el('div', 'spec-box');
        box.appendChild(el('span', null, k));
        box.appendChild(el('b', null, val));
        grid.appendChild(box);
      }
      card.appendChild(grid);

      // Idea A: Compression Risk Check
      const riskBlock = el('div', 'section-block');
      riskBlock.appendChild(el('h4', 'block-title', t.riskTitle));
      const riskList = el('div', 'risk-list');
      const risks = Engine.assessCompressionRisk(meta, lang);
      for (const r of risks) {
        const item = el('div', 'risk-item ' + r.level);
        item.appendChild(el('span', 'risk-dot'));
        item.appendChild(el('span', null, r.text));
        riskList.appendChild(item);
      }
      riskBlock.appendChild(riskList);
      card.appendChild(riskBlock);

      // Idea C: Before vs After Technical Proof
      const diffBlock = el('div', 'section-block');
      const details = document.createElement('details');
      details.className = 'diff-details';
      details.open = jobs.length === 1; // auto-open when single video
      const summary = el('summary', null, t.diffTitle);
      summary.appendChild(el('span', null, '▾'));
      details.appendChild(summary);

      const table = document.createElement('table');
      table.className = 'diff-table';
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      hr.appendChild(el('th', null, t.colField));
      hr.appendChild(el('th', null, t.colBefore));
      hr.appendChild(el('th', null, t.colAfter));
      thead.appendChild(hr);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      const tracesBefore = report.privacyRemoved.length ? report.privacyRemoved.join(', ') : t.privacyNone;
      const audioAfterText = report.audioTailPatched > 0
        ? t.audioPatched(report.audioTailPatched)
        : (report.audioSkipReason || t.audioUntouched);

      const rows = [
        [t.moovRow, report.fastStartBefore ? t.moovFront : t.moovBack, t.moovFront],
        [t.privacyRow, tracesBefore, t.privacyCleared],
        [t.idRow, v.compressor || '—', report.appliedIdentity],
        [t.tsRow, `${report.oldTimescale} (Timestamp: ${report.timestampsCleared})`, t.tsAfter(report.oldTimescale)],
        [t.pixelRow, Engine.fmt.size(report.sizeBefore), report.videoUntouchedVerified ? t.pixelOk : t.pixelWarn],
        [t.audioRow, a.found ? a.codecLabel : '—', audioAfterText]
      ];
      for (const [f, bef, aft] of rows) {
        const tr = document.createElement('tr');
        tr.appendChild(el('td', null, f));
        tr.appendChild(el('td', null, bef));
        tr.appendChild(el('td', 'diff-after', aft));
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      details.appendChild(table);
      diffBlock.appendChild(details);
      card.appendChild(diffBlock);

      // Action Buttons
      const acts = el('div', 'card-actions');
      const dlBtn = el('button', 'btn-primary', `${t.downloadBtn} (${Engine.fmt.size(report.sizeAfter)})`);
      dlBtn.type = 'button';
      dlBtn.onclick = () => triggerDownload(job.objectUrl, job.outName);
      acts.appendChild(dlBtn);

      if (typeof navigator.share === 'function') {
        const shBtn = el('button', 'btn-secondary', t.shareBtn);
        shBtn.type = 'button';
        shBtn.onclick = () => sharePatchedFile(job);
        acts.appendChild(shBtn);
      }
      card.appendChild(acts);

      list.appendChild(card);
    }
  }

  /* ---------------- Queue Runner ---------------- */
  async function handleFiles(fileList) {
    if (!fileList || !fileList.length || isProcessing) return;
    isProcessing = true;

    const preset = $('presetSelect').value;
    const customTag = $('customTagInput').value;
    const patchAudioTail = $('audioTailToggle').checked;

    const newJobs = Array.from(fileList).map((file, idx) => ({
      id: Date.now() + '_' + idx,
      file,
      outName: makeOutputName(file.name, preset),
      result: null,
      error: null,
      objectUrl: null,
      elapsedMs: 0
    }));

    // Replace previous single job or append
    clearJobs();
    jobs = newJobs;
    renderResults();

    for (const job of jobs) {
      const t0 = performance.now();
      try {
        const res = await Engine.processFile(job.file, {
          preset,
          customTag,
          patchAudioTail
        });
        job.result = res;
        job.objectUrl = URL.createObjectURL(res.blob);
        job.elapsedMs = Math.max(1, Math.round(performance.now() - t0));
      } catch (err) {
        job.error = err && err.message ? err.message : String(err);
      }
      renderResults();
    }

    isProcessing = false;
    $('fileInput').value = '';
  }

  function clearJobs() {
    for (const j of jobs) {
      if (j.objectUrl) URL.revokeObjectURL(j.objectUrl);
    }
    jobs = [];
  }

  /* ---------------- Events & PWA Setup ---------------- */
  $('langId').onclick = () => { lang = 'id'; localStorage.setItem('mp4opt_lang', 'id'); renderTexts(); };
  $('langEn').onclick = () => { lang = 'en'; localStorage.setItem('mp4opt_lang', 'en'); renderTexts(); };

  $('presetSelect').onchange = () => {
    localStorage.setItem('mp4opt_preset', $('presetSelect').value);
    updatePresetHint();
  };
  $('customTagInput').oninput = () => {
    localStorage.setItem('mp4opt_custom', $('customTagInput').value);
  };
  $('audioTailToggle').onchange = () => {
    localStorage.setItem('mp4opt_audiotail', $('audioTailToggle').checked ? '1' : '0');
  };

  // Restore saved preferences
  const savedPreset = localStorage.getItem('mp4opt_preset');
  if (savedPreset && $('presetSelect').querySelector(`option[value="${savedPreset}"]`)) {
    $('presetSelect').value = savedPreset;
  }
  const savedCustom = localStorage.getItem('mp4opt_custom');
  if (savedCustom) $('customTagInput').value = savedCustom;
  const savedTail = localStorage.getItem('mp4opt_audiotail');
  if (savedTail !== null) $('audioTailToggle').checked = savedTail === '1';

  // Dropzone & Picker
  const dz = $('dropZone');
  $('pickBtn').onclick = (e) => { e.stopPropagation(); $('fileInput').click(); };
  dz.onclick = () => $('fileInput').click();
  dz.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('fileInput').click(); } };
  $('fileInput').onchange = (e) => handleFiles(e.target.files);

  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
  dz.addEventListener('dragleave', (e) => { if (!dz.contains(e.relatedTarget)) dz.classList.remove('dragover'); });
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('dragover');
    if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
  });

  $('downloadAllBtn').onclick = () => {
    jobs.forEach((j, idx) => {
      if (j.objectUrl) setTimeout(() => triggerDownload(j.objectUrl, j.outName), idx * 250);
    });
  };
  $('clearAllBtn').onclick = () => { clearJobs(); renderResults(); };

  // Online / Offline indicator
  function syncOnline() {
    $('offlineStatus').textContent = navigator.onLine ? 'ONLINE' : 'OFFLINE READY';
  }
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);
  syncOnline();

  // PWA Service Worker & Install Prompt
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    $('installBtn').classList.remove('hidden');
  });
  $('installBtn').onclick = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    $('installBtn').classList.add('hidden');
  };

  renderTexts();
})();