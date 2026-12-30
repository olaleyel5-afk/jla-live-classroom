import React, { useState, useEffect, useRef, useCallback } from "react";
import { safeGet, safeSet, safeSetRetry, safeDelete, safeList } from "./lib/storage.js";
import { WelcomeScreen, FarewellScreen } from "./Welcome.jsx";
import { TeacherClasswork, PupilClasswork, Panel } from "./Classwork.jsx";
import { LOGO_ICON } from "./logo.js";

/* ============================================================
   JLA LIVE CLASSROOM
   Teacher builds a lesson live; pupils watch it unfold in real
   time — slides, whiteboard, worksheets — plus hand-raise and
   floating reactions. Video/audio handled externally (Zoom/Meet)
   via an optional link the teacher can attach to the class.
   ============================================================ */

const COLORS = {
  ink: "#0F1F4A",        // JLA navy — primary chrome
  inkDeep: "#071026",
  gold: "#C9A227",       // JLA gold — signature accent
  goldLight: "#D9BE6C",
  sky: "#4B6491",        // muted slate-blue accent (was bright cyan)
  coral: "#9B5A46",      // muted terracotta warmth (was bright coral)
  grass: "#5B7F63",      // muted sage for positive/live states
  paper: "#F6F1E3",      // board / paper background
  cream: "#FFFCF6",
  line: "#E4DEC9",       // hairline borders on paper surfaces
};

const AVATARS = ["🦁", "🐯", "🐨", "🦊", "🐼", "🐰", "🐸", "🦄", "🐵", "🐶", "🐱", "🦉"];
const REACTIONS = ["👍", "❤️", "🙌", "😂", "🌟"];
const SUBJECTS = [
  { id: "maths", label: "Maths", emoji: "🔢", color: COLORS.sky },
  { id: "english", label: "English", emoji: "📚", color: COLORS.coral },
  { id: "science", label: "Science", emoji: "🔬", color: COLORS.grass },
];

const genCode = () => String(Math.floor(1000 + Math.random() * 9000));
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function resizeImageFile(file, maxWidth = 1000, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function resizeDataUrl(dataUrl, maxWidth = 900, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxWidth / img.width);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, img.width * scale);
      canvas.height = Math.max(1, img.height * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

function bytesToDataUrl(bytes, mime) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function mimeFromExt(name) {
  const ext = (name.split(".").pop() || "").toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "gif") return "image/gif";
  if (ext === "bmp") return "image/bmp";
  if (ext === "webp") return "image/webp";
  return "image/png";
}

/* ---- minimal dependency-free ZIP reader (for reading .pptx files) ---- */
/* ---- pure-JS DEFLATE decoder (used when the browser has no built-in DecompressionStream) ---- */
const INF_LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const INF_LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const INF_DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const INF_DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const INF_CLORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function infBuild(lengths, n) {
  const count = new Uint16Array(16);
  const symbol = new Uint16Array(n);
  for (let i = 0; i < n; i++) count[lengths[i]]++;
  count[0] = 0;
  const offs = new Uint16Array(16);
  for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + count[i - 1];
  for (let i = 0; i < n; i++) if (lengths[i]) symbol[offs[lengths[i]]++] = i;
  return { count, symbol };
}

function inflateFallback(src) {
  let pos = 0;
  let bitBuf = 0;
  let bitCnt = 0;
  let out = new Uint8Array(Math.max(src.length * 4, 4096));
  let outLen = 0;

  const ensure = (n) => {
    if (outLen + n > out.length) {
      let size = out.length * 2;
      while (size < outLen + n) size *= 2;
      const bigger = new Uint8Array(size);
      bigger.set(out.subarray(0, outLen));
      out = bigger;
    }
  };
  const bits = (n) => {
    while (bitCnt < n) {
      if (pos >= src.length) throw new Error("The file looks damaged (unexpected end of data).");
      bitBuf |= src[pos++] << bitCnt;
      bitCnt += 8;
    }
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCnt -= n;
    return v;
  };
  const decode = (h) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const c = h.count[len];
      if (code - c < first) return h.symbol[index + (code - first)];
      index += c;
      first += c;
      first <<= 1;
      code <<= 1;
    }
    throw new Error("The file looks damaged (bad compressed data).");
  };
  const codes = (lencode, distcode) => {
    for (;;) {
      let sym = decode(lencode);
      if (sym < 256) {
        ensure(1);
        out[outLen++] = sym;
      } else if (sym === 256) {
        return;
      } else {
        sym -= 257;
        if (sym >= 29) throw new Error("The file looks damaged (bad length code).");
        const len = INF_LBASE[sym] + bits(INF_LEXT[sym]);
        const ds = decode(distcode);
        if (ds >= 30) throw new Error("The file looks damaged (bad distance code).");
        const dist = INF_DBASE[ds] + bits(INF_DEXT[ds]);
        if (dist > outLen) throw new Error("The file looks damaged (bad distance).");
        ensure(len);
        for (let i = 0; i < len; i++) {
          out[outLen] = out[outLen - dist];
          outLen++;
        }
      }
    }
  };

  let fixedLen = null;
  let fixedDist = null;
  let last;
  do {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0;
      bitCnt = 0;
      if (pos + 4 > src.length) throw new Error("The file looks damaged (bad block).");
      const len = src[pos] | (src[pos + 1] << 8);
      pos += 4;
      if (pos + len > src.length) throw new Error("The file looks damaged (short block).");
      ensure(len);
      out.set(src.subarray(pos, pos + len), outLen);
      outLen += len;
      pos += len;
    } else if (type === 1) {
      if (!fixedLen) {
        const l = new Uint8Array(288);
        for (let i = 0; i < 144; i++) l[i] = 8;
        for (let i = 144; i < 256; i++) l[i] = 9;
        for (let i = 256; i < 280; i++) l[i] = 7;
        for (let i = 280; i < 288; i++) l[i] = 8;
        fixedLen = infBuild(l, 288);
        const d = new Uint8Array(30).fill(5);
        fixedDist = infBuild(d, 30);
      }
      codes(fixedLen, fixedDist);
    } else if (type === 2) {
      const nlen = bits(5) + 257;
      const ndist = bits(5) + 1;
      const ncode = bits(4) + 4;
      const cl = new Uint8Array(19);
      for (let i = 0; i < ncode; i++) cl[INF_CLORDER[i]] = bits(3);
      const clHuff = infBuild(cl, 19);
      const lengths = new Uint8Array(nlen + ndist);
      let i = 0;
      while (i < nlen + ndist) {
        const sym = decode(clHuff);
        if (sym < 16) {
          lengths[i++] = sym;
        } else {
          let prev = 0;
          let rep;
          if (sym === 16) {
            if (i === 0) throw new Error("The file looks damaged (bad lengths).");
            prev = lengths[i - 1];
            rep = 3 + bits(2);
          } else if (sym === 17) {
            rep = 3 + bits(3);
          } else {
            rep = 11 + bits(7);
          }
          if (i + rep > nlen + ndist) throw new Error("The file looks damaged (too many lengths).");
          while (rep--) lengths[i++] = prev;
        }
      }
      codes(infBuild(lengths.subarray(0, nlen), nlen), infBuild(lengths.subarray(nlen), ndist));
    } else {
      throw new Error("The file looks damaged (bad block type).");
    }
  } while (!last);

  return out.slice(0, outLen);
}

async function inflateRaw(bytes) {
  // use the browser's built-in decompressor when it has one; otherwise (older phones) use our own
  if (typeof DecompressionStream !== "undefined") {
    try {
      const ds = new DecompressionStream("deflate-raw");
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      const buf = await new Response(stream).arrayBuffer();
      return new Uint8Array(buf);
    } catch {
      /* fall through to the built-in decoder below */
    }
  }
  return inflateFallback(bytes);
}

async function unzip(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const bytes = new Uint8Array(arrayBuffer);
  const len = bytes.length;

  let eocdOffset = -1;
  for (let i = len - 22; i >= Math.max(0, len - 22 - 65536); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) throw new Error("That file isn't a PowerPoint (.pptx) file, or it is damaged.");

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  const files = new Map();
  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    const sig = view.getUint32(ptr, true);
    if (sig !== 0x02014b50) throw new Error("That PowerPoint file looks damaged.");
    const compMethod = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);
    const nameBytes = bytes.subarray(ptr + 46, ptr + 46 + nameLen);
    const name = new TextDecoder().decode(nameBytes);

    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const compData = bytes.subarray(dataStart, dataStart + compSize);

    let data;
    if (compMethod === 0) data = compData;
    else if (compMethod === 8) data = await inflateRaw(compData);
    else data = null; // unsupported method — skip

    if (data && !name.endsWith("/")) files.set(name, data);
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const NS = {
  a: "http://schemas.openxmlformats.org/drawingml/2006/main",
  p: "http://schemas.openxmlformats.org/presentationml/2006/main",
  r: "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
  rel: "http://schemas.openxmlformats.org/package/2006/relationships",
};

function parseXml(text) {
  return new DOMParser().parseFromString(text, "application/xml");
}

// resolves a path found inside the file (relative like "slides/slide1.xml" or absolute like "/ppt/slides/slide1.xml")
function resolveZipPath(baseDir, target) {
  if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) return "";
  let p = new URL(target, `https://x${baseDir}`).pathname.replace(/^\//, "");
  try {
    p = decodeURIComponent(p);
  } catch {
    /* keep as is */
  }
  return p;
}

/** Parses a .pptx ArrayBuffer into { slides: [{ title, body, imageBytes, imageMime }], skipped: [slide numbers] } */
async function parsePptx(arrayBuffer, onProgress) {
  const files = await unzip(arrayBuffer);
  const lower = new Map();
  for (const k of files.keys()) lower.set(k.toLowerCase(), k);
  const getFile = (path) => files.get(path) || (lower.has(path.toLowerCase()) ? files.get(lower.get(path.toLowerCase())) : undefined);
  const dec = new TextDecoder();
  const readXml = (name) => {
    const bytes = getFile(name);
    return bytes ? parseXml(dec.decode(bytes)) : null;
  };

  const presDoc = readXml("ppt/presentation.xml");
  if (!presDoc) throw new Error("This doesn't look like a PowerPoint presentation (no slides section found).");
  const presRelsDoc = readXml("ppt/_rels/presentation.xml.rels");

  // slide order as PowerPoint lists it
  let slidePaths = [];
  if (presRelsDoc) {
    const relMap = {};
    for (const rel of presRelsDoc.getElementsByTagNameNS(NS.rel, "Relationship")) {
      relMap[rel.getAttribute("Id")] = rel.getAttribute("Target");
    }
    const sldIds = [...presDoc.getElementsByTagNameNS(NS.p, "sldId")].map((el) => el.getAttributeNS(NS.r, "id"));
    slidePaths = sldIds.map((id) => resolveZipPath("/ppt/", relMap[id])).filter(Boolean);
  }
  // fallback: if the list is missing or unreadable, use slide1, slide2, … in number order
  if (slidePaths.length === 0 || slidePaths.every((p) => !getFile(p))) {
    slidePaths = [...files.keys()]
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => parseInt(a.match(/(\d+)\.xml$/i)[1], 10) - parseInt(b.match(/(\d+)\.xml$/i)[1], 10));
  }
  if (slidePaths.length === 0) throw new Error("No slides were found in this file. Is it an empty presentation?");

  const slides = [];
  const skipped = [];
  for (let i = 0; i < slidePaths.length; i++) {
    if (onProgress) onProgress(i + 1, slidePaths.length);
    try {
      const slidePath = slidePaths[i];
      const slideDoc = readXml(slidePath);
      if (!slideDoc) throw new Error("missing slide");

      // extract text, grouped by paragraph
      const paragraphs = [];
      for (const p of slideDoc.getElementsByTagNameNS(NS.a, "p")) {
        const runs = [...p.getElementsByTagNameNS(NS.a, "t")].map((t) => t.textContent).join("");
        if (runs.trim()) paragraphs.push(runs.trim());
      }
      const title = paragraphs[0] || `Slide ${i + 1}`;
      const body = paragraphs.slice(1).join("\n");

      // find the first embedded picture this slide uses (png / jpeg / gif only)
      const slideDir = "/" + slidePath.split("/").slice(0, -1).join("/") + "/";
      const slideName = slidePath.split("/").pop();
      let imageBytes = null;
      let imageMime = null;
      const relsDoc = readXml(`${slideDir.slice(1)}_rels/${slideName}.rels`);
      if (relsDoc) {
        for (const rel of relsDoc.getElementsByTagNameNS(NS.rel, "Relationship")) {
          const type = rel.getAttribute("Type") || "";
          if (!type.endsWith("/image")) continue;
          const mediaPath = resolveZipPath(slideDir, rel.getAttribute("Target"));
          if (!/\.(png|jpe?g|gif|bmp|webp)$/i.test(mediaPath)) continue; // skip vector/odd formats the browser can't draw
          const bytes = mediaPath ? getFile(mediaPath) : null;
          if (bytes) {
            imageBytes = bytes;
            imageMime = mimeFromExt(mediaPath);
            break;
          }
        }
      }
      slides.push({ title, body, imageBytes, imageMime });
    } catch {
      skipped.push(i + 1);
    }
  }
  if (slides.length === 0) throw new Error(`Found ${slidePaths.length} slide${slidePaths.length === 1 ? "" : "s"} in the file but couldn't read any of them.`);
  return { slides, skipped };
}

function pupilJoinLink(code) {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}?role=pupil&code=${code}`;
}

function teacherLoginLink() {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}?role=teacher`;
}

function classworkPortalLink(code) {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}?role=classwork${code ? `&code=${code}` : ""}`;
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

function playDing() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.36);
  } catch {
    /* ignore */
  }
}

/* ---------- Pupil identity (stable across visits) ---------- */

// Same name in the same class always maps to the same pupil record,
// so a returning pupil finds their earlier classwork and grades.
function pupilIdFor(name) {
  const norm = name.trim().toLowerCase().replace(/\s+/g, " ");
  return "p" + Array.from(norm).map((c) => c.codePointAt(0).toString(36)).join("-");
}

async function pupilEnter({ code, name, pin, avatar, mode = "join" }) {
  const metaRaw = await safeGet(`class:${code}:meta`, true);
  if (!metaRaw) return { error: "Hmm, we can't find that class. Check the code with your teacher." };
  if (mode === "join" && isOver(JSON.parse(metaRaw), Date.now())) {
    return { error: "This class has ended. To do or hand in your classwork, go back and tap \"My Classwork\"." };
  }
  const id = pupilIdFor(name);
  const key = `class:${code}:pupil:${id}`;
  const existing = await safeGet(key, true);
  if (existing) {
    const rec = JSON.parse(existing);
    if ((rec.pin || "") !== pin) return { error: "That PIN doesn't match this name. Try again, or ask your teacher to reset it." };
    return { session: { code, pupilId: id, name: rec.name, avatar: rec.avatar || avatar, pin, joinedAt: rec.joinedAt } };
  }
  const rec = { id, name: name.trim(), avatar, pin, handRaised: false, joinedAt: Date.now() };
  const ok = await safeSetRetry(key, JSON.stringify(rec), true);
  if (!ok) return { error: "Couldn't join — check your connection and try again." };
  return { session: { code, pupilId: id, name: rec.name, avatar, pin, joinedAt: rec.joinedAt } };
}

function normalizeUrl(raw) {
  const v = (raw || "").trim();
  if (!v) return "";
  const withProto = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withProto);
    return u.hostname.includes(".") ? u.toString() : null;
  } catch {
    return null;
  }
}

/* ---------- Scheduling helpers ---------- */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function fmtTime(d) {
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}

// "Today, 9:00 AM" / "Tomorrow, 9:00 AM" / "Mon 21 Dec, 9:00 AM"
function fmtWhen(ts) {
  const d = new Date(ts);
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 86400000);
  if (d.toDateString() === now.toDateString()) return `Today, ${fmtTime(d)}`;
  if (d.toDateString() === tomorrow.toDateString()) return `Tomorrow, ${fmtTime(d)}`;
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}, ${fmtTime(d)}`;
}

// always the full date (for invitations that will be read later)
function fmtAbsolute(ts) {
  const d = new Date(ts);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${fmtTime(d)}`;
}

function fmtCountdown(ms) {
  if (ms <= 0) return "now";
  const m = Math.floor(ms / 60000);
  if (m < 1) return "less than a minute";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ${m % 60} min`;
  const d = Math.floor(h / 24);
  return `${d} day${d > 1 ? "s" : ""} ${h % 24} h`;
}

