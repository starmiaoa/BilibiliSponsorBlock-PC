#!/usr/bin/env node
/**
 * Zero-dependency ASAR editor for Bilibili PC Client.
 * Reads an existing ASAR archive, patches/adds specified files in-memory/stream,
 * and writes a valid ASAR archive preserving all untouched entries and unpacked flags.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function readAsar(asarPath) {
  const fd = fs.openSync(asarPath, "r");
  const headerPrefix = Buffer.alloc(16);
  fs.readSync(fd, headerPrefix, 0, 16, 0);
  const headerPickleSize = headerPrefix.readUInt32LE(4);
  const headerStrLen = headerPrefix.readUInt32LE(12);
  const headerBuf = Buffer.alloc(headerStrLen);
  fs.readSync(fd, headerBuf, 0, headerStrLen, 16);
  const header = JSON.parse(headerBuf.toString("utf8"));
  const dataBaseOffset = 8 + headerPickleSize;
  return { fd, header, dataBaseOffset };
}

function getFileNode(header, relPath) {
  const parts = relPath.split("/").filter(Boolean);
  let cur = header;
  for (const part of parts) {
    if (!cur || !cur.files || !cur.files[part]) return null;
    cur = cur.files[part];
  }
  return cur;
}

function setFileNode(header, relPath, nodeObj) {
  const parts = relPath.split("/").filter(Boolean);
  let cur = header;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (!cur.files) cur.files = {};
    if (!cur.files[p]) cur.files[p] = { files: {} };
    cur = cur.files[p];
  }
  if (!cur.files) cur.files = {};
  cur.files[parts[parts.length - 1]] = nodeObj;
}

function readEntryBuffer(fd, dataBaseOffset, node) {
  const buf = Buffer.alloc(node.size);
  fs.readSync(fd, buf, 0, node.size, dataBaseOffset + parseInt(node.offset, 10));
  return buf;
}

const BLOCK_SIZE = 4 * 1024 * 1024;

function computeIntegrity(buf) {
  const fullHash = crypto.createHash("sha256").update(buf).digest("hex");
  const blocks = [];
  if (buf.length === 0) {
    blocks.push(fullHash);
  } else {
    for (let off = 0; off < buf.length; off += BLOCK_SIZE) {
      const slice = buf.subarray(off, Math.min(off + BLOCK_SIZE, buf.length));
      blocks.push(crypto.createHash("sha256").update(slice).digest("hex"));
    }
  }
  return {
    algorithm: "SHA256",
    hash: fullHash,
    blockSize: BLOCK_SIZE,
    blocks,
  };
}

function writeAsar(asarPath, outPath, replacements) {
  const { fd, header, dataBaseOffset } = readAsar(asarPath);

  const chunks = [];
  let newOffset = 0;

  for (const [relPath, buf] of Object.entries(replacements)) {
    setFileNode(header, relPath, {
      __replacement: buf,
      size: buf.length,
    });
  }

  function rebuildTree(node) {
    if (node.files) {
      const outFiles = {};
      for (const key of Object.keys(node.files)) {
        outFiles[key] = rebuildTree(node.files[key]);
      }
      return { files: outFiles };
    }
    if (node.unpacked || node.link) {
      return { ...node };
    }
    if (node.__replacement) {
      const buf = node.__replacement;
      const entry = {
        size: buf.length,
        offset: String(newOffset),
        integrity: computeIntegrity(buf),
      };
      chunks.push({ type: "buf", buf });
      newOffset += buf.length;
      return entry;
    }
    // Original file inside ASAR — preserve integrity metadata intact!
    const size = node.size;
    const origOff = parseInt(node.offset, 10);
    const entry = {
      size,
      offset: String(newOffset),
    };
    if (node.executable) entry.executable = true;
    if (node.integrity) entry.integrity = node.integrity;
    chunks.push({ type: "copy", origOffset: dataBaseOffset + origOff, size });
    newOffset += size;
    return entry;
  }

  const newHeader = rebuildTree(header);
  const headerJsonBuf = Buffer.from(JSON.stringify(newHeader), "utf8");

  // Chromium Pickle framing for ASAR header:
  // [0..4]   uint32 = 4 (size of payload in size-pickle)
  // [4..8]   uint32 = headerPickleSize (aligned to 4)
  // [8..12]  uint32 = headerStringPicklePayloadSize (4 + headerJsonBuf.length, aligned to 4)
  // [12..16] uint32 = headerJsonBuf.length
  // [16..]   headerJsonBuf + padding to 4-byte boundary
  const padLen = (4 - (headerJsonBuf.length % 4)) % 4;
  const headerStrPaddedLen = headerJsonBuf.length + padLen;
  const innerPayloadSize = 4 + headerStrPaddedLen;
  const outerPickleSize = 4 + innerPayloadSize;

  const prefix = Buffer.alloc(16);
  prefix.writeUInt32LE(4, 0);
  prefix.writeUInt32LE(outerPickleSize, 4);
  prefix.writeUInt32LE(innerPayloadSize, 8);
  prefix.writeUInt32LE(headerJsonBuf.length, 12);

  const tmpOut = outPath + ".tmp";
  const outFd = fs.openSync(tmpOut, "w");
  try {
    fs.writeSync(outFd, prefix);
    fs.writeSync(outFd, headerJsonBuf);
    if (padLen > 0) fs.writeSync(outFd, Buffer.alloc(padLen));

    const copyBuf = Buffer.allocUnsafe(1024 * 1024);
    for (const ch of chunks) {
      if (ch.type === "buf") {
        if (ch.buf.length > 0) fs.writeSync(outFd, ch.buf);
      } else {
        let remaining = ch.size;
        let readPos = ch.origOffset;
        while (remaining > 0) {
          const toRead = Math.min(remaining, copyBuf.length);
          const n = fs.readSync(fd, copyBuf, 0, toRead, readPos);
          if (n <= 0) throw new Error("Unexpected EOF while copying ASAR payload");
          fs.writeSync(outFd, copyBuf, 0, n);
          readPos += n;
          remaining -= n;
        }
      }
    }
  } finally {
    fs.closeSync(outFd);
    fs.closeSync(fd);
  }

  fs.renameSync(tmpOut, outPath);
}

function main() {
  const args = process.argv.slice(2);
  const mode = args[0] || "patch";
  const resourceDir = args[1] || path.join(process.env.APPDATA || "", "bilibili", "resource");
  const patchRoot = path.resolve(__dirname, "..");
  const srcDir = path.join(patchRoot, "src");

  const versionFile = path.join(resourceDir, ".version");
  if (!fs.existsSync(versionFile)) {
    throw new Error(`找不到 B 站版本文件: ${versionFile}`);
  }
  const version = fs.readFileSync(versionFile, "utf8").trim();
  const hashName = crypto.createHash("md5").update(version).digest("hex").slice(0, 16);
  const asarPath = path.join(resourceDir, `${hashName}.asar`);
  const bakPath = path.join(resourceDir, `${hashName}.asar.bak`);

  if (!fs.existsSync(asarPath)) {
    throw new Error(`找不到热更新包: ${asarPath} (version=${version})`);
  }

  if (mode === "restore") {
    if (!fs.existsSync(bakPath)) {
      throw new Error(`找不到备份文件: ${bakPath}`);
    }
    fs.copyFileSync(bakPath, asarPath);
    console.log(`[Restore] 已从备份恢复: ${asarPath}`);
    return;
  }

  // Always create backup from untouched original if not already backed up
  if (!fs.existsSync(bakPath)) {
    fs.copyFileSync(asarPath, bakPath);
    console.log(`[Backup] 已备份原版 ASAR -> ${bakPath}`);
  } else {
    console.log(`[Backup] 保留已有原始备份 -> ${bakPath}`);
  }

  // Always patch cleanly from the original .bak so repeated runs are idempotent!
  const sourceAsar = bakPath;
  const { fd, header, dataBaseOffset } = readAsar(sourceAsar);
  const playerHtmlNode = getFileNode(header, "render/player.html");
  const indexHtmlNode = getFileNode(header, "render/index.html");

  if (!playerHtmlNode || !indexHtmlNode) {
    fs.closeSync(fd);
    throw new Error("ASAR 结构不符合预期（缺少 render/player.html 或 render/index.html）");
  }

  // Dynamically discover the Vite entry bundle paths from player.html & index.html
  // (works across future versions even when chunk hashes change, AND keeps .html / main/**/*.js / .appkey 100% untouched!)
  const origPlayerHtml = readEntryBuffer(fd, dataBaseOffset, playerHtmlNode).toString("utf8");
  const origIndexHtml = readEntryBuffer(fd, dataBaseOffset, indexHtmlNode).toString("utf8");

  const playerEntryMatch = origPlayerHtml.match(/<script\s+type="module"[^>]*\ssrc="\.\/(assets\/[^"]+\.js)"/i);
  const indexEntryMatch = origIndexHtml.match(/<script\s+type="module"[^>]*\ssrc="\.\/(assets\/[^"]+\.js)"/i);
  if (!playerEntryMatch || !indexEntryMatch) {
    fs.closeSync(fd);
    throw new Error("无法从 player.html / index.html 解析入口 JS 文件名");
  }

  const playerEntryRel = `render/${playerEntryMatch[1]}`;
  const indexEntryRel = `render/${indexEntryMatch[1]}`;
  const playerEntryNode = getFileNode(header, playerEntryRel);
  const indexEntryNode = getFileNode(header, indexEntryRel);
  if (!playerEntryNode || !indexEntryNode) {
    fs.closeSync(fd);
    throw new Error(`入口 JS 不存在于 ASAR: ${playerEntryRel} / ${indexEntryRel}`);
  }

  const origPlayerJs = readEntryBuffer(fd, dataBaseOffset, playerEntryNode).toString("utf8");
  const origIndexJs = readEntryBuffer(fd, dataBaseOffset, indexEntryNode).toString("utf8");
  fs.closeSync(fd);

  const sharedJs = fs.readFileSync(path.join(srcDir, "bili-pc-sb-shared.js"));
  const purifyJs = fs.readFileSync(path.join(srcDir, "bili-pc-purify.js"));
  const settingsJs = fs.readFileSync(path.join(srcDir, "bili-pc-settings.js"));
  const sbJs = fs.readFileSync(path.join(srcDir, "bili-pc-sponsorblock.js"));

  const playerImportHeader = `import"./bili-pc-purify.js";import"./bili-pc-sponsorblock.js";\n`;
  const indexImportHeader = `import"./bili-pc-purify.js";import"./bili-pc-settings.js";import"./bili-pc-sponsorblock.js";\n`;

  // Idempotent guard: never duplicate imports even if .bak was manually deleted and re-created
  const patchedPlayerJs = origPlayerJs.includes("./bili-pc-sponsorblock.js") ? origPlayerJs : (playerImportHeader + origPlayerJs);
  const patchedIndexJs = origIndexJs.includes("./bili-pc-settings.js") ? origIndexJs : (indexImportHeader + origIndexJs);

  const replacements = {
    "render/assets/bili-pc-sb-shared.js": sharedJs,
    "render/assets/bili-pc-purify.js": purifyJs,
    "render/assets/bili-pc-settings.js": settingsJs,
    "render/assets/bili-pc-sponsorblock.js": sbJs,
    [playerEntryRel]: Buffer.from(patchedPlayerJs, "utf8"),
    [indexEntryRel]: Buffer.from(patchedIndexJs, "utf8"),
  };

  console.log(`[Patch] 动态定位入口: ${playerEntryRel} & ${indexEntryRel}`);
  console.log(`[Patch] 保持 main/**/*.js、render/*.html、.appkey 零修改 (100% 通过原生自检)`);
  console.log(`[Patch] 正在写入修补后的 ASAR (v${version} -> ${hashName}.asar)...`);
  writeAsar(sourceAsar, asarPath, replacements);
  console.log(`[Patch] 写入完成！大小: ${(fs.statSync(asarPath).size / 1024 / 1024).toFixed(2)} MB`);
}

try {
  main();
} catch (err) {
  console.error("[Error]", err.message || err);
  process.exit(1);
}
