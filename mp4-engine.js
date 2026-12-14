/* MP4 Optimizer Core Engine — Zero-Copy Patcher, Compression Risk Analyzer,
   Privacy Scrubber, Identity Presets & Before/After Verifier.
   100% client-side, zero video re-encoding. */
(function (global) {
  'use strict';

  const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf', 'udta', 'ilst']);
  const VISUAL_TYPES = new Set(['avc1', 'avc3', 'hvc1', 'hev1', 'av01', 'vp09', 'mp4v', 'dvh1', 'dvhe']);
  const AVC_PROFILES = {
    66: 'Baseline', 77: 'Main', 88: 'Extended', 100: 'High',
    110: 'High10', 122: 'High422', 244: 'High444'
  };
  const HEVC_PROFILES = { 1: 'Main', 2: 'Main10', 3: 'MainStill' };

  // Generic AAC trailing filler template (overwrites last 4 audio samples in-place)
  const AUDIO_TAIL_FILLER = Uint8Array.from([
    0xa0, 0x98, 0x00, 0x40, 0x01, 0x28, 0x00, 0x64,
    0x00, 0x00, 0x03, 0x50, 0x00, 0x00, 0x38, 0x00
  ]);
  const AUDIO_TAIL_SAMPLE_COUNT = 4;

  // Identity presets: modifies container metadata tags (©too, compressorname, etc.)
  // while keeping video pixel data 100% untouched.
  const IDENTITY_PRESETS = {
    clean: {
      id: 'clean',
      compressor: '',
      tags: {}
    },
    capcut: {
      id: 'capcut',
      compressor: 'CapCut',
      tags: { too: 'CapCut' }
    },
    premiere: {
      id: 'premiere',
      compressor: 'AVC Coding',
      tags: { too: 'Adobe Premiere Pro 2025' }
    },
    davinci: {
      id: 'davinci',
      compressor: 'DaVinci Resolve',
      tags: { too: 'Blackmagic Design DaVinci Resolve' }
    },
    iphone: {
      id: 'iphone',
      compressor: '',
      tags: {
        mak: 'Apple',
        mod: 'iPhone 15 Pro',
        swr: '18.1',
        too: 'Apple QuickTime'
      }
    },
    ffmpeg: {
      id: 'ffmpeg',
      compressor: '',
      tags: { too: 'Lavf60.16.100' }
    }
  };

  /* ---------------- Binary Helpers ---------------- */
  function u16(b, o) { return (b[o] << 8) | b[o + 1]; }
  function u32(b, o) { return new DataView(b.buffer, b.byteOffset + o, 4).getUint32(0, false); }
  function i32(b, o) { return new DataView(b.buffer, b.byteOffset + o, 4).getInt32(0, false); }
  function u64(b, o) { return Number(new DataView(b.buffer, b.byteOffset + o, 8).getBigUint64(0, false)); }
  function wU32(b, o, v) { new DataView(b.buffer, b.byteOffset + o, 4).setUint32(0, v >>> 0, false); }
  function wU64(b, o, v) {
    const safe = Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;
    new DataView(b.buffer, b.byteOffset + o, 8).setBigUint64(0, BigInt(safe), false);
  }
  function typeOf(b, o) { return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]); }
  // Writes 4 single-byte char codes directly (important for 0xA9 '©' atoms like ©too)
  function setType(b, o, t) { for (let i = 0; i < 4; i++) b[o + i] = t.charCodeAt(i) & 0xff; }

  function concat(parts) {
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  function box(type, payload) {
    const size = 8 + payload.length;
    if (size > 0xffffffff) throw new Error('Box ' + type + ' terlalu besar.');
    const out = new Uint8Array(size);
    wU32(out, 0, size);
    setType(out, 4, type);
    out.set(payload, 8);
    return out;
  }

  /* ---------------- Zero-Copy Top-Level Scanner ---------------- */
  async function scanTopLevelBoxes(blob) {
    const boxes = [];
    let offset = 0;
    const limit = blob.size;
    while (offset + 8 <= limit) {
      const headLen = Math.min(16, limit - offset);
      const head = new Uint8Array(await blob.slice(offset, offset + headLen).arrayBuffer());
      let size = u32(head, 0);
      const type = typeOf(head, 4);
      let header = 8;
      if (size === 1) {
        if (head.length < 16) throw new Error('Header 64-bit terpotong pada box ' + type);
        size = u64(head, 8);
        header = 16;
      } else if (size === 0) {
        size = limit - offset;
      }
      if (size < header || offset + size > limit) {
        throw new Error('Struktur ukuran box ' + type + ' tidak valid atau file terpotong.');
      }
      boxes.push({ type, offset, size, header, end: offset + size });
      offset += size;
    }
    return boxes;
  }

  /* ---------------- Tree Parser (runs only on moov in RAM) ---------------- */
  function readHeaderMem(data, offset, limit) {
    if (offset + 8 > limit) return null;
    let size = u32(data, offset);
    const type = typeOf(data, offset + 4);
    let header = 8;
    if (size === 1) {
      if (offset + 16 > limit) throw new Error('Box 64-bit terpotong: ' + type);
      size = u64(data, offset + 8);
      header = 16;
    } else if (size === 0) {
      size = limit - offset;
    }
    if (size < header || offset + size > limit) {
      throw new Error('Box tidak valid di dalam moov: ' + type);
    }
    return { type, offset, size, header, end: offset + size };
  }

  function parseTree(data, start, end) {
    const out = [];
    let o = start;
    while (o + 8 <= end) {
      const h = readHeaderMem(data, o, end);
      if (!h) break;
      const node = { type: h.type, raw: data.slice(h.offset, h.end), children: null };
      if (CONTAINERS.has(h.type)) {
        node.children = parseTree(data, h.offset + h.header, h.end);
      }
      out.push(node);
      o = h.end;
    }
    return out;
  }

  function child(n, t) { return n && n.children ? n.children.find(c => c.type === t) || null : null; }
  function path(n, ts) { let c = n; for (const t of ts) { c = child(c, t); if (!c) return null; } return c; }
  function payloadStart(leaf) { return u32(leaf.raw, 0) === 1 ? 16 : 8; }
  function serialize(n) { return n.children ? box(n.type, concat(n.children.map(serialize))) : n.raw; }
  function cloneTree(n) {
    return {
      type: n.type,
      raw: n.raw ? n.raw.slice() : null,
      children: n.children ? n.children.map(cloneTree) : null
    };
  }
  function tracks(moov) { return (moov.children || []).filter(c => c.type === 'trak'); }
  function handlerOf(trak) {
    const h = path(trak, ['mdia', 'hdlr']);
    if (!h) return '';
    const p = payloadStart(h);
    return p + 12 <= h.raw.length ? typeOf(h.raw, p + 8) : '';
  }

  /* ---------------- Time Header Helpers (v0 & v1 safe) ---------------- */
  function readMvhdOrMdhd(leaf) {
    const p = payloadStart(leaf);
    const v = leaf.raw[p];
    if (v === 1) {
      return {
        version: 1,
        creationOffset: p + 4, modOffset: p + 12,
        timescaleOffset: p + 20, durationOffset: p + 28,
        width: 8,
        creation: u64(leaf.raw, p + 4),
        mod: u64(leaf.raw, p + 12),
        timescale: u32(leaf.raw, p + 20),
        duration: u64(leaf.raw, p + 28)
      };
    }
    return {
      version: 0,
      creationOffset: p + 4, modOffset: p + 8,
      timescaleOffset: p + 12, durationOffset: p + 16,
      width: 4,
      creation: u32(leaf.raw, p + 4),
      mod: u32(leaf.raw, p + 8),
      timescale: u32(leaf.raw, p + 12),
      duration: u32(leaf.raw, p + 16)
    };
  }

  // ISO/IEC 14496-12: tkhd v1 duration IS 64-bit at p+28 (not 32-bit!)
  function readTkhd(tkhd) {
    const p = payloadStart(tkhd);
    const v = tkhd.raw[p];
    if (v === 1) {
      return {
        version: 1,
        creation: u64(tkhd.raw, p + 4),
        mod: u64(tkhd.raw, p + 12),
        durationOffset: p + 28,
        width: 8,
        duration: u64(tkhd.raw, p + 28)
      };
    }
    return {
      version: 0,
      creation: u32(tkhd.raw, p + 4),
      mod: u32(tkhd.raw, p + 8),
      durationOffset: p + 20,
      width: 4,
      duration: u32(tkhd.raw, p + 20)
    };
  }

  function zeroTimestamps(node, stats) {
    if (node.type === 'mvhd' || node.type === 'mdhd') {
      const info = readMvhdOrMdhd(node);
      if (info.creation || info.mod) stats.timestampsCleared++;
      const raw = node.raw.slice();
      const p = payloadStart(node);
      if (info.version === 1) { wU64(raw, p + 4, 0); wU64(raw, p + 12, 0); }
      else { wU32(raw, p + 4, 0); wU32(raw, p + 8, 0); }
      node.raw = raw;
      return;
    }
    if (node.type === 'tkhd') {
      const info = readTkhd(node);
      if (info.creation || info.mod) stats.timestampsCleared++;
      const raw = node.raw.slice();
      const p = payloadStart(node);
      if (info.version === 1) { wU64(raw, p + 4, 0); wU64(raw, p + 12, 0); }
      else { wU32(raw, p + 4, 0); wU32(raw, p + 8, 0); }
      node.raw = raw;
      return;
    }
    if (node.children) for (const c of node.children) zeroTimestamps(c, stats);
  }

  function rescaleMovieTimescale(outMoov, newTimescale) {
    const mvhd = child(outMoov, 'mvhd');
    if (!mvhd) return 1000;
    const info = readMvhdOrMdhd(mvhd);
    const oldTimescale = info.timescale;
    if (!oldTimescale || oldTimescale === newTimescale) return oldTimescale || newTimescale;
    const ratio = newTimescale / oldTimescale;
    const newDur = Math.round(info.duration * ratio);

    if (info.version === 0 && newDur > 0xffffffff) {
      // Upgrade mvhd v0 -> v1 safely to avoid 32-bit duration overflow
      const p = payloadStart(mvhd);
      const oldPayload = mvhd.raw.slice(p);
      const newPayload = new Uint8Array(oldPayload.length + 12);
      newPayload.set(oldPayload.slice(0, 4), 0);
      newPayload[0] = 1; // version 1
      wU32(newPayload, 20, newTimescale);
      wU64(newPayload, 24, newDur);
      newPayload.set(oldPayload.slice(20), 32);
      mvhd.raw = box('mvhd', newPayload);
    } else {
      const raw = mvhd.raw.slice();
      wU32(raw, info.timescaleOffset, newTimescale);
      if (info.width === 8) wU64(raw, info.durationOffset, newDur);
      else wU32(raw, info.durationOffset, newDur);
      mvhd.raw = raw;
    }

    for (const trak of tracks(outMoov)) {
      const tkhd = child(trak, 'tkhd');
      if (tkhd) {
        const ti = readTkhd(tkhd);
        const tNewDur = Math.round(ti.duration * ratio);
        if (ti.version === 0 && tNewDur > 0xffffffff) {
          const p = payloadStart(tkhd);
          const oldPayload = tkhd.raw.slice(p);
          const newPayload = new Uint8Array(oldPayload.length + 12);
          newPayload.set(oldPayload.slice(0, 4), 0);
          newPayload[0] = 1;
          newPayload.set(oldPayload.slice(12, 20), 20); // track_ID + reserved
          wU64(newPayload, 28, tNewDur);
          newPayload.set(oldPayload.slice(24), 36);
          tkhd.raw = box('tkhd', newPayload);
        } else {
          const raw = tkhd.raw.slice();
          if (ti.width === 8) wU64(raw, ti.durationOffset, tNewDur);
          else wU32(raw, ti.durationOffset, tNewDur);
          tkhd.raw = raw;
        }
      }

      const elst = path(trak, ['edts', 'elst']);
      if (elst) {
        const p = payloadStart(elst);
        const version = elst.raw[p];
        const entryCount = u32(elst.raw, p + 4);
        const entryWidth = version === 1 ? 20 : 12;
        const raw = elst.raw.slice();
        for (let i = 0; i < entryCount; i++) {
          const entryOffset = p + 8 + i * entryWidth;
          if (entryOffset + entryWidth > raw.length) break;
          if (version === 1) {
            const segDur = u64(raw, entryOffset);
            wU64(raw, entryOffset, Math.round(segDur * ratio));
          } else {
            const segDur = u32(raw, entryOffset);
            wU32(raw, entryOffset, Math.min(0xffffffff, Math.round(segDur * ratio)));
          }
        }
        elst.raw = raw;
      }
    }
    return oldTimescale;
  }

  /* ---------------- Sample Table & Chunk Offsets ---------------- */
  function findChunkOffsetBox(trak) {
    const stbl = path(trak, ['mdia', 'minf', 'stbl']);
    if (!stbl || !stbl.children) return null;
    const idx = stbl.children.findIndex(c => c.type === 'stco' || c.type === 'co64');
    return idx >= 0 ? { stbl, idx, node: stbl.children[idx] } : null;
  }

  function readChunkOffsets(trak) {
    const found = findChunkOffsetBox(trak);
    if (!found) return null;
    const n = found.node;
    const is64 = n.type === 'co64';
    const p = payloadStart(n);
    const count = u32(n.raw, p + 4);
    const offs = new Array(count);
    let o = p + 8;
    for (let i = 0; i < count; i++) {
      offs[i] = is64 ? u64(n.raw, o) : u32(n.raw, o);
      o += is64 ? 8 : 4;
    }
    return { is64, offsets: offs };
  }

  function setChunkOffsets(trak, offsets, use64) {
    const found = findChunkOffsetBox(trak);
    if (!found) return;
    const { stbl, idx, node: old } = found;
    const step = use64 ? 8 : 4;
    const p = payloadStart(old);
    const payload = new Uint8Array(8 + offsets.length * step);
    payload.set(old.raw.slice(p, p + 4), 0);
    wU32(payload, 4, offsets.length);
    let o = 8;
    for (const v of offsets) {
      if (use64) wU64(payload, o, v);
      else wU32(payload, o, v);
      o += step;
    }
    const type = use64 ? 'co64' : 'stco';
    stbl.children[idx] = { type, raw: box(type, payload), children: null };
  }

  function readStsz(trak) {
    const n = path(trak, ['mdia', 'minf', 'stbl', 'stsz']);
    if (!n) return [];
    const p = payloadStart(n);
    const defSize = u32(n.raw, p + 4);
    const count = u32(n.raw, p + 8);
    const sizes = new Array(count);
    if (defSize) sizes.fill(defSize);
    else {
      let o = p + 12;
      for (let i = 0; i < count; i++, o += 4) sizes[i] = u32(n.raw, o);
    }
    return sizes;
  }

  function readStsc(trak) {
    const n = path(trak, ['mdia', 'minf', 'stbl', 'stsc']);
    if (!n) return [];
    const p = payloadStart(n);
    const count = u32(n.raw, p + 4);
    const rows = [];
    let o = p + 8;
    for (let i = 0; i < count; i++, o += 12) {
      rows.push([u32(n.raw, o), u32(n.raw, o + 4), u32(n.raw, o + 8)]);
    }
    return rows;
  }

  function getSampleSpans(trak) {
    const sizes = readStsz(trak);
    const stsc = readStsc(trak);
    const co = readChunkOffsets(trak);
    if (!sizes.length || !stsc.length || !co || !co.offsets.length) return [];
    const offsets = co.offsets;
    const spans = [];
    let sampleIndex = 0;
    for (let chunkNum = 1; chunkNum <= offsets.length && sampleIndex < sizes.length; chunkNum++) {
      let entry = stsc[0];
      for (const e of stsc) if (e[0] <= chunkNum) entry = e;
      const count = Math.min(entry[1], sizes.length - sampleIndex);
      let pos = offsets[chunkNum - 1];
      for (let j = 0; j < count; j++) {
        const len = sizes[sampleIndex++];
        spans.push([pos, len]);
        pos += len;
      }
    }
    return spans;
  }

  /* ---------------- Compressorname & QuickTime Metadata ---------------- */
  function readCompressorName(stsd) {
    if (!stsd) return '';
    const p = payloadStart(stsd);
    const entryOffset = p + 8;
    if (entryOffset + 86 > stsd.raw.length) return '';
    const compOffset = entryOffset + 50; // 8 (box hdr) + 42 (VisualSampleEntry prefix)
    const slice = stsd.raw.slice(compOffset, compOffset + 32);
    const pascalLen = slice[0];
    let chars = [];
    if (pascalLen > 0 && pascalLen <= 31) {
      for (let i = 1; i <= pascalLen; i++) {
        if (slice[i] >= 32 && slice[i] <= 126) chars.push(String.fromCharCode(slice[i]));
      }
    } else if (pascalLen >= 32 && pascalLen <= 126) {
      // Fallback for non-standard encoders writing C-string directly
      for (let i = 0; i < 32 && slice[i] !== 0; i++) {
        if (slice[i] >= 32 && slice[i] <= 126) chars.push(String.fromCharCode(slice[i]));
      }
    }
    return chars.join('').trim();
  }

  function writeCompressorName(outMoov, text) {
    const cleanAscii = String(text || '').replace(/[^\x20-\x7e]/g, '').slice(0, 31);
    for (const trak of tracks(outMoov)) {
      if (handlerOf(trak) !== 'vide') continue;
      const stsd = path(trak, ['mdia', 'minf', 'stbl', 'stsd']);
      if (!stsd) continue;
      const p = payloadStart(stsd);
      const entryOffset = p + 8;
      if (entryOffset + 86 > stsd.raw.length) continue;
      const entryType = typeOf(stsd.raw, entryOffset + 4);
      if (!VISUAL_TYPES.has(entryType)) continue;
      const compOffset = entryOffset + 50;
      const raw = stsd.raw.slice();
      for (let i = 0; i < 32; i++) raw[compOffset + i] = 0;
      if (cleanAscii.length > 0) {
        raw[compOffset] = cleanAscii.length; // Pascal length byte
        for (let i = 0; i < cleanAscii.length; i++) {
          raw[compOffset + 1 + i] = cleanAscii.charCodeAt(i);
        }
      }
      stsd.raw = raw;
    }
  }

  function makeDataAtom(text) {
    const utf8 = new TextEncoder().encode(text);
    const payload = new Uint8Array(8 + utf8.byteLength);
    wU32(payload, 0, 1); // UTF-8 type
    wU32(payload, 4, 0);
    payload.set(utf8, 8);
    return box('data', payload);
  }

  function makeUdtaBox(tagsObj) {
    const entries = [];
    const keyMap = {
      too: '\u00a9too',
      mak: '\u00a9mak',
      mod: '\u00a9mod',
      swr: '\u00a9swr'
    };
    for (const k of Object.keys(keyMap)) {
      const val = tagsObj && tagsObj[k];
      if (val && String(val).trim()) {
        entries.push(box(keyMap[k], makeDataAtom(String(val).trim())));
      }
    }
    if (!entries.length) return null;

    // Full ISO-14496-12 / QuickTime hdlr box inside meta (min 25 bytes payload)
    const hdlrPayload = new Uint8Array(25);
    setType(hdlrPayload, 8, 'mdir');
    setType(hdlrPayload, 12, 'appl');
    const hdlr = box('hdlr', hdlrPayload);
    const ilst = box('ilst', concat(entries));
    const meta = box('meta', concat([new Uint8Array(4), hdlr, ilst]));
    return box('udta', meta);
  }

  function scanRawTextAtoms(rawBytes) {
    // Quick ASCII check on udta/meta raw bytes to detect what privacy fields existed
    let ascii = '';
    for (let i = 0; i < rawBytes.length; i++) {
      const c = rawBytes[i];
      ascii += (c >= 32 && c <= 126) ? String.fromCharCode(c) : ' ';
    }
    const found = [];
    if (/xyz|\+\d{2}\.\d+[-+]\d{2,3}\.\d+/i.test(ascii) || containsBytes(rawBytes, [0xa9, 0x78, 0x79, 0x7a])) {
      found.push('GPS / Koordinat Lokasi');
    }
    if (/com\.apple\.quicktime/i.test(ascii)) found.push('Tag Apple QuickTime');
    if (/vicut|is_use_ai/i.test(ascii)) found.push('Riwayat Edit AI / Aplikasi');
    if (containsBytes(rawBytes, [0xa9, 0x74, 0x6f, 0x6f])) found.push('Tag Software (©too)');
    if (containsBytes(rawBytes, [0xa9, 0x6d, 0x61, 0x6b]) || containsBytes(rawBytes, [0xa9, 0x6d, 0x6f, 0x64])) {
      found.push('Info Merek/Model Perangkat');
    }
    return found;
  }

  function containsBytes(haystack, needle) {
    outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
      for (let j = 0; j < needle.length; j++) {
        if (haystack[i + j] !== needle[j]) continue outer;
      }
      return true;
    }
    return false;
  }

  /* ---------------- Analyzer & Compression Risk Check ---------------- */
  function analyzeMoov(file, topBoxes, ftypBytes, moovBytes, moovTree) {
    const ftypBrand = ftypBytes.length >= 12 ? typeOf(ftypBytes, 8) : '';
    const container = ftypBrand === 'qt  ' ? 'MOV' : 'MP4';

    const moovTop = topBoxes.find(x => x.type === 'moov');
    const nonEmptyMdats = topBoxes.filter(x => x.type === 'mdat' && (x.end - (x.offset + x.header)) > 0);
    const mainMdat = nonEmptyMdats[0] || topBoxes.find(x => x.type === 'mdat');
    const fastStartInitial = !!(moovTop && mainMdat && moovTop.offset < mainMdat.offset);

    const mvhd = child(moovTree, 'mvhd');
    const mvhdInfo = mvhd ? readMvhdOrMdhd(mvhd) : { timescale: 1000, duration: 0 };
    const movieTimescale = mvhdInfo.timescale || 1000;

    // Collect existing privacy traces
    const privacyTraces = new Set();
    if (topBoxes.some(b => b.type === 'meta' || b.type === 'udta' || b.type === 'uuid')) {
      privacyTraces.add('Metadata Top-Level (XMP/UDTA)');
    }
    for (const c of moovTree.children || []) {
      if (c.type === 'udta' || c.type === 'meta') {
        privacyTraces.add('Kotak Metadata moov/' + c.type);
        for (const t of scanRawTextAtoms(c.raw)) privacyTraces.add(t);
      }
    }
    for (const tr of tracks(moovTree)) {
      for (const c of tr.children || []) {
        if (c.type === 'udta' || c.type === 'meta') {
          privacyTraces.add('Metadata Track (' + c.type + ')');
          for (const t of scanRawTextAtoms(c.raw)) privacyTraces.add(t);
        }
      }
    }

    let videoInfo = {
      found: false, width: 0, height: 0, fps: 0, bitrate: 0, durationSec: 0,
      codecKey: '', codec: '—', compressor: '',
      isHdr: false, hdrLabel: 'SDR (8-bit)', bitDepth: 8
    };
    let audioInfo = {
      found: false, codecType: '', codecLabel: 'Tidak ada audio',
      channels: 0, sampleRate: 0, isAac: false
    };

    for (const trak of tracks(moovTree)) {
      const h = handlerOf(trak);
      if (h === 'vide' && !videoInfo.found) {
        videoInfo.found = true;
        const mdia = child(trak, 'mdia');
        const mdhd = child(mdia, 'mdhd');
        let ts = 0, dur = 0;
        if (mdhd) {
          const mi = readMvhdOrMdhd(mdhd);
          ts = mi.timescale; dur = mi.duration;
          if (mi.creation || mi.mod) privacyTraces.add('Timestamp Pembuatan');
        }
        const tkhd = child(trak, 'tkhd');
        if (tkhd) {
          const ti = readTkhd(tkhd);
          if (ti.creation || ti.mod) privacyTraces.add('Timestamp Pembuatan');
        }
        const seconds = ts ? dur / ts : (mvhdInfo.timescale ? mvhdInfo.duration / mvhdInfo.timescale : 0);
        videoInfo.durationSec = seconds;

        const stbl = path(mdia, ['minf', 'stbl']);
        const stsd = child(stbl, 'stsd');
        if (stsd) {
          videoInfo.compressor = readCompressorName(stsd);
          if (videoInfo.compressor) privacyTraces.add('Encoder: "' + videoInfo.compressor + '"');

          const p = payloadStart(stsd);
          const entryOffset = p + 8;
          if (entryOffset + 86 <= stsd.raw.length) {
            const entryEnd = Math.min(entryOffset + u32(stsd.raw, entryOffset), stsd.raw.length);
            const type = typeOf(stsd.raw, entryOffset + 4);
            videoInfo.width = u16(stsd.raw, entryOffset + 32);
            videoInfo.height = u16(stsd.raw, entryOffset + 34);

            const subBoxes = parseTree(stsd.raw, entryOffset + 86, entryEnd);
            const findSub = (t) => subBoxes.find(x => x.type === t) || null;

            if (type === 'avc1' || type === 'avc3') {
              videoInfo.codecKey = 'avc';
              const c = findSub('avcC');
              if (c && c.raw.length >= 12) {
                const cs = payloadStart(c);
                const prof = AVC_PROFILES[c.raw[cs + 1]] || '';
                const lvl = (c.raw[cs + 3] / 10).toFixed(1);
                videoInfo.codec = 'H.264 ' + (prof ? prof + ' ' : '') + 'L' + lvl;
                if (c.raw[cs + 1] === 110) { videoInfo.bitDepth = 10; videoInfo.isHdr = true; videoInfo.hdrLabel = '10-bit High10'; }
              } else videoInfo.codec = 'H.264';
            } else if (type === 'hvc1' || type === 'hev1') {
              videoInfo.codecKey = 'hevc';
              const c = findSub('hvcC');
              if (c && c.raw.length >= 22) {
                const cs = payloadStart(c);
                const profId = c.raw[cs + 1] & 31;
                const prof = HEVC_PROFILES[profId] || '';
                const lvl = (c.raw[cs + 12] / 30).toFixed(1);
                videoInfo.codec = 'H.265 ' + (prof ? prof + ' ' : '') + 'L' + lvl;
                if (profId === 2) { videoInfo.bitDepth = 10; videoInfo.isHdr = true; videoInfo.hdrLabel = 'HEVC 10-bit'; }
              } else videoInfo.codec = 'H.265 / HEVC';
            } else if (type === 'av01') {
              videoInfo.codecKey = 'av1'; videoInfo.codec = 'AV1';
            } else if (type === 'vp09') {
              videoInfo.codecKey = 'vp9'; videoInfo.codec = 'VP9';
            } else {
              videoInfo.codec = type.trim();
            }

            // Color space / HDR detection (colr & Dolby Vision boxes)
            const colr = findSub('colr');
            if (colr && colr.raw.length >= 16) {
              const cs = payloadStart(colr);
              const ctype = typeOf(colr.raw, cs);
              if ((ctype === 'nclx' || ctype === 'nclc') && cs + 10 <= colr.raw.length) {
                const primaries = u16(colr.raw, cs + 4);
                const transfer = u16(colr.raw, cs + 6);
                if (transfer === 16) {
                  videoInfo.isHdr = true;
                  videoInfo.hdrLabel = 'HDR10 (PQ BT.2020)';
                } else if (transfer === 18) {
                  videoInfo.isHdr = true;
                  videoInfo.hdrLabel = 'HLG HDR';
                } else if (primaries === 9 && transfer !== 1) {
                  videoInfo.isHdr = true;
                  videoInfo.hdrLabel = 'BT.2020 Wide Color';
                }
              }
            }
            if (findSub('dvvC') || findSub('dvcC') || findSub('dovi')) {
              videoInfo.isHdr = true;
              videoInfo.hdrLabel = 'Dolby Vision HDR';
            }
          }
        }

        // Rotation swap for portrait mobile clips
        if (tkhd) {
          const p = payloadStart(tkhd);
          const mo = p + (tkhd.raw[p] === 1 ? 52 : 40);
          if (mo + 8 <= tkhd.raw.length) {
            const b = i32(tkhd.raw, mo + 4);
            if (Math.abs(b) === 0x10000) {
              const tmp = videoInfo.width;
              videoInfo.width = videoInfo.height;
              videoInfo.height = tmp;
            }
          }
        }

        const stts = child(stbl, 'stts');
        if (stts && ts) {
          const p = payloadStart(stts);
          const n = u32(stts.raw, p + 4);
          let cnt = 0, tot = 0;
          for (let i = 0; i < n && p + 16 + i * 8 <= stts.raw.length; i++) {
            const c = u32(stts.raw, p + 8 + i * 8);
            const d = u32(stts.raw, p + 12 + i * 8);
            cnt += c; tot += c * d;
          }
          if (tot) videoInfo.fps = cnt * ts / tot;
        }

        const stsz = child(stbl, 'stsz');
        if (stsz && seconds > 0) {
          const sizes = readStsz(trak);
          let sum = 0;
          for (let i = 0; i < sizes.length; i++) sum += sizes[i];
          videoInfo.bitrate = (sum * 8) / seconds;
        }
      } else if (h === 'soun' && !audioInfo.found) {
        audioInfo.found = true;
        const stsd = path(trak, ['mdia', 'minf', 'stbl', 'stsd']);
        if (stsd) {
          const p = payloadStart(stsd);
          const entryOffset = p + 8;
          if (entryOffset + 36 <= stsd.raw.length) {
            const atype = typeOf(stsd.raw, entryOffset + 4);
            audioInfo.codecType = atype;
            audioInfo.isAac = atype === 'mp4a';
            audioInfo.channels = u16(stsd.raw, entryOffset + 24);
            audioInfo.sampleRate = u16(stsd.raw, entryOffset + 32);
            if (atype === 'mp4a') audioInfo.codecLabel = 'AAC';
            else if (atype === 'alac') audioInfo.codecLabel = 'ALAC';
            else if (['lpcm', 'sowt', 'twos', 'in24', 'fl32'].includes(atype)) audioInfo.codecLabel = 'PCM';
            else if (atype === 'ac-3' || atype === 'ec-3') audioInfo.codecLabel = 'Dolby';
            else audioInfo.codecLabel = atype.trim().toUpperCase();
          }
        }
      }
    }

    if (mvhdInfo.creation || mvhdInfo.mod) privacyTraces.add('Timestamp Pembuatan');

    return {
      container,
      fileSize: file.size,
      fastStartInitial,
      movieTimescale,
      video: videoInfo,
      audio: audioInfo,
      privacyTraces: Array.from(privacyTraces)
    };
  }

  /* ---------------- Zero-Copy Patcher + Self-Verification ---------------- */
  async function processFile(file, opts) {
    opts = opts || {};
    const presetKey = opts.preset || 'clean';
    const patchAudioTail = opts.patchAudioTail !== false;
    const customTag = String(opts.customTag || '').trim();

    if (!file || !file.size) throw new Error('File video kosong.');

    const topBoxes = await scanTopLevelBoxes(file);
    if (topBoxes.some(x => x.type === 'moof' || x.type === 'sidx' || x.type === 'mfra')) {
      throw new Error('Fragmented MP4 (hasil stream/dash) belum didukung.');
    }

    const ftypTop = topBoxes.find(x => x.type === 'ftyp');
    const moovTop = topBoxes.find(x => x.type === 'moov');
    const nonEmptyMdats = topBoxes.filter(x => x.type === 'mdat' && (x.end - (x.offset + x.header)) > 0);
    if (!ftypTop || !moovTop || nonEmptyMdats.length !== 1) {
      throw new Error('Membutuhkan struktur MP4/MOV standar (ftyp, moov, dan 1 mdat aktif).');
    }

    const mdat = nonEmptyMdats[0];
    const mdatContentStart = mdat.offset + mdat.header;
    const mdatPayloadLength = mdat.end - mdatContentStart;

    const ftypBytes = new Uint8Array(await file.slice(ftypTop.offset, ftypTop.end).arrayBuffer());
    const moovBytesOrig = new Uint8Array(await file.slice(moovTop.offset, moovTop.end).arrayBuffer());

    const moovOrigTree = {
      type: 'moov',
      raw: moovBytesOrig,
      children: parseTree(moovBytesOrig, moovTop.header, moovBytesOrig.length)
    };

    const meta = analyzeMoov(file, topBoxes, ftypBytes, moovBytesOrig, moovOrigTree);
    if (!meta.video.found) throw new Error('Track video tidak ditemukan di dalam file.');

    // Clone moov tree in RAM (only a few KB/MB)
    const outMoov = cloneTree(moovOrigTree);
    const stats = { timestampsCleared: 0 };

    // 1. Strip old udta/meta inside moov and inside every track
    outMoov.children = outMoov.children.filter(c => c.type !== 'meta' && c.type !== 'udta');
    for (const tr of tracks(outMoov)) {
      if (tr.children) tr.children = tr.children.filter(c => c.type !== 'meta' && c.type !== 'udta');
    }

    // 2. Zero timestamps
    zeroTimestamps(outMoov, stats);

    // 3. Apply Identity Preset (compressorname + udta/meta/ilst)
    let appliedIdentity = 'Pure Clean (Tanpa Tag)';
    let compressorToWrite = '';
    let udtaTags = null;

    if (presetKey === 'custom') {
      if (customTag) {
        compressorToWrite = customTag;
        udtaTags = { too: customTag };
        appliedIdentity = 'Custom: "' + customTag + '"';
      }
    } else if (IDENTITY_PRESETS[presetKey] && presetKey !== 'clean') {
      const p = IDENTITY_PRESETS[presetKey];
      compressorToWrite = p.compressor || '';
      udtaTags = p.tags;
      appliedIdentity = p.tags.too || p.compressor || presetKey;
    }

    writeCompressorName(outMoov, compressorToWrite);
    if (udtaTags) {
      const udtaBox = makeUdtaBox(udtaTags);
      if (udtaBox) outMoov.children.push({ type: 'udta', raw: udtaBox, children: null });
    }

    // 4. Rescale movie timescale to 1000
    const oldTimescale = rescaleMovieTimescale(outMoov, 1000);

    // 5. Compute chunk offset adjustment (2-pass, zero-copy safe even near 4GB)
    const freeBytes = box('free', new Uint8Array(0));
    const mdatHeader = mdatPayloadLength + 8 <= 0xffffffff
      ? (() => { const h = new Uint8Array(8); wU32(h, 0, 8 + mdatPayloadLength); setType(h, 4, 'mdat'); return h; })()
      : (() => { const h = new Uint8Array(16); wU32(h, 0, 1); setType(h, 4, 'mdat'); wU64(h, 8, 16 + mdatPayloadLength); return h; })();

    const allTracks = tracks(outMoov);
    const origOffsetsList = allTracks.map(t => readChunkOffsets(t));
    // Pre-determine 64-bit requirement before Pass 1 so moov size stays identical in Pass 2
    const force64Flags = origOffsetsList.map(co => {
      if (!co) return false;
      return co.is64 || (file.size + 65536 > 0xffffffff);
    });

    // Pass 1: placeholder offsets
    allTracks.forEach((t, i) => {
      const co = origOffsetsList[i];
      if (!co) return;
      setChunkOffsets(t, co.offsets.map(() => 0), force64Flags[i]);
    });
    const moovPlaceholder = serialize(outMoov);

    const newMediaStart = ftypBytes.length + moovPlaceholder.length + freeBytes.length + mdatHeader.length;
    const shift = newMediaStart - mdatContentStart;

    // Pass 2: real shifted offsets
    allTracks.forEach((t, i) => {
      const co = origOffsetsList[i];
      if (!co) return;
      const shifted = co.offsets.map(v => v + shift);
      setChunkOffsets(t, shifted, force64Flags[i]);
    });
    const moovBytesFinal = serialize(outMoov);
    if (moovBytesFinal.length !== moovPlaceholder.length) {
      throw new Error('Ukuran moov berubah saat finalisasi offset.');
    }

    // 6. Zero-Copy mdat assembly (slicing around ONLY the last 4 AAC audio samples if enabled)
    const mdatParts = [];
    let audioTailPatched = 0;
    let audioSkipReason = '';

    const audioTrakOrig = tracks(moovOrigTree).find(t => handlerOf(t) === 'soun');
    if (audioTrakOrig && patchAudioTail) {
      if (meta.audio.isAac) {
        const spans = getSampleSpans(audioTrakOrig);
        const n = Math.min(AUDIO_TAIL_SAMPLE_COUNT, spans.length);
        const tailSpans = spans.slice(spans.length - n)
          .filter(([pos, len]) => len > 0 && pos >= mdatContentStart && pos + len <= mdat.end)
          .sort((a, b) => a[0] - b[0]);

        let cursor = mdatContentStart;
        for (const [sampleStart, sampleSize] of tailSpans) {
          if (sampleStart < cursor) {
            throw new Error('Layout sampel audio tumpang tindih; patch ekor dibatalkan demi keamanan.');
          }
          if (sampleStart > cursor) {
            mdatParts.push(file.slice(cursor, sampleStart));
          }
          const filler = new Uint8Array(sampleSize);
          const copyLen = Math.min(sampleSize, AUDIO_TAIL_FILLER.length);
          filler.set(AUDIO_TAIL_FILLER.subarray(0, copyLen), 0);
          mdatParts.push(filler);
          cursor = sampleStart + sampleSize;
          audioTailPatched++;
        }
        if (cursor < mdat.end) {
          mdatParts.push(file.slice(cursor, mdat.end));
        }
      } else {
        audioSkipReason = 'Audio bukan AAC (' + meta.audio.codecLabel + '), dilewati agar suara aman';
        mdatParts.push(file.slice(mdatContentStart, mdat.end));
      }
    } else {
      mdatParts.push(file.slice(mdatContentStart, mdat.end));
    }

    const outputBlob = new Blob(
      [ftypBytes, moovBytesFinal, freeBytes, mdatHeader, ...mdatParts],
      { type: meta.container === 'MOV' ? 'video/quicktime' : 'video/mp4' }
    );

    // 7. Lightweight spot-check verification of video samples in outputBlob
    const verified = await verifyVideoSpotCheck(file, moovOrigTree, outputBlob);

    return {
      blob: outputBlob,
      meta,
      report: {
        fastStartBefore: meta.fastStartInitial,
        fastStartAfter: true,
        oldTimescale,
        newTimescale: 1000,
        privacyRemoved: meta.privacyTraces,
        timestampsCleared: stats.timestampsCleared,
        appliedIdentity,
        audioTailPatched,
        audioSkipReason,
        videoUntouchedVerified: verified,
        sizeBefore: file.size,
        sizeAfter: outputBlob.size
      }
    };
  }

  async function verifyVideoSpotCheck(origFile, origMoovTree, outputBlob) {
    try {
      const outBoxes = await scanTopLevelBoxes(outputBlob);
      const outMoovTop = outBoxes.find(b => b.type === 'moov');
      const outMdatTop = outBoxes.find(b => b.type === 'mdat');
      if (!outMoovTop || !outMdatTop || outMoovTop.offset >= outMdatTop.offset) return false;

      const outMoovBytes = new Uint8Array(await outputBlob.slice(outMoovTop.offset, outMoovTop.end).arrayBuffer());
      const outMoovTree = {
        type: 'moov',
        raw: outMoovBytes,
        children: parseTree(outMoovBytes, outMoovTop.header, outMoovBytes.length)
      };

      const vOrig = tracks(origMoovTree).find(t => handlerOf(t) === 'vide');
      const vOut = tracks(outMoovTree).find(t => handlerOf(t) === 'vide');
      if (!vOrig || !vOut) return false;

      const spansA = getSampleSpans(vOrig);
      const spansB = getSampleSpans(vOut);
      if (!spansA.length || spansA.length !== spansB.length) return false;

      // Check first, middle, and last video frame byte-for-byte
      const checkIndices = Array.from(new Set([0, Math.floor(spansA.length / 2), spansA.length - 1]));
      for (const idx of checkIndices) {
        const [posA, lenA] = spansA[idx];
        const [posB, lenB] = spansB[idx];
        if (lenA !== lenB) return false;
        const bufA = new Uint8Array(await origFile.slice(posA, posA + lenA).arrayBuffer());
        const bufB = new Uint8Array(await outputBlob.slice(posB, posB + lenB).arrayBuffer());
        for (let i = 0; i < bufA.length; i++) {
          if (bufA[i] !== bufB[i]) return false;
        }
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  /* ---------------- Formatting & Risk Assessment ---------------- */
  const fmt = {
    size(n) {
      const u = ['B', 'KB', 'MB', 'GB'];
      let i = 0, x = n || 0;
      while (x >= 1024 && i < 3) { x /= 1024; i++; }
      return x.toFixed(i ? 1 : 0) + ' ' + u[i];
    },
    res(v) { return v && v.width ? v.width + '×' + v.height : '—'; },
    fps(v) { return v && v.fps ? String(Math.round(v.fps * 100) / 100) : '—'; },
    bitrate(v) {
      if (!v || !v.bitrate) return '—';
      return v.bitrate >= 1e6 ? (v.bitrate / 1e6).toFixed(1) + ' Mbps' : Math.round(v.bitrate / 1e3) + ' kbps';
    },
    duration(sec) {
      if (!sec || !Number.isFinite(sec)) return '—';
      const s = Math.round(sec);
      const m = Math.floor(s / 60);
      const r = s % 60;
      return m > 0 ? m + 'm ' + r + 's' : r + 's';
    }
  };

  function assessCompressionRisk(meta, lang) {
    const isId = lang === 'id';
    const v = meta.video;
    const risks = [];

    // 1. Bitrate check
    const mbps = v.bitrate / 1e6;
    if (mbps > 35) {
      risks.push({
        level: 'warn',
        text: isId
          ? 'Bitrate sangat tinggi (' + mbps.toFixed(1) + ' Mbps). Server sosmed kemungkinan besar tetap menekan ulang agar hemat bandwidth.'
          : 'Very high bitrate (' + mbps.toFixed(1) + ' Mbps). Platform servers will likely re-encode aggressively.'
      });
    } else if (mbps > 0 && mbps < 3 && Math.max(v.width, v.height) >= 1080) {
      risks.push({
        level: 'warn',
        text: isId
          ? 'Bitrate rendah (' + mbps.toFixed(1) + ' Mbps) untuk resolusi ' + v.width + '×' + v.height + '. Video sumber memang sudah terkompresi tipis.'
          : 'Low bitrate (' + mbps.toFixed(1) + ' Mbps) for ' + v.width + '×' + v.height + '. Source video is already lightly compressed.'
      });
    } else if (mbps > 0) {
      risks.push({
        level: 'ok',
        text: isId
          ? 'Bitrate sehat (' + mbps.toFixed(1) + ' Mbps) — ideal untuk mempertahankan ketajaman gambar.'
          : 'Healthy bitrate (' + mbps.toFixed(1) + ' Mbps) — ideal for preserving detail.'
      });
    }

    // 2. HDR / 10-bit check
    if (v.isHdr) {
      risks.push({
        level: 'warn',
        text: isId
          ? 'Terdeteksi ' + v.hdrLabel + '. Video HDR rawan berubah warna (pudar/terlalu silau) saat dikonversi ke SDR oleh server.'
          : 'Detected ' + v.hdrLabel + '. HDR videos risk color/brightness shifting when converted to SDR by servers.'
      });
    } else {
      risks.push({
        level: 'ok',
        text: isId
          ? 'Profil warna SDR 8-bit aman — konsisten di hampir semua HP penonton.'
          : 'Standard 8-bit SDR color profile — renders consistently across devices.'
      });
    }

    // 3. Resolution & Aspect Ratio
    if (v.width > 0 && v.height > 0) {
      const maxDim = Math.max(v.width, v.height);
      const isPortrait = v.height >= v.width;
      if (maxDim > 2160) {
        risks.push({
          level: 'warn',
          text: isId
            ? 'Resolusi di atas 4K (' + v.width + '×' + v.height + ') — pasti di-downscale paksa oleh platform.'
            : 'Resolution above 4K (' + v.width + '×' + v.height + ') — will be downscaled by platforms.'
        });
      } else if (!isPortrait) {
        risks.push({
          level: 'info',
          text: isId
            ? 'Orientasi Landscape (' + v.width + '×' + v.height + '). Cocok untuk YouTube/desktop; di TikTok/Reels akan tampil dengan area hitam atas-bawah.'
            : 'Landscape orientation (' + v.width + '×' + v.height + '). Good for horizontal feeds; vertical feeds will letterbox it.'
        });
      } else {
        risks.push({
          level: 'ok',
          text: isId
            ? 'Resolusi vertikal (' + v.width + '×' + v.height + ', ' + fmt.fps(v) + ' fps) siap unggah.'
            : 'Vertical resolution (' + v.width + '×' + v.height + ', ' + fmt.fps(v) + ' fps) ready to upload.'
        });
      }
    }

    // 4. Initial FastStart state
    if (!meta.fastStartInitial) {
      risks.push({
        level: 'info',
        text: isId
          ? 'Struktur awal belum FastStart (moov di belakang) — sudah diperbaiki & dipindah ke depan.'
          : 'Source was not FastStart (moov at tail) — fixed and moved to the front.'
      });
    } else {
      risks.push({
        level: 'ok',
        text: isId
          ? 'Struktur awal sudah FastStart — kini dibersihkan & diseragamkan.'
          : 'Source already had FastStart layout — cleaned and normalized.'
      });
    }

    return risks;
  }

  global.Mp4Optimizer = {
    IDENTITY_PRESETS,
    processFile,
    assessCompressionRisk,
    fmt
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);