function toLocalInputValue(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function parseLocalInput(v) {
  if (!v) return null;
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? null : t;
}

// default: the next full hour after one hour from now
function defaultStartValue() {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  return toLocalInputValue(d.getTime());
}

// a message the teacher can paste into WhatsApp / SMS
function inviteText(m) {
  const subj = SUBJECTS.find((s) => s.id === m.subject);
  return (
    `📚 Joyful Learning Academy\n` +
    `${subj ? subj.label + " — " : ""}${m.title}\n` +
    (m.startsAt ? `🗓 ${fmtAbsolute(m.startsAt)}\n` : "") +
    `\nJoin here: ${pupilJoinLink(m.code)}\nClass code: ${m.code}\n` +
    `\nAfter class, open "My Classwork" on the same site to do and hand in your classwork.`
  );
}

function useNow(ms = 30000) {
  const [n, setN] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setN(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return n;
}

// remove every record that belongs to one class (used when a scheduled lesson is cancelled)
async function deleteClassData(code) {
  const keys = await safeList(`class:${code}:`, true);
  await Promise.all(keys.map((k) => safeDelete(k, true)));
}

/* ---------- Class lifecycle & summaries ---------- */

const HOUR_MS = 3600000;

// A class that was never ended is treated as over after a while, so old classes can't be joined forever.
function isStale(meta, now = Date.now()) {
  if (!meta || meta.status === "ended") return false;
  if (meta.startsAt) return now > meta.startsAt + Math.max(meta.durationMin || 45, 60) * 60000 + 3 * HOUR_MS;
  return now > (meta.liveStartedAt || meta.createdAt || now) + 12 * HOUR_MS;
}

function isOver(meta, now = Date.now()) {
  return !!meta && (meta.status === "ended" || isStale(meta, now));
}

function fmtDuration(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

async function buildSummary(code, meta, extra = {}) {
  const pkeys = await safeList(`class:${code}:pupil:`, true);
  const pupils = (await Promise.all(pkeys.map((k) => safeGet(k, true))))
    .filter(Boolean)
    .map((v) => {
      const p = JSON.parse(v);
      return { name: p.name, avatar: p.avatar, joinedAt: p.joinedAt };
    })
    .sort((a, b) => a.joinedAt - b.joinedAt);
  const braw = await safeGet(`class:${code}:board`, true);
  const board = braw ? JSON.parse(braw) : null;
  const sraw = await safeGet(`class:${code}:stats`, true);
  const stats = sraw ? JSON.parse(sraw) : {};
  const held = !!meta.liveStartedAt;
  const endedAt = extra.endedAt || (extra.auto && held ? meta.liveStartedAt + (meta.durationMin || 45) * 60000 : Date.now());
  return {
    code,
    title: meta.title,
    subject: meta.subject,
    teacherName: meta.teacherName,
    scheduledFor: meta.startsAt || null,
    startedAt: meta.liveStartedAt || null,
    endedAt,
    held,
    autoEnded: !!extra.auto,
    durationMs: held ? Math.max(0, endedAt - meta.liveStartedAt) : 0,
    pupils,
    slidesCount: board?.slides?.length ?? 0,
    reactions: stats.reactions || 0,
    handsRaised: stats.hands || 0,
  };
}

// Ends a class: writes its summary and marks it ended.
async function finalizeClass(code, meta, extra = {}) {
  const summary = await buildSummary(code, meta, extra);
  await safeSetRetry(`class:${code}:summary`, JSON.stringify(summary), true);
  await safeSetRetry(`class:${code}:meta`, JSON.stringify({ ...meta, status: "ended", endedAt: summary.endedAt }), true);
  return summary;
}

function summaryText(s, work) {
  const subj = SUBJECTS.find((x) => x.id === s.subject);
  const lines = [
    `📊 Class summary — Joyful Learning Academy`,
    `${subj ? subj.label + " — " : ""}${s.title}`,
    s.teacherName ? `Teacher: ${s.teacherName}` : null,
    s.held ? `Date: ${fmtAbsolute(s.startedAt)}` : `Scheduled: ${s.scheduledFor ? fmtAbsolute(s.scheduledFor) : "—"} (class was not held)`,
    s.held ? `Length: ${fmtDuration(s.durationMs)}${s.autoEnded ? " (approx. — class was not ended manually)" : ""}` : null,
    `Pupils joined: ${s.pupils.length}${s.pupils.length ? " — " + s.pupils.map((p) => p.name).join(", ") : ""}`,
    `Slides prepared: ${s.slidesCount}`,
    `Hands raised: ${s.handsRaised} · Reactions: ${s.reactions}`,
  ].filter(Boolean);
  if (work && work.length) {
    lines.push("", "Classwork:");
    work.forEach((w) => lines.push(`• ${w.title}: ${w.submitted} submitted, ${w.graded} graded${w.avg !== null ? `, average ${w.avg}/100` : ""}`));
  }
  return lines.join("\n");
}

/* ---------- Shared decorative bits ---------- */

function FloatingShapes({ variant = "gold" }) {
  const orbs = Array.from({ length: 4 });
  const hue = variant === "gold" ? COLORS.gold : COLORS.sky;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {orbs.map((_, i) => {
        const left = [8, 62, 30, 78][i];
        const top = [10, 18, 60, 55][i];
        const size = [280, 220, 240, 200][i];
        const dur = 22 + i * 6;
        const delay = i * 2.5;
        return (
          <div
            key={i}
            className="jla-orb"
            style={{
              left: `${left}%`,
              top: `${top}%`,
              width: size,
              height: size,
              background: `radial-gradient(circle, ${hue}55 0%, ${hue}00 72%)`,
              animationDuration: `${dur}s`,
              animationDelay: `${delay}s`,
            }}
          />
        );
      })}
    </div>
  );
}

function Mascot({ size = 56 }) {
  return (
    <div
      className="jla-mark-float"
      style={{
        width: size,
        height: size,
        borderRadius: 9999,
        background: COLORS.cream,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: size * 0.16,
        boxShadow: "0 6px 16px rgba(0,0,0,0.18)",
      }}
      aria-hidden
    >
      <img src={LOGO_ICON} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
    </div>
  );
}

function Logo({ dark }) {
  return (
    <div className="flex items-center gap-2">
      <div
        className="flex items-center justify-center rounded-xl"
        style={{
          width: 36,
          height: 36,
          background: COLORS.cream,
          padding: 5,
        }}
      >
        <img src={LOGO_ICON} alt="JLA" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
      </div>
      <div style={{ lineHeight: 1.05 }}>
        <div
          className="font-extrabold tracking-tight"
          style={{ color: dark ? COLORS.cream : COLORS.ink, fontFamily: "Fraunces, serif", fontSize: 15 }}
        >
          Joyful Learning Academy
        </div>
        <div className="flex items-center" style={{ gap: 5, color: dark ? COLORS.goldLight : COLORS.gold, fontSize: 10, letterSpacing: 1.2, fontWeight: 700 }}>
          {["LEARN", "GROW", "THRIVE", "EXCEL"].map((w, i) => (
            <React.Fragment key={w}>
              {i > 0 && <span style={{ opacity: 0.5, fontSize: 8 }}>●</span>}
              <span>{w}</span>
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

const VALUE_ICONS = {
  learn: (
    <path d="M4 6c2-1 5-1 8 1 3-2 6-2 8-1v12c-2-1-5-1-8 1-3-2-6-2-8-1V6z" />
  ),
  grow: (
    <path d="M12 21V10m0 0c0-4 3-7 7-7 0 4-3 7-7 7zm0 0C12 6 9 3 5 3c0 4 3 7 7 7z" />
  ),
  thrive: (
    <path d="M12 2l1.8 5.6L19 9l-5.2 1.4L12 16l-1.8-5.6L5 9l5.2-1.4L12 2z" />
  ),
  excel: (
    <path d="M12 2l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 14.4 7.2 16.9l.9-5.4L4.2 7.7l5.4-.8L12 2z" />
  ),
};

function ValuesStrip() {
  const items = [
    { key: "learn", label: "LEARN" },
    { key: "grow", label: "GROW" },
    { key: "thrive", label: "THRIVE" },
    { key: "excel", label: "EXCEL" },
  ];
  return (
    <div className="flex items-start justify-center gap-8 sm:gap-14">
      {items.map((item, i) => (
        <div
          key={item.key}
          className="jla-value-in flex flex-col items-center gap-2"
          style={{ animationDelay: `${0.15 + i * 0.12}s` }}
        >
          <div
            className="flex items-center justify-center rounded-full"
            style={{ width: 44, height: 44, border: `1px solid rgba(201,162,39,0.45)`, background: "rgba(201,162,39,0.08)" }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={COLORS.gold} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              {VALUE_ICONS[item.key]}
            </svg>
          </div>
          <div style={{ color: "#C9D2EE", fontSize: 11, letterSpacing: 2, fontWeight: 700 }}>{item.label}</div>
        </div>
      ))}
    </div>
  );
}

/* ================= LANDING ================= */

function Landing({ onPick }) {
  return (
    <div
      className="relative min-h-screen flex flex-col items-center justify-center px-6 py-16 overflow-hidden"
      style={{ background: `linear-gradient(160deg, ${COLORS.inkDeep}, ${COLORS.ink} 60%, #101E45)` }}
    >
      <FloatingShapes variant="gold" />
      <div className="relative z-10 mb-12 text-center max-w-xl">
        <Logo dark />
        <h1
          className="mt-8 text-4xl md:text-[3.25rem] leading-[1.05] font-semibold"
          style={{ color: COLORS.cream, fontFamily: "Fraunces, serif" }}
        >
          The Live Classroom
        </h1>
        <p className="mt-3 text-base" style={{ color: "#AEB9DC" }}>
          Choose how you're joining today.
        </p>
      </div>

      <div className="relative z-10 mb-12">
        <ValuesStrip />
      </div>

      <div className="relative z-10 grid md:grid-cols-2 gap-5 w-full max-w-3xl">
        <button
          onClick={() => onPick("teacher")}
          className="jla-door group text-left rounded-2xl p-8 transition-transform"
          style={{
            background: "rgba(255,255,255,0.03)",
            border: `1px solid rgba(201,162,39,0.35)`,
            backdropFilter: "blur(6px)",
          }}
        >
          <div className="text-xs font-bold tracking-widest" style={{ color: COLORS.gold }}>
            FOR STAFF
          </div>
          <div className="mt-3 font-semibold text-2xl" style={{ color: COLORS.cream, fontFamily: "Fraunces, serif" }}>
            Staff Room
          </div>
          <div className="mt-2 text-sm" style={{ color: "#AEB9DC" }}>
            Start or run a live class for your pupils
          </div>
          <div
            className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold group-hover:gap-2.5 transition-all"
            style={{ color: COLORS.gold }}
          >
            Enter <span>→</span>
          </div>
        </button>

        <button
          onClick={() => onPick("pupil")}
          className="jla-door group text-left rounded-2xl p-8 transition-transform"
          style={{
            background: "rgba(255,255,255,0.03)",
            border: `1px solid rgba(255,255,255,0.16)`,
            backdropFilter: "blur(6px)",
          }}
        >
          <div className="text-xs font-bold tracking-widest" style={{ color: "#B9C3E4" }}>
            FOR PUPILS
          </div>
          <div className="mt-3 font-semibold text-2xl" style={{ color: COLORS.cream, fontFamily: "Fraunces, serif" }}>
            Join a Class
          </div>
          <div className="mt-2 text-sm" style={{ color: "#AEB9DC" }}>
            Enter your name and the class code
          </div>
          <div className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold group-hover:gap-2.5 transition-all" style={{ color: COLORS.cream }}>
            Enter <span>→</span>
          </div>
        </button>

        <button
          onClick={() => onPick("classwork")}
          className="jla-door group text-left rounded-2xl p-6 transition-transform md:col-span-2"
          style={{
            background: "rgba(255,255,255,0.03)",
            border: `1px solid rgba(255,255,255,0.16)`,
            backdropFilter: "blur(6px)",
          }}
        >
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold tracking-widest" style={{ color: "#B9C3E4" }}>
                FOR PUPILS · ANYTIME
              </div>
              <div className="mt-2 font-semibold text-xl" style={{ color: COLORS.cream, fontFamily: "Fraunces, serif" }}>
                My Classwork
              </div>
              <div className="mt-1 text-sm" style={{ color: "#AEB9DC" }}>
                Do and submit your classwork or homework, even after class
              </div>
            </div>
            <div className="text-sm font-semibold group-hover:translate-x-1 transition-all" style={{ color: COLORS.cream }}>
              Open →
            </div>
          </div>
        </button>
      </div>

      <div className="relative z-10 mt-14">
        <Mascot size={44} />
      </div>
    </div>
  );
}

/* ================= TEACHER LOGIN ================= */

function genPasscode() {
  // avoids ambiguous chars (0/O, 1/I)
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function TeacherLogin({ onBack, onLogin }) {
  const [loading, setLoading] = useState(true);
  const [hasAnyStaff, setHasAnyStaff] = useState(false);

  // admin setup fields
  const [setupName, setSetupName] = useState("");
  const [setupPass, setSetupPass] = useState("");
  const [setupPass2, setSetupPass2] = useState("");

  // regular login field
  const [passcode, setPasscode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const keys = await safeList("staff:", true);
      setHasAnyStaff(keys.length > 0);
      setLoading(false);
    })();
  }, []);

  const submitSetup = async () => {
    if (!setupName.trim()) return setErr("Enter your name.");
    if (setupPass.trim().length < 4) return setErr("Choose a passcode with at least 4 characters.");
    if (setupPass.trim() !== setupPass2.trim()) return setErr("Passcodes don't match.");
    setBusy(true);
    setErr("");
    const id = uid();
    const record = { id, name: setupName.trim(), passcode: setupPass.trim().toUpperCase(), role: "admin", createdAt: Date.now() };
    const ok = await safeSetRetry(`staff:${id}`, JSON.stringify(record), true);
    setBusy(false);
    if (!ok) return setErr("Couldn't save your account — check your connection and try again.");
    onLogin({ staffId: id, name: record.name, role: "admin" });
  };

  const submitLogin = async () => {
    if (!passcode.trim()) return setErr("Enter your passcode.");
    setBusy(true);
    setErr("");
    const keys = await safeList("staff:", true);
    const records = (await Promise.all(keys.map((k) => safeGet(k, true)))).filter(Boolean).map((v) => JSON.parse(v));
    const match = records.find((r) => r.passcode === passcode.trim().toUpperCase());
    setBusy(false);
    if (!match) return setErr("That passcode isn't recognized. Check with your administrator.");
    onLogin({ staffId: match.id, name: match.name, role: match.role });
  };

  const onKey = (e) => {
    if (e.key === "Enter") (hasAnyStaff ? submitLogin : submitSetup)();
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: COLORS.ink }}>
        <div style={{ color: COLORS.gold }} className="font-bold">
          Loading…
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-10 overflow-y-auto" style={{ background: COLORS.ink }}>
      <div className="w-full max-w-sm">
        <button onClick={onBack} className="text-sm mb-6" style={{ color: COLORS.goldLight }}>
          ← Back
        </button>
        <div className="rounded-2xl p-7" style={{ background: COLORS.cream }}>
          <Logo />

          {!hasAnyStaff ? (
            <>
              <h2 className="mt-5 text-xl font-extrabold" style={{ color: COLORS.ink, fontFamily: "Fraunces, serif" }}>
                Set up your administrator account
              </h2>
              <p className="text-xs mt-1" style={{ color: "#9A907A" }}>
                No staff accounts exist yet — the first account you create becomes the administrator. You'll be able to add other staff afterward.
              </p>
              <div className="mt-4 space-y-3">
                <div>
                  <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
                    Your name
                  </label>
                  <input
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                    onKeyDown={onKey}
                    className="mt-1 w-full rounded-xl border px-3 py-2 outline-none"
                    style={{ borderColor: "#DCD3B8" }}
                    placeholder="e.g. Mr. Solomon"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
                    Choose a passcode
                  </label>
                  <input
                    value={setupPass}
                    onChange={(e) => setSetupPass(e.target.value)}
                    onKeyDown={onKey}
                    type="password"
                    autoComplete="off"
                    className="mt-1 w-full rounded-xl border px-3 py-2 outline-none"
                    style={{ borderColor: "#DCD3B8" }}
                    placeholder="At least 4 characters"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
                    Confirm passcode
                  </label>
                  <input
                    value={setupPass2}
                    onChange={(e) => setSetupPass2(e.target.value)}
                    onKeyDown={onKey}
                    type="password"
                    autoComplete="off"
                    className="mt-1 w-full rounded-xl border px-3 py-2 outline-none"
                    style={{ borderColor: "#DCD3B8" }}
                  />
                </div>
                {err && <div className="text-sm font-semibold" style={{ color: COLORS.coral }}>{err}</div>}
                <button
                  type="button"
                  onClick={submitSetup}
                  disabled={busy}
                  className="w-full rounded-xl py-2.5 font-bold mt-2 disabled:opacity-60"
                  style={{ background: COLORS.gold, color: COLORS.ink }}
                >
                  {busy ? "Creating…" : "Create administrator account"}
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="mt-5 text-xl font-extrabold" style={{ color: COLORS.ink, fontFamily: "Fraunces, serif" }}>
                Staff Login
              </h2>
              <div className="mt-4 space-y-3">
                <div>
                  <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
                    Your passcode
                  </label>
                  <input
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    onKeyDown={onKey}
                    type="password"
                    autoComplete="off"
                    className="mt-1 w-full rounded-xl border px-3 py-2 outline-none"
                    style={{ borderColor: "#DCD3B8" }}
                    placeholder="Your personal passcode"
                  />
                  <p className="text-xs mt-1" style={{ color: "#9A907A" }}>
                    Don't have one? Ask your administrator to add you in Manage Staff.
                  </p>
                </div>
                {err && <div className="text-sm font-semibold" style={{ color: COLORS.coral }}>{err}</div>}
                <button
                  type="button"
                  onClick={submitLogin}
                  disabled={busy}
                  className="w-full rounded-xl py-2.5 font-bold mt-2 disabled:opacity-60"
                  style={{ background: COLORS.gold, color: COLORS.ink }}
                >
                  {busy ? "Checking…" : "Log in"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ================= TEACHER DASHBOARD ================= */

function TeacherDashboard({ teacherName, teacherRole, staffId, onStart, onResume, onLogout }) {
  const [tab, setTab] = useState("class");
  const [subject, setSubject] = useState("maths");
  const [title, setTitle] = useState("");
  const [meetLink, setMeetLink] = useState("");
  const [when, setWhen] = useState("now"); // "now" | "later"
  const [startValue, setStartValue] = useState(defaultStartValue());
  const [duration, setDuration] = useState(45);

  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState("");
  const [myClasses, setMyClasses] = useState(null);
  const [portalCopied, setPortalCopied] = useState(false);
  const [justScheduled, setJustScheduled] = useState(null);
  const [inviteCopied, setInviteCopied] = useState(false);

  const [summaryFor, setSummaryFor] = useState(null);
  const [showAllPast, setShowAllPast] = useState(false);
  const [editing, setEditing] = useState(null); // code of the lesson being rescheduled
  const [editValue, setEditValue] = useState("");
  const [editDuration, setEditDuration] = useState(45);
  const [editErr, setEditErr] = useState("");
  const now = useNow(20000);

  // my classes + submissions waiting to be graded (refreshes every few seconds)
  const loadMine = useCallback(async () => {
    const keys = await safeList(`teacher:${staffId}:class:`, true);
    const recs = (await Promise.all(keys.map((k) => safeGet(k, true)))).filter(Boolean).map((v) => JSON.parse(v));
    const full = await Promise.all(
      recs.map(async (c) => {
        const [pkeys, mraw, sraw] = await Promise.all([
          safeList(`class:${c.code}:pending:`, true),
          safeGet(`class:${c.code}:meta`, true),
          safeGet(`class:${c.code}:summary`, true),
        ]);
        const pend = (await Promise.all(pkeys.map((k) => safeGet(k, true)))).filter(Boolean).map((v) => JSON.parse(v));
        pend.sort((a, b) => a.submittedAt - b.submittedAt);
        const meta = mraw ? JSON.parse(mraw) : null;
        return {
          ...c,
          pending: pend,
          meta,
          summary: sraw ? JSON.parse(sraw) : null,
          status: meta ? meta.status : "gone",
          startsAt: meta?.startsAt ?? c.startsAt ?? null,
          durationMin: meta?.durationMin ?? c.durationMin ?? null,
        };
      })
    );
    // classes that were never ended (teacher closed the page, or the lesson was never taken) close themselves
    for (const c of full) {
      if (c.meta && isStale(c.meta, Date.now())) {
        c.summary = await finalizeClass(c.code, c.meta, { auto: true });
        c.status = "ended";
      }
    }
    const visible = full.filter((c) => c.status !== "gone");
    visible.sort((a, b) => b.createdAt - a.createdAt);
    setMyClasses(visible);
  }, [staffId]);

  useEffect(() => {
    loadMine();
    const t = setInterval(loadMine, 8000);
    return () => clearInterval(t);
  }, [loadMine]);

  const GRACE = 3 * 60 * 60 * 1000; // a lesson that is 3+ hours overdue moves out of "Upcoming"
  const upcoming = (myClasses || [])
    .filter((c) => c.startsAt && c.status !== "ended" && c.startsAt + GRACE > now)
    .sort((a, b) => a.startsAt - b.startsAt);
  const active = (myClasses || []).filter((c) => c.status !== "ended" && !upcoming.includes(c));
  const past = (myClasses || [])
    .filter((c) => c.status === "ended")
    .sort((a, b) => (b.summary?.endedAt || b.createdAt) - (a.summary?.endedAt || a.createdAt));
  const visiblePast = showAllPast ? past : past.slice(0, 6);
  const totalPending = (myClasses || []).reduce((n, c) => n + c.pending.length, 0);
  const next = upcoming.find((c) => c.status !== "live");
  const showNext = next && next.startsAt - now <= 60 * 60 * 1000;

  const create = async () => {
    setCreating(true);
    setCreateErr("");
    const t = title.trim() || `${SUBJECTS.find((s) => s.id === subject).label} Class`;

    let startsAt = null;
    if (when === "later") {
      startsAt = parseLocalInput(startValue);
      if (!startsAt) {
        setCreating(false);
        return setCreateErr("Pick the date and time for the lesson.");
      }
      if (startsAt < Date.now() - 60000) {
        setCreating(false);
        return setCreateErr("That time has already passed. Pick a time in the future.");
      }
    }

    let link = "";
    if (meetLink.trim()) {
      const norm = normalizeUrl(meetLink);
      if (!norm) {
        setCreating(false);
        return setCreateErr("That video link doesn't look right. Paste the full Zoom or Google Meet link, or leave it empty.");
      }
      link = norm;
    }

    // pick a code that isn't already in use, so we never overwrite another class
    let code = genCode();
    for (let i = 0; i < 12; i++) {
      const taken = await safeGet(`class:${code}:meta`, true);
      if (!taken) break;
      code = genCode();
    }

    const durationMin = when === "later" ? duration : null;
    const meta = {
      code,
      subject,
      title: t,
      teacherName,
      staffId,
      meetLink: link,
      status: "waiting",
      createdAt: Date.now(),
      startsAt,
      durationMin,
    };
    const board = { mode: "slide", slideIndex: 0, slides: [{ id: uid(), title: t, body: "" }], drawData: null, worksheetImage: null, textContent: "" };

    const metaOk = await safeSet(`class:${code}:meta`, JSON.stringify(meta), true);
    const boardOk = await safeSet(`class:${code}:board`, JSON.stringify(board), true);

    if (!metaOk || !boardOk) {
      setCreating(false);
      setCreateErr("Couldn't save the class — check your connection and try again.");
      return;
    }

    // remember this class for the teacher (so it survives refreshes and shows grading alerts)
    await safeSetRetry(
      `teacher:${staffId}:class:${code}`,
      JSON.stringify({ code, title: t, subject, createdAt: meta.createdAt, startsAt, durationMin }),
      true
    );

    // confirm it's actually readable before continuing (guards against storage lag)
    let confirmed = false;
    for (let i = 0; i < 5; i++) {
      const check = await safeGet(`class:${code}:meta`, true);
      if (check) {
        confirmed = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 400));
    }

    setCreating(false);
    if (!confirmed) {
      setCreateErr(`Class ${code} was created but isn't loading back yet. Wait a moment and tap "Create class" again, or try Open if it appears below.`);
      return;
    }
    if (when === "later") {
      setJustScheduled({ code, title: t, subject, startsAt });
      setInviteCopied(false);
      setTitle("");
      setStartValue(defaultStartValue());
      loadMine();
      return;
    }
    onStart(code);
  };

  const startReschedule = (c) => {
    setEditing(c.code);
    setEditValue(toLocalInputValue(c.startsAt));
    setEditDuration(c.durationMin || 45);
    setEditErr("");
  };

  const saveReschedule = async (c) => {
    const ts = parseLocalInput(editValue);
    if (!ts) return setEditErr("Pick the date and time.");
    if (ts < Date.now() - 60000) return setEditErr("That time has already passed.");
    const mraw = await safeGet(`class:${c.code}:meta`, true);
    if (!mraw) return setEditErr("Couldn't find that class.");
    const meta = { ...JSON.parse(mraw), startsAt: ts, durationMin: editDuration };
    const ok1 = await safeSetRetry(`class:${c.code}:meta`, JSON.stringify(meta), true);
    const ok2 = await safeSetRetry(
      `teacher:${staffId}:class:${c.code}`,
      JSON.stringify({ code: c.code, title: c.title, subject: c.subject, createdAt: c.createdAt, startsAt: ts, durationMin: editDuration }),
      true
    );
    if (!ok1 || !ok2) return setEditErr("Couldn't save — check your connection and try again.");
    setEditing(null);
    loadMine();
  };

  const removeLesson = async (c) => {
    if (!window.confirm(`Cancel "${c.title}" and delete everything in it (slides, classwork, pupil list)? This can't be undone.`)) return;
    await deleteClassData(c.code);
    await safeDelete(`teacher:${staffId}:class:${c.code}`, true);
    if (justScheduled?.code === c.code) setJustScheduled(null);
    loadMine();
  };

  const renderRow = (c, isUpcoming) => {
    const isPast = c.status === "ended";
    const subjInfo = SUBJECTS.find((s) => s.id === c.subject);
    const diff = c.startsAt ? c.startsAt - now : null;
    const soon = isUpcoming && diff !== null && diff <= 15 * 60 * 1000 && c.status !== "live";
    return (
      <div
        key={c.code}
        className="rounded-xl px-4 py-3"
        style={{ background: "#fff", boxShadow: "0 2px 8px rgba(18,34,79,0.06)", border: soon ? `2px solid ${COLORS.gold}` : "2px solid transparent" }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-semibold truncate" style={{ color: COLORS.ink }}>
              {subjInfo ? subjInfo.emoji + " " : ""}
              {c.title}
            </div>
            {c.startsAt && (
              <div className="text-xs font-bold" style={{ color: c.status === "live" ? COLORS.grass : diff <= 0 ? COLORS.coral : "#6B6250" }}>
                🗓 {fmtWhen(c.startsAt)}
                {c.status === "live"
                  ? " · ● Live now"
                  : isUpcoming
                  ? diff > 0
                    ? ` · in ${fmtCountdown(diff)}`
                    : " · time to start!"
                  : ""}
              </div>
            )}
            {isPast && (
              <div className="text-xs font-semibold" style={{ color: "#6B6250" }}>
                {c.summary
                  ? c.summary.held
                    ? `${fmtWhen(c.summary.startedAt)} · ${fmtDuration(c.summary.durationMs)} · ${c.summary.pupils.length} pupil${c.summary.pupils.length === 1 ? "" : "s"}`
                    : "Not held"
                  : "Ended"}
              </div>
            )}
            <div className="text-[11px] font-bold tracking-widest" style={{ color: "#9A907A" }}>
              {isPast ? "ENDED · " : ""}CODE {c.code}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {c.pending.length > 0 && (
              <span className="text-xs font-extrabold px-2.5 py-1 rounded-full" style={{ background: COLORS.gold, color: COLORS.ink }}>
                {c.pending.length} to grade
              </span>
            )}
            {isPast && (
              <button
                onClick={() => setSummaryFor(c.code)}
                className="text-xs font-bold px-3 py-1.5 rounded-full"
                style={{ background: COLORS.gold, color: COLORS.ink }}
              >
                📊 Summary
              </button>
            )}
            <button
              onClick={() => onResume(c.code)}
              className="text-xs font-bold px-3 py-1.5 rounded-full"
              style={{ background: isPast ? "#F1EEE3" : COLORS.ink, color: isPast ? COLORS.ink : COLORS.gold }}
            >
              {isUpcoming && c.status !== "live" ? "Prepare" : "Open"}
            </button>
          </div>
        </div>

        {isUpcoming && (
          <div className="mt-2 flex items-center gap-4">
            <button onClick={() => (editing === c.code ? setEditing(null) : startReschedule(c))} className="text-xs font-bold" style={{ color: COLORS.sky }}>
              ✎ Reschedule
            </button>
            <button onClick={() => removeLesson(c)} className="text-xs font-bold" style={{ color: COLORS.coral }}>
              Cancel lesson
            </button>
          </div>
        )}

        {editing === c.code && (
          <div className="mt-3 rounded-lg p-3" style={{ background: "#F8F6EE" }}>
            <div className="flex items-center gap-2 flex-wrap">
              <input
                type="datetime-local"
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                className="rounded-lg border px-2 py-1.5 text-sm outline-none"
                style={{ borderColor: "#E4DEC9" }}
              />
              <select
                value={editDuration}
                onChange={(e) => setEditDuration(Number(e.target.value))}
                className="rounded-lg border px-2 py-1.5 text-sm outline-none"
                style={{ borderColor: "#E4DEC9" }}
              >
                {[30, 45, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
              <button onClick={() => saveReschedule(c)} className="text-xs font-extrabold px-3 py-1.5 rounded-full" style={{ background: COLORS.gold, color: COLORS.ink }}>
                Save
              </button>
            </div>
            {editErr && <div className="mt-2 text-xs font-semibold" style={{ color: COLORS.coral }}>{editErr}</div>}
            <div className="mt-2 text-[11px]" style={{ color: "#9A907A" }}>
              Pupils with the class code will see the new time automatically.
            </div>
          </div>
        )}

        {c.pending.length > 0 && (
          <div className="mt-2 text-xs" style={{ color: "#6B6250" }}>
            {c.pending.slice(0, 4).map((p) => (
              <div key={p.assignmentId + p.pupilId}>
                {p.avatar} <span className="font-bold">{p.pupilName}</span> — {p.assignmentTitle}
              </div>
            ))}
            {c.pending.length > 4 && <div>+ {c.pending.length - 4} more</div>}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen" style={{ background: "#F4F1E7" }}>
      <div className="px-6 py-4 flex items-center justify-between" style={{ background: COLORS.ink }}>
        <Logo dark />
        <div className="flex items-center gap-4">
          <span className="text-sm flex items-center gap-2" style={{ color: "#C9D2EE" }}>
            {teacherName}
            {teacherRole === "admin" && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: COLORS.gold, color: COLORS.ink }}>
                ADMIN
              </span>
            )}
          </span>
          <button onClick={onLogout} className="text-sm font-semibold" style={{ color: COLORS.goldLight }}>
            Log out
          </button>
        </div>
      </div>

      {teacherRole === "admin" && (
        <div className="max-w-3xl mx-auto px-6 pt-6 flex gap-2">
          <button
            onClick={() => setTab("class")}
            className="px-4 py-2 rounded-full text-sm font-bold"
            style={{ background: tab === "class" ? COLORS.ink : "#F1EEE3", color: tab === "class" ? COLORS.gold : "#6B6250" }}
          >
            Classes
          </button>
          <button
            onClick={() => setTab("staff")}
            className="px-4 py-2 rounded-full text-sm font-bold"
            style={{ background: tab === "staff" ? COLORS.ink : "#F1EEE3", color: tab === "staff" ? COLORS.gold : "#6B6250" }}
          >
            Manage Staff
          </button>
        </div>
      )}

      {summaryFor && <ClassSummary code={summaryFor} onClose={() => setSummaryFor(null)} />}

      {tab === "staff" && teacherRole === "admin" ? (
        <StaffManager currentStaffId={staffId} />
      ) : (
      <div className="max-w-3xl mx-auto px-6 py-10">
        {showNext && (
          <div className="mb-4 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 flex-wrap" style={{ background: COLORS.ink }}>
            <div className="min-w-0">
              <div className="text-[11px] font-bold tracking-widest" style={{ color: COLORS.gold }}>
                {next.startsAt - now > 0 ? "NEXT LESSON" : "TIME TO START"}
              </div>
              <div className="text-sm font-bold truncate" style={{ color: COLORS.cream }}>
                {next.title} · {fmtWhen(next.startsAt)}
                {next.startsAt - now > 0 ? ` · in ${fmtCountdown(next.startsAt - now)}` : ""}
              </div>
            </div>
            <button onClick={() => onResume(next.code)} className="text-xs font-extrabold px-4 py-2 rounded-full" style={{ background: COLORS.gold, color: COLORS.ink }}>
              Open lesson →
            </button>
          </div>
        )}

        {totalPending > 0 && (
          <div
            className="mb-6 rounded-2xl px-4 py-3 flex items-center gap-3"
            style={{ background: "#FFF4D6", border: `2px solid ${COLORS.gold}` }}
          >
            <span className="text-xl">🔔</span>
            <div className="text-sm font-bold" style={{ color: COLORS.ink }}>
              {totalPending} submission{totalPending === 1 ? "" : "s"} waiting to be graded
            </div>
          </div>
        )}

        {justScheduled && (
          <div className="mb-6 rounded-2xl p-5" style={{ background: "#fff", border: `2px solid ${COLORS.grass}`, boxShadow: "0 4px 20px rgba(18,34,79,0.08)" }}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-extrabold" style={{ color: COLORS.grass }}>
                  ✅ Lesson scheduled
                </div>
                <div className="mt-1 font-bold" style={{ color: COLORS.ink }}>
                  {justScheduled.title}
                </div>
                <div className="text-sm" style={{ color: "#6B6250" }}>
                  🗓 {fmtAbsolute(justScheduled.startsAt)}
                </div>
              </div>
              <button onClick={() => setJustScheduled(null)} className="text-xl leading-none" style={{ color: "#9A907A" }}>
                ×
              </button>
            </div>
            <div className="mt-3 text-xs font-bold tracking-widest" style={{ color: "#9A907A" }}>
              CLASS CODE
            </div>
            <div className="text-3xl font-black tracking-widest" style={{ color: COLORS.ink, fontFamily: "Fraunces, serif" }}>
              {justScheduled.code}
            </div>
            <div className="mt-3 flex items-center gap-2 flex-wrap">
              <button
                onClick={async () => {
                  const ok = await copyToClipboard(inviteText(justScheduled));
                  setInviteCopied(ok);
                  setTimeout(() => setInviteCopied(false), 2500);
                }}
                className="text-xs font-extrabold px-4 py-2 rounded-full"
                style={{ background: COLORS.ink, color: COLORS.gold }}
              >
                {inviteCopied ? "✓ Invite copied" : "📋 Copy invite message"}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(inviteText(justScheduled))}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-extrabold px-4 py-2 rounded-full"
                style={{ background: "#25D366", color: "#fff" }}
              >
                Share on WhatsApp
              </a>
              <button onClick={() => onResume(justScheduled.code)} className="text-xs font-bold px-4 py-2 rounded-full" style={{ background: "#F1EEE3", color: COLORS.ink }}>
                Prepare lesson →
              </button>
            </div>
          </div>
        )}

        <h1 className="text-2xl font-extrabold" style={{ color: COLORS.ink, fontFamily: "Fraunces, serif" }}>
          {when === "later" ? "Schedule a lesson" : "Start a new live class"}
        </h1>
        <p className="text-sm mt-1" style={{ color: "#6B6250" }}>
          {when === "later"
            ? "Pick a date and time. You get a class code to share now, and you can prepare your slides before the lesson."
            : "Pick a subject, name the class, and go live — pupils join with a 4-digit code."}
        </p>

        <div className="mt-6 rounded-2xl p-6" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(18,34,79,0.08)" }}>
          <div className="flex gap-2 p-1 rounded-full" style={{ background: "#F1EEE3" }}>
            {[
              { id: "now", label: "Start now" },
              { id: "later", label: "🗓 Schedule for later" },
            ].map((o) => (
              <button
                key={o.id}
                onClick={() => setWhen(o.id)}
                className="flex-1 px-3 py-2 rounded-full text-sm font-bold transition-all"
                style={{ background: when === o.id ? COLORS.ink : "transparent", color: when === o.id ? COLORS.gold : "#6B6250" }}
              >
                {o.label}
              </button>
            ))}
          </div>

          <div className="text-xs font-bold mt-5 mb-2" style={{ color: COLORS.ink }}>
            SUBJECT
          </div>
          <div className="flex gap-2 flex-wrap">
            {SUBJECTS.map((s) => (
              <button
                key={s.id}
                onClick={() => setSubject(s.id)}
                className="px-4 py-2 rounded-full text-sm font-bold transition-all"
                style={{
                  background: subject === s.id ? s.color : "#F1EEE3",
                  color: subject === s.id ? "#fff" : "#5B5340",
                }}
              >
                {s.emoji} {s.label}
              </button>
            ))}
          </div>

          <div className="mt-5">
            <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
              CLASS TITLE
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Fractions — Adding Like Denominators"
              className="mt-1 w-full rounded-xl border px-3 py-2 outline-none"
              style={{ borderColor: "#E4DEC9" }}
            />
          </div>

          {when === "later" && (
            <div className="mt-4 flex gap-3 flex-wrap items-end">
              <div className="flex-1 min-w-[200px]">
                <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
                  DATE AND TIME
                </label>
                <input
                  type="datetime-local"
                  value={startValue}
                  onChange={(e) => setStartValue(e.target.value)}
                  className="mt-1 w-full rounded-xl border px-3 py-2 outline-none"
                  style={{ borderColor: "#E4DEC9" }}
                />
              </div>
              <div>
                <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
                  LENGTH
                </label>
                <select
                  value={duration}
                  onChange={(e) => setDuration(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border px-3 py-2 outline-none"
                  style={{ borderColor: "#E4DEC9" }}
                >
                  {[30, 45, 60, 90, 120].map((m) => (
                    <option key={m} value={m}>
                      {m} min
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="mt-4">
            <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
              VIDEO / AUDIO CALL LINK (OPTIONAL — ZOOM, GOOGLE MEET, ETC.)
            </label>
            <input
              value={meetLink}
              onChange={(e) => setMeetLink(e.target.value)}
              placeholder="https://meet.google.com/..."
              className="mt-1 w-full rounded-xl border px-3 py-2 outline-none"
              style={{ borderColor: "#E4DEC9" }}
            />
            <p className="text-xs mt-1" style={{ color: "#9A907A" }}>
              Pupils get a one-tap "Join video" button. You can also add or change the link later, during the class.
            </p>
          </div>

          {createErr && (
            <div className="mt-4 text-sm font-semibold px-3 py-2 rounded-lg" style={{ background: "#FFECEA", color: COLORS.coral }}>
              {createErr}
            </div>
          )}
          <button
            onClick={create}
            disabled={creating}
            className="mt-6 w-full rounded-xl py-3 font-extrabold disabled:opacity-60"
            style={{ background: COLORS.ink, color: COLORS.gold }}
          >
            {creating ? (when === "later" ? "Scheduling…" : "Creating class…") : when === "later" ? "Schedule lesson 🗓" : "Create class & go to board →"}
          </button>
        </div>

        <div className="mt-10">
          <h2 className="text-sm font-extrabold" style={{ color: COLORS.ink }}>
            UPCOMING LESSONS
          </h2>
          <div className="mt-3 space-y-2">
            {myClasses === null && <div className="text-xs" style={{ color: "#9A907A" }}>Loading…</div>}
            {myClasses && upcoming.length === 0 && (
              <div className="text-xs" style={{ color: "#9A907A" }}>
                No lessons scheduled. Choose "Schedule for later" above to plan one.
              </div>
            )}
            {upcoming.map((c) => renderRow(c, true))}
          </div>
        </div>

        {active.length > 0 && (
          <div className="mt-10">
            <h2 className="text-sm font-extrabold" style={{ color: COLORS.ink }}>
              ACTIVE CLASSES
            </h2>
            <div className="mt-3 space-y-2">{active.map((c) => renderRow(c, false))}</div>
          </div>
        )}

        <div className="mt-10">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-sm font-extrabold" style={{ color: COLORS.ink }}>
              PAST CLASSES
            </h2>
            <button
              onClick={async () => {
                const ok = await copyToClipboard(classworkPortalLink(""));
                setPortalCopied(ok);
                setTimeout(() => setPortalCopied(false), 2000);
              }}
              className="text-xs font-bold px-3 py-1.5 rounded-full"
              style={{ background: "#F1EEE3", color: COLORS.ink }}
            >
              {portalCopied ? "✓ Link copied" : "🔗 Copy pupil classwork link"}
            </button>
          </div>
          <p className="text-xs mt-1" style={{ color: "#9A907A" }}>
            Ended classes can't be joined any more. Pupils hand in classwork from "My Classwork".
          </p>
          <div className="mt-3 space-y-2">
            {myClasses === null && <div className="text-xs" style={{ color: "#9A907A" }}>Loading…</div>}
            {myClasses && past.length === 0 && (
              <div className="text-xs" style={{ color: "#9A907A" }}>
                When a class ends, its summary and classwork appear here.
              </div>
            )}
            {visiblePast.map((c) => renderRow(c, false))}
            {past.length > 6 && (
              <button onClick={() => setShowAllPast((v) => !v)} className="text-xs font-bold" style={{ color: COLORS.sky }}>
                {showAllPast ? "Show fewer" : `Show all ${past.length} past classes`}
              </button>
            )}
          </div>
        </div>
      </div>
      )}
    </div>
  );
}

/* ================= STAFF MANAGER (admin only) ================= */

function StaffManager({ currentStaffId }) {
  const [staff, setStaff] = useState(null);
  const [name, setName] = useState("");
  const [role, setRole] = useState("teacher");
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState("");
  const [justAdded, setJustAdded] = useState(null);

  const load = useCallback(async () => {
    const keys = await safeList("staff:", true);
    const records = (await Promise.all(keys.map((k) => safeGet(k, true)))).filter(Boolean).map((v) => JSON.parse(v));
    records.sort((a, b) => a.createdAt - b.createdAt);
    setStaff(records);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const addStaff = async () => {
    if (!name.trim()) return setErr("Enter a name.");
    setErr("");
    setAdding(true);
    const id = uid();
    const passcode = genPasscode();
    const record = { id, name: name.trim(), passcode, role, createdAt: Date.now() };
    const ok = await safeSetRetry(`staff:${id}`, JSON.stringify(record), true);
    setAdding(false);
    if (!ok) return setErr("Couldn't save that — check your connection and try again.");
    setName("");
    setRole("teacher");
    setJustAdded(record);
    load();
  };

  const removeStaff = async (rec) => {
    if (rec.id === currentStaffId) return; // can't remove yourself
    await safeDelete(`staff:${rec.id}`, true);
    load();
  };

  const [linkCopied, setLinkCopied] = useState(false);
  const copyStaffLink = async () => {
    const ok = await copyToClipboard(teacherLoginLink());
    setLinkCopied(ok);
    setTimeout(() => setLinkCopied(false), 2000);
  };

  return (
    <div className="max-w-3xl mx-auto px-6 py-10">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-extrabold" style={{ color: COLORS.ink, fontFamily: "Fraunces, serif" }}>
            Manage Staff
          </h1>
          <p className="text-sm mt-1" style={{ color: "#6B6250" }}>
            Add other teachers so they can log in and run their own live classes.
          </p>
        </div>
        <button
          onClick={copyStaffLink}
          className="text-xs font-bold px-4 py-2 rounded-full whitespace-nowrap"
          style={{ background: COLORS.ink, color: COLORS.gold }}
        >
          {linkCopied ? "✓ Link copied" : "🔗 Copy staff sign-in link"}
        </button>
      </div>

      <div className="mt-6 rounded-2xl p-6" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(18,34,79,0.08)" }}>
        <div className="flex gap-3 flex-wrap items-end">
          <div className="flex-1 min-w-[180px]">
            <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
              STAFF NAME
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Mrs. Adeyemi"
              className="mt-1 w-full rounded-xl border px-3 py-2 outline-none"
              style={{ borderColor: "#E4DEC9" }}
            />
          </div>
          <div>
            <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
              ROLE
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="mt-1 w-full rounded-xl border px-3 py-2 outline-none"
              style={{ borderColor: "#E4DEC9" }}
            >
              <option value="teacher">Teacher</option>
              <option value="admin">Administrator</option>
            </select>
          </div>
          <button
            onClick={addStaff}
            disabled={adding}
            className="rounded-xl px-5 py-2 font-extrabold disabled:opacity-60"
            style={{ background: COLORS.ink, color: COLORS.gold }}
          >
            {adding ? "Adding…" : "+ Add staff"}
          </button>
        </div>
        {err && <div className="mt-3 text-sm font-semibold" style={{ color: COLORS.coral }}>{err}</div>}

        {justAdded && (
          <div className="mt-4 rounded-xl p-4" style={{ background: "#FFF4D6", border: `2px solid ${COLORS.gold}` }}>
            <div className="text-sm font-bold" style={{ color: COLORS.ink }}>
              {justAdded.name} added — share this passcode with them:
            </div>
            <div className="mt-1 text-2xl font-black tracking-widest" style={{ color: COLORS.ink, fontFamily: "Fraunces, serif" }}>
              {justAdded.passcode}
            </div>
            <div className="text-xs mt-1" style={{ color: "#6B6250" }}>
              They'll log in from Staff Room using just this passcode.
            </div>
          </div>
        )}
      </div>

      <div className="mt-8">
        <h2 className="text-sm font-extrabold" style={{ color: COLORS.ink }}>
          ALL STAFF
        </h2>
        <div className="mt-3 space-y-2">
          {staff === null && <div className="text-sm" style={{ color: "#9A907A" }}>Loading…</div>}
          {staff?.map((s) => (
            <div key={s.id} className="flex items-center justify-between rounded-xl px-4 py-3" style={{ background: "#fff", boxShadow: "0 2px 8px rgba(18,34,79,0.06)" }}>
              <div>
                <div className="font-semibold flex items-center gap-2" style={{ color: COLORS.ink }}>
                  {s.name}
                  {s.role === "admin" && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: COLORS.gold, color: COLORS.ink }}>
                      ADMIN
                    </span>
                  )}
                  {s.id === currentStaffId && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "#F1EEE3", color: "#6B6250" }}>
                      YOU
                    </span>
                  )}
                </div>
                <div className="text-xs mt-0.5 tracking-widest font-bold" style={{ color: "#9A907A" }}>
                  PASSCODE: {s.passcode}
                </div>
              </div>
              <button
                onClick={() => removeStaff(s)}
                disabled={s.id === currentStaffId}
                className="text-xs font-bold px-3 py-1.5 rounded-full disabled:opacity-30"
                style={{ background: "#FFECEA", color: COLORS.coral }}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ================= CLASS SUMMARY ================= */

function ClassSummary({ code, onClose, onExit }) {
  const [data, setData] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const sraw = await safeGet(`class:${code}:summary`, true);
      const mraw = await safeGet(`class:${code}:meta`, true);
      const akeys = await safeList(`class:${code}:assignment:`, true);
      const assignments = (await Promise.all(akeys.map((k) => safeGet(k, true))))
        .filter(Boolean)
        .map((v) => JSON.parse(v))
        .sort((a, b) => a.createdAt - b.createdAt);
      const work = await Promise.all(
        assignments.map(async (a) => {
          const skeys = await safeList(`class:${code}:submission:${a.id}:`, true);
          const subs = (await Promise.all(skeys.map((k) => safeGet(k, true)))).filter(Boolean).map((v) => JSON.parse(v));
          const graded = subs.filter((s) => s.grade !== null && s.grade !== undefined);
          const avg = graded.length ? Math.round(graded.reduce((n, s) => n + s.grade, 0) / graded.length) : null;
          return { title: a.title, submitted: subs.length, graded: graded.length, avg };
        })
      );
      if (!cancelled) setData({ summary: sraw ? JSON.parse(sraw) : null, meta: mraw ? JSON.parse(mraw) : null, work });
    })();
    return () => {
      cancelled = true;
    };
  }, [code]);

  const s = data?.summary;
  const subj = s ? SUBJECTS.find((x) => x.id === s.subject) : null;

  const Tile = ({ label, value }) => (
    <div className="rounded-xl px-3 py-3" style={{ background: "#fff", boxShadow: "0 2px 8px rgba(15,31,74,0.06)" }}>
      <div className="text-[10px] font-bold tracking-widest" style={{ color: "#9A907A" }}>
        {label}
      </div>
      <div className="mt-0.5 text-lg font-extrabold" style={{ color: COLORS.ink, fontFamily: "Fraunces, serif" }}>
        {value}
      </div>
    </div>
  );

  return (
    <Panel title="📊 Class summary" onClose={onClose} accent={COLORS.ink}>
      {!data && <div className="text-sm" style={{ color: "#9A907A" }}>Loading…</div>}
      {data && !s && (
        <div className="text-sm" style={{ color: "#6B6250" }}>
          No summary was recorded for this class{data.meta ? ` ("${data.meta.title}")` : ""}. Summaries are created automatically for classes that end from now on.
        </div>
      )}
      {s && (
        <>
          <div className="font-extrabold text-lg" style={{ color: COLORS.ink, fontFamily: "Fraunces, serif" }}>
            {subj ? subj.emoji + " " : ""}
            {s.title}
          </div>
          <div className="text-xs mt-0.5" style={{ color: "#6B6250" }}>
            {s.held ? fmtAbsolute(s.startedAt) : s.scheduledFor ? `Scheduled for ${fmtAbsolute(s.scheduledFor)}` : ""}
            {s.teacherName ? ` · ${s.teacherName}` : ""}
          </div>
          {!s.held && (
            <div className="mt-3 text-sm font-semibold px-3 py-2 rounded-lg" style={{ background: "#FFF4D6", color: COLORS.ink }}>
              This class was never taken live, so there was no teaching time to record.
            </div>
          )}

          <div className="mt-4 grid grid-cols-2 gap-2">
            <Tile label="LENGTH" value={s.held ? fmtDuration(s.durationMs) : "—"} />
            <Tile label="PUPILS JOINED" value={s.pupils.length} />
            <Tile label="SLIDES" value={s.slidesCount} />
            <Tile label="HANDS RAISED" value={s.handsRaised} />
            <Tile label="REACTIONS" value={s.reactions} />
            <Tile label="CLASSWORK POSTED" value={data.work.length} />
          </div>
          {s.held && s.autoEnded && (
            <div className="mt-2 text-xs" style={{ color: "#9A907A" }}>
              This class wasn't ended manually, so the length is an estimate.
            </div>
          )}

          <div className="mt-5 text-xs font-extrabold" style={{ color: COLORS.ink }}>
            WHO JOINED
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {s.pupils.length === 0 && <div className="text-xs" style={{ color: "#9A907A" }}>Nobody joined.</div>}
            {s.pupils.map((p, i) => (
              <span key={i} className="text-xs font-bold px-2.5 py-1 rounded-full" style={{ background: "#fff", color: COLORS.ink, boxShadow: "0 1px 4px rgba(15,31,74,0.08)" }}>
                {p.avatar} {p.name} <span style={{ color: "#9A907A", fontWeight: 600 }}>· {fmtTime(new Date(p.joinedAt))}</span>
              </span>
            ))}
          </div>

          {data.work.length > 0 && (
            <>
              <div className="mt-5 text-xs font-extrabold" style={{ color: COLORS.ink }}>
                CLASSWORK (updates as pupils hand in)
              </div>
              <div className="mt-2 space-y-2">
                {data.work.map((w, i) => (
                  <div key={i} className="rounded-xl px-3 py-2.5" style={{ background: "#fff", boxShadow: "0 2px 8px rgba(15,31,74,0.06)" }}>
                    <div className="text-sm font-bold" style={{ color: COLORS.ink }}>
                      {w.title}
                    </div>
                    <div className="text-xs" style={{ color: "#6B6250" }}>
                      {w.submitted} of {s.pupils.length} submitted · {w.graded} graded{w.avg !== null ? ` · average ${w.avg}/100` : ""}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="mt-6 flex items-center gap-2 flex-wrap">
            <button
              onClick={async () => {
                const ok = await copyToClipboard(summaryText(s, data.work));
                setCopied(ok);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="text-xs font-extrabold px-4 py-2 rounded-full"
              style={{ background: COLORS.ink, color: COLORS.gold }}
            >
              {copied ? "✓ Copied" : "📋 Copy summary"}
            </button>
            {onExit && (
              <button onClick={onExit} className="text-xs font-bold px-4 py-2 rounded-full" style={{ background: "#F1EEE3", color: COLORS.ink }}>
                Back to dashboard
              </button>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}

/* ================= TEACHER LIVE ================= */

function TeacherLive({ code, onExit }) {
  const [meta, setMeta] = useState(null);
  const [board, setBoard] = useState(null);
  const [pupils, setPupils] = useState([]);
  const [reactions, setReactions] = useState([]);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const [brushColor, setBrushColor] = useState(COLORS.ink);
  const textEditorRef = useRef(null);
  const textSyncTimer = useRef(null);
  const [textFontSize, setTextFontSize] = useState(3); // execCommand fontSize scale 1-7
  const [showClasswork, setShowClasswork] = useState(false);
  const [currentSlideImg, setCurrentSlideImg] = useState(null);
  const slideImgCache = useRef(new Map());
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState("");
  const [importErr, setImportErr] = useState("");
  const [importOk, setImportOk] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);
  const [showImportMenu, setShowImportMenu] = useState(false);
  const [pendingCount, setPendingCount] = useState(null);
  const [showVideo, setShowVideo] = useState(false);
  const [videoDraft, setVideoDraft] = useState("");
  const [videoErr, setVideoErr] = useState("");
  const nowTs = useNow(15000);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const statsRef = useRef({ reactions: 0, hands: 0 });
  const statsLoaded = useRef(false);
  const statsTimer = useRef(null);
  const seenReactions = useRef(new Set());
  const handPrev = useRef(new Map());
  const pptxInputRef = useRef(null);

  const saveStatsNow = useCallback(async () => {
    if (statsTimer.current) clearTimeout(statsTimer.current);
    statsTimer.current = null;
    await safeSetRetry(`class:${code}:stats`, JSON.stringify(statsRef.current), true);
  }, [code]);
  const scheduleStats = useCallback(() => {
    if (statsTimer.current) clearTimeout(statsTimer.current);
    statsTimer.current = setTimeout(saveStatsNow, 2500);
  }, [saveStatsNow]);

  useEffect(() => {
    let cancelled = false;
    safeGet(`class:${code}:stats`, true).then((v) => {
      if (cancelled) return;
      if (v) {
        try {
          statsRef.current = { reactions: 0, hands: 0, ...JSON.parse(v) };
        } catch {
          /* ignore */
        }
      }
      statsLoaded.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, [code]);
  const slideImagesInputRef = useRef(null);

  const refresh = useCallback(async () => {
    const m = await safeGet(`class:${code}:meta`, true);
    if (m) setMeta(JSON.parse(m));
    const b = await safeGet(`class:${code}:board`, true);
    if (b) setBoard(JSON.parse(b));

    const pupilKeys = await safeList(`class:${code}:pupil:`, true);
    const pupilData = await Promise.all(
      pupilKeys.map(async (k) => {
        const v = await safeGet(k, true);
        return v ? JSON.parse(v) : null;
      })
    );
    setPupils(pupilData.filter(Boolean).sort((a, b2) => a.joinedAt - b2.joinedAt));

    if (statsLoaded.current) {
      let dirty = false;
      pupilData.filter(Boolean).forEach((p) => {
        const prev = handPrev.current.get(p.id) || false;
        if (p.handRaised && !prev) {
          statsRef.current.hands += 1;
          dirty = true;
        }
        handPrev.current.set(p.id, !!p.handRaised);
      });
      if (dirty) scheduleStats();
    }

    const pendKeys = await safeList(`class:${code}:pending:`, true);
    setPendingCount(pendKeys.length);

    const reactKeys = await safeList(`class:${code}:reaction:`, true);
    if (reactKeys.length) {
      const reactData = await Promise.all(
        reactKeys.map(async (k) => {
          const v = await safeGet(k, true);
          return v ? { key: k, ...JSON.parse(v) } : null;
        })
      );
      const fresh = reactData.filter(Boolean);
      if (statsLoaded.current) {
        let added = 0;
        fresh.forEach((r) => {
          if (!seenReactions.current.has(r.key)) {
            seenReactions.current.add(r.key);
            added += 1;
          }
        });
        if (added) {
          statsRef.current.reactions += added;
          scheduleStats();
        }
      }
      setReactions((prev) => {
        const existingKeys = new Set(prev.map((r) => r.key));
        const toAdd = fresh.filter((r) => !existingKeys.has(r.key));
        return [...prev, ...toAdd];
      });
      // clean up reactions older than 4s from storage
      const now = Date.now();
      fresh.forEach((r) => {
        if (now - r.ts > 4000) safeDelete(r.key, true);
      });
    }
  }, [code, scheduleStats]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2200);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    if (board?.slides?.[board.slideIndex]) {
      setDraftTitle(board.slides[board.slideIndex].title || "");
      setDraftBody(board.slides[board.slideIndex].body || "");
    }
  }, [board?.slideIndex, board?.slides?.length]);

  // fetch (and cache) the image for whichever slide is currently showing
  useEffect(() => {
    const slide = board?.slides?.[board?.slideIndex];
    if (!slide) return;
    if (!slide.hasImage) {
      setCurrentSlideImg(null);
      return;
    }
    if (slideImgCache.current.has(slide.id)) {
      setCurrentSlideImg(slideImgCache.current.get(slide.id));
      return;
    }
    let cancelled = false;
    safeGet(`class:${code}:slideimg:${slide.id}`, true).then((val) => {
      if (cancelled || !val) return;
      slideImgCache.current.set(slide.id, val);
      setCurrentSlideImg(val);
    });
    return () => {
      cancelled = true;
    };
  }, [code, board?.slideIndex, board?.slides]);

  const saveBoard = async (nextBoard) => {
    setBoard(nextBoard);
    await safeSet(`class:${code}:board`, JSON.stringify(nextBoard), true);
  };

  const goLive = async () => {
    const next = { ...meta, status: "live", liveStartedAt: meta.liveStartedAt || Date.now() };
    setMeta(next);
    await safeSet(`class:${code}:meta`, JSON.stringify(next), true);
  };
  const endClass = async () => {
    if (!window.confirm("End this class for everyone? A summary of the class will be created.")) return;
    await saveStatsNow();
    const summary = await finalizeClass(code, meta, {});
    setMeta({ ...meta, status: "ended", endedAt: summary.endedAt });
    setSummaryOpen(true);
  };

  // ---- video call link (Zoom / Google Meet) ----
  const openVideoPanel = () => {
    setVideoDraft(meta?.meetLink || "");
    setVideoErr("");
    setShowVideo(true);
  };
  const saveVideoLink = async () => {
    const norm = normalizeUrl(videoDraft);
    if (norm === null) return setVideoErr("That doesn't look like a link. Paste the full Zoom or Google Meet link.");
    const next = { ...meta, meetLink: norm };
    setMeta(next);
    const ok = await safeSetRetry(`class:${code}:meta`, JSON.stringify(next), true);
    if (!ok) return setVideoErr("Couldn't save — check your connection and try again.");
    setShowVideo(false);
  };
  const removeVideoLink = async () => {
    const next = { ...meta, meetLink: "" };
    setMeta(next);
    await safeSetRetry(`class:${code}:meta`, JSON.stringify(next), true);
    setVideoDraft("");
    setShowVideo(false);
  };

  // ---- pupils: reset a pupil's PIN (they register again with a new one; their work is kept) ----
  const resetPupil = async (p) => {
    if (!window.confirm(`Reset ${p.name}'s PIN? They'll choose a new one next time they join. Their classwork is kept.`)) return;
    await safeDelete(`class:${code}:pupil:${p.id}`, true);
    setPupils((prev) => prev.filter((x) => x.id !== p.id));
  };

  const setMode = (mode) => saveBoard({ ...board, mode });

  const updateCurrentSlide = (title, body) => {
    const slides = board.slides.map((s, i) => (i === board.slideIndex ? { ...s, title, body } : s));
    saveBoard({ ...board, slides });
  };

  const addSlide = () => {
    const slides = [...board.slides, { id: uid(), title: "New slide", body: "" }];
    saveBoard({ ...board, slides, slideIndex: slides.length - 1 });
  };
  const deleteSlide = () => {
    if (board.slides.length <= 1) return;
    const slides = board.slides.filter((_, i) => i !== board.slideIndex);
    saveBoard({ ...board, slides, slideIndex: Math.max(0, board.slideIndex - 1) });
  };
  const nav = (dir) => {
    const idx = Math.max(0, Math.min(board.slides.length - 1, board.slideIndex + dir));
    saveBoard({ ...board, slideIndex: idx });
  };

  const onWorksheetUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await resizeImageFile(file, 1100, 0.75);
    saveBoard({ ...board, worksheetImage: dataUrl, mode: "worksheet" });
  };

  const onSlideImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await resizeImageFile(file, 900, 0.72);
    const slide = board.slides[board.slideIndex];
    const ok = await safeSetRetry(`class:${code}:slideimg:${slide.id}`, dataUrl, true);
    if (!ok) {
      setImportErr("That image didn't save — check your connection and try again.");
      return;
    }
    slideImgCache.current.set(slide.id, dataUrl);
    setCurrentSlideImg(dataUrl);
    const slides = board.slides.map((s, i) => (i === board.slideIndex ? { ...s, hasImage: true } : s));
    saveBoard({ ...board, slides });
  };

  const importOkTimer = useRef(null);
  const showImportOk = (msg) => {
    if (importOkTimer.current) clearTimeout(importOkTimer.current);
    setImportOk(msg);
    importOkTimer.current = setTimeout(() => setImportOk(""), 7000);
  };

  const importPptx = async (e) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setImportErr("");
    setImportOk("");
    const name = (file.name || "").toLowerCase();
    if (/\.(ppt|pps)$/.test(name)) {
      input.value = "";
      return setImportErr("That is an older PowerPoint file (.ppt). Open it in PowerPoint, choose Save As → PowerPoint Presentation (.pptx), then upload the new file.");
    }
    if (!/\.(pptx|ppsx|pptm|potx)$/.test(name)) {
      input.value = "";
      return setImportErr(`"${file.name}" isn't a PowerPoint (.pptx) file. For Google Slides: File → Download → Microsoft PowerPoint (.pptx), then upload that.`);
    }
    if (file.size > 80 * 1024 * 1024) {
      input.value = "";
      return setImportErr(`That file is very large (${Math.round(file.size / 1048576)} MB). In PowerPoint use Picture Format → Compress Pictures, save, and try again.`);
    }
    setImporting(true);
    setImportProgress("Reading file…");
    try {
      let buf;
      try {
        buf = await file.arrayBuffer();
      } catch {
        throw new Error("Couldn't read that file from your phone. If it is in Google Drive, WhatsApp or Downloads, save a copy on your phone first, then try again.");
      }
      input.value = ""; // allow picking the same file again later
      const { slides: parsed, skipped } = await parsePptx(buf, (n, total) => setImportProgress(`Reading slide ${n} of ${total}…`));

      const newSlides = [];
      const failed = [];
      for (let i = 0; i < parsed.length; i++) {
        const p = parsed[i];
        const slideId = uid();
        const hasImage = !!p.imageBytes;
        let imageOk = true;
        if (hasImage) {
          setImportProgress(`Saving pictures — slide ${i + 1} of ${parsed.length}…`);
          try {
            const rawDataUrl = bytesToDataUrl(p.imageBytes, p.imageMime);
            const resized = await resizeDataUrl(rawDataUrl, 900, 0.72);
            const ok = await safeSetRetry(`class:${code}:slideimg:${slideId}`, resized, true);
            if (ok) slideImgCache.current.set(slideId, resized);
            else imageOk = false;
          } catch {
            imageOk = false;
          }
        }
        if (!imageOk) failed.push(i + 1);
        newSlides.push({ id: slideId, title: p.title, body: p.body, hasImage: hasImage && imageOk });
      }

      await saveBoard({ ...board, mode: "slide", slideIndex: 0, slides: newSlides });
      setImporting(false);
      setImportProgress("");
      const notes = [];
      if (skipped.length) notes.push(`Slide${skipped.length > 1 ? "s" : ""} ${skipped.join(", ")} couldn't be read and ${skipped.length > 1 ? "were" : "was"} left out.`);
      if (failed.length) notes.push(`The picture on slide${failed.length > 1 ? "s" : ""} ${failed.join(", ")} didn't save — add it with "Add image to this slide".`);
      showImportOk(`✓ Imported ${newSlides.length} slide${newSlides.length === 1 ? "" : "s"} from "${file.name}".`);
      if (notes.length) setImportErr(notes.join(" "));
    } catch (err) {
      input.value = "";
      setImporting(false);
      setImportProgress("");
      setImportErr(err.message || "Couldn't read that PowerPoint file.");
    }
  };

  const importSlideImages = async (e) => {
    const input = e.target;
    const files = Array.from(input.files || []);
    if (!files.length) return;
    setImportErr("");
    setImportOk("");
    setImporting(true);
    // keep the order the user selected them in (usually alphabetical/filename order)
    const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    try {
      const newSlides = [];
      const failed = [];
      for (let i = 0; i < sorted.length; i++) {
        setImportProgress(`Adding slide ${i + 1} of ${sorted.length}…`);
        let dataUrl;
        try {
          dataUrl = await resizeImageFile(sorted[i], 1400, 0.82);
        } catch {
          failed.push(i + 1);
          continue;
        }
        const slideId = uid();
        const ok = await safeSetRetry(`class:${code}:slideimg:${slideId}`, dataUrl, true);
        if (ok) {
          slideImgCache.current.set(slideId, dataUrl);
          newSlides.push({ id: slideId, title: "", body: "", hasImage: true, fullBleed: true });
        } else {
          failed.push(i + 1);
        }
      }
      input.value = "";
      if (newSlides.length === 0) throw new Error("None of those images could be added. Make sure they are pictures (JPG or PNG) saved on your phone.");
      await saveBoard({ ...board, mode: "slide", slideIndex: 0, slides: newSlides });
      setImporting(false);
      setImportProgress("");
      showImportOk(`✓ Added ${newSlides.length} slide${newSlides.length === 1 ? "" : "s"}.`);
      if (failed.length) setImportErr(`Picture${failed.length > 1 ? "s" : ""} ${failed.join(", ")} couldn't be added — try selecting ${failed.length > 1 ? "those files" : "that file"} again.`);
    } catch (err) {
      input.value = "";
      setImporting(false);
      setImportProgress("");
      setImportErr(err.message || "Couldn't load one or more of those images.");
    }
  };

  // --- drawing ---
  const getPos = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: (clientX - rect.left) * (canvas.width / rect.width), y: (clientY - rect.top) * (canvas.height / rect.height) };
  };
  const startDraw = (e) => {
    drawing.current = true;
    const ctx = canvasRef.current.getContext("2d");
    const { x, y } = getPos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
  };
  const moveDraw = (e) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current.getContext("2d");
    const { x, y } = getPos(e);
    ctx.lineTo(x, y);
    ctx.strokeStyle = brushColor;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.stroke();
  };
  const endDraw = async () => {
    if (!drawing.current) return;
    drawing.current = false;
    const dataUrl = canvasRef.current.toDataURL("image/png");
    await saveBoard({ ...board, drawData: dataUrl });
  };
  const clearCanvas = async () => {
    const ctx = canvasRef.current.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    await saveBoard({ ...board, drawData: null });
  };
  useEffect(() => {
    if (board?.mode === "draw" && canvasRef.current) {
      const ctx = canvasRef.current.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvasRef.current.width, canvasRef.current.height);
      if (board.drawData) {
        const img = new Image();
        img.onload = () => ctx.drawImage(img, 0, 0, canvasRef.current.width, canvasRef.current.height);
        img.src = board.drawData;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board?.mode]);

  // load saved text content into the editor only when switching INTO text mode
  // (not on every poll, so the teacher's cursor isn't disrupted while typing)
  useEffect(() => {
    if (board?.mode === "text" && textEditorRef.current) {
      textEditorRef.current.innerHTML = board.textContent || "";
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board?.mode]);

  const syncTextContent = () => {
    if (textSyncTimer.current) clearTimeout(textSyncTimer.current);
    textSyncTimer.current = setTimeout(() => {
      if (textEditorRef.current) {
        saveBoard({ ...board, textContent: textEditorRef.current.innerHTML });
      }
    }, 700);
  };

  const applyTextFormat = (command, value = null) => {
    textEditorRef.current?.focus();
    document.execCommand(command, false, value);
    syncTextContent();
  };

  const bumpFontSize = (dir) => {
    const next = Math.max(1, Math.min(7, textFontSize + dir));
    setTextFontSize(next);
    applyTextFormat("fontSize", String(next));
  };

  const clearTextBoard = () => {
    if (textEditorRef.current) textEditorRef.current.innerHTML = "";
    saveBoard({ ...board, textContent: "" });
  };

  const handRaised = pupils.filter((p) => p.handRaised);
  const prevHandCount = useRef(0);
  useEffect(() => {
    if (handRaised.length > prevHandCount.current) playDing();
    prevHandCount.current = handRaised.length;
  }, [handRaised.length]);

  // ding when a new classwork submission arrives
  const prevPending = useRef(null);
  useEffect(() => {
    if (pendingCount === null) return;
    if (prevPending.current !== null && pendingCount > prevPending.current) playDing();
    prevPending.current = pendingCount;
  }, [pendingCount]);

  const [loadWaitMs, setLoadWaitMs] = useState(0);
  useEffect(() => {
    if (meta && board) return;
    const start = Date.now();
    const t = setInterval(() => setLoadWaitMs(Date.now() - start), 500);
    return () => clearInterval(t);
  }, [meta, board]);

  if (!meta || !board) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-6 text-center" style={{ background: COLORS.ink }}>
        <div style={{ color: COLORS.gold }} className="font-bold">
          Loading class…
        </div>
        {loadWaitMs > 5000 && (
          <div className="max-w-xs">
            <p className="text-sm" style={{ color: "#9AA6D0" }}>
              This is taking longer than expected — code <span className="font-bold" style={{ color: COLORS.cream }}>{code}</span> may not have saved.
            </p>
            <div className="mt-3 flex gap-2 justify-center">
              <button onClick={refresh} className="px-4 py-2 rounded-full text-sm font-bold" style={{ background: COLORS.gold, color: COLORS.ink }}>
                Retry
              </button>
              <button onClick={onExit} className="px-4 py-2 rounded-full text-sm font-bold" style={{ background: "#22305F", color: COLORS.cream }}>
                Back to dashboard
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const subj = SUBJECTS.find((s) => s.id === meta.subject) || SUBJECTS[0];
  const slide = board.slides?.[board.slideIndex];

  return (
    <div className="min-h-screen flex flex-col" style={{ background: "#EDE9DC" }}>
      {/* top bar */}
      <div style={{ background: COLORS.ink }}>
        <div className="flex items-center justify-between px-4 py-2.5 gap-2 flex-wrap">
          <Logo dark />
          <div className="flex items-center gap-2">
            {meta.status === "ended" ? (
              <button onClick={() => setSummaryOpen(true)} className="px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-extrabold whitespace-nowrap" style={{ background: "#0000002a", color: COLORS.goldLight }}>
                📊 Class ended · Summary
              </button>
            ) : meta.status !== "live" ? (
              <button onClick={goLive} className="px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-extrabold whitespace-nowrap" style={{ background: COLORS.grass, color: "#fff" }}>
                ● Go Live
              </button>
            ) : (
              <button onClick={endClass} className="px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-extrabold whitespace-nowrap" style={{ background: COLORS.coral, color: "#fff" }}>
                End class
              </button>
            )}
            <button onClick={onExit} className="text-xs sm:text-sm font-semibold px-1" style={{ color: "#9AA6D0" }}>
              Exit
            </button>
          </div>
        </div>

        <div className="px-4 pb-2.5 flex items-center gap-2 flex-wrap">
          <div className="text-xs mr-1 truncate max-w-[45%]" style={{ color: "#9AA6D0" }}>
            <span className="font-bold" style={{ color: COLORS.cream }}>{meta.title}</span>
            {" · "}{subj.emoji} {subj.label}
          </div>

          {meta.startsAt && meta.status === "waiting" && (
            <div className="px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap" style={{ background: "#0000002a", color: COLORS.goldLight }}>
              🗓 {fmtWhen(meta.startsAt)} · {meta.startsAt - nowTs > 0 ? `in ${fmtCountdown(meta.startsAt - nowTs)}` : "time to start"}
            </div>
          )}

          <button
            onClick={async () => {
              const ok = await copyToClipboard(pupilJoinLink(code));
              setLinkCopied(ok);
              setTimeout(() => setLinkCopied(false), 2000);
            }}
            className="px-2.5 py-1 rounded-full text-xs font-bold flex items-center gap-1 whitespace-nowrap"
            style={{ background: "#0000002a", color: COLORS.gold }}
            title="Tap to copy the pupil join link"
          >
            <span className="font-extrabold tracking-widest">{code}</span>
            <span style={{ color: COLORS.cream, fontWeight: 600 }}>{linkCopied ? "✓ copied" : "🔗 copy link"}</span>
          </button>

          <div
            className="px-2.5 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
            style={{ background: "#0000002a", color: COLORS.cream }}
          >
            <span
              className={meta.status === "live" ? "jla-pulse-dot" : ""}
              style={{
                width: 7,
                height: 7,
                borderRadius: 9999,
                background: meta.status === "live" ? COLORS.grass : "#8A8A8A",
                display: "inline-block",
              }}
            />
            {pupils.length} joined
          </div>

          <button
            onClick={() => setShowClasswork(true)}
            className="px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap flex items-center gap-1.5"
            style={{ background: "#0000002a", color: COLORS.cream }}
          >
            📋 Classwork
            {pendingCount > 0 && (
              <span className="px-1.5 rounded-full font-extrabold" style={{ background: COLORS.gold, color: COLORS.ink, fontSize: 10, lineHeight: "16px" }}>
                {pendingCount}
              </span>
            )}
          </button>

          <div className="flex items-center rounded-full overflow-hidden" style={{ background: "#0000002a" }}>
            <button
              onClick={() => (meta.meetLink ? window.open(meta.meetLink, "_blank", "noopener,noreferrer") : openVideoPanel())}
              className="px-2.5 py-1 text-xs font-bold whitespace-nowrap"
              style={{ color: COLORS.cream }}
            >
              🎥 {meta.meetLink ? "Start call" : "Add video"}
            </button>
            {meta.meetLink && (
              <button onClick={openVideoPanel} className="px-2 py-1 text-xs" style={{ color: "#9AA6D0", borderLeft: "1px solid rgba(255,255,255,0.15)" }} title="Edit video link">
                ✎
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 grid lg:grid-cols-[1fr_300px] gap-4 p-4">
        {/* board area */}
        <div className="rounded-2xl overflow-hidden flex flex-col" style={{ background: "#fff", boxShadow: "0 4px 24px rgba(18,34,79,0.10)" }}>
          <div className="flex items-center justify-between gap-2 px-4 py-2 border-b flex-wrap" style={{ borderColor: "#EEE8D6" }}>
            <div className="flex items-center gap-2 flex-wrap">
              {[
                { id: "slide", label: "📝 Slide" },
                { id: "draw", label: "✏️ Whiteboard" },
                { id: "worksheet", label: "📄 Worksheet" },
                { id: "text", label: "🖋️ Text" },
              ].map((m) => (
                <button
                  key={m.id}
                  onClick={() => setMode(m.id)}
                  className="px-3 py-1.5 rounded-full text-xs font-bold"
                  style={{
                    background: board.mode === m.id ? COLORS.ink : "#F1EEE3",
                    color: board.mode === m.id ? COLORS.gold : "#6B6250",
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <button
                onClick={() => setShowImportMenu((v) => !v)}
                disabled={importing}
                className="px-3 py-1.5 rounded-full text-xs font-bold disabled:opacity-60 flex items-center gap-1"
                style={{ background: COLORS.gold, color: COLORS.ink }}
              >
                {importing ? importProgress || "Importing…" : "⬆ Import"} {!importing && <span style={{ fontSize: 9 }}>{showImportMenu ? "▲" : "▼"}</span>}
              </button>
              {showImportMenu && !importing && (
                <div
                  className="absolute right-0 mt-1 w-64 rounded-xl overflow-hidden z-20"
                  style={{ background: "#fff", boxShadow: "0 8px 30px rgba(15,31,74,0.18)", border: "1px solid #EEE8D6" }}
                >
                  <button
                    onClick={() => { setShowImportMenu(false); slideImagesInputRef.current?.click(); }}
                    className="w-full text-left px-4 py-3 text-xs font-bold hover:bg-gray-50"
                    style={{ color: COLORS.ink }}
                  >
                    🖼️ Import slide images
                    <div className="font-normal mt-0.5" style={{ color: "#9A907A" }}>
                      Exact visual match — upload images of each slide
                    </div>
                  </button>
                  <div className="h-px" style={{ background: "#EEE8D6" }} />
                  <button
                    onClick={() => { setShowImportMenu(false); pptxInputRef.current?.click(); }}
                    className="w-full text-left px-4 py-3 text-xs font-bold hover:bg-gray-50"
                    style={{ color: COLORS.ink }}
                  >
                    📤 Import PowerPoint
                    <div className="font-normal mt-0.5" style={{ color: "#9A907A" }}>
                      Quick text import — titles, text, one image per slide
                    </div>
                  </button>
                </div>
              )}
              <input ref={slideImagesInputRef} type="file" accept="image/*" multiple className="hidden" onChange={importSlideImages} />
              <input
                ref={pptxInputRef}
                type="file"
                accept=".pptx,.ppsx,.pptm,.potx,.ppt,.pps,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.presentationml.slideshow,application/vnd.ms-powerpoint"
                className="hidden"
                onChange={importPptx}
              />
            </div>
          </div>
          {importOk && (
            <div className="px-4 py-2 text-xs font-bold" style={{ background: "#E8F3EA", color: COLORS.grass }}>
              {importOk}
            </div>
          )}
          {importErr && (
            <div className="px-4 py-2 text-xs font-semibold flex items-start justify-between gap-3" style={{ background: "#FFECEA", color: COLORS.coral }}>
              <span>{importErr}</span>
              <button onClick={() => setImportErr("")} className="font-bold" aria-label="Dismiss">×</button>
            </div>
          )}

          <div
            className="jla-board-frame flex-1 m-4 rounded-2xl relative overflow-hidden"
            style={{ background: COLORS.paper, border: `1px solid ${COLORS.gold}`, boxShadow: "0 1px 0 " + COLORS.gold + " inset, 0 20px 50px rgba(15,31,74,0.12)", minHeight: 420 }}
          >
            {board.mode === "slide" && slide && slide.fullBleed && (
              <div key={slide.id} className="jla-slide-in h-full flex items-center justify-center p-3" style={{ background: "#111" }}>
                {currentSlideImg ? (
                  <img src={currentSlideImg} alt="" className="max-h-full max-w-full object-contain rounded" />
                ) : (
                  <div style={{ color: "#9A907A" }}>Loading slide…</div>
                )}
              </div>
            )}

            {board.mode === "slide" && slide && !slide.fullBleed && (
              <div key={slide.id} className="jla-slide-in h-full flex flex-col p-8">
                <input
                  value={draftTitle}
                  onChange={(e) => {
                    setDraftTitle(e.target.value);
                    updateCurrentSlide(e.target.value, draftBody);
                  }}
                  className="text-2xl font-extrabold bg-transparent outline-none border-b border-transparent focus:border-gray-300 pb-1"
                  style={{ color: COLORS.ink, fontFamily: "Fraunces, serif" }}
                  placeholder="Slide title…"
                />
                <textarea
                  value={draftBody}
                  onChange={(e) => {
                    setDraftBody(e.target.value);
                    updateCurrentSlide(draftTitle, e.target.value);
                  }}
                  className="mt-4 flex-1 bg-transparent outline-none resize-none text-lg leading-relaxed"
                  style={{ color: "#3B3626" }}
                  placeholder="Write what you're teaching — one point per line…"
                />
                {currentSlideImg && (
                  <img src={currentSlideImg} alt="" className="mt-3 max-h-48 object-contain rounded-lg self-start" />
                )}
                <label className="mt-2 text-xs font-bold cursor-pointer inline-flex w-fit items-center gap-1" style={{ color: COLORS.sky }}>
                  📎 Add image to this slide
                  <input type="file" accept="image/*" className="hidden" onChange={onSlideImageUpload} />
                </label>
              </div>
            )}

            {board.mode === "draw" && (
              <div className="h-full flex flex-col p-4">
                <div className="flex items-center gap-2 mb-2">
                  {[COLORS.ink, COLORS.coral, COLORS.sky, COLORS.grass, COLORS.gold].map((c) => (
                    <button
                      key={c}
                      onClick={() => setBrushColor(c)}
                      className="w-7 h-7 rounded-full border-2"
                      style={{ background: c, borderColor: brushColor === c ? "#000" : "transparent" }}
                    />
                  ))}
                  <button onClick={clearCanvas} className="ml-auto text-xs font-bold px-3 py-1 rounded-full" style={{ background: "#F1EEE3", color: "#6B6250" }}>
                    Clear board
                  </button>
                </div>
                <canvas
                  ref={canvasRef}
                  width={1000}
                  height={600}
                  className="w-full flex-1 rounded-xl border touch-none"
                  style={{ borderColor: "#EEE8D6", cursor: "crosshair" }}
                  onMouseDown={startDraw}
                  onMouseMove={moveDraw}
                  onMouseUp={endDraw}
                  onMouseLeave={endDraw}
                  onTouchStart={startDraw}
                  onTouchMove={moveDraw}
                  onTouchEnd={endDraw}
                />
              </div>
            )}

            {board.mode === "worksheet" && (
              <div className="h-full flex flex-col items-center justify-center p-6">
                {board.worksheetImage ? (
                  <img src={board.worksheetImage} alt="Worksheet" className="max-h-[520px] rounded-lg shadow" />
                ) : (
                  <div className="text-center" style={{ color: "#9A907A" }}>
                    No worksheet uploaded yet
                  </div>
                )}
                <label className="mt-4 text-xs font-bold cursor-pointer px-4 py-2 rounded-full" style={{ background: COLORS.ink, color: COLORS.gold }}>
                  Upload worksheet image
                  <input type="file" accept="image/*" className="hidden" onChange={onWorksheetUpload} />
                </label>
              </div>
            )}

            {board.mode === "text" && (
              <div className="h-full flex flex-col p-4">
                <div className="flex items-center gap-1.5 flex-wrap mb-2 pb-2 border-b" style={{ borderColor: "#EEE8D6" }}>
                  <button onMouseDown={(e) => e.preventDefault()} onClick={() => applyTextFormat("bold")} className="w-8 h-8 rounded-lg font-black text-sm" style={{ background: "#F1EEE3", color: COLORS.ink }}>
                    B
                  </button>
                  <button onMouseDown={(e) => e.preventDefault()} onClick={() => applyTextFormat("italic")} className="w-8 h-8 rounded-lg italic text-sm" style={{ background: "#F1EEE3", color: COLORS.ink }}>
                    I
                  </button>
                  <button onMouseDown={(e) => e.preventDefault()} onClick={() => applyTextFormat("underline")} className="w-8 h-8 rounded-lg underline text-sm" style={{ background: "#F1EEE3", color: COLORS.ink }}>
                    U
                  </button>
                  <span className="w-px h-6 mx-1" style={{ background: "#DDD5BC" }} />
                  <button onMouseDown={(e) => e.preventDefault()} onClick={() => bumpFontSize(-1)} className="w-8 h-8 rounded-lg font-bold text-xs" style={{ background: "#F1EEE3", color: COLORS.ink }}>
                    A−
                  </button>
                  <button onMouseDown={(e) => e.preventDefault()} onClick={() => bumpFontSize(1)} className="w-8 h-8 rounded-lg font-bold text-base" style={{ background: "#F1EEE3", color: COLORS.ink }}>
                    A+
                  </button>
                  <span className="w-px h-6 mx-1" style={{ background: "#DDD5BC" }} />
                  {[COLORS.ink, COLORS.coral, COLORS.sky, COLORS.grass, COLORS.gold].map((c) => (
                    <button
                      key={c}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applyTextFormat("foreColor", c)}
                      className="w-7 h-7 rounded-full border-2"
                      style={{ background: c, borderColor: "transparent" }}
                    />
                  ))}
                  <button onMouseDown={(e) => e.preventDefault()} onClick={clearTextBoard} className="ml-auto text-xs font-bold px-3 py-1.5 rounded-full" style={{ background: "#F1EEE3", color: COLORS.coral }}>
                    Clear
                  </button>
                </div>
                <div
                  ref={textEditorRef}
                  contentEditable
                  suppressContentEditableWarning
                  onInput={syncTextContent}
                  className="flex-1 outline-none text-lg leading-relaxed overflow-y-auto"
                  style={{ color: "#3B3626" }}
                  data-placeholder="Start typing — your pupils will see this live…"
                />
              </div>
            )}

            {/* reactions overlay */}
            <div className="absolute inset-x-0 bottom-0 h-0 pointer-events-none">
              {reactions.map((r) => (
                <span key={r.key} className="jla-float-up absolute text-3xl" style={{ left: `${(r.seed || 50) % 90}%` }}>
                  {r.emoji}
                </span>
              ))}
            </div>
          </div>

          {board.mode === "slide" && (
            <div className="flex items-center justify-center gap-3 pb-4">
              <button onClick={() => nav(-1)} disabled={board.slideIndex === 0} className="px-3 py-1.5 rounded-full text-sm font-bold disabled:opacity-30" style={{ background: "#F1EEE3", color: COLORS.ink }}>
                ← Prev
              </button>
              <span className="text-xs font-bold" style={{ color: "#6B6250" }}>
                Slide {board.slideIndex + 1} / {board.slides.length}
              </span>
              <button onClick={() => nav(1)} disabled={board.slideIndex === board.slides.length - 1} className="px-3 py-1.5 rounded-full text-sm font-bold disabled:opacity-30" style={{ background: "#F1EEE3", color: COLORS.ink }}>
                Next →
              </button>
              <span className="w-px h-5" style={{ background: "#DDD5BC" }} />
              <button onClick={addSlide} className="px-3 py-1.5 rounded-full text-sm font-bold" style={{ background: COLORS.gold, color: COLORS.ink }}>
                + New slide
              </button>
              <button onClick={deleteSlide} className="px-3 py-1.5 rounded-full text-sm font-bold" style={{ background: "#F1EEE3", color: COLORS.coral }}>
                Delete
              </button>
            </div>
          )}
        </div>

        {/* sidebar */}
        <div className="flex flex-col gap-4">
          <div className="rounded-2xl p-4" style={{ background: "#fff", boxShadow: "0 4px 24px rgba(18,34,79,0.10)" }}>
            <div className="text-xs font-extrabold mb-2" style={{ color: COLORS.ink }}>
              CLASS ({pupils.length})
            </div>
            {pupils.length === 0 && <div className="text-xs" style={{ color: "#9A907A" }}>Waiting for pupils to join…</div>}
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {pupils.map((p) => (
                <div key={p.id} className="flex items-center gap-2 px-2 py-1.5 rounded-xl" style={{ background: p.handRaised ? "#FFF4D6" : "#F8F6EE" }}>
                  <span className="text-xl">{p.avatar}</span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold truncate" style={{ color: COLORS.ink }}>
                      {p.name}
                    </div>
                    {p.pin && (
                      <div className="text-[10px] font-bold tracking-widest" style={{ color: "#9A907A" }}>
                        PIN {p.pin}
                      </div>
                    )}
                  </div>
                  {p.handRaised && <span className="jla-mascot-bounce text-sm">✋</span>}
                  <button
                    onClick={() => resetPupil(p)}
                    className="text-xs px-1.5 py-0.5 rounded-full"
                    style={{ color: "#9A907A", background: "#EFEBDD" }}
                    title="Reset this pupil's PIN"
                  >
                    ↺
                  </button>
                </div>
              ))}
            </div>
          </div>

          {handRaised.length > 0 && (
            <div className="rounded-2xl p-4" style={{ background: "#FFF4D6", border: `2px solid ${COLORS.gold}` }}>
              <div className="text-xs font-extrabold mb-2" style={{ color: COLORS.ink }}>
                ✋ HANDS UP
              </div>
              <div className="flex flex-wrap gap-2">
                {handRaised.map((p) => (
                  <span key={p.id} className="text-xs font-bold px-2 py-1 rounded-full" style={{ background: "#fff", color: COLORS.ink }}>
                    {p.avatar} {p.name}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-2xl p-4" style={{ background: COLORS.ink }}>
            <div className="text-xs font-extrabold mb-1" style={{ color: COLORS.gold }}>
              JOIN CODE
            </div>
            <div className="text-3xl font-black tracking-widest" style={{ color: COLORS.cream, fontFamily: "Fraunces, serif" }}>
              {code}
            </div>
            <button
              onClick={async () => {
                const ok = await copyToClipboard(pupilJoinLink(code));
                setLinkCopied(ok);
                setTimeout(() => setLinkCopied(false), 2000);
              }}
              className="mt-3 w-full text-xs font-bold px-3 py-2 rounded-full"
              style={{ background: COLORS.gold, color: COLORS.ink }}
            >
              {linkCopied ? "✓ Link copied" : "🔗 Copy pupil join link"}
            </button>
            <div className="mt-2 text-[11px]" style={{ color: "#9AA6D0" }}>
              Pupils can also open <span className="font-bold">My Classwork</span> on the home page anytime, using this code.
            </div>
          </div>
        </div>
      </div>

      {showClasswork && <TeacherClasswork code={code} onClose={() => setShowClasswork(false)} colors={COLORS} />}

      {summaryOpen && <ClassSummary code={code} onClose={() => setSummaryOpen(false)} onExit={onExit} />}

      {showVideo && (
        <Panel title="🎥 Video call" onClose={() => setShowVideo(false)} accent={COLORS.ink}>
          <p className="text-sm" style={{ color: "#6B6250" }}>
            Paste your Zoom or Google Meet link. Pupils get a one-tap "Join video" button on their screen, and you get a "Start call" button here.
          </p>
          <input
            value={videoDraft}
            onChange={(e) => setVideoDraft(e.target.value)}
            placeholder="https://meet.google.com/abc-defg-hij"
            className="mt-3 w-full rounded-xl border px-3 py-2 outline-none text-sm"
            style={{ borderColor: "#E4DEC9" }}
          />
          {videoErr && <div className="mt-2 text-xs font-semibold" style={{ color: COLORS.coral }}>{videoErr}</div>}
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            <button onClick={saveVideoLink} className="px-4 py-2 rounded-full text-xs font-extrabold" style={{ background: COLORS.gold, color: COLORS.ink }}>
              Save link
            </button>
            <a href="https://meet.new" target="_blank" rel="noopener noreferrer" className="px-4 py-2 rounded-full text-xs font-bold" style={{ background: "#F1EEE3", color: COLORS.ink }}>
              Create a new Google Meet ↗
            </a>
            {meta.meetLink && (
              <button onClick={removeVideoLink} className="px-3 py-2 text-xs font-bold" style={{ color: COLORS.coral }}>
                Remove link
              </button>
            )}
          </div>
          <p className="mt-3 text-xs" style={{ color: "#9A907A" }}>
            Tip: tap "Create a new Google Meet", copy the link it gives you, then come back and paste it above.
          </p>
        </Panel>
      )}
    </div>
  );
}

/* ================= PUPIL LOGIN ================= */

function PupilLogin({ onBack, onJoin, initialCode = "", mode = "join" }) {
  const portal = mode === "portal";
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState(AVATARS[0]);
  const [code, setCode] = useState(initialCode);
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [checking, setChecking] = useState(false);

  const submit = async () => {
    if (!name.trim()) return setErr("What's your name?");
    if (code.trim().length !== 4) return setErr("Class codes are 4 digits.");
    if (pin.trim().length !== 4) return setErr("Your PIN is 4 digits.");
    setChecking(true);
    setErr("");
    const res = await pupilEnter({ code: code.trim(), name, pin: pin.trim(), avatar, mode: portal ? "portal" : "join" });
    setChecking(false);
    if (res.error) return setErr(res.error);
    onJoin(res.session);
  };
  const onKey = (e) => {
    if (e.key === "Enter") submit();
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-10 relative overflow-y-auto" style={{ background: `linear-gradient(160deg, ${COLORS.sky}, ${COLORS.inkDeep})` }}>
      <FloatingShapes variant="sky" />
      <div className="relative z-10 w-full max-w-sm">
        <button onClick={onBack} className="text-sm mb-4 font-semibold" style={{ color: "#fff" }}>
          ← Back
        </button>
        <div className="rounded-3xl p-7" style={{ background: "#fff" }}>
          <div className="text-center">
            <Mascot size={44} />
            <h2 className="mt-2 text-xl font-extrabold" style={{ color: COLORS.ink, fontFamily: "Fraunces, serif" }}>
              {portal ? "My Classwork" : "Join your class!"}
            </h2>
            {portal && (
              <p className="text-xs mt-1" style={{ color: "#9A907A" }}>
                Log in any time to do and hand in your classwork.
              </p>
            )}
          </div>
          <div className="mt-4 space-y-3">
            <div>
              <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
                Your name
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={onKey}
                className="mt-1 w-full rounded-xl border px-3 py-2 outline-none"
                style={{ borderColor: "#DCE6F5" }}
                placeholder="e.g. Tobi"
              />
            </div>
            <div>
              <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
                Pick your avatar
              </label>
              <div className="mt-1 grid grid-cols-6 gap-1.5">
                {AVATARS.map((a) => (
                  <button
                    type="button"
                    key={a}
                    onClick={() => setAvatar(a)}
                    className="text-2xl rounded-lg py-1 transition-transform"
                    style={{ background: avatar === a ? "#EAF3FF" : "transparent", border: avatar === a ? `2px solid ${COLORS.sky}` : "2px solid transparent", transform: avatar === a ? "scale(1.1)" : "scale(1)" }}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
                Class code
              </label>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
                onKeyDown={onKey}
                className="mt-1 w-full rounded-xl border px-3 py-2 outline-none text-center text-2xl tracking-widest font-black"
                style={{ borderColor: "#DCE6F5", color: COLORS.ink }}
                placeholder="0000"
                inputMode="numeric"
              />
            </div>
            <div>
              <label className="text-xs font-bold" style={{ color: COLORS.ink }}>
                Your secret PIN
              </label>
              <input
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                onKeyDown={onKey}
                className="mt-1 w-full rounded-xl border px-3 py-2 outline-none text-center text-2xl tracking-widest font-black"
                style={{ borderColor: "#DCE6F5", color: COLORS.ink }}
                placeholder="••••"
                inputMode="numeric"
                autoComplete="off"
              />
              <p className="text-xs mt-1" style={{ color: "#9A907A" }}>
                First time? Choose any 4 numbers and remember them. Coming back? Use the same name and PIN.
              </p>
            </div>
            {err && <div className="text-sm font-semibold" style={{ color: COLORS.coral }}>{err}</div>}
            <button
              type="button"
              onClick={submit}
              disabled={checking}
              className="w-full rounded-xl py-2.5 font-extrabold mt-2"
              style={{ background: COLORS.sky, color: "#fff" }}
            >
              {checking ? "Checking…" : portal ? "Open my classwork 📋" : "Join class 🎉"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ================= PUPIL PORTAL (classwork, any time) ================= */

function PupilPortal({ session, onLeave, onGoLive }) {
  const { code, pupilId, avatar, name } = session;
  const [meta, setMeta] = useState(null);
  const [open, setOpen] = useState(true);
  const nowTs = useNow(15000);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const m = await safeGet(`class:${code}:meta`, true);
      if (!cancelled && m) setMeta(JSON.parse(m));
    };
    load();
    const t = setInterval(load, 5000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [code]);

  return (
    <div className="min-h-screen relative overflow-hidden flex flex-col items-center justify-center px-6 text-center" style={{ background: `linear-gradient(160deg, ${COLORS.sky}, ${COLORS.inkDeep})` }}>
      <FloatingShapes variant="sky" />
      <div className="relative z-10">
        <Mascot size={64} />
        <h2 className="mt-4 text-2xl font-extrabold text-white" style={{ fontFamily: "Fraunces, serif" }}>
          Hi {avatar} {name}!
        </h2>
        <p className="mt-2 text-white/90">{meta ? meta.title : "Your class"} · Classwork &amp; homework</p>

        {meta?.status === "waiting" && meta.startsAt && (
          <p className="mt-3 text-sm text-white/90">
            🗓 Next lesson: {fmtWhen(meta.startsAt)}
            {meta.startsAt - nowTs > 0 ? ` · in ${fmtCountdown(meta.startsAt - nowTs)}` : ""}
          </p>
        )}

        {meta?.status === "live" && (
          <button onClick={onGoLive} className="mt-5 px-5 py-2.5 rounded-full font-extrabold text-sm" style={{ background: COLORS.grass, color: "#fff" }}>
            ● Your class is live — join now
          </button>
        )}

        <div className="mt-6 flex items-center justify-center gap-3 flex-wrap">
          <button onClick={() => setOpen(true)} className="px-5 py-2.5 rounded-full font-bold" style={{ background: COLORS.gold, color: COLORS.ink }}>
            📋 Open my classwork
          </button>
          <button onClick={onLeave} className="px-5 py-2.5 rounded-full font-bold" style={{ background: "rgba(255,255,255,0.15)", color: "#fff" }}>
            Log out
          </button>
        </div>
      </div>
      {open && <PupilClasswork code={code} pupilId={pupilId} pupilName={name} avatar={avatar} onClose={() => setOpen(false)} colors={COLORS} />}
    </div>
  );
}

/* ================= PUPIL LIVE ================= */

function PupilLive({ session, onLeave }) {
  const { code, pupilId, avatar, name, pin, joinedAt } = session;
  const [meta, setMeta] = useState(null);
  const [board, setBoard] = useState(null);
  const [handRaised, setHandRaised] = useState(false);
  const [pop, setPop] = useState([]);
  const [currentSlideImg, setCurrentSlideImg] = useState(null);
  const [showClasswork, setShowClasswork] = useState(false);
  const nowTs = useNow(15000);
  const [classLength, setClassLength] = useState("");
  const slideImgCache = useRef(new Map());

  const refresh = useCallback(async () => {
    const m = await safeGet(`class:${code}:meta`, true);
    if (m) setMeta(JSON.parse(m));
    const b = await safeGet(`class:${code}:board`, true);
    if (b) setBoard(JSON.parse(b));
  }, [code]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    const slide = board?.slides?.[board?.slideIndex];
    if (!slide) return;
    if (!slide.hasImage) {
      setCurrentSlideImg(null);
      return;
    }
    if (slideImgCache.current.has(slide.id)) {
      setCurrentSlideImg(slideImgCache.current.get(slide.id));
      return;
    }
    let cancelled = false;
    safeGet(`class:${code}:slideimg:${slide.id}`, true).then((val) => {
      if (cancelled || !val) return;
      slideImgCache.current.set(slide.id, val);
      setCurrentSlideImg(val);
    });
    return () => {
      cancelled = true;
    };
  }, [code, board?.slideIndex, board?.slides]);

  useEffect(() => {
    if (meta?.status !== "ended") return;
    safeGet(`class:${code}:summary`, true).then((v) => {
      if (!v) return;
      const s = JSON.parse(v);
      if (s.held) setClassLength(fmtDuration(s.durationMs));
    });
  }, [meta?.status, code]);

  const toggleHand = async () => {
    const next = !handRaised;
    setHandRaised(next);
    await safeSet(`class:${code}:pupil:${pupilId}`, JSON.stringify({ id: pupilId, name, avatar, pin, handRaised: next, joinedAt: joinedAt || Date.now() }), true);
  };

  const sendReaction = async (emoji) => {
    const rid = uid();
    const popId = uid();
    setPop((prev) => [...prev, { id: popId, emoji, seed: Math.random() * 100 }]);
    setTimeout(() => setPop((prev) => prev.filter((p) => p.id !== popId)), 1600);
    await safeSet(`class:${code}:reaction:${rid}`, JSON.stringify({ emoji, ts: Date.now(), from: name, seed: Math.random() * 100 }), true);
  };

  if (!meta) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: COLORS.sky }}>
        <div className="text-white font-bold">Connecting…</div>
      </div>
    );
  }

  if (meta.status === "ended") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 text-center" style={{ background: `linear-gradient(160deg, ${COLORS.ink}, #17285C)` }}>
        <Mascot size={64} />
        <h2 className="mt-4 text-2xl font-extrabold" style={{ color: COLORS.cream, fontFamily: "Fraunces, serif" }}>
          Great job today, {name}! 🎉
        </h2>
        <p className="mt-2" style={{ color: "#C9D2EE" }}>
          Class has ended{classLength ? ` after ${classLength}` : ""}. See you next time!
        </p>
        <div className="mt-6 flex items-center gap-3">
          <button onClick={() => setShowClasswork(true)} className="px-5 py-2.5 rounded-full font-bold" style={{ background: "#0000002a", color: COLORS.cream }}>
            📋 Classwork
          </button>
          <button onClick={onLeave} className="px-5 py-2.5 rounded-full font-bold" style={{ background: COLORS.gold, color: COLORS.ink }}>
            Leave
          </button>
        </div>
        <p className="mt-4 text-xs max-w-xs" style={{ color: "#9AA6D0" }}>
          You can come back to your classwork any time from the home page: tap "My Classwork".
        </p>
        {showClasswork && <PupilClasswork code={code} pupilId={pupilId} pupilName={name} avatar={avatar} onClose={() => setShowClasswork(false)} colors={COLORS} />}
      </div>
    );
  }

  if (meta.status === "waiting") {
    return (
      <div className="min-h-screen relative overflow-hidden flex flex-col items-center justify-center px-6 text-center" style={{ background: `linear-gradient(160deg, ${COLORS.sky}, ${COLORS.inkDeep})` }}>
        <FloatingShapes variant="sky" />
        <div className="relative z-10">
          <Mascot size={72} />
          <h2 className="mt-4 text-2xl font-extrabold text-white" style={{ fontFamily: "Fraunces, serif" }}>
            Hi {avatar} {name}!
          </h2>
          <p className="mt-2 text-white/90">
            {meta.title} {meta.startsAt && meta.startsAt - nowTs > 5 * 60000 ? "is scheduled for later" : "is about to start…"}
          </p>
          {meta.startsAt && (
            <div className="mt-3 inline-block rounded-2xl px-4 py-2" style={{ background: "rgba(255,255,255,0.14)", color: "#fff" }}>
              <div className="text-sm font-bold">🗓 {fmtWhen(meta.startsAt)}</div>
              <div className="text-xs opacity-90">
                {meta.startsAt - nowTs > 0 ? `Starts in ${fmtCountdown(meta.startsAt - nowTs)}` : "Starting any moment now"}
              </div>
            </div>
          )}
          <div className="mt-6 inline-flex items-center gap-2 bg-white/15 rounded-full px-4 py-2 text-white text-sm font-semibold">
            <span className="jla-pulse-dot" style={{ width: 8, height: 8, borderRadius: 9999, background: "#fff", display: "inline-block" }} />
            Waiting for your teacher
          </div>
          {meta.meetLink && (
            <div className="mt-5">
              <a href={meta.meetLink} target="_blank" rel="noopener noreferrer" className="inline-block px-5 py-2.5 rounded-full font-extrabold text-sm" style={{ background: COLORS.grass, color: "#fff" }}>
                🎥 Join video
              </a>
            </div>
          )}
          <div className="mt-3">
            <button onClick={() => setShowClasswork(true)} className="px-4 py-2 rounded-full text-sm font-bold" style={{ background: "rgba(255,255,255,0.15)", color: "#fff" }}>
              📋 Classwork
            </button>
          </div>
        </div>
        {showClasswork && <PupilClasswork code={code} pupilId={pupilId} pupilName={name} avatar={avatar} onClose={() => setShowClasswork(false)} colors={COLORS} />}
      </div>
    );
  }

  // LIVE
  const subj = SUBJECTS.find((s) => s.id === meta.subject) || SUBJECTS[0];
  const slide = board?.slides?.[board.slideIndex];

  return (
    <div className="min-h-screen flex flex-col" style={{ background: "#EDE9DC" }}>
      <div className="flex items-center justify-between px-4 py-3 gap-2" style={{ background: COLORS.ink }}>
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xl">{avatar}</span>
          <div className="min-w-0">
            <div className="text-sm font-bold truncate" style={{ color: COLORS.cream }}>
              {meta.title}
            </div>
            <div className="text-xs" style={{ color: "#9AA6D0" }}>
              {subj.emoji} {subj.label} · Live now
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {meta.meetLink && (
            <a href={meta.meetLink} target="_blank" rel="noopener noreferrer" className="text-xs font-bold px-3 py-1.5 rounded-full whitespace-nowrap" style={{ background: COLORS.grass, color: "#fff" }}>
              🎥 Join video
            </a>
          )}
          <button onClick={() => setShowClasswork(true)} className="text-xs font-bold px-3 py-1.5 rounded-full whitespace-nowrap" style={{ background: COLORS.gold, color: COLORS.ink }}>
            📋 Classwork
          </button>
          <button onClick={onLeave} className="text-xs font-semibold" style={{ color: "#9AA6D0" }}>
            Leave
          </button>
        </div>
      </div>

      <div className="flex-1 p-4">
        <div className="jla-board-frame relative mx-auto max-w-3xl rounded-2xl overflow-hidden" style={{ background: COLORS.paper, border: `1px solid ${COLORS.gold}`, boxShadow: "0 1px 0 " + COLORS.gold + " inset, 0 20px 50px rgba(15,31,74,0.12)", minHeight: 420 }}>
          {(!board || board.mode === "slide") && slide && slide.fullBleed && (
            <div key={slide.id} className="jla-slide-in h-full flex items-center justify-center p-2" style={{ background: "#111" }}>
              {currentSlideImg ? (
                <img src={currentSlideImg} alt="" className="max-h-full max-w-full object-contain rounded" />
              ) : (
                <div style={{ color: "#9A907A" }}>Loading slide…</div>
              )}
            </div>
          )}
          {(!board || board.mode === "slide") && slide && !slide.fullBleed && (
            <div key={slide.id} className="jla-slide-in h-full p-8">
              <h3 className="text-2xl font-extrabold" style={{ color: COLORS.ink, fontFamily: "Fraunces, serif" }}>
                {slide.title}
              </h3>
              <p className="mt-4 text-lg leading-relaxed whitespace-pre-wrap" style={{ color: "#3B3626" }}>
                {slide.body}
              </p>
              {currentSlideImg && <img src={currentSlideImg} alt="" className="mt-4 max-h-56 object-contain rounded-lg" />}
            </div>
          )}
          {board?.mode === "draw" && (
            <div className="h-full p-4 flex items-center justify-center">
              {board.drawData ? (
                <img src={board.drawData} alt="Whiteboard" className="max-h-[480px] rounded-lg" />
              ) : (
                <div style={{ color: "#9A907A" }}>Your teacher is drawing…</div>
              )}
            </div>
          )}
          {board?.mode === "worksheet" && (
            <div className="h-full p-6 flex items-center justify-center">
              {board.worksheetImage ? (
                <img src={board.worksheetImage} alt="Worksheet" className="max-h-[480px] rounded-lg shadow" />
              ) : (
                <div style={{ color: "#9A907A" }}>No worksheet yet</div>
              )}
            </div>
          )}

          {board?.mode === "text" && (
            <div className="h-full p-8 overflow-y-auto">
              {board.textContent ? (
                <div className="text-lg leading-relaxed" style={{ color: "#3B3626" }} dangerouslySetInnerHTML={{ __html: board.textContent }} />
              ) : (
                <div style={{ color: "#9A907A" }}>Your teacher hasn't written anything yet…</div>
              )}
            </div>
          )}

          <div className="absolute inset-x-0 bottom-0 h-0 pointer-events-none">
            {pop.map((p) => (
              <span key={p.id} className="jla-float-up absolute text-3xl" style={{ left: `${p.seed % 90}%` }}>
                {p.emoji}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* reaction bar */}
      <div className="px-4 pb-5 pt-2 flex items-center justify-center gap-2 flex-wrap">
        {REACTIONS.map((r) => (
          <button key={r} onClick={() => sendReaction(r)} className="jla-react-btn text-2xl rounded-full w-12 h-12 flex items-center justify-center" style={{ background: "#fff", boxShadow: "0 3px 10px rgba(0,0,0,0.12)" }}>
            {r}
          </button>
        ))}
        <button
          onClick={toggleHand}
          className="text-2xl rounded-full w-12 h-12 flex items-center justify-center transition-all"
          style={{ background: handRaised ? COLORS.gold : "#fff", boxShadow: "0 3px 10px rgba(0,0,0,0.12)" }}
        >
          ✋
        </button>
      </div>
      {showClasswork && <PupilClasswork code={code} pupilId={pupilId} pupilName={name} avatar={avatar} onClose={() => setShowClasswork(false)} colors={COLORS} />}
    </div>
  );
}

/* ================= ROOT APP ================= */

function getUrlParams() {
  try {
    const params = new URLSearchParams(window.location.search);
    return { role: params.get("role"), code: params.get("code") };
  } catch {
    return { role: null, code: null };
  }
}

export default function App() {
  const initial = getUrlParams();
  const intendedView =
    initial.role === "teacher" ? "teacherLogin" : initial.role === "pupil" ? "pupilLogin" : initial.role === "classwork" ? "portalLogin" : "landing";
  const [view, setView] = useState("welcome");
  const [initialPupilCode] = useState(initial.code || "");
  const [teacherName, setTeacherName] = useState("");
  const [teacherRole, setTeacherRole] = useState("");
  const [staffId, setStaffId] = useState("");
  const [teacherCode, setTeacherCode] = useState("");
  const [pupilSession, setPupilSession] = useState(null);

  const startClass = (code) => {
    setTeacherCode(code);
    setView("teacherLive");
  };

  if (view === "welcome") {
    return <WelcomeScreen colors={COLORS} onDone={() => setView(intendedView)} />;
  }
  if (view === "farewell") {
    return <FarewellScreen colors={COLORS} onDone={() => setView("landing")} />;
  }

  return (
    <div style={{ fontFamily: "Inter, sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Inter:wght@400;500;600;700;800&display=swap');

        @keyframes jlaOrbDrift {
          0% { transform: translate(0, 0) scale(1); }
          50% { transform: translate(3%, -4%) scale(1.06); }
          100% { transform: translate(0, 0) scale(1); }
        }
        .jla-orb { position: absolute; border-radius: 9999px; filter: blur(2px); animation: jlaOrbDrift ease-in-out infinite; }

        @keyframes jlaMarkFloat {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-5px); }
        }
        .jla-mark-float { animation: jlaMarkFloat 4.5s ease-in-out infinite; }

        @keyframes jlaMarkRing {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .jla-mark-ring { transform-origin: 50px 50px; animation: jlaMarkRing 40s linear infinite; }

        @keyframes jlaBounce {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-4px); }
        }
        .jla-mascot-bounce { animation: jlaBounce 1.1s ease-in-out infinite; display: inline-block; }

        @keyframes jlaPulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.55; }
        }
        .jla-pulse-dot { animation: jlaPulse 1.6s ease-in-out infinite; }

        .jla-door { cursor: pointer; }
        .jla-door:hover { transform: translateY(-3px); }

        @keyframes jlaSlideIn {
          from { opacity: 0; transform: scale(0.985); }
          to { opacity: 1; transform: scale(1); }
        }
        .jla-slide-in { animation: jlaSlideIn 0.45s cubic-bezier(0.22, 1, 0.36, 1); }

        @keyframes jlaValueIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .jla-value-in { animation: jlaValueIn 0.6s cubic-bezier(0.22, 1, 0.36, 1) both; }

        @keyframes jlaFloatUp {
          0% { transform: translateY(0) scale(0.85); opacity: 1; }
          100% { transform: translateY(-200px) scale(1.05); opacity: 0; }
        }
        .jla-float-up { animation: jlaFloatUp 1.7s ease-out forwards; bottom: 10px; }

        .jla-react-btn { transition: transform 0.15s ease; }
        .jla-react-btn:active { transform: scale(1.2); }

        @media (prefers-reduced-motion: reduce) {
          .jla-orb, .jla-mark-float, .jla-mark-ring, .jla-mascot-bounce, .jla-pulse-dot, .jla-slide-in, .jla-float-up, .jla-value-in { animation: none !important; }
        }
      `}</style>

      {view === "landing" && (
        <Landing
          onPick={(role) => setView(role === "teacher" ? "teacherLogin" : role === "classwork" ? "portalLogin" : "pupilLogin")}
        />
      )}

      {view === "teacherLogin" && (
        <TeacherLogin
          onBack={() => setView("landing")}
          onLogin={(staff) => {
            setTeacherName(staff.name);
            setTeacherRole(staff.role);
            setStaffId(staff.staffId);
            setView("teacherDashboard");
          }}
        />
      )}

      {view === "teacherDashboard" && (
        <TeacherDashboard
          teacherName={teacherName}
          teacherRole={teacherRole}
          staffId={staffId}
          onStart={startClass}
          onResume={(code) => { setTeacherCode(code); setView("teacherLive"); }}
          onLogout={() => { setTeacherName(""); setTeacherRole(""); setStaffId(""); setView("farewell"); }}
        />
      )}

      {view === "teacherLive" && (
        <TeacherLive code={teacherCode} onExit={() => setView("teacherDashboard")} />
      )}

      {view === "pupilLogin" && (
        <PupilLogin initialCode={initialPupilCode} onBack={() => setView("landing")} onJoin={(session) => { setPupilSession(session); setView("pupilLive"); }} />
      )}

      {view === "portalLogin" && (
        <PupilLogin mode="portal" initialCode={initialPupilCode} onBack={() => setView("landing")} onJoin={(session) => { setPupilSession(session); setView("pupilPortal"); }} />
      )}

      {view === "pupilPortal" && pupilSession && (
        <PupilPortal session={pupilSession} onGoLive={() => setView("pupilLive")} onLeave={() => { setPupilSession(null); setView("farewell"); }} />
      )}

      {view === "pupilLive" && pupilSession && (
        <PupilLive session={pupilSession} onLeave={() => { setPupilSession(null); setView("farewell"); }} />
      )}
    </div>
  );
}